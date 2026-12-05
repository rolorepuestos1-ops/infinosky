import { useCallback, useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

// Compras y coordinación: llamadas al servidor y estados
export const k = async (nombre, p = {}) => (await base44.functions.invoke(nombre, p)).data;

export function useCoord() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(async () => { try { setD(await k('coordDatos')); setError(''); } catch (e) { setError(e.message); } }, []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 30000); return () => clearInterval(t); }, [cargar]);
  return { d, error, cargar };
}

export const EST_PEDIDO = {
  pendiente: ['Sin comprar', 'bg-amber-500/15 text-amber-300'], en_compra: ['En compra', 'bg-sky-500/15 text-sky-300'], comprado: ['Comprado', 'bg-indigo-500/15 text-indigo-300'],
  entregado: ['Entregado', 'bg-emerald-500/15 text-emerald-300'], rechazado: ['No se compra', 'bg-rose-500/15 text-rose-300'], cancelado: ['Cancelado', 'bg-muted text-muted-foreground'],
};
export const EST_COMPRA = {
  esperando_aprobacion: ['Para aprobar', 'bg-amber-500/15 text-amber-300'], aprobada: ['Para comprar', 'bg-sky-500/15 text-sky-300'], comprada: ['Comprada', 'bg-indigo-500/15 text-indigo-300'],
  en_camino: ['En camino', 'bg-violet-500/15 text-violet-300'], entregada: ['Entregada', 'bg-emerald-500/15 text-emerald-300'], rechazada: ['Rechazada', 'bg-rose-500/15 text-rose-300'], cancelada: ['Cancelada', 'bg-muted text-muted-foreground'],
};
export const fechaC = (f) => (f ? new Date(f.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
export const plataC = (n, m) => (m === 'USD' ? 'US$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 }) : '$ ' + Math.round(Number(n || 0)).toLocaleString('es-AR'));
export const descPedido = (p) => { const n = Number(p.cantidad) > 0; const it = n && /^\p{Lu}\p{Ll}/u.test(p.item || '') ? p.item[0].toLowerCase() + p.item.slice(1) : p.item; return `${n ? `${Number(p.cantidad).toLocaleString('es-AR')} ${p.unidad && p.unidad !== 'unidades' ? p.unidad + ' de ' : ''}` : ''}${it}`; };
export function cuandoPara(f) {
  if (!f) return '';
  const hoy = new Date(); hoy.setHours(12, 0, 0, 0);
  const dd = Math.round((new Date(f + 'T12:00:00') - hoy) / 86400000);
  return dd < 0 ? `atrasado (${fechaC(f)})` : dd === 0 ? 'para hoy' : dd === 1 ? 'para mañana' : `para el ${fechaC(f)}`;
}
export const Chip = ({ e, mapa }) => { const [t, cls] = mapa[e] || [e, 'bg-muted']; return <span className={`text-[11px] rounded-full px-2 py-0.5 whitespace-nowrap ${cls}`}>{t}</span>; };
