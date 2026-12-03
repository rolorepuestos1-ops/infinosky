import { kilos } from '@/lib/format';
// Impresión del ticket en la impresora térmica (80 mm o 58 mm), sin abrir ventanas nuevas.
// En la cabina de autocobro, Chrome se abre con --kiosk-printing: imprime directo, sin preguntar.
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const anchoTicket = () => { try { return localStorage.getItem('ticket_ancho') === '58' ? 58 : 80; } catch { return 80; } };

export function imprimirHTML(cuerpo) {
  const mm = anchoTicket();
  const css = `@page{size:${mm}mm auto;margin:0}html,body{margin:0;padding:0}
body{width:${mm - 8}mm;padding:2mm 4mm;font-family:monospace;font-size:${mm === 58 ? 11 : 12}px;color:#000}
h2{text-align:center;margin:4px 0;font-size:16px}p{margin:3px 0}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}
.d{text-align:right;white-space:nowrap;padding-left:6px}.c{text-align:center}.t{font-size:17px;font-weight:bold}hr{border:0;border-top:1px dashed #000;margin:5px 0}`;
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d = f.contentWindow.document;
  d.open(); d.write(`<html><head><meta charset="utf-8"><style>${css}</style></head><body>${cuerpo}</body></html>`); d.close();
  setTimeout(() => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* */ }
    setTimeout(() => f.remove(), 60000);
  }, 300);
}

// Ticket de una compra: comercio = { empresa_nombre, direccion, cuit }
//   lineas = [{ nombre, cantidad, pesable, precio }]
export function htmlTicket({ comercio, lineas, total, pago, extra = '', fecha = new Date(), factura = '' }) {
  const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const filas = lineas.map((l) => `<tr><td>${esc(l.nombre)}<br><small>${l.pesable ? kilos(l.cantidad) + ' kg' : l.cantidad + ' u.'} x ${pesos(l.precio)}</small></td><td class="d">${pesos(l.precio * l.cantidad)}</td></tr>`).join('');
  return `<h2>${esc(comercio?.empresa_nombre || 'Ticket')}</h2>
${comercio?.direccion || comercio?.cuit ? `<p class="c">${esc(comercio?.direccion || '')}${comercio?.cuit ? `<br>CUIT ${esc(comercio.cuit)}` : ''}</p>` : ''}
<p>${fecha.toLocaleDateString('es-AR')} ${fecha.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p><hr>
<table>${filas}</table><hr>
<p class="t">TOTAL ${pesos(total)}</p>${pago ? `<p>Pago: ${esc(pago)}</p>` : ''}${extra}
${factura}<hr><p class="c">¡Gracias por tu compra!${factura ? '' : '<br>Comprobante no válido como factura'}</p>`;
}

// Bloque de la factura electrónica de ARCA para el ticket (fa = respuesta de arcaFacturar; qr = imagen del QR fiscal)
export function htmlFactura(fa, qr = '') {
  if (!fa) return '';
  const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nro = `${String(fa.pv).padStart(5, '0')}-${String(fa.numero).padStart(8, '0')}`;
  const e = fa.emisor || {};
  const vto = String(fa.cae_vto || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$3/$2/$1');
  const fecha = String(fa.fecha || '').split('-').reverse().join('/');
  return `<hr><p class="c t">FACTURA ${esc(fa.letra)}</p><p class="c">Cód. ${String(fa.tipo).padStart(3, '0')} · Nº ${nro}<br>Fecha ${fecha}</p>
<p>${esc(e.razon_social)}<br>CUIT ${esc(e.cuit)} · ${esc(e.condicion)}${e.iibb ? `<br>IIBB ${esc(e.iibb)}` : ''}${e.inicio ? `<br>Inicio de actividades ${esc(String(e.inicio).split('-').reverse().join('/'))}` : ''}${e.domicilio ? `<br>${esc(e.domicilio)}` : ''}</p>
<p>Cliente: ${esc(fa.receptor || fa.cond_receptor_txt || 'Consumidor final')}${Number(fa.doc_tipo) !== 99 ? `<br>${Number(fa.doc_tipo) === 80 ? 'CUIT' : 'DNI'} ${esc(fa.doc_nro)}` : ''}${fa.receptor ? `<br>${esc(fa.cond_receptor_txt || '')}` : ''}</p>
${fa.letra === 'A' ? `<p>Neto gravado ${pesos(fa.neto)}<br>IVA ${pesos(fa.iva)}</p>` : ''}
${fa.letra === 'B' ? `<p><small>Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)<br>IVA contenido ${pesos(fa.iva)}</small></p>` : ''}
<p>CAE ${esc(fa.cae)}<br>Vto. CAE ${vto}</p>${qr ? `<p class="c"><img src="${qr}" style="width:30mm;height:30mm"></p>` : ''}${fa.entorno !== 'prod' ? '<p class="c"><b>PRUEBA (homologación): sin validez fiscal</b></p>' : ''}`;
}
