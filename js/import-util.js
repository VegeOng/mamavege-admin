/* ============================================================
 * MVImport — shared helpers for Excel / CSV bulk import (AP & AR)
 * Requires SheetJS (global XLSX) to be loaded before use.
 * ============================================================ */
(function (global) {
  'use strict';

  function norm(h) {
    return String(h == null ? '' : h).trim().toLowerCase().replace(/[\s_\-\/().*:：]+/g, '');
  }

  // Read first sheet of an .xlsx/.xls/.csv file -> array of row objects keyed by normalised header.
  // aliases: { canonicalKey: ['alias1','alias2', ...] } (aliases are compared after norm()).
  async function readRows(file, aliases) {
    if (typeof XLSX === 'undefined') throw new Error('Excel 解析组件加载失败，请检查网络后刷新页面。');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws) throw new Error('文件里没有工作表。');
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
    if (raw.length < 2) throw new Error('文件里没有数据行。');

    const lookup = {};
    Object.keys(aliases).forEach(k => {
      lookup[norm(k)] = k;
      aliases[k].forEach(a => { lookup[norm(a)] = k; });
    });
    const headerKeys = raw[0].map(h => lookup[norm(h)] || null);
    if (!headerKeys.some(Boolean)) throw new Error('认不出任何栏位标题，请使用下载的模板。');

    const rows = [];
    for (let i = 1; i < raw.length; i++) {
      const obj = { _line: i + 1 };
      let any = false;
      headerKeys.forEach((k, c) => {
        if (!k) return;
        const v = raw[i][c];
        obj[k] = v;
        if (v !== '' && v != null) any = true;
      });
      if (any) rows.push(obj);
    }
    return { rows, foundKeys: headerKeys.filter(Boolean) };
  }

  // -> 'YYYY-MM-DD' or '' if blank, null if invalid
  function parseDate(v) {
    if (v === '' || v == null) return '';
    if (typeof v === 'number' && isFinite(v)) {            // Excel serial date
      if (v < 20000 || v > 80000) return null;
      return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
    let y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/);   // DD/MM/YYYY (Malaysia)
      if (!m) return null;
      d = +m[1]; mo = +m[2]; y = +m[3];
      if (y < 100) y += 2000;
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCMonth() !== mo - 1) return null;
    return dt.toISOString().slice(0, 10);
  }

  // -> number, or NaN if invalid. Accepts "RM 1,234.50", "(500)", 1234.5
  function parseAmount(v) {
    if (typeof v === 'number') return v;
    if (v === '' || v == null) return NaN;
    let s = String(v).trim().replace(/rm/i, '').replace(/[,\s]/g, '');
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (!/^-?\d*\.?\d+$/.test(s)) return NaN;
    const n = parseFloat(s);
    return neg ? -n : n;
  }

  function parseBool(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    return ['y', 'yes', 'true', '1', 'paid', 'x', '✓'].includes(s);
  }

  function str(v) { return v == null ? '' : String(v).trim(); }

  function downloadTemplate(filename, headers, exampleRows, widths) {
    if (typeof XLSX === 'undefined') { alert('Excel 解析组件加载失败，请刷新后重试。'); return; }
    const ws = XLSX.utils.aoa_to_sheet([headers, ...exampleRows]);
    if (widths) ws['!cols'] = widths.map(w => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Import');
    XLSX.writeFile(wb, filename);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Preview table HTML: items = [{line, status:'new'|'dup'|'err', cells:[...], msg}]
  function previewTable(headers, items, maxRows) {
    maxRows = maxRows || 200;
    const badge = {
      new: '<span style="background:#dcfce7;color:#166534;padding:1px 7px;border-radius:10px;font-size:10px;font-weight:700">新增</span>',
      dup: '<span style="background:#fef3c7;color:#92400e;padding:1px 7px;border-radius:10px;font-size:10px;font-weight:700">跳过 · 重复</span>',
      err: '<span style="background:#fee2e2;color:#991b1b;padding:1px 7px;border-radius:10px;font-size:10px;font-weight:700">错误</span>',
    };
    const shown = items.slice(0, maxRows);
    return `<div style="max-height:320px;overflow:auto;border:1px solid #e5e7eb;border-radius:8px;margin-top:10px">
      <table style="width:100%;border-collapse:collapse;font-size:11.5px">
        <thead><tr style="background:#f9fafb;position:sticky;top:0">
          <th style="padding:6px 8px;text-align:left">行</th><th style="padding:6px 8px;text-align:left">状态</th>
          ${headers.map(h => `<th style="padding:6px 8px;text-align:left;white-space:nowrap">${esc(h)}</th>`).join('')}
        </tr></thead>
        <tbody>${shown.map(it => `<tr style="border-top:1px solid #f3f4f6">
          <td style="padding:5px 8px;color:#9ca3af">${it.line}</td>
          <td style="padding:5px 8px;white-space:nowrap">${badge[it.status]}${it.msg ? `<div style="color:#991b1b;font-size:10.5px;margin-top:2px">${esc(it.msg)}</div>` : ''}</td>
          ${it.cells.map(c => `<td style="padding:5px 8px;white-space:nowrap">${esc(c)}</td>`).join('')}
        </tr>`).join('')}</tbody>
      </table></div>
      ${items.length > maxRows ? `<div style="font-size:11px;color:#6b7280;margin-top:6px">仅显示前 ${maxRows} 行，共 ${items.length} 行。</div>` : ''}`;
  }

  global.MVImport = { readRows, parseDate, parseAmount, parseBool, str, downloadTemplate, previewTable, esc, norm };
})(window);
