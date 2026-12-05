import { useCallback, useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

// Libreta de campo: llamadas, cola sin señal y textos
export const c = async (nombre, p = {}) => (await base44.functions.invoke(nombre, p)).data;

const COLA = 'campo_cola';
const leerCola = () => { try { return JSON.parse(localStorage.getItem(COLA) || '[]'); } catch { return []; } };
const guardarCola = (q) => { try { localStorage.setItem(COLA, JSON.stringify(q)); } catch { /* */ } };
export const pendientes = () => leerCola();
const sinRed = (e) => !navigator.onLine || /network|failed to fetch|load failed|conexi/i.test(String(e?.message || e));

// Guarda un registro; si no hay señal queda en el celular y se manda solo cuando vuelve
export async function registrar(p) {
  const datos = { ...p, cid: p.cid || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` };
  try { return await c('campoRegistrar', datos); }
  catch (e) {
    if (!sinRed(e)) throw e;
    guardarCola([...leerCola(), { ...datos, guardado: new Date().toISOString() }]);
    return { pendiente: true, ...datos };
  }
}
// Anotar hablando: se guarda directo si se entendió; sin señal queda en el celular
export async function anotar(texto, extra = {}) {
  const datos = { texto, cid: extra.cid || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, ...extra };
  try { return { ...(await c('campoAnotar', datos)), cid: datos.cid }; }
  catch (e) {
    if (!sinRed(e)) throw e;
    guardarCola([...leerCola(), { anotar: true, texto, cid: datos.cid, tipo: 'nota', nota: texto, fecha: hoy(), guardado: new Date().toISOString() }]);
    return { pendiente: true, cid: datos.cid };
  }
}
let mandando = false;
export async function mandarPendientes() {
  if (mandando || !navigator.onLine) return 0;
  mandando = true; let n = 0;
  try {
    for (const r of leerCola()) {
      try {
        if (r.anotar) {
          // anotación hablada sin señal: si al volver no se entiende completa, queda como nota (no se pierde)
          const x = await c('campoAnotar', { texto: r.texto, cid: r.cid });
          if (!x.guardado) await c('campoRegistrar', { tipo: 'nota', nota: r.texto, cid: r.cid, fecha: r.fecha, origen: 'voz' });
        } else await c('campoRegistrar', r);
        n++; guardarCola(leerCola().filter((x) => x.cid !== r.cid));
      }
      catch (e) { if (sinRed(e)) break; guardarCola(leerCola().filter((x) => x.cid !== r.cid)); /* dato inválido: se descarta */ }
    }
  } finally { mandando = false; }
  return n;
}
if (typeof window !== 'undefined') window.addEventListener('online', () => { mandarPendientes(); });

export function useCampo(campana) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const cargar = useCallback(async () => {
    await mandarPendientes();
    const clave = 'campo_cache_' + (campana || 'actual');
    try {
      const r = await c('campoDatos', campana ? { campana } : {});
      setD(r); setError('');
      try { localStorage.setItem(clave, JSON.stringify(r)); } catch { /* lleno */ }
    } catch (e) {
      // sin señal: se muestra lo último que se vio (y se sigue pudiendo anotar)
      let guardado = null; try { guardado = JSON.parse(localStorage.getItem(clave) || 'null'); } catch { /* */ }
      if (guardado && sinRed(e)) { setD({ ...guardado, sinSenal: true }); setError(''); } else setError(e.message);
    }
  }, [campana]);
  useEffect(() => { cargar(); }, [cargar]);
  return { d, error, cargar };
}

export const num = (n, dec = 1) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: dec });
export const plata = (n) => '$ ' + Math.round(Number(n || 0)).toLocaleString('es-AR');
export const plataM = (n, moneda) => (moneda === 'USD' ? 'US$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 }) : plata(n));
export const fecha = (f) => (f ? new Date(f + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
export const fechaLarga = (f) => (f ? new Date(f + 'T12:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
export const hoy = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const diasHasta = (f) => Math.round((new Date(f + 'T12:00:00') - new Date(hoy() + 'T12:00:00')) / 86400000);

export const TIPOS = {
  lluvia: 'Lluvia', siembra: 'Siembra', aplicacion: 'Aplicación', fertilizacion: 'Fertilización', cosecha: 'Cosecha', labor: 'Labor',
  hacienda: 'Hacienda', sanidad: 'Sanidad', caravanas: 'Caravanas', compra_insumo: 'Compra de insumo', gasto: 'Gasto', ingreso: 'Ingreso', nota: 'Nota', pastoreo: 'Pastoreo',
  servicio: 'Trabajo para un cliente', cobro: 'Cobro de un cliente',
};
export const MOVS = { nacimiento: 'Nacimiento', destete: 'Destete', compra: 'Compra', venta: 'Venta', muerte: 'Muerte', cambio: 'Cambio de categoría', recuento: 'Recuento (cuántos hay)' };

// Una línea que cuenta qué se registró
const SINGULAR = { vacas: 'vaca', vaquillonas: 'vaquillona', terneros: 'ternero', terneras: 'ternera', novillos: 'novillo', novillitos: 'novillito', toros: 'toro' };
export function describir(r, cats = {}) {
  const n1 = Number(r.cantidad ?? r.cabezas) === 1;
  const cat = (k) => (n1 && SINGULAR[k] ? SINGULAR[k] : (cats[k] || k || '').toLowerCase());
  switch (r.tipo) {
    case 'lluvia': return `Llovieron ${num(r.mm)} mm`;
    case 'siembra': return `Siembra de ${r.cultivo}${r.variedad ? ' ' + r.variedad : ''} · ${r.lote} (${num(r.ha)} ha)${(r.productos || []).filter((p) => p.rol === 'semilla').map((p) => ` · semilla ${num(p.dosis)} ${p.unidad}/ha`).join('')}${(r.productos || []).filter((p) => p.rol === 'curasemilla').length ? ' · curada con ' + r.productos.filter((p) => p.rol === 'curasemilla').map((p) => `${p.nombre} ${num(p.dosis, 3)} ${p.unidad}/100 kg`).join(' + ') : ''}`;
    case 'servicio': return `${r.trabajo}${r.cultivo ? ' de ' + r.cultivo.toLowerCase() : ''} para ${r.cliente}${r.ha ? ` · ${num(r.ha)} ha` : ''}${r.monto ? ' · ' + plataM(r.monto, r.moneda) : ''}${r.monto_productos ? ' + producto ' + plata(r.monto_productos) : ''}${(r.productos || []).length ? ' · ' + r.productos.map((p) => `${p.nombre} ${num(p.dosis, 2)} ${p.unidad}/ha`).join(' + ') : ''}`;
    case 'cobro': return `Cobro de ${r.cliente}: ${plataM(r.monto, r.moneda)}`;
    case 'aplicacion': case 'fertilizacion': return `${TIPOS[r.tipo]} en ${r.lote}: ${(r.productos || []).map((p) => `${p.nombre} ${num(p.dosis, 2)} ${p.unidad}/ha`).join(' + ')}`;
    case 'cosecha': return `Cosecha ${r.cultivo || ''} · ${r.lote}: ${num(r.kg / 1000)} tn (${num(r.rinde, 0)} kg/ha)`;
    case 'labor': return `${r.labor} · ${r.lote}`;
    case 'pastoreo': return `Pastoreo en ${r.lote}: ${r.cabezas} animales ${r.dias} días`;
    case 'hacienda': return r.mov === 'cambio' ? `${r.cantidad} ${cat(r.categoria)} pasan a ${cat(r.a_categoria)}` : r.mov === 'recuento' ? `Recuento: ${r.cantidad} ${cat(r.categoria)}` : `${MOVS[r.mov]}: ${r.cantidad} ${cat(r.categoria)}${r.precio ? ' · ' + plata(r.precio) : ''}`;
    case 'sanidad': return `${r.tratamiento}: ${r.cabezas} ${r.categoria ? cat(r.categoria) : 'animales'}`;
    case 'caravanas': return `${r.cantidad} caravanas electrónicas colocadas${r.declarado ? ' · declaradas' : ''}`;
    case 'compra_insumo': return `Compra: ${num(r.cantidad)} ${r.unidad} de ${r.insumo}${r.costo ? ' · ' + plata(r.costo) : ''}`;
    case 'gasto': return `Gasto: ${r.concepto} · ${plata(r.monto)}`;
    case 'ingreso': return `Ingreso: ${r.concepto} · ${plata(r.monto)}`;
    default: return r.nota || 'Nota';
  }
}
