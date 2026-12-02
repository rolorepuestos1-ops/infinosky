import { useEffect, useState } from 'react';
import AuditoriaListaDialog from '@/components/repuestos/AuditoriaListaDialog';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Pencil, Trash2, Truck } from 'lucide-react';
import { formatDate } from '@/lib/format';
import SearchBar from '@/components/SearchBar';

// Proveedores cuyas listas están cargadas: renombrar, elegir si su lista viene con o sin IVA, o quitar la lista
export default function ProveedoresLista({ onCambio }) {
  const [lista, setLista] = useState(null);
  const [general, setGeneral] = useState(40);
  const [editando, setEditando] = useState(null); // {clave, nombre, sinIva, iva}
  const [trabajando, setTrabajando] = useState('');
  const [error, setError] = useState('');
  const [auditar, setAuditar] = useState(null);
  const [bq, setBq] = useState('');

  const cargar = () => base44.functions.invoke('stockProveedores', {}).then((r) => { setLista(r.data.proveedores || []); if (r.data.margen_general != null) setGeneral(r.data.margen_general); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);

  const guardar = async () => {
    setError(''); setTrabajando('Actualizando los precios de ese proveedor… (puede tardar un minuto)');
    try {
      const m = String(editando.margen ?? '').replace(',', '.').trim();
      if (m !== '' && (!(Number(m) >= 0) || Number(m) > 1000)) { setError('El % de ganancia tiene que ser un número (ej: 40)'); setTrabajando(''); return; }
      await base44.functions.invoke('stockProveedorEditar', { clave: editando.clave, nombre: editando.nombre, iva: editando.sinIva ? (Number(editando.iva) || 0) : 0, margen: m === '' ? '' : Number(m) }, { onEstado: (t) => t && setTrabajando(t) });
      setEditando(null); await cargar(); onCambio?.();
    } catch (e) { setError(e.message); } finally { setTrabajando(''); }
  };

  const quitar = async (p) => {
    if (!window.confirm(`¿Quitar la lista de "${p.nombre}"?\n\nSe borran sus precios de ${p.articulos.toLocaleString('es-AR')} artículos. Los artículos que solo tenía ese proveedor y nunca tuvieron stock también se borran del catálogo. El stock no se toca.`)) return;
    setError(''); setTrabajando('Quitando la lista… (puede tardar un minuto)');
    try {
      const r = await base44.functions.invoke('stockProveedorQuitar', { clave: p.clave, borrar_articulos: true });
      await cargar(); onCambio?.();
      window.alert(`Listo: se quitaron los precios de ${r.data.articulos.toLocaleString('es-AR')} artículos${r.data.borrados ? ` y se borraron ${r.data.borrados.toLocaleString('es-AR')} artículos que solo tenía ese proveedor` : ''}.`);
    } catch (e) { setError(e.message); } finally { setTrabajando(''); }
  };

  if (lista === null) return error ? <p className="text-xs text-destructive">{error}</p>
    : <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Cargando proveedores… (la primera vez tarda unos segundos)</p>;
  if (!lista.length) return <p className="text-xs text-muted-foreground">Todavía no cargaste listas de proveedores.</p>;

  return (
    <div className="rounded-xl border border-border p-3 space-y-2">
      <p className="text-sm font-medium flex items-center gap-2"><Truck className="h-4 w-4" /> Tus proveedores</p>
      {lista.length > 4 && <SearchBar value={bq} onChange={setBq} placeholder="Buscar proveedor" />}
      {lista.filter((p) => !bq.trim() || `${p.nombre || ''} ${p.clave || ''}`.toLowerCase().includes(bq.trim().toLowerCase())).map((p) => (
        <div key={p.clave} className="rounded-lg bg-muted/40 p-2">
          {editando?.clave === p.clave ? (
            <div className="space-y-2">
              <div><Label className="text-xs">Nombre del proveedor</Label><Input value={editando.nombre} onChange={(e) => setEditando({ ...editando, nombre: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEditando({ ...editando, sinIva: true })}
                  className={`rounded-lg border p-2 text-xs text-left ${editando.sinIva === true ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'}`}><b className="block">Sin IVA</b>Le sumo el IVA</button>
                <button type="button" onClick={() => setEditando({ ...editando, sinIva: false })}
                  className={`rounded-lg border p-2 text-xs text-left ${editando.sinIva === false ? 'border-primary bg-primary/10' : 'border-border text-muted-foreground'}`}><b className="block">Ya incluye IVA</b>Se toma tal cual</button>
              </div>
              <div>
                <Label className="text-xs">% de ganancia de este proveedor</Label>
                <div className="flex items-center gap-2">
                  <Input value={editando.margen ?? ''} onChange={(e) => setEditando({ ...editando, margen: e.target.value })} inputMode="decimal" placeholder={`${general} (el general)`} className="w-32" />
                  <div className="flex gap-1">
                    {[30, 40, 50].map((v) => (
                      <button key={v} type="button" onClick={() => setEditando({ ...editando, margen: String(v) })}
                        className={`px-2.5 py-1 rounded-full border text-xs ${String(editando.margen) === String(v) ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>{v}%</button>
                    ))}
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Se recalcula el precio de venta de los artículos donde este proveedor es el más barato. Vacío = usa el general ({general}%).</p>
              </div>
              {editando.sinIva && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground">IVA:</span>
                  {[21, 10.5].map((v) => (
                    <button key={v} type="button" onClick={() => setEditando({ ...editando, iva: v })}
                      className={`px-3 py-1 rounded-full border ${Number(editando.iva) === v ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>{String(v).replace('.', ',')}%</button>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setEditando(null)} disabled={!!trabajando}>Cancelar</Button>
                <Button size="sm" className="flex-1" onClick={guardar} disabled={!!trabajando || !editando.nombre.trim() || editando.sinIva == null}>Guardar</Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{p.nombre}</p>
                <p className="text-[11px] text-muted-foreground">
                  {Number(p.articulos || 0).toLocaleString('es-AR')} artículos{p.fecha ? ` · lista del ${formatDate(p.fecha)}` : ''}
                </p>
                <p className="text-[11px] font-medium text-sky-400">Ganancia: {p.margen != null ? `${String(p.margen).replace('.', ',')}%` : `${String(general).replace('.', ',')}% (el general)`}</p>
                <p className={`text-[11px] font-medium ${p.iva_ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {!p.iva_ok ? 'IVA sin definir: tocá el lápiz y elegí si su lista viene con o sin IVA' : Number(p.iva) > 0 ? `Lista sin IVA: se le suma ${String(p.iva).replace('.', ',')}%` : 'Lista con IVA incluido'}
                </p>
                {(p.compara || []).map((c) => (
                  <p key={c.nombre} className={`text-[11px] ${c.compartidos && c.mismo_precio / c.compartidos > 0.9 ? 'text-amber-400' : 'text-muted-foreground'}`}>
                    Comparte {Number(c.compartidos).toLocaleString('es-AR')} artículos con {c.nombre}
                    {c.compartidos && c.mismo_precio / c.compartidos > 0.9
                      ? ` y casi todos tienen el mismo precio: puede ser la misma lista cargada dos veces,, o revisá que cada uno tenga bien elegido si su lista viene con o sin IVA.`
                      : ` · ${Number(c.mismo_precio).toLocaleString('es-AR')} con el mismo precio`}
                  </p>
                ))}
              </div>
              <button className="p-2 text-muted-foreground hover:text-foreground text-xs font-medium" title="Revisar los precios contra el Excel del proveedor" disabled={!!trabajando} onClick={() => setAuditar(p)}>🔎 Revisar</button>
              <button className="p-2 text-muted-foreground hover:text-foreground" title="Cambiar nombre, IVA o % de ganancia" disabled={!!trabajando}
                onClick={() => setEditando({ clave: p.clave, nombre: p.nombre, sinIva: p.iva_ok ? Number(p.iva) > 0 : null, iva: Number(p.iva) > 0 ? Number(p.iva) : 21, margen: p.margen != null ? String(p.margen) : '' })}><Pencil className="h-4 w-4" /></button>
              <button className="p-2 text-muted-foreground hover:text-destructive" title="Quitar esta lista" disabled={!!trabajando} onClick={() => quitar(p)}><Trash2 className="h-4 w-4" /></button>
            </div>
          )}
        </div>
      ))}
      {trabajando && <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> {trabajando}</p>}
      <AuditoriaListaDialog proveedor={auditar} onClose={() => setAuditar(null)} onCorregido={() => { cargar(); onCambio?.(); }} />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
