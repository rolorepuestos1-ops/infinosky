import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, TrendingUp, Undo2, Printer, CheckCircle2 } from 'lucide-react';
import { categoriasDelRubro, nombreCategoria } from '@/lib/super';
import { formatCurrency } from '@/lib/format';

const vacio = { marca: '', rubro: '', texto: '', proveedor: '', categoria: '', prov_id: '', prov_nombre: '', solo_stock: false, porcentaje: '', redondeo: '100', confirmo_todo: false };

// Aumento (o baja) de precios de venta por marca, rubro, proveedor o descripción — con vista previa y deshacer
export default function AumentoPreciosDialog({ open, onOpenChange, onListo, onEtiquetas }) {
  const [f, setF] = useState(vacio);
  const [provs, setProvs] = useState([]);
  const [prev, setPrev] = useState(null);
  const [trabajando, setTrabajando] = useState('');
  const [error, setError] = useState('');
  const [hist, setHist] = useState([]);
  const [hecho, setHecho] = useState(null); // { cantidad } después de aplicar

  const cargarHist = () => base44.functions.invoke('stockAumentosHistorial', {}).then((r) => setHist(r.data.aumentos || [])).catch(() => {});
  useEffect(() => {
    if (!open) return;
    setPrev(null); setError(''); setHecho(null);
    base44.functions.invoke('compraProveedores', {}).then((r) => setProvs(r.data.proveedores || [])).catch(() => {});
    cargarHist();
  }, [open]);

  const cambiar = (c) => { setF({ ...f, ...c }); setPrev(null); };
  const pct = Number(String(f.porcentaje).replace(',', '.')) || 0;

  const vistaPrevia = async () => {
    setError(''); setTrabajando('Buscando los artículos…');
    try {
      const r = await base44.functions.invoke('stockAumentoPrecios', { ...f, porcentaje: pct, redondeo: Number(f.redondeo) }, { onEstado: (t) => t && setTrabajando(t) });
      setPrev(r.data);
    } catch (e) { setError(e.message); } finally { setTrabajando(''); }
  };
  const aplicar = async () => {
    if (!confirm(`¿${pct > 0 ? 'Subir' : 'Bajar'} ${Math.abs(pct)}% el precio de venta de ${prev.cantidad.toLocaleString('es-AR')} artículos?`)) return;
    setError(''); setTrabajando('Actualizando precios…');
    try {
      const r = await base44.functions.invoke('stockAumentoPrecios', { ...f, porcentaje: pct, redondeo: Number(f.redondeo), aplicar: true }, { onEstado: (t) => t && setTrabajando(t) });
      setHecho({ cantidad: r.data.cantidad });
      setPrev(null); setF(vacio); cargarHist(); onListo?.();
    } catch (e) { setError(e.message); } finally { setTrabajando(''); }
  };
  const deshacer = async (h) => {
    if (!confirm(`¿Deshacer el ${h.porcentaje > 0 ? 'aumento' : 'cambio'} de ${h.porcentaje}% del ${h.fecha}? Vuelven al precio anterior los artículos que no se cambiaron después.`)) return;
    setTrabajando('Volviendo a los precios anteriores…');
    try {
      const r = await base44.functions.invoke('stockAumentoDeshacer', { id: h.id }, { onEstado: (t) => t && setTrabajando(t) });
      alert(`Listo: ${r.data.vueltos.toLocaleString('es-AR')} artículos volvieron al precio anterior.${r.data.cambiados_despues ? ` ${r.data.cambiados_despues} no se tocaron porque su precio cambió después.` : ''}`);
      cargarHist(); onListo?.();
    } catch (e) { alert(e.message); } finally { setTrabajando(''); }
  };

  const sinFiltro = !f.marca && !f.rubro && !f.texto && !f.proveedor && !f.solo_stock && !f.categoria && !f.prov_id;
  const filtroTxt = (x) => [x.categoria && (nombreCategoria(x.categoria) || x.categoria), x.prov_id && `proveedor ${x.prov_nombre || ''}`.trim(), x.marca && `marca ${x.marca}`, x.rubro && `rubro ${x.rubro}`, x.texto && `"${x.texto}"`, x.proveedor && `proveedor ${x.proveedor}`, x.solo_stock && 'solo en stock'].filter(Boolean).join(' · ') || 'todo el catálogo';

  return (
    <Dialog open={open} onOpenChange={(o) => !trabajando && onOpenChange(o)}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><TrendingUp className="h-5 w-5 text-emerald-400" /> Aumento de precios</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-xs font-medium">1. ¿A qué artículos?</p>
            <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
              <select value={f.categoria} onChange={(e) => cambiar({ categoria: e.target.value })} className="col-span-2 h-9 rounded-md border border-input bg-background px-2 text-sm">
                <option value="">Cualquier categoría</option>
                {Object.entries(categoriasDelRubro()).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
              <select value={f.prov_id} onChange={(e) => cambiar({ prov_id: e.target.value, prov_nombre: provs.find((x) => x.id === e.target.value)?.nombre || '' })} className="col-span-2 h-9 rounded-md border border-input bg-background px-2 text-sm">
                <option value="">Cualquier proveedor</option>
                {provs.map((p) => <option key={p.id} value={p.id}>Lo que le compro a {p.nombre}</option>)}
              </select>
              <Input value={f.marca} onChange={(e) => cambiar({ marca: e.target.value })} placeholder="Marca (ej: Arcor)" />
              <Input value={f.texto} onChange={(e) => cambiar({ texto: e.target.value })} placeholder="Nombre contiene… (ej: yerba)" />
            </div>
            <label className="text-xs flex items-center gap-2"><input type="checkbox" checked={f.solo_stock} onChange={(e) => cambiar({ solo_stock: e.target.checked })} /> Solo lo que tengo en stock</label>
            {sinFiltro && (
              <label className="text-xs flex items-center gap-2 text-amber-400"><input type="checkbox" checked={f.confirmo_todo} onChange={(e) => cambiar({ confirmo_todo: e.target.checked })} /> Sí, quiero cambiar TODO el catálogo</label>
            )}
          </div>

          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-xs font-medium">2. ¿Cuánto?</p>
            <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
              <label className="text-[10px] text-muted-foreground">Porcentaje (negativo para bajar)
                <Input value={f.porcentaje} onChange={(e) => cambiar({ porcentaje: e.target.value })} placeholder="Ej: 8" inputMode="decimal" className="mt-0.5" />
              </label>
              <label className="text-[10px] text-muted-foreground">Redondear hacia arriba a
                <select value={f.redondeo} onChange={(e) => cambiar({ redondeo: e.target.value })} className="w-full mt-0.5 h-9 rounded-md border border-input bg-background px-2 text-sm">
                  <option value="0">Sin redondeo</option><option value="10">$ 10</option><option value="100">$ 100</option><option value="1000">$ 1.000</option>
                </select>
              </label>
            </div>
            <p className="text-[10px] text-muted-foreground">Cambia el precio de venta. Si después importás una lista nueva de ese proveedor con "actualizar precios de venta", el precio se vuelve a calcular con el costo y el margen.</p>
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}
          {hecho && !prev && !trabajando && (
            <div className="rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-3 space-y-2">
              <p className="text-sm font-semibold flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Listo: {hecho.cantidad === 1 ? 'se actualizó 1 precio' : `se actualizaron ${hecho.cantidad.toLocaleString('es-AR')} precios`}</p>
              <p className="text-xs text-muted-foreground">La caja y el autocobro ya cobran el precio nuevo. Falta cambiar las etiquetas de la góndola.</p>
              {onEtiquetas && hecho.cantidad > 0 && <Button onClick={() => { onOpenChange(false); onEtiquetas(); }} className="w-full gap-2"><Printer className="h-4 w-4" /> Imprimir las etiquetas nuevas</Button>}
            </div>
          )}
          {trabajando ? (
            <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {trabajando}</p>
          ) : !prev ? (
            <Button onClick={vistaPrevia} disabled={!pct || (sinFiltro && !f.confirmo_todo)} className="w-full">Ver qué artículos cambian</Button>
          ) : (
            <div className="rounded-xl border border-emerald-500/50 bg-emerald-500/5 p-3 space-y-2">
              <p className="text-sm font-semibold">{prev.cantidad.toLocaleString('es-AR')} artículos · {pct > 0 ? '+' : ''}{pct}%</p>
              {prev.cantidad > 0 && <p className="text-[11px] text-muted-foreground">Precio promedio: {formatCurrency(prev.promedio_antes)} → <b className="text-foreground">{formatCurrency(prev.promedio_despues)}</b></p>}
              {prev.ejemplos.map((e, i) => (
                <div key={i} className="flex justify-between gap-2 text-[11px] border-b border-border/40 py-1 min-w-0">
                  <span className="break-words min-w-0">{e.codigo} · {e.marca} · {e.nombre}</span>
                  <span className="shrink-0">{formatCurrency(e.antes)} → <b>{formatCurrency(e.despues)}</b></span>
                </div>
              ))}
              {prev.cantidad > 0
                ? <Button onClick={aplicar} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white">Aplicar a {prev.cantidad.toLocaleString('es-AR')} artículos</Button>
                : <p className="text-xs text-muted-foreground">No hay artículos con ese filtro.</p>}
            </div>
          )}

          {hist.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium">Últimos cambios de precios</p>
              {hist.slice(0, 10).map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-2 text-[11px] border-b border-border/40 py-1.5 min-w-0">
                  <span className={`break-words min-w-0 ${h.deshecho ? 'line-through text-muted-foreground' : ''}`}>{h.fecha} · <b>{h.porcentaje > 0 ? '+' : ''}{h.porcentaje}%</b> · {h.cantidad.toLocaleString('es-AR')} art. · {filtroTxt(h.filtro || {})} · {h.por}</span>
                  {!h.deshecho && <Button size="sm" variant="ghost" className="h-7 gap-1 shrink-0" disabled={!!trabajando} onClick={() => deshacer(h)}><Undo2 className="h-3.5 w-3.5" /> Deshacer</Button>}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
