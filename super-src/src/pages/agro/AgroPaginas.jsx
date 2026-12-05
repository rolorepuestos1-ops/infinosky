import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAuth } from '@/lib/AuthContext';
import { a, useAgro, cant, num, fecha, estadoVto, sinTilde, imprimirRemito, TIPOS, CLASES } from '@/lib/agro';
import { Loader2, Printer, Search, Plus, Trash2, ChevronDown, ChevronRight, History, CheckCircle2, Recycle } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';
const Cargando = () => <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
const Clase = ({ c }) => (c ? <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 ${CLASES[c]?.cls}`} title={CLASES[c]?.txt}>{c}</span> : null);
const decimal = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

// ---------------- Stock por producto y lote ----------------
export function AgroStock() {
  const { user } = useAuth(); const admin = user?.role === 'admin';
  const { d, error, cargar } = useAgro();
  const [q, setQ] = useState(''); const [dep, setDep] = useState(''); const [abierto, setAbierto] = useState(null);
  const [ajuste, setAjuste] = useState(null); const [hist, setHist] = useState(null);
  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <Cargando />;
  const lotes = d.lotes.filter((l) => !dep || l.deposito === dep);
  const lista = d.productos.filter((p) => !p.inactivo && (!q || sinTilde(p.nombre + ' ' + p.principio_activo).includes(sinTilde(q))));
  return (
    <div className="space-y-4 pb-24">
      <h1 className="text-2xl font-bold tracking-tight">Stock</h1>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Producto o principio activo" className="pl-9" /></div>
        {d.conf.depositos.length > 1 && <select value={dep} onChange={(e) => setDep(e.target.value)} className="rounded-md border border-border bg-background px-2 h-10 text-sm"><option value="">Todos los depósitos</option>{d.conf.depositos.map((x) => <option key={x}>{x}</option>)}</select>}
      </div>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border">
        {lista.length === 0 && <p className="p-6 text-center text-muted-foreground">Sin productos</p>}
        {lista.map((p) => {
          const ls = lotes.filter((l) => l.producto_id === p.id).sort((x, y) => String(x.vencimiento).localeCompare(String(y.vencimiento)));
          const tot = ls.reduce((s, l) => s + Number(l.cantidad), 0);
          const bajo = p.stock_minimo > 0 && tot < p.stock_minimo;
          const venc = ls.some((l) => estadoVto(l.vencimiento).txt === 'Vencido');
          return (
            <div key={p.id}>
              <button className="w-full px-3 py-3 flex items-center gap-2 text-left" onClick={() => setAbierto(abierto === p.id ? null : p.id)}>
                {abierto === p.id ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                <div className="flex-1 min-w-0"><p className="text-sm font-medium flex items-center gap-1.5">{p.nombre} <Clase c={p.clase_tox} /></p><p className="text-xs text-muted-foreground">{TIPOS[p.tipo]} · {p.principio_activo}{venc ? ' · ' : ''}{venc && <span className="text-rose-400">tiene lote vencido</span>}</p></div>
                <div className="text-right"><p className={`text-sm font-bold ${bajo ? 'text-amber-400' : ''}`}>{cant(tot, p.unidad)}</p><p className="text-[11px] text-muted-foreground">{num(tot / (p.contenido || 1), 1)} {p.envase?.toLowerCase() || 'envases'}</p></div>
              </button>
              {abierto === p.id && (
                <div className="px-4 pb-3 space-y-1.5">
                  {ls.length === 0 && <p className="text-xs text-muted-foreground">Sin stock{dep ? ' en este depósito' : ''}.</p>}
                  {ls.map((l) => { const v = estadoVto(l.vencimiento, d.conf.dias_vto); return (
                    <div key={l.id} className="flex items-center gap-2 text-sm rounded-lg bg-muted/30 px-3 py-2">
                      <div className="flex-1 min-w-0"><b>Lote {l.lote}</b> <span className={`text-xs ${v.cls}`}>vence {fecha(l.vencimiento)}{v.txt ? ` · ${v.txt}` : ''}</span><p className="text-xs text-muted-foreground">{l.deposito} · ingresó {fecha(l.ingreso)} · {l.proveedor}</p></div>
                      <b>{cant(l.cantidad, p.unidad)}</b>
                      {admin && <Button size="sm" variant="ghost" onClick={() => setAjuste({ lote: l, p, cantidad: '', motivo: '' })}>Ajustar</Button>}
                    </div>); })}
                  <Button size="sm" variant="ghost" onClick={async () => setHist({ p, m: (await a('agroMovimientos', { producto_id: p.id })).movimientos })}><History className="h-4 w-4" /> Movimientos</Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {ajuste && <AjusteDialog ajuste={ajuste} setAjuste={setAjuste} onListo={() => { setAjuste(null); cargar(); }} />}
      {hist && (
        <Dialog open onOpenChange={(o) => !o && setHist(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{hist.p.nombre}</DialogTitle></DialogHeader>
            <div className="divide-y divide-border text-sm">{hist.m.map((m) => (
              <div key={m.id} className="py-2 flex gap-2"><div className="flex-1 min-w-0"><p>{{ ingreso: 'Ingreso', salida: 'Salida', ajuste: 'Ajuste', anulacion: 'Anulación' }[m.tipo]} · lote {m.lote}</p><p className="text-xs text-muted-foreground">{new Date(m.fecha).toLocaleString('es-AR')} · {m.por} · {m.detalle}</p></div>
                <b className={m.cantidad < 0 ? 'text-rose-400' : 'text-emerald-400'}>{m.cantidad > 0 ? '+' : ''}{num(m.cantidad)}</b></div>
            ))}{hist.m.length === 0 && <p className="py-4 text-muted-foreground">Sin movimientos</p>}</div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function AjusteDialog({ ajuste, setAjuste, onListo }) {
  const [err, setErr] = useState('');
  const guardar = async () => { try { await a('agroAjuste', { lote_id: ajuste.lote.id, cantidad: decimal(ajuste.cantidad), motivo: ajuste.motivo }); onListo(); } catch (e) { setErr(e.message); } };
  return (
    <Dialog open onOpenChange={(o) => !o && setAjuste(null)}>
      <DialogContent><DialogHeader><DialogTitle>Ajustar lote {ajuste.lote.lote}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{ajuste.p.nombre} · hay {cant(ajuste.lote.cantidad, ajuste.p.unidad)}. Usá negativo si falta (rotura, derrame, recuento).</p>
        <Input value={ajuste.cantidad} onChange={(e) => setAjuste({ ...ajuste, cantidad: e.target.value })} inputMode="decimal" placeholder={`Cantidad en ${ajuste.p.unidad} (ej: -20)`} />
        <Input value={ajuste.motivo} onChange={(e) => setAjuste({ ...ajuste, motivo: e.target.value })} placeholder="Motivo" />
        {err && <p className="text-sm text-rose-400">{err}</p>}
        <DialogFooter><Button className="w-full" onClick={guardar}>Guardar ajuste</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Remitos emitidos ----------------
export function AgroRemitos() {
  const { user } = useAuth(); const admin = user?.role === 'admin';
  const [q, setQ] = useState(''); const [rs, setRs] = useState(null); const [ver, setVer] = useState(null); const [err, setErr] = useState('');
  useEffect(() => { const t = setTimeout(() => a('agroRemitos', { q }).then((r) => setRs(r.remitos)).catch((e) => setErr(e.message)), 250); return () => clearTimeout(t); }, [q]);
  const abrir = async (r) => setVer(await a('agroRemitoVer', { id: r.id }));
  const anular = async () => {
    const motivo = window.prompt('¿Por qué se anula el remito? El stock vuelve a su lote.'); if (!motivo || motivo.trim().length < 3) return;
    try { const r = await a('agroRemitoAnular', { id: ver.id, motivo }); setVer({ ...ver, ...r }); setRs((x) => x.map((y) => (y.id === r.id ? r : y))); } catch (e) { setErr(e.message); }
  };
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Remitos</h1><Button asChild><Link to="/agro/remito"><Plus className="h-4 w-4" /> Nuevo</Link></Button></div>
      <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número, cliente, CUIT, campo, producto o lote" className="pl-9" /></div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      {!rs ? <Cargando /> : (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {rs.length === 0 && <p className="p-6 text-center text-muted-foreground">No hay remitos</p>}
          {rs.map((r) => (
            <button key={r.id} onClick={() => abrir(r)} className="w-full text-left px-3 py-3 flex gap-3 items-center">
              <div className="flex-1 min-w-0"><p className={`text-sm font-medium ${r.estado === 'anulado' ? 'line-through text-muted-foreground' : ''}`}>{r.numero} · {r.cliente.razon_social}</p>
                <p className="text-xs text-muted-foreground truncate">{fecha(r.fecha)} · {r.establecimiento || r.deposito} · {r.items.map((i) => i.producto).filter((x, i, arr) => arr.indexOf(x) === i).join(', ')}</p></div>
              <span className="text-xs text-muted-foreground whitespace-nowrap">{r.estado === 'anulado' ? <span className="text-rose-400">Anulado</span> : `${r.envases} env.`}</span>
            </button>
          ))}
        </div>
      )}
      {ver && (
        <Dialog open onOpenChange={(o) => !o && setVer(null)}>
          <DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>Remito {ver.numero}</DialogTitle></DialogHeader>
            <div className="text-sm space-y-2 min-w-0">
              {ver.estado === 'anulado' && <p className="text-rose-400">Anulado por {ver.anulado?.por}: {ver.anulado?.motivo}</p>}
              <p><b>{ver.cliente.razon_social}</b>{ver.cliente.cuit ? ` · CUIT ${ver.cliente.cuit}` : ''}<br /><span className="text-muted-foreground">{ver.establecimiento} {ver.localidad} · {fecha(ver.fecha)} {ver.hora} · {ver.deposito}</span></p>
              {ver.receta?.numero && <p className="text-muted-foreground">Receta {ver.receta.numero} · {ver.receta.profesional}</p>}
              <p className="text-muted-foreground">{ver.transporte?.retira_cliente ? 'Retira el cliente' : `${ver.transporte?.chofer} · ${ver.transporte?.patente}`}</p>
              <div className="rounded-xl border border-border divide-y divide-border">{ver.items.map((i, k) => (
                <div key={k} className="px-3 py-2 flex justify-between gap-2"><span>{i.producto}<small className="block text-muted-foreground">Lote {i.lote} · vence {fecha(i.vencimiento)} · {i.envases} envases</small></span><b>{cant(i.cantidad, i.unidad)}</b></div>
              ))}</div>
              <p className="text-xs text-muted-foreground">Emitió {ver.por}</p>
            </div>
            <DialogFooter className="gap-2">
              {admin && ver.estado === 'emitido' && <Button variant="ghost" className="text-rose-400" onClick={anular}>Anular</Button>}
              <Button onClick={() => imprimirRemito(ver)}><Printer className="h-4 w-4" /> Imprimir</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ---------------- Ingreso de mercadería ----------------
export function AgroIngreso() {
  const { d, error, cargar } = useAgro();
  const [f, setF] = useState({ proveedor: '', comprobante: '', deposito: '', items: [] });
  const [buscar, setBuscar] = useState(''); const [err, setErr] = useState(''); const [hecho, setHecho] = useState(null); const [guardando, setGuardando] = useState(false);
  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <Cargando />;
  const prod = Object.fromEntries(d.productos.map((p) => [p.id, p]));
  const cands = buscar.length >= 2 ? d.productos.filter((p) => !p.inactivo && (sinTilde(p.nombre + ' ' + p.principio_activo).includes(sinTilde(buscar)) || p.codigo_barras === buscar.trim())).slice(0, 8) : [];
  const setItem = (k, c) => setF({ ...f, items: f.items.map((i) => (i.key === k ? { ...i, ...c } : i)) });
  const guardar = async () => {
    setErr(''); setGuardando(true);
    try { await a('agroIngreso', { ...f, deposito: f.deposito || d.conf.depositos[0], items: f.items.map((i) => ({ producto_id: i.producto_id, lote: i.lote, vencimiento: i.vencimiento, cantidad: decimal(i.envases) * (prod[i.producto_id]?.contenido || 0) })) }); setHecho(true); cargar(); }
    catch (e) { setErr(e.message); }
    setGuardando(false);
  };
  if (hecho) return (
    <div className="max-w-md mx-auto text-center space-y-4 py-10"><CheckCircle2 className="h-14 w-14 text-emerald-400 mx-auto" /><h1 className="text-xl font-bold">Ingreso guardado</h1><p className="text-muted-foreground">El stock ya está sumado por lote.</p>
      <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => { setHecho(null); setF({ proveedor: '', comprobante: '', deposito: f.deposito, items: [] }); }}>Otro ingreso</Button><Button className="flex-1" asChild><Link to="/agro/stock">Ver stock</Link></Button></div></div>
  );
  return (
    <div className="space-y-4 pb-28 max-w-3xl">
      <h1 className="text-2xl font-bold tracking-tight">Ingreso de mercadería</h1>
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>Proveedor</label><Input value={f.proveedor} onChange={(e) => setF({ ...f, proveedor: e.target.value })} /></div>
          <div><label className={lbl}>Remito o factura del proveedor</label><Input value={f.comprobante} onChange={(e) => setF({ ...f, comprobante: e.target.value })} /></div>
        </div>
        {d.conf.depositos.length > 1 && <div><label className={lbl}>Entra al depósito</label><select value={f.deposito || d.conf.depositos[0]} onChange={(e) => setF({ ...f, deposito: e.target.value })} className="w-full rounded-md border border-border bg-background px-2 h-10 text-sm">{d.conf.depositos.map((x) => <option key={x}>{x}</option>)}</select></div>}
      </div>
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Agregar producto (nombre o código)" className="pl-9" />
          {cands.length > 0 && <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl">{cands.map((p) => <button key={p.id} className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50" onClick={() => { setF({ ...f, items: [...f.items, { key: Math.random(), producto_id: p.id, lote: '', vencimiento: '', envases: '' }] }); setBuscar(''); }}>{p.nombre}</button>)}</div>}
        </div>
        {f.items.length === 0 && <p className="text-sm text-muted-foreground">Agregá cada producto con su lote y vencimiento, tal como figura en la etiqueta.{d.productos.length === 0 && <> Primero cargalo en <Link className="text-primary" to="/agro/productos">Productos</Link>.</>}</p>}
        {f.items.map((i) => { const p = prod[i.producto_id]; return (
          <div key={i.key} className="rounded-xl border border-border p-3 space-y-2">
            <div className="flex justify-between gap-2"><p className="text-sm font-medium">{p.nombre}</p><button onClick={() => setF({ ...f, items: f.items.filter((x) => x.key !== i.key) })}><Trash2 className="h-4 w-4 text-muted-foreground" /></button></div>
            <div className="grid grid-cols-3 gap-2">
              <div><label className={lbl}>Lote</label><Input value={i.lote} onChange={(e) => setItem(i.key, { lote: e.target.value.toUpperCase() })} /></div>
              <div><label className={lbl}>Vencimiento</label><Input type="date" value={i.vencimiento} onChange={(e) => setItem(i.key, { vencimiento: e.target.value })} /></div>
              <div><label className={lbl}>Envases de {num(p.contenido)} {p.unidad}</label><Input value={i.envases} inputMode="numeric" onChange={(e) => setItem(i.key, { envases: e.target.value.replace(/[^\d.,]/g, '') })} /></div>
            </div>
            {decimal(i.envases) > 0 && <p className="text-xs text-muted-foreground">Entran {cant(decimal(i.envases) * p.contenido, p.unidad)}</p>}
          </div>); })}
      </div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20"><div className="max-w-3xl mx-auto bg-background/90 backdrop-blur p-2 rounded-2xl border border-border">
        <Button className="w-full h-12" onClick={guardar} disabled={guardando || !f.items.length}>{guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Guardar ingreso'}</Button></div></div>
    </div>
  );
}

// ---------------- Productos ----------------
const prodVacio = { nombre: '', principio_activo: '', concentracion: '', formulacion: '', tipo: 'herbicida', clase_tox: 'IV', registro_senasa: '', marca: '', unidad: 'L', contenido: '20', envase: 'Bidón', stock_minimo: '', codigo_barras: '', requiere_receta: true, inactivo: false };
export function AgroProductos() {
  const { user } = useAuth(); const admin = user?.role === 'admin';
  const { d, error, cargar } = useAgro();
  const [ed, setEd] = useState(null); const [err, setErr] = useState(''); const [q, setQ] = useState('');
  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <Cargando />;
  const guardar = async () => { setErr(''); try { await a('agroProductoGuardar', { ...ed, contenido: decimal(ed.contenido), stock_minimo: decimal(ed.stock_minimo) }); setEd(null); cargar(); } catch (e) { setErr(e.message); } };
  const lista = d.productos.filter((p) => !q || sinTilde(p.nombre + ' ' + p.principio_activo + ' ' + p.registro_senasa).includes(sinTilde(q)));
  const s = (c) => setEd({ ...ed, ...c });
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Productos</h1>{admin && <Button onClick={() => setEd({ ...prodVacio })}><Plus className="h-4 w-4" /> Producto</Button>}</div>
      <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, principio activo o registro SENASA" className="pl-9" /></div>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border">
        {lista.length === 0 && <p className="p-6 text-center text-muted-foreground">Sin productos</p>}
        {lista.map((p) => (
          <button key={p.id} disabled={!admin} onClick={() => setEd({ ...p, contenido: String(p.contenido), stock_minimo: String(p.stock_minimo || '') })} className="w-full text-left px-3 py-3 flex items-center gap-3">
            <div className="flex-1 min-w-0"><p className={`text-sm font-medium flex items-center gap-1.5 ${p.inactivo ? 'line-through text-muted-foreground' : ''}`}>{p.nombre} <Clase c={p.clase_tox} /></p>
              <p className="text-xs text-muted-foreground">{TIPOS[p.tipo]} · {p.principio_activo} {p.concentracion} {p.formulacion} · Reg. {p.registro_senasa || '—'} · {p.envase} {num(p.contenido)} {p.unidad}{p.requiere_receta ? ' · con receta' : ''}</p></div>
            <span className="text-sm font-semibold">{cant(d.resumen.stock[p.id] || 0, p.unidad)}</span>
          </button>
        ))}
      </div>
      {ed && (
        <Dialog open onOpenChange={(o) => !o && setEd(null)}>
          <DialogContent className="max-h-[94vh] overflow-y-auto"><DialogHeader><DialogTitle>{ed.id ? ed.nombre : 'Producto nuevo'}</DialogTitle></DialogHeader>
            <div className="space-y-3 min-w-0">
              <div><label className={lbl}>Nombre comercial</label><Input value={ed.nombre} onChange={(e) => s({ nombre: e.target.value })} /></div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2"><label className={lbl}>Principio activo</label><Input value={ed.principio_activo} onChange={(e) => s({ principio_activo: e.target.value })} /></div>
                <div><label className={lbl}>Concentración</label><Input value={ed.concentracion} onChange={(e) => s({ concentracion: e.target.value })} placeholder="48%" /></div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><label className={lbl}>Formulación</label><Input value={ed.formulacion} onChange={(e) => s({ formulacion: e.target.value.toUpperCase() })} placeholder="SL, EC, WG…" /></div>
                <div><label className={lbl}>Tipo</label><select value={ed.tipo} onChange={(e) => s({ tipo: e.target.value })} className="w-full rounded-md border border-border bg-background px-2 h-10 text-sm">{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div><label className={lbl}>Clase toxicológica</label><select value={ed.clase_tox} onChange={(e) => s({ clase_tox: e.target.value })} className="w-full rounded-md border border-border bg-background px-2 h-10 text-sm"><option value="">—</option>{Object.entries(CLASES).map(([k, v]) => <option key={k} value={k}>{k} · banda {v.banda.toLowerCase()}</option>)}</select></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lbl}>Registro SENASA</label><Input value={ed.registro_senasa} onChange={(e) => s({ registro_senasa: e.target.value })} /></div>
                <div><label className={lbl}>Marca / empresa</label><Input value={ed.marca} onChange={(e) => s({ marca: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><label className={lbl}>Envase</label><Input value={ed.envase} onChange={(e) => s({ envase: e.target.value })} placeholder="Bidón, bolsa…" /></div>
                <div><label className={lbl}>Contenido</label><Input value={ed.contenido} onChange={(e) => s({ contenido: e.target.value })} inputMode="decimal" /></div>
                <div><label className={lbl}>Unidad</label><select value={ed.unidad} onChange={(e) => s({ unidad: e.target.value })} className="w-full rounded-md border border-border bg-background px-2 h-10 text-sm"><option value="L">Litros</option><option value="kg">Kilos</option></select></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lbl}>Avisar si el stock baja de ({ed.unidad})</label><Input value={ed.stock_minimo} onChange={(e) => s({ stock_minimo: e.target.value })} inputMode="decimal" /></div>
                <div><label className={lbl}>Código de barras</label><Input value={ed.codigo_barras} onChange={(e) => s({ codigo_barras: e.target.value.replace(/\D/g, '') })} inputMode="numeric" /></div>
              </div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!ed.requiere_receta} onChange={(e) => s({ requiere_receta: e.target.checked })} className="h-4 w-4" /> Se entrega con receta agronómica</label>
              {ed.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!ed.inactivo} onChange={(e) => s({ inactivo: e.target.checked })} className="h-4 w-4" /> Ya no se trabaja (no aparece para nuevos remitos)</label>}
              {err && <p className="text-sm text-rose-400">{err}</p>}
            </div>
            <DialogFooter><Button className="w-full" onClick={guardar}>Guardar</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ---------------- Envases vacíos (Ley 27.279) ----------------
export function AgroEnvases() {
  const { d, error, cargar } = useAgro();
  const [dev, setDev] = useState(null); const [hist, setHist] = useState([]); const [err, setErr] = useState('');
  useEffect(() => { a('agroEnvasesLista').then((r) => setHist(r.devoluciones)).catch(() => {}); }, [d]);
  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <Cargando />;
  const guardar = async () => { setErr(''); try { await a('agroEnvaseDevolucion', { ...dev, cantidad: Number(dev.cantidad) }); setDev(null); cargar(); } catch (e) { setErr(e.message); } };
  const cl = [...d.clientes].sort((x, y) => (y.envases_entregados - y.envases_devueltos) - (x.envases_entregados - x.envases_devueltos));
  return (
    <div className="space-y-4 pb-24">
      <div><h1 className="text-2xl font-bold tracking-tight">Envases vacíos</h1><p className="text-sm text-muted-foreground">Envases que se llevó cada cliente y cuántos devolvió con triple lavado (Ley 27.279).</p></div>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border">
        {cl.length === 0 && <p className="p-6 text-center text-muted-foreground">Todavía no hay clientes con remitos</p>}
        {cl.map((c) => { const pend = Math.max(0, (c.envases_entregados || 0) - (c.envases_devueltos || 0)); return (
          <div key={c.id} className="px-3 py-3 flex items-center gap-3">
            <div className="flex-1 min-w-0"><p className="text-sm font-medium">{c.razon_social}</p><p className="text-xs text-muted-foreground">Se llevó {c.envases_entregados || 0} · devolvió {c.envases_devueltos || 0}</p></div>
            <span className={`text-sm font-bold ${pend ? 'text-amber-400' : 'text-emerald-400'}`}>{pend ? `${pend} sin devolver` : 'Al día'}</span>
            <Button size="sm" variant="outline" onClick={() => setDev({ cliente_id: c.id, nombre: c.razon_social, cantidad: '', triple_lavado: true, cat: '', certificado: '' })}><Recycle className="h-4 w-4" /></Button>
          </div>); })}
      </div>
      {hist.length > 0 && <div><p className="font-semibold mb-2">Últimas devoluciones</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">{hist.slice(0, 30).map((h) => (
        <div key={h.id} className="px-3 py-2"><b>{h.cliente}</b> · {h.cantidad} envases{h.triple_lavado ? ' · con triple lavado' : ''}<p className="text-xs text-muted-foreground">{new Date(h.fecha).toLocaleDateString('es-AR')} · {h.cat}{h.certificado ? ` · certificado ${h.certificado}` : ''} · recibió {h.por}</p></div>
      ))}</div></div>}
      {dev && (
        <Dialog open onOpenChange={(o) => !o && setDev(null)}>
          <DialogContent><DialogHeader><DialogTitle>Devolución de {dev.nombre}</DialogTitle></DialogHeader>
            <Input value={dev.cantidad} onChange={(e) => setDev({ ...dev, cantidad: e.target.value.replace(/\D/g, '') })} inputMode="numeric" placeholder="Cantidad de envases" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={dev.triple_lavado} onChange={(e) => setDev({ ...dev, triple_lavado: e.target.checked })} className="h-4 w-4" /> Vienen con triple lavado y perforados</label>
            <Input value={dev.cat} onChange={(e) => setDev({ ...dev, cat: e.target.value })} placeholder="CAT donde se entregaron (opcional)" />
            <Input value={dev.certificado} onChange={(e) => setDev({ ...dev, certificado: e.target.value })} placeholder="N.º de certificado del CAT (opcional)" />
            {err && <p className="text-sm text-rose-400">{err}</p>}
            <DialogFooter><Button className="w-full" onClick={guardar}>Registrar devolución</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ---------------- Trazabilidad por lote ----------------
export function AgroTraza() {
  const [q, setQ] = useState(''); const [r, setR] = useState(null); const [err, setErr] = useState(''); const [buscando, setBuscando] = useState(false);
  const buscar = async () => { setErr(''); setBuscando(true); try { setR(await a('agroTraza', { lote: q })); } catch (e) { setErr(e.message); setR(null); } setBuscando(false); };
  const total = useMemo(() => (r ? r.salidas.filter((s) => s.estado === 'emitido').reduce((t, s) => t + Number(s.cantidad), 0) : 0), [r]);
  return (
    <div className="space-y-4 pb-24 max-w-3xl">
      <div><h1 className="text-2xl font-bold tracking-tight">Buscar un lote</h1><p className="text-sm text-muted-foreground">Si un fabricante retira un lote, acá ves de dónde vino, cuánto queda y a qué clientes y campos se entregó.</p></div>
      <div className="flex gap-2"><Input value={q} onChange={(e) => setQ(e.target.value.toUpperCase())} onKeyDown={(e) => e.key === 'Enter' && buscar()} placeholder="Número de lote" /><Button onClick={buscar} disabled={buscando}>{buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}</Button></div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      {r && (r.lotes.length === 0 ? <p className="text-muted-foreground">No hay ningún lote con ese número.</p> : <>
        <div className="rounded-2xl border border-border bg-card p-4 space-y-1 text-sm">
          {r.lotes.map((l) => <p key={l.id}><b>{l.producto}</b> · lote {l.lote} · vence {fecha(l.vencimiento)} · {l.deposito} · queda <b>{num(l.cantidad)}</b></p>)}
        </div>
        <div><p className="font-semibold mb-2">Entró</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">{r.ingresos.map((i, k) => <div key={k} className="px-3 py-2">{fecha(i.fecha)} · {i.proveedor} {i.comprobante && `· ${i.comprobante}`} · <b>{num(i.cantidad)}</b> de {i.producto}</div>)}{r.ingresos.length === 0 && <p className="px-3 py-2 text-muted-foreground">Sin ingresos registrados</p>}</div></div>
        <div><p className="font-semibold mb-2">Se entregó a ({num(total)} en total)</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">{r.salidas.map((s, k) => (
          <div key={k} className={`px-3 py-2 ${s.estado === 'anulado' ? 'line-through text-muted-foreground' : ''}`}><b>{s.cliente}</b>{s.cuit ? ` · CUIT ${s.cuit}` : ''} · {s.establecimiento} {s.localidad}<p className="text-xs text-muted-foreground">Remito {s.numero} · {fecha(s.fecha)} · {num(s.cantidad)} de {s.producto}</p></div>
        ))}{r.salidas.length === 0 && <p className="px-3 py-2 text-muted-foreground">Todavía no salió nada de este lote</p>}</div></div>
      </>)}
    </div>
  );
}
