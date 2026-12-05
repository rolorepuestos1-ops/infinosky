import { useCallback, useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

// Agroquímicos: ayudas compartidas por las pantallas del depósito
export const a = async (nombre, p = {}) => (await base44.functions.invoke(nombre, p)).data;

export const TIPOS = { herbicida: 'Herbicida', insecticida: 'Insecticida', fungicida: 'Fungicida', curasemilla: 'Curasemilla', coadyuvante: 'Coadyuvante', fertilizante: 'Fertilizante', acaricida: 'Acaricida', otro: 'Otro' };
// Clasificación toxicológica (banda de color de la etiqueta)
export const CLASES = {
  Ia: { txt: 'Ia · Sumamente peligroso', banda: 'Roja', cls: 'bg-red-600 text-white', hex: '#dc2626' },
  Ib: { txt: 'Ib · Muy peligroso', banda: 'Roja', cls: 'bg-red-600 text-white', hex: '#dc2626' },
  II: { txt: 'II · Moderadamente peligroso', banda: 'Amarilla', cls: 'bg-yellow-400 text-black', hex: '#facc15' },
  III: { txt: 'III · Poco peligroso', banda: 'Azul', cls: 'bg-blue-600 text-white', hex: '#2563eb' },
  IV: { txt: 'IV · Normalmente no ofrece peligro', banda: 'Verde', cls: 'bg-green-600 text-white', hex: '#16a34a' },
};

export const num = (n, dec = 2) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: dec });
export const cant = (n, u) => `${num(n)} ${u === 'kg' ? 'kg' : 'L'}`;
export const envasesDe = (p, c) => (p?.contenido > 0 ? Math.ceil(Number(c) / p.contenido - 1e-9) : 0);
export const fecha = (f) => (f ? new Date(f.length === 10 ? f + 'T12:00:00' : f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
export const diasHasta = (f) => (f ? Math.floor((new Date(f + 'T12:00:00') - new Date()) / 86400000) : null);
export function estadoVto(f, dias = 90) {
  const d = diasHasta(f);
  if (d == null) return { txt: '', cls: '' };
  if (d < 0) return { txt: 'Vencido', cls: 'text-rose-400' };
  if (d <= dias) return { txt: `Vence en ${d} días`, cls: 'text-amber-400' };
  return { txt: '', cls: 'text-muted-foreground' };
}
export const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Datos del depósito (productos, lotes con stock, clientes, alertas)
export function useAgro() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(() => a('agroDatos').then((r) => { setD(r); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { cargar(); }, [cargar]);
  return { d, error, cargar };
}

const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Remito de salida en hoja A4 (original y duplicado)
export function imprimirRemito(r) {
  const e = r.empresa || {};
  const cuit = (c) => (c && c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c || '');
  const filas = r.items.map((i) => `<tr><td><b>${esc(i.producto)}</b><br><small>${esc(i.principio_activo)}</small></td><td>${i.clase_tox ? `<span class="b" style="background:${CLASES[i.clase_tox]?.hex}">${esc(i.clase_tox)}</span>` : ''}</td>
    <td>${esc(i.registro_senasa)}</td><td><b>${esc(i.lote)}</b></td><td>${fecha(i.vencimiento)}</td><td class="d">${i.envases} ${esc(i.envase || '')}${i.contenido ? ` x ${num(i.contenido)} ${i.unidad}` : ''}</td><td class="d"><b>${cant(i.cantidad, i.unidad)}</b></td></tr>`).join('');
  const t = r.transporte || {};
  const copia = (titulo) => `<div class="hoja">
  <table class="cab"><tr><td style="width:55%"><h1>${esc(e.razon_social || 'Empresa')}</h1><p>${esc(e.domicilio)}${e.localidad ? ' · ' + esc(e.localidad) : ''}<br>CUIT ${esc(e.cuit)}${e.registro ? ' · ' + esc(e.registro) : ''}${e.responsable ? `<br>Responsable técnico: ${esc(e.responsable)}${e.matricula ? ' (Mat. ' + esc(e.matricula) + ')' : ''}` : ''}</p></td>
  <td class="d"><h2>REMITO DE SALIDA</h2><p class="n">N.º ${esc(r.numero)}</p><p>Fecha ${fecha(r.fecha)} ${esc(r.hora || '')}<br>Depósito: ${esc(r.deposito)}<br><small>${titulo}</small></p></td></tr></table>
  ${r.estado === 'anulado' ? `<p class="anul">ANULADO — ${esc(r.anulado?.motivo || '')}</p>` : ''}
  <table class="dat"><tr><td><b>Destinatario:</b> ${esc(r.cliente.razon_social)}${r.cliente.cuit ? ' · CUIT ' + cuit(r.cliente.cuit) : ''}<br>${esc(r.cliente.domicilio || '')} ${esc(r.cliente.localidad || '')}</td>
  <td><b>Establecimiento / destino:</b> ${esc(r.establecimiento || '—')}${r.localidad ? ' · ' + esc(r.localidad) : ''}</td></tr>
  <tr><td><b>Receta agronómica:</b> ${r.receta?.numero ? `N.º ${esc(r.receta.numero)} · ${esc(r.receta.profesional)}${r.receta.matricula ? ' (Mat. ' + esc(r.receta.matricula) + ')' : ''}` : '—'}</td>
  <td><b>Transporte:</b> ${t.retira_cliente ? 'Retira el cliente' : `${esc(t.transportista || '')} · Chofer ${esc(t.chofer || '')}${t.dni ? ' DNI ' + esc(t.dni) : ''} · Patente ${esc(t.patente || '')}${t.acoplado ? ' / ' + esc(t.acoplado) : ''}`}${r.cot ? `<br><b>COT:</b> ${esc(r.cot)}` : ''}</td></tr></table>
  <table class="it"><thead><tr><th>Producto</th><th>Clase</th><th>Reg. SENASA</th><th>Lote</th><th>Vence</th><th class="d">Envases</th><th class="d">Cantidad</th></tr></thead><tbody>${filas}</tbody>
  <tfoot><tr><td colspan="5"><b>Total de envases: ${r.envases}</b></td><td colspan="2"></td></tr></tfoot></table>
  ${r.observaciones ? `<p><b>Observaciones:</b> ${esc(r.observaciones)}</p>` : ''}
  <p class="ley">Envases vacíos (Ley 27.279): el usuario debe hacerles triple lavado o lavado a presión, inutilizarlos y entregarlos en un Centro de Almacenamiento Transitorio (CAT). No reutilizar, quemar ni enterrar.</p>
  <table class="fir"><tr><td>Entregó (depósito)<br>${esc(r.por || '')}</td><td>Transportista<br>Firma y DNI</td><td>Recibí conforme<br>Firma, aclaración y DNI</td></tr></table>
  <p class="pie">Documento interno de control de salida de depósito · no válido como factura</p></div>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d = f.contentWindow.document;
  d.open(); d.write(`<html><head><meta charset="utf-8"><title>Remito ${esc(r.numero)}</title><style>
  @page{size:A4;margin:9mm}body{font-family:Arial,sans-serif;font-size:9.5pt;color:#000;margin:0}.hoja{page-break-after:always}.hoja:last-child{page-break-after:auto}
  table{width:100%;border-collapse:collapse}h1{font-size:14pt;margin:0 0 2px}h2{font-size:13pt;margin:0}p{margin:3px 0}.d{text-align:right}.n{font-size:13pt;font-weight:bold}
  .cab td{vertical-align:top;border-bottom:2px solid #000;padding-bottom:5px}.dat td{border:1px solid #999;padding:4px;vertical-align:top;width:50%}
  .it{margin-top:6px}.it th{background:#eee;border:1px solid #999;padding:4px;text-align:left;font-size:8.5pt}.it td{border:1px solid #999;padding:4px;vertical-align:top}
  .b{display:inline-block;padding:1px 6px;border-radius:3px;color:#fff;font-weight:bold;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .ley{font-size:8pt;border:1px solid #000;padding:4px;margin-top:6px}.fir{margin-top:28px}.fir td{border-top:1px solid #000;text-align:center;padding-top:4px;width:33%;font-size:8.5pt}.fir td+td{border-left:12px solid #fff}
  .pie{text-align:center;font-size:7.5pt;color:#444;margin-top:8px}.anul{color:#c00;font-size:14pt;font-weight:bold;text-align:center;border:2px solid #c00;padding:4px}
  </style></head><body>${copia('ORIGINAL')}${copia('DUPLICADO')}</body></html>`); d.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* */ } setTimeout(() => f.remove(), 60000); }, 400);
}
