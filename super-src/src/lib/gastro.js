import { base44 } from '@/api/base44Client';
import { imprimirHTML } from '@/lib/ticket';

// Modo bar / restaurante: ayudas compartidas por Mesas, Cocina y Carta
export const g = async (nombre, p = {}) => (await base44.functions.invoke(nombre, p)).data;

export const ESTADO_ITEM = {
  por_confirmar: { txt: 'Por confirmar', cls: 'bg-violet-500/15 text-violet-300' },
  enviado: { txt: 'En espera', cls: 'bg-sky-500/15 text-sky-300' },
  preparando: { txt: 'Preparando', cls: 'bg-amber-500/15 text-amber-300' },
  listo: { txt: 'Listo para llevar', cls: 'bg-emerald-500/20 text-emerald-300' },
  entregado: { txt: 'Entregado', cls: 'bg-muted text-muted-foreground' },
  anulado: { txt: 'Anulado', cls: 'bg-rose-500/15 text-rose-300 line-through' },
};
export const SECTORES = [['cocina', 'Cocina'], ['barra', 'Barra'], ['', 'Se entrega directo (no se prepara)']];

export const minutosDesde = (iso, ahora = Date.now()) => (iso ? Math.max(0, Math.floor((ahora - new Date(iso).getTime()) / 60000)) : 0);
export const textoMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
export const variantesTxt = (it) => (it.variantes || []).map((v) => v.opcion).join(', ');

const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const filas = (items) => items.map((i) => `<tr><td>${i.cantidad} ${esc(i.nombre)}${i.variantes?.length ? `<br><small>${esc(variantesTxt(i))}</small>` : ''}</td><td class="d">${pesos(i.precio * i.cantidad)}</td></tr>`).join('');
const cabecera = (comercio, mesa, mozo) => `<h2>${esc(comercio?.empresa_nombre || 'Cuenta')}</h2>${comercio?.direccion ? `<p class="c">${esc(comercio.direccion)}</p>` : ''}
<p>Mesa ${esc(mesa)}${mozo ? ` · Atendió ${esc(mozo)}` : ''}<br>${new Date().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p><hr>`;

// Cuenta para llevar a la mesa antes de cobrar
export function imprimirPrecuenta({ comercio, mesa, mozo, items, total, propinas = [] }) {
  const sug = propinas.filter((p) => p > 0).map((p) => `<tr><td>Propina sugerida ${p}%</td><td class="d">${pesos(Math.round(total * p / 100))}</td></tr>`).join('');
  imprimirHTML(`${cabecera(comercio, mesa, mozo)}<table>${filas(items)}</table><hr><p class="t">TOTAL ${pesos(total)}</p>${sug ? `<table>${sug}</table>` : ''}<hr><p class="c">Cuenta de la mesa<br>No válido como factura</p>`);
}
// Ticket del cobro
export function imprimirCobro({ comercio, mesa, mozo, items, bruto, promos = [], total, pago, propina, factura = '' }) {
  const pr = promos.length ? `<tr><td>Subtotal</td><td class="d">${pesos(bruto)}</td></tr>` + promos.map((x) => `<tr><td>Promo ${esc(x.nombre)}</td><td class="d">−${pesos(x.monto)}</td></tr>`).join('') : '';
  imprimirHTML(`${cabecera(comercio, mesa, mozo)}<table>${filas(items)}${pr}</table><hr><p class="t">TOTAL ${pesos(total)}</p>${propina > 0 ? `<p>Propina: ${pesos(propina)}</p>` : ''}<p>Pago: ${esc(pago)}</p>${factura}<hr><p class="c">¡Gracias por venir!${factura ? '' : '<br>Comprobante no válido como factura'}</p>`);
}

// Pitido corto para avisar (cocina: comanda nueva; mesas: llamado o plato listo)
let ctx = null;
export function pitido(veces = 1) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < veces; i++) {
      const o = ctx.createOscillator(); const v = ctx.createGain();
      o.frequency.value = 880; o.connect(v); v.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(0.3, t + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t); o.stop(t + 0.3);
    }
  } catch { /* sin sonido */ }
}
