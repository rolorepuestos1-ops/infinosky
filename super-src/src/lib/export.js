// Exporta filas a un CSV compatible con Excel (con BOM UTF-8 y separador ;).
// columns: [{ label, key }] o [{ label, value: (row) => any }]
export const exportToCSV = (filename, columns, rows) => {
  const esc = (v) => {
    if (v == null || v === undefined) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => esc(c.label)).join(';');
  const body = rows
    .map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(';'))
    .join('\r\n');
  const csv = '\uFEFF' + header + '\r\n' + body;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// Exporta varias secciones en un único CSV (una tabla debajo de la otra).
// sections: [{ title, columns, rows }]
export const exportCombinedCSV = (filename, sections) => {
  const esc = (v) => {
    if (v == null || v === undefined) return '';
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blocks = sections.map((sec) => {
    const header = esc(sec.title);
    const cols = sec.columns.map((c) => esc(c.label)).join(';');
    const rows = sec.rows
      .map((r) => sec.columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(';'))
      .join('\r\n');
    return [header, cols, rows].join('\r\n');
  });
  const csv = '\uFEFF' + blocks.join('\r\n\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};