import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Store, Plus, Loader2 } from 'lucide-react';

// Varias sucursales: el dueño las crea y dice en cuál trabaja cada empleado (y cada pantalla de autocobro).
export default function SucursalesCard() {
  const [d, setD] = useState(null);
  const [lista, setLista] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [msg, setMsg] = useState('');
  const cargar = () => base44.functions.invoke('sucLista', {}).then((r) => {
    setD(r.data);
    setLista(r.data.sucursales.length ? r.data.sucursales : [{ id: '', nombre: '', direccion: '' }]);
  }).catch(() => {});
  useEffect(() => { cargar(); }, []);

  const cambiar = (i, c) => setLista((l) => l.map((s, j) => (j === i ? { ...s, ...c } : s)));
  const guardar = async () => {
    setGuardando(true); setMsg('');
    try {
      await base44.functions.invoke('sucGuardar', { sucursales: lista });
      setMsg('✅ Guardado. Recargá la página para ver el selector de sucursal arriba.'); await cargar();
    } catch (e) { setMsg('❌ ' + e.message); }
    setGuardando(false);
  };
  const asignar = async (uid, sid) => {
    try { await base44.functions.invoke('sucAsignar', { usuario_id: uid, sucursal_id: sid }); setD((x) => ({ ...x, asignaciones: { ...x.asignaciones, [uid]: sid } })); }
    catch (e) { alert(e.message); }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><Store className="h-4 w-4 text-primary" /> Sucursales</h3>
      <p className="text-sm text-muted-foreground mb-3">Si el negocio tiene más de un local: cada uno lleva su caja, sus ventas y su stock, y vos los ves por separado o todos juntos. Con un solo local no hace falta tocar nada. La primera es la principal: lo que ya estaba cargado queda en ella.</p>
      {!d ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <div className="space-y-3">
          {lista.map((s, i) => (
            <div key={s.id || `n${i}`} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-border p-2">
              <Input value={s.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} placeholder={i === 0 ? 'Nombre del local principal (ej: Central)' : 'Nombre (ej: Sucursal Norte)'} />
              <Input value={s.direccion || ''} onChange={(e) => cambiar(i, { direccion: e.target.value })} placeholder="Dirección (opcional)" />
              <Input value={s.pv_arca || ''} onChange={(e) => cambiar(i, { pv_arca: e.target.value.replace(/\D/g, '') })} placeholder="Punto de venta de ARCA de este local (opcional)" inputMode="numeric" className="sm:col-span-2" />
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setLista((l) => [...l, { id: '', nombre: '', direccion: '' }])} className="gap-1"><Plus className="h-4 w-4" /> Agregar sucursal</Button>
            <Button onClick={guardar} disabled={guardando} className="flex-1">{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          </div>
          {msg && <p className="text-sm">{msg}</p>}
          {d.activo && d.usuarios?.length > 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-sm font-medium">¿Dónde trabaja cada uno?</p>
              {d.usuarios.filter((x) => x.rol !== 'admin').map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0 break-words">{x.nombre}{x.rol === 'kiosco' ? ' (pantalla de autocobro)' : ''}</span>
                  <select value={d.asignaciones?.[x.id] || ''} onChange={(e) => asignar(x.id, e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                    <option value="">Principal</option>
                    {d.sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
