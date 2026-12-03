import { useEffect, useState } from 'react';
import { base44, sucursalElegida } from '@/api/base44Client';
import { Store } from 'lucide-react';

// Varias sucursales: el dueño elige cuál ver (o todas juntas); el empleado ve el nombre de la suya.
// Con una sola sucursal no se muestra nada.
let memo = null; let pedido = null;
export function useSucursales() {
  const [d, setD] = useState(memo);
  useEffect(() => {
    if (memo) return undefined;
    let vivo = true;
    pedido = pedido || base44.functions.invoke('sucLista', {}).then((r) => { memo = r.data; return memo; }).catch(() => { pedido = null; return null; });
    pedido.then((x) => { if (vivo && x) setD(x); });
    return () => { vivo = false; };
  }, []);
  return d;
}

export default function SelectorSucursal({ esAdmin, compacto }) {
  const d = useSucursales();
  if (!d?.activo) return null;
  const nombre = (id) => d.sucursales.find((s) => s.id === id)?.nombre || '';
  if (!esAdmin) {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Store className="h-4 w-4" /> {nombre(d.ver) || nombre(d.mia)}</span>;
  }
  const elegir = (v) => { try { localStorage.setItem('nf_sucursal', v); } catch { /* */ } window.location.reload(); };
  return (
    <label className={`inline-flex items-center gap-1.5 ${compacto ? '' : 'w-full'}`}>
      <Store className="h-4 w-4 text-muted-foreground shrink-0" />
      <select value={sucursalElegida() || d.ver} onChange={(e) => elegir(e.target.value)}
        className={`h-9 rounded-lg border border-border bg-background px-2 text-sm font-medium ${compacto ? 'max-w-[9.5rem]' : 'flex-1'}`}>
        <option value="todas">{compacto ? "Todas" : "Todas las sucursales"}</option>
        {d.sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
      </select>
    </label>
  );
}
