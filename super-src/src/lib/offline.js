// Caja sin internet: copia de productos y promociones en el equipo (IndexedDB) y cola de ventas para subir.
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

const DB = 'infinosky-caja'; const VER = 1;
function abrir() {
  return new Promise((ok, mal) => {
    const r = window.indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('datos')) d.createObjectStore('datos');
      if (!d.objectStoreNames.contains('cola')) d.createObjectStore('cola', { keyPath: 'offline_id' });
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
async function tx(store, modo, fn) {
  const d = await abrir();
  return new Promise((ok, mal) => {
    const t = d.transaction(store, modo); const s = t.objectStore(store);
    let res; const req = fn(s); if (req) req.onsuccess = () => { res = req.result; };
    t.oncomplete = () => ok(res); t.onerror = () => mal(t.error);
  });
}
const leer = (k) => tx('datos', 'readonly', (s) => s.get(k)).catch(() => null);
const guardar = (k, v) => tx('datos', 'readwrite', (s) => s.put(v, k)).catch(() => null);

// ---------- Copia de productos y promociones ----------
let memo = null; // { productos, porEAN, porCodigo, promos, fecha }
function indexar(c) {
  const porEAN = new Map(); const porCodigo = new Map();
  for (const x of c.productos || []) {
    if (x.b) porEAN.set(String(x.b).replace(/\D/g, '').padStart(13, '0'), x);
    if (x.c) porCodigo.set(String(x.c).replace(/^0+/, ''), x);
  }
  return { ...c, porEAN, porCodigo };
}
export async function actualizarCopia() {
  try {
    const r = (await base44.functions.invoke('offlineCatalogo', {})).data;
    await guardar('catalogo', r); memo = indexar(r); return true;
  } catch { return false; }
}
async function copia() {
  if (memo) return memo;
  const c = await leer('catalogo'); if (c) memo = indexar(c);
  return memo;
}
// Producto en el formato que usa la caja
const aRep = (x) => ({ id: x.id, nombre: x.n, marca: x.m, codigo_barras: x.b, codigo: x.c, precio_venta: x.p, cantidad: x.q, categoria: x.k, sin_conexion: true });
const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Misma forma de respuesta que stockBuscar: { exacto, resultados }
export async function buscarSinConexion(q) {
  const c = await copia(); if (!c) return null;
  const d = String(q || '').replace(/\D/g, '');
  if (d && d === String(q).trim()) {
    const e = c.porEAN.get(d.padStart(13, '0')) || c.porCodigo.get(d.replace(/^0+/, ''));
    return { exacto: e ? aRep(e) : null, resultados: [] };
  }
  const pal = sinTildes(q).split(/\s+/).filter((p) => p.length >= 2);
  if (!pal.length) return { exacto: null, resultados: [] };
  const res = c.productos.filter((x) => { const t = sinTildes(`${x.n} ${x.m}`); return pal.every((p) => t.includes(p)); }).slice(0, 12).map(aRep);
  return { exacto: null, resultados: res };
}
// Promos que rigen en una fecha (YYYY-MM-DD), de la copia guardada
export async function promosSinConexion(fecha) {
  const c = await copia(); if (!c) return [];
  const dia = new Date(`${fecha}T12:00:00`).getDay();
  return (c.promos || []).filter((p) => (!p.desde || fecha >= p.desde) && (!p.hasta || fecha <= p.hasta) && (!p.dias?.length || p.dias.includes(dia)));
}
export async function fechaCopia() { const c = await copia(); return c?.fecha || null; }

// ---------- Cola de ventas hechas sin internet ----------
export const nuevoIdOffline = () => `OFF${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
export const encolarVenta = (v) => tx('cola', 'readwrite', (s) => s.put(v));
export const ventasPendientes = () => tx('cola', 'readonly', (s) => s.getAll()).then((x) => x || []).catch(() => []);
const sacarDeCola = (id) => tx('cola', 'readwrite', (s) => s.delete(id));

let subiendo = false;
const avisos = new Set();
const avisar = () => avisos.forEach((f) => f());
// Sube las ventas pendientes de a una. Si alguna da error del servidor (no de conexión), queda marcada para revisar.
export async function subirPendientes() {
  if (subiendo) return; subiendo = true;
  try {
    for (const v of await ventasPendientes()) {
      if ((v.intentos || 0) >= 5) continue; // ya falló varias veces por un problema del servidor: la revisa el dueño
      try {
        await base44.functions.invoke('stockSalida', v.payload);
        await sacarDeCola(v.offline_id);
      } catch (e) {
        if (!e.status) break; // sigue sin conexión
        await tx('cola', 'readwrite', (s) => s.put({ ...v, error: e.message, intentos: (v.intentos || 0) + 1 }));
      }
    }
  } finally { subiendo = false; avisar(); }
}

// Estado para la pantalla: conectado o no, ventas por subir, y si alguna tuvo problema
export function useCajaOffline() {
  const [enLinea, setEnLinea] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [pend, setPend] = useState([]);
  useEffect(() => {
    let vivo = true;
    const ref = () => ventasPendientes().then((l) => { if (vivo) setPend(l); });
    const on = () => { setEnLinea(true); subirPendientes(); };
    const off = () => setEnLinea(false);
    avisos.add(ref); ref();
    window.addEventListener('online', on); window.addEventListener('offline', off);
    actualizarCopia(); subirPendientes();
    const t1 = setInterval(() => { if (navigator.onLine) subirPendientes(); }, 30000);
    const t2 = setInterval(() => { if (navigator.onLine) actualizarCopia(); }, 10 * 60 * 1000);
    return () => { vivo = false; avisos.delete(ref); window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(t1); clearInterval(t2); };
  }, []);
  return { enLinea, pendientes: pend, refrescar: () => ventasPendientes().then(setPend), marcarSinConexion: () => setEnLinea(false), marcarConexion: () => setEnLinea(true) };
}
