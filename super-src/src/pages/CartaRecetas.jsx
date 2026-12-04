import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { g, SECTORES } from '@/lib/gastro';
import { Loader2, Plus, Search, Trash2, ChefHat, Wine, ExternalLink, Package } from 'lucide-react';

const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0; // cantidades (0,18 kg)
const plata = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0; // precios ($ 9.500)

// La carta del bar: platos y tragos, a qué sector van, sus opciones y su receta
export default function CartaRecetas() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [prods, setProds] = useState(null);
  const [tab, setTab] = useState('carta');
  const [q, setQ] = useState('');
  const [editar, setEditar] = useState(null);
  const [nuevo, setNuevo] = useState(null);
  const [msg, setMsg] = useState('');

  const cargar = () => base44.entities.Repuesto.list('-created_date', 5000).then(setProds).catch((e) => setMsg(e.message));
  useEffect(() => { cargar(); }, []);
  const porId = useMemo(() => Object.fromEntries((prods || []).map((p) => [p.id, p])), [prods]);
  const costoReceta = (p) => (p.receta || []).reduce((a, r) => a + num(porId[r.repuesto_id]?.precio_costo) * num(r.cantidad), 0);
  const sinT = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lista = (prods || []).filter((p) => (tab === 'carta' ? p.en_carta : !p.en_carta) && (!q || sinT(p.nombre).includes(sinT(q))))
    .sort((a, b) => String(a.carta_categoria || a.categoria || '').localeCompare(String(b.carta_categoria || b.categoria || '')) || a.nombre.localeCompare(b.nombre));

  const agotado = async (p) => {
    try { await g('gastroProducto', { id: p.id, agotado: !p.agotado }); setProds((ps) => ps.map((x) => (x.id === p.id ? { ...x, agotado: !p.agotado } : x))); } catch (e) { setMsg('❌ ' + e.message); }
  };
  const crear = async () => {
    const n = nuevo;
    if (n.nombre.trim().length < 2) { setMsg('❌ Poné el nombre'); return; }
    try {
      const datos = n.tipo === 'plato'
        ? { nombre: n.nombre.trim(), categoria: n.categoria || 'Carta', precio_venta: plata(n.precio), precio_costo: 0, cantidad: 0 }
        : { nombre: n.nombre.trim(), categoria: 'Insumos', unidad: n.unidad === 'kg' ? 'kg' : '', precio_costo: plata(n.costo), precio_venta: 0, cantidad: num(n.stock), stock_minimo: Math.max(1, num(n.minimo)) };
      const r = await base44.entities.Repuesto.create(datos);
      if (n.tipo === 'plato') { await g('gastroProducto', { id: r.id, en_carta: true, sector: n.sector, carta_categoria: n.categoria || 'Carta' }); }
      setNuevo(null); await cargar();
      if (n.tipo === 'plato') setEditar({ ...r, en_carta: true, sector: n.sector, carta_categoria: n.categoria || 'Carta' });
    } catch (e) { setMsg('❌ ' + e.message); }
  };

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Carta y recetas</h1>
          <p className="text-sm text-muted-foreground">Lo que se ofrece, a dónde va cada pedido y qué insumos usa.</p>
        </div>
        <Button variant="outline" size="sm" asChild><Link to="/carta" target="_blank"><ExternalLink className="h-4 w-4" /> Ver como cliente</Link></Button>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
      <div className="flex gap-2">
        {[['carta', 'En la carta'], ['otros', 'Insumos y otros']].map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === k ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{l}</button>)}
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="pl-9" /></div>
        {isAdmin && <Button onClick={() => setNuevo(tab === 'carta' ? { tipo: 'plato', nombre: '', precio: '', categoria: '', sector: 'cocina' } : { tipo: 'insumo', nombre: '', unidad: '', costo: '', stock: '', minimo: '' })}><Plus className="h-4 w-4" /> {tab === 'carta' ? 'Plato' : 'Insumo'}</Button>}
      </div>

      {!prods ? <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" /> : lista.length === 0 ? (
        <p className="text-center text-muted-foreground py-8">{tab === 'carta' ? 'Todavía no hay nada en la carta. Tocá "+ Plato".' : 'No hay insumos cargados.'}</p>
      ) : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {lista.map((p) => {
            const costo = p.receta?.length ? costoReceta(p) : num(p.precio_costo);
            const margen = p.precio_venta > 0 && costo > 0 ? Math.round((1 - costo / p.precio_venta) * 100) : null;
            return (
              <div key={p.id} className="px-3 py-2.5 flex items-center gap-3">
                <button className="flex-1 min-w-0 text-left" onClick={() => isAdmin && setEditar(p)}>
                  <p className={`text-sm font-medium ${p.agotado ? 'line-through text-muted-foreground' : ''}`}>{p.nombre}</p>
                  <p className="text-xs text-muted-foreground flex flex-wrap gap-x-2">
                    {p.en_carta ? <>
                      <span>{p.carta_categoria || p.categoria}</span>
                      <span className="flex items-center gap-0.5">{p.sector === 'cocina' ? <><ChefHat className="h-3 w-3" /> Cocina</> : p.sector === 'barra' ? <><Wine className="h-3 w-3" /> Barra</> : 'Directo'}</span>
                      {p.variantes?.length > 0 && <span>{p.variantes.length} {p.variantes.length === 1 ? 'opción' : 'opciones'}</span>}
                      {p.receta?.length > 0 && <span>receta de {p.receta.length}</span>}
                      {margen != null && isAdmin && <span className={margen < 50 ? 'text-amber-400' : 'text-emerald-400'}>margen {margen}%</span>}
                    </> : <><span><Package className="inline h-3 w-3" /> Stock {Number(p.cantidad || 0).toLocaleString('es-AR')} {p.unidad === 'kg' ? 'kg' : 'u.'}</span>{isAdmin && <span>costo {formatCurrency(p.precio_costo)}</span>}</>}
                  </p>
                </button>
                {p.en_carta && <b className="text-sm whitespace-nowrap">{formatCurrency(p.precio_venta)}</b>}
                {p.en_carta && <button onClick={() => agotado(p)} className={`text-xs rounded-lg border px-2 py-1 ${p.agotado ? 'border-rose-500 text-rose-400' : 'border-border text-muted-foreground'}`}>{p.agotado ? 'Agotado' : 'Hay'}</button>}
                {!p.en_carta && isAdmin && p.precio_venta > 0 && <Button size="sm" variant="outline" onClick={() => setEditar({ ...p, en_carta: true })}>A la carta</Button>}
              </div>
            );
          })}
        </div>
      )}

      {nuevo && (
        <Dialog open onOpenChange={(o) => !o && setNuevo(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>{nuevo.tipo === 'plato' ? 'Plato o bebida nueva' : 'Insumo nuevo'}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <Input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} placeholder={nuevo.tipo === 'plato' ? 'Ej: Hamburguesa completa' : 'Ej: Carne picada'} />
              {nuevo.tipo === 'plato' ? <>
                <Input value={nuevo.precio} onChange={(e) => setNuevo({ ...nuevo, precio: e.target.value })} inputMode="decimal" placeholder="Precio de venta" />
                <Input value={nuevo.categoria} onChange={(e) => setNuevo({ ...nuevo, categoria: e.target.value })} placeholder="Sección de la carta (ej: Hamburguesas)" list="cats-carta" />
                <datalist id="cats-carta">{[...new Set((prods || []).filter((p) => p.en_carta).map((p) => p.carta_categoria))].filter(Boolean).map((c) => <option key={c} value={c} />)}</datalist>
                <select value={nuevo.sector} onChange={(e) => setNuevo({ ...nuevo, sector: e.target.value })} className="w-full rounded-md border border-border bg-background px-3 h-10 text-sm">
                  {SECTORES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </> : <>
                <select value={nuevo.unidad} onChange={(e) => setNuevo({ ...nuevo, unidad: e.target.value })} className="w-full rounded-md border border-border bg-background px-3 h-10 text-sm">
                  <option value="">Se cuenta por unidad</option><option value="kg">Se mide en kilos (o litros)</option>
                </select>
                <Input value={nuevo.costo} onChange={(e) => setNuevo({ ...nuevo, costo: e.target.value })} inputMode="decimal" placeholder={nuevo.unidad === 'kg' ? 'Costo por kilo' : 'Costo por unidad'} />
                <div className="grid grid-cols-2 gap-2">
                  <Input value={nuevo.stock} onChange={(e) => setNuevo({ ...nuevo, stock: e.target.value })} inputMode="decimal" placeholder="Stock que hay" />
                  <Input value={nuevo.minimo} onChange={(e) => setNuevo({ ...nuevo, minimo: e.target.value })} inputMode="decimal" placeholder="Avisar si baja de" />
                </div>
              </>}
            </div>
            <DialogFooter><Button className="w-full" onClick={crear}>Guardar</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {editar && <EditarPlato p={editar} prods={prods} onCerrar={() => setEditar(null)} onGuardado={() => { setEditar(null); cargar(); }} />}
    </div>
  );
}

function EditarPlato({ p, prods, onCerrar, onGuardado }) {
  const [f, setF] = useState({ en_carta: !!p.en_carta, precio_venta: String(p.precio_venta || ''), carta_categoria: p.carta_categoria || p.categoria || '', descripcion: p.descripcion || '', sector: p.sector ?? 'cocina',
    variantes: (p.variantes || []).map((v) => ({ ...v, opciones: v.opciones.map((o) => ({ ...o, precio: String(o.precio || '') })) })), receta: (p.receta || []).map((r) => ({ ...r, cantidad: String(r.cantidad) })) });
  const [buscar, setBuscar] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const set = (c) => setF((x) => ({ ...x, ...c }));
  const porId = Object.fromEntries(prods.map((x) => [x.id, x]));
  const sinT = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const candidatos = buscar.length >= 2 ? prods.filter((x) => x.id !== p.id && !x.receta?.length && sinT(x.nombre).includes(sinT(buscar)) && !f.receta.some((r) => r.repuesto_id === x.id)).slice(0, 6) : [];
  const costo = f.receta.reduce((a, r) => a + num(porId[r.repuesto_id]?.precio_costo) * num(r.cantidad), 0);
  const precio = plata(f.precio_venta);
  const setGrupo = (i, c) => set({ variantes: f.variantes.map((v, j) => (j === i ? { ...v, ...c } : v)) });
  const setOp = (i, k, c) => setGrupo(i, { opciones: f.variantes[i].opciones.map((o, j) => (j === k ? { ...o, ...c } : o)) });

  const guardar = async () => {
    setError(''); setGuardando(true);
    try {
      await g('gastroProducto', { id: p.id, en_carta: f.en_carta, precio_venta: precio, carta_categoria: f.carta_categoria, descripcion: f.descripcion, sector: f.sector,
        variantes: f.variantes.map((v) => ({ ...v, opciones: v.opciones.filter((o) => o.nombre.trim()).map((o) => ({ nombre: o.nombre, precio: plata(o.precio) })) })).filter((v) => v.nombre.trim()),
        receta: f.receta.map((r) => ({ repuesto_id: r.repuesto_id, cantidad: num(r.cantidad) })) });
      onGuardado();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{p.nombre}</DialogTitle></DialogHeader>
        <div className="space-y-4 min-w-0">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.en_carta} onChange={(e) => set({ en_carta: e.target.checked })} className="h-4 w-4" /> Aparece en la carta</label>
          <div className="grid grid-cols-2 gap-2">
            <div><p className="text-xs text-muted-foreground mb-1">Precio</p><Input value={f.precio_venta} onChange={(e) => set({ precio_venta: e.target.value })} inputMode="decimal" /></div>
            <div><p className="text-xs text-muted-foreground mb-1">Sección de la carta</p><Input value={f.carta_categoria} onChange={(e) => set({ carta_categoria: e.target.value })} /></div>
          </div>
          <div><p className="text-xs text-muted-foreground mb-1">Descripción (la ve el cliente)</p><Input value={f.descripcion} onChange={(e) => set({ descripcion: e.target.value })} maxLength={300} placeholder="Ej: medallón de 180 g, cheddar, lechuga y tomate" /></div>
          <div><p className="text-xs text-muted-foreground mb-1">¿A dónde va el pedido?</p>
            <select value={f.sector} onChange={(e) => set({ sector: e.target.value })} className="w-full rounded-md border border-border bg-background px-3 h-10 text-sm">{SECTORES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>

          <div className="border-t border-border pt-3 space-y-2">
            <div className="flex items-center justify-between"><p className="text-sm font-medium">Opciones (punto, guarnición, extras)</p>
              <Button size="sm" variant="outline" onClick={() => set({ variantes: [...f.variantes, { nombre: '', obligatorio: false, max: 1, opciones: [{ nombre: '', precio: '' }, { nombre: '', precio: '' }] }] })}><Plus className="h-4 w-4" /> Grupo</Button></div>
            {f.variantes.map((v, i) => (
              <div key={i} className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex gap-2"><Input value={v.nombre} onChange={(e) => setGrupo(i, { nombre: e.target.value })} placeholder="Nombre (ej: Punto de la carne)" />
                  <Button size="icon" variant="ghost" onClick={() => set({ variantes: f.variantes.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button></div>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={!!v.obligatorio} onChange={(e) => setGrupo(i, { obligatorio: e.target.checked })} /> Obligatorio</label>
                  <label className="flex items-center gap-1">Se pueden elegir hasta <input type="number" min={1} max={10} value={v.max} onChange={(e) => setGrupo(i, { max: Number(e.target.value) || 1 })} className="w-12 rounded border border-border bg-background px-1" /></label>
                </div>
                {v.opciones.map((o, k) => (
                  <div key={k} className="flex gap-2">
                    <Input value={o.nombre} onChange={(e) => setOp(i, k, { nombre: e.target.value })} placeholder="Opción" className="flex-1" />
                    <Input value={o.precio} onChange={(e) => setOp(i, k, { precio: e.target.value })} placeholder="+ $ (opcional)" inputMode="decimal" className="w-28" />
                  </div>
                ))}
                <button className="text-xs text-primary" onClick={() => setGrupo(i, { opciones: [...v.opciones, { nombre: '', precio: '' }] })}>+ Otra opción</button>
              </div>
            ))}
          </div>

          <div className="border-t border-border pt-3 space-y-2">
            <p className="text-sm font-medium">Receta: qué insumos descuenta cada venta</p>
            {f.receta.map((r, i) => {
              const ins = porId[r.repuesto_id];
              return (
                <div key={r.repuesto_id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">{ins?.nombre || r.nombre}</span>
                  <Input value={r.cantidad} onChange={(e) => set({ receta: f.receta.map((x, j) => (j === i ? { ...x, cantidad: e.target.value } : x)) })} inputMode="decimal" className="w-20 h-9" />
                  <span className="w-8 text-xs text-muted-foreground">{ins?.unidad === 'kg' ? 'kg' : 'u.'}</span>
                  <button onClick={() => set({ receta: f.receta.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
                </div>
              );
            })}
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Agregar insumo (buscá por nombre)" />
            {candidatos.map((x) => (
              <button key={x.id} onClick={() => { set({ receta: [...f.receta, { repuesto_id: x.id, nombre: x.nombre, cantidad: x.unidad === 'kg' ? '0.1' : '1' }] }); setBuscar(''); }} className="w-full text-left text-sm rounded-lg border border-border px-3 py-2 hover:bg-muted/40">
                {x.nombre} <span className="text-xs text-muted-foreground">· {x.unidad === 'kg' ? 'en kg' : 'por unidad'}</span>
              </button>
            ))}
            {f.receta.length > 0 && <p className="text-xs text-muted-foreground">Costo de los insumos: <b>{formatCurrency(costo)}</b>{precio > 0 && costo > 0 ? ` · margen ${Math.round((1 - costo / precio) * 100)}%` : ''}. Las cantidades en kilos van con punto o coma (ej: 0,18 = 180 g).</p>}
          </div>
          {error && <p className="text-sm text-rose-400">{error}</p>}
        </div>
        <DialogFooter><Button className="w-full" onClick={guardar} disabled={guardando}>{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
