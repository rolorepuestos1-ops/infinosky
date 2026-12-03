// Promociones del súper: el mismo cálculo que servidor/api/promos.php (el servidor es el que manda al cobrar).
// lineas: [{ repuesto_id, cantidad, precio_unitario }] → { descuento, detalle: [{ promo_id, nombre, monto, veces }], por_linea: { indice: monto } }
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

const r2 = (n) => Math.round(n * 100) / 100;

export function aplicarPromos(lineas, promosIn) {
  const promos = [...(promosIn || [])].sort((a, b) => ((a.tipo === 'combo' ? 0 : 1) - (b.tipo === 'combo' ? 0 : 1)) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  const u = [];
  lineas.forEach((l, i) => {
    const c = Number(l.cantidad) || 0; const p = r2(Number(l.precio_unitario) || 0);
    if (c < 1 || Math.abs(c - Math.round(c)) > 1e-6 || p <= 0) return;
    for (let k = 0; k < Math.min(Math.round(c), 500); k++) u.push({ i, id: String(l.repuesto_id), p, usada: false, d: 0 });
  });
  const ordenar = (idx) => idx.sort((a, b) => (u[b].p - u[a].p) || (u[a].i - u[b].i) || (a - b));
  const detalle = [];
  for (const pm of promos) {
    let monto = 0; let veces = 0;
    if (pm.tipo === 'combo') {
      const comp = pm.componentes || [];
      if (!comp.length || !(pm.precio > 0)) continue;
      const libres = {};
      comp.forEach((c) => { libres[c.repuesto_id] = []; });
      u.forEach((x, k) => { if (!x.usada && libres[x.id]) libres[x.id].push(k); });
      Object.values(libres).forEach(ordenar);
      let max = Infinity;
      comp.forEach((c) => { max = Math.min(max, Math.floor(libres[c.repuesto_id].length / c.cantidad)); });
      for (let v = 0; v < max; v++) {
        const tom = [];
        comp.forEach((c) => { for (let q = 0; q < c.cantidad; q++) tom.push(libres[c.repuesto_id].shift()); });
        const suma = tom.reduce((a, k) => a + u[k].p, 0);
        const desc = r2(suma - pm.precio);
        if (desc <= 0) break;
        tom.forEach((k) => { u[k].usada = true; u[k].d += desc * u[k].p / suma; });
        monto += desc; veces++;
      }
    } else {
      const n = pm.tipo === 'segunda' ? 2 : Number(pm.n) || 0;
      if (n < 2) continue;
      const prods = new Set((pm.productos || []).map(String));
      const eleg = [];
      u.forEach((x, k) => { if (!x.usada && prods.has(x.id)) eleg.push(k); });
      ordenar(eleg);
      const grupos = Math.floor(eleg.length / n);
      for (let g = 0; g < grupos; g++) {
        const grupo = eleg.slice(g * n, g * n + n);
        grupo.forEach((k) => { u[k].usada = true; });
        if (pm.tipo === 'segunda') {
          const k = grupo[grupo.length - 1]; const d = r2(u[k].p * Math.min(100, Math.max(0, pm.pct)) / 100);
          u[k].d += d; monto += d;
        } else {
          const gratis = Math.max(0, Math.min(n - 1, n - (Number(pm.m) || 0)));
          grupo.slice(n - gratis).forEach((k) => { u[k].d += u[k].p; monto += u[k].p; });
        }
        veces++;
      }
    }
    if (veces > 0 && monto > 0) detalle.push({ promo_id: pm.id, nombre: pm.nombre, monto: r2(monto), veces });
  }
  const por_linea = {};
  u.forEach((x) => { if (x.d > 0) por_linea[x.i] = (por_linea[x.i] || 0) + x.d; });
  Object.keys(por_linea).forEach((k) => { por_linea[k] = r2(por_linea[k]); });
  return { descuento: r2(Object.values(por_linea).reduce((a, b) => a + b, 0)), detalle, por_linea };
}

// Promos de hoy (se actualizan cada 5 minutos). Devuelve la lista y un Set de productos con promo.
export function usePromos() {
  const [promos, setPromos] = useState([]);
  useEffect(() => {
    let vivo = true;
    const cargar = () => base44.functions.invoke('promoVigentes', {}).then((r) => { if (vivo) setPromos(r.data?.promos || []); }).catch(() => {});
    cargar();
    const t = setInterval(cargar, 5 * 60 * 1000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return promos;
}

// Texto corto de la promo de un producto (para mostrar "2x1" al escanearlo)
export function promoDeProducto(promos, id) {
  const s = String(id);
  return (promos || []).find((p) => (p.productos || []).map(String).includes(s) || (p.componentes || []).some((c) => String(c.repuesto_id) === s)) || null;
}
