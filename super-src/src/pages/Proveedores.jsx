import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import { Loader2, Plus, Truck, Phone, TrendingUp, Scale, ReceiptText, Search, MessageCircle, Pencil, ShoppingBasket, AlertTriangle, Check } from 'lucide-react';

// Proveedores y compras: lo que se le paga a cada proveedor sale de cada ingreso de mercadería.
// Comparar (dónde conviene), Aumentos (qué subió y a cuánto vender), Compras (historial y precios a completar).
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const fecha = (f) => { if (!f) return ''; const [a, m, d] = String(f).slice(0, 10).split('-'); return `${d}/${m}/${a.slice(2)}`; };
const pct = (n) => `${String(n).replace('.', ',')}%`;
const PAPEL = { factura: 'Factura', remito: 'Remito', ticket: 'Ticket', sin_papel: 'Sin papel' };
const PESTANAS = [['proveedores', 'Proveedores', Truck], ['comparar', 'Comparar', Scale], ['aumentos', 'Aumentos', TrendingUp], ['compras', 'Compras', ReceiptText]];

export default function Proveedores() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('ver') || 'proveedores');
  const [resumen, setResumen] = useState(null);
  const cargarResumen = () => llamar('compraResumen').then(setResumen).catch(() => {});
  useEffect(() => { cargarResumen(); }, [tab]);

  return (
    <div>
      <PageHeader title="Proveedores y compras" subtitle="Cuánto le pagás a cada uno y dónde conviene comprar" />
      <div className="grid grid-cols-4 gap-1.5 mb-4">
        {PESTANAS.map(([k, l, Ic]) => {
          const n = k === 'aumentos' ? resumen?.aumentos_semana : k === 'compras' ? resumen?.compras_sin_precio : 0;
          return (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={`relative rounded-xl border px-1 py-2 text-[11px] sm:text-sm font-medium flex flex-col sm:flex-row items-center justify-center gap-1 ${tab === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>
              <Ic className="h-4 w-4" /> {l}
              {n > 0 && <span className="absolute -top-1.5 -right-1 rounded-full bg-amber-400 text-black text-[10px] font-bold px-1.5">{n}</span>}
            </button>
          );
        })}
      </div>
      {tab === 'proveedores' && <TabProveedores isAdmin={isAdmin} />}
      {tab === 'comparar' && <TabComparar />}
      {tab === 'aumentos' && <TabAumentos isAdmin={isAdmin} onCambio={cargarResumen} />}
      {tab === 'compras' && <TabCompras onCambio={cargarResumen} />}
    </div>
  );
}

function Cargando() { return <p className="text-sm text-muted-foreground flex items-center gap-2 py-6"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>; }
function Vacio({ children }) { return <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{children}</div>; }

// ---------- Proveedores ----------
function TabProveedores({ isAdmin }) {
  const [lista, setLista] = useState(null);
  const [error, setError] = useState('');
  const [editar, setEditar] = useState(null);
  const [ficha, setFicha] = useState(null);
  const cargar = () => llamar('compraProveedores').then((r) => setLista(r.proveedores)).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!lista) return <Cargando />;
  return (
    <div className="space-y-3">
      {isAdmin && <Button className="w-full sm:w-auto gap-2" onClick={() => setEditar({ nombre: '', telefono: '', cuit: '', dias: '', nota: '' })}><Plus className="h-4 w-4" /> Nuevo proveedor</Button>}
      {lista.length === 0 ? (
        <Vacio>Todavía no hay proveedores. Se agregan solos cuando ingresás mercadería (Productos → Ingresar mercadería) poniendo de quién es, o con la foto de la factura.</Vacio>
      ) : lista.map((p) => (
        <button key={p.id} type="button" onClick={() => setFicha(p.id)} className="w-full text-left rounded-2xl border border-border bg-card p-4 hover:bg-muted/30">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-foreground break-words">{p.nombre}</p>
              <p className="text-xs text-muted-foreground">{p.productos} {p.productos === 1 ? 'producto' : 'productos'}{p.dias ? ` · pasa ${p.dias}` : ''}{p.telefono ? ` · ${p.telefono}` : ''}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-sm font-bold">{formatCurrency(p.mes)}</p>
              <p className="text-[10px] text-muted-foreground">comprado este mes</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px]">
            <span className="text-muted-foreground">{p.ultima ? `Última compra ${fecha(p.ultima)}` : 'Sin compras'}</span>
            {p.pendientes > 0 && <span className="text-amber-500 font-medium">{p.pendientes} {p.pendientes === 1 ? 'compra' : 'compras'} sin precio</span>}
          </div>
        </button>
      ))}
      <EditarProveedor valor={editar} onClose={() => setEditar(null)} onGuardado={() => { setEditar(null); cargar(); }} />
      <Ficha id={ficha} isAdmin={isAdmin} onClose={() => setFicha(null)} onEditar={(p) => setEditar(p)} onCambio={cargar} />
    </div>
  );
}

function EditarProveedor({ valor, onClose, onGuardado }) {
  const [f, setF] = useState(valor);
  const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  useEffect(() => { setF(valor); setError(''); }, [valor]);
  if (!f) return null;
  const guardar = async () => {
    setError(''); setGuardando(true);
    try { await llamar('compraProveedorGuardar', f); onGuardado(); } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };
  const campo = (k, l, ph, extra = {}) => (
    <div><Label className="text-xs">{l}</Label><Input value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} className="h-10" {...extra} /></div>
  );
  return (
    <Dialog open={!!valor} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md w-[calc(100vw-1rem)]">
        <DialogHeader><DialogTitle>{f.id ? 'Editar proveedor' : 'Nuevo proveedor'}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {campo('nombre', 'Nombre', 'Ej: Distribuidora Norte')}
          {campo('telefono', 'WhatsApp del preventista o vendedor', 'Ej: 2392 15 456789', { inputMode: 'tel' })}
          {campo('dias', 'Qué día pasa (opcional)', 'Ej: martes y viernes')}
          {campo('cuit', 'CUIT (opcional)', 'Sale solo de la factura', { inputMode: 'numeric' })}
          {campo('nota', 'Nota (opcional)', 'Ej: pedido mínimo $100.000, paga a 15 días')}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button><Button className="flex-1" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Ficha({ id, isAdmin, onClose, onEditar, onCambio }) {
  const [d, setD] = useState(null); const [error, setError] = useState('');
  const [pedido, setPedido] = useState(false);
  const [q, setQ] = useState('');
  const cargar = () => { setD(null); setError(''); llamar('compraFicha', { id }).then(setD).catch((e) => setError(e.message)); };
  useEffect(() => { if (id) { setQ(''); cargar(); } }, [id]);
  const prods = useMemo(() => (d?.productos || []).filter((x) => !q || x.nombre.toLowerCase().includes(q.toLowerCase())), [d, q]);
  const caros = (d?.productos || []).filter((x) => x.mas_barato).length;
  return (
    <Dialog open={!!id} onOpenChange={(o) => { if (!o) { onClose(); onCambio(); } }}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden">
        {!d ? (error ? <p className="text-sm text-destructive">{error}</p> : <Cargando />) : (
          <div className="space-y-4 min-w-0">
            <DialogHeader><DialogTitle className="break-words pr-6">{d.proveedor.nombre}</DialogTitle></DialogHeader>
            <div className="text-xs text-muted-foreground space-y-0.5">
              {d.proveedor.dias && <p>Pasa: {d.proveedor.dias}</p>}
              {d.proveedor.cuit && <p>CUIT {d.proveedor.cuit}</p>}
              {d.proveedor.nota && <p className="break-words">{d.proveedor.nota}</p>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white" onClick={() => setPedido(true)}><ShoppingBasket className="h-4 w-4" /> Armar pedido</Button>
              {d.proveedor.telefono
                ? <a href={linkWhatsApp(d.proveedor.telefono, 'Hola, ')} target="_blank" rel="noreferrer"><Button variant="outline" className="w-full gap-2"><Phone className="h-4 w-4" /> WhatsApp</Button></a>
                : isAdmin && <Button variant="outline" className="gap-2" onClick={() => { onClose(); onEditar(d.proveedor); }}><Phone className="h-4 w-4" /> Cargar WhatsApp</Button>}
            </div>
            {isAdmin && <button type="button" className="text-xs text-sky-500 underline flex items-center gap-1" onClick={() => { onClose(); onEditar(d.proveedor); }}><Pencil className="h-3 w-3" /> Editar datos del proveedor</button>}

            <div>
              <p className="text-sm font-semibold mb-1">Lo que le comprás ({d.productos.length})</p>
              {caros > 0 && <p className="text-xs text-amber-500 mb-2 flex items-start gap-1"><AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {caros} {caros === 1 ? 'producto lo conseguís' : 'productos los conseguís'} más barato en otro proveedor.</p>}
              {d.productos.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto…" className="h-9 mb-2" />}
              <div className="divide-y divide-border rounded-xl border border-border">
                {prods.map((x) => (
                  <div key={x.id} className="p-2.5 text-xs space-y-0.5">
                    <div className="flex justify-between gap-2"><span className="font-medium text-foreground break-words min-w-0">{x.nombre}</span><b className="shrink-0">{formatCurrency(x.costo)}</b></div>
                    <div className="flex justify-between gap-2 text-muted-foreground"><span>Stock {x.stock} · vendés a {formatCurrency(x.precio_venta)}</span><span className="shrink-0">{fecha(x.fecha)}</span></div>
                    {x.anterior > 0 && x.costo > x.anterior && <p className="text-rose-400">Subió de {formatCurrency(x.anterior)} (+{pct(Math.round((x.costo / x.anterior - 1) * 1000) / 10)})</p>}
                    {x.mas_barato && <p className="text-amber-500">En {x.mas_barato.proveedor} lo pagaste {formatCurrency(x.mas_barato.costo)} ({formatCurrency(x.costo - x.mas_barato.costo)} menos)</p>}
                  </div>
                ))}
                {!prods.length && <p className="p-3 text-xs text-muted-foreground">Sin productos todavía.</p>}
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold mb-1">Últimas compras</p>
              {d.compras.length ? d.compras.slice(0, 10).map((c) => (
                <div key={c.id} className="flex justify-between gap-2 text-xs py-1.5 border-b border-border/60 last:border-0">
                  <span className="min-w-0">{fecha(c.fecha)} · {PAPEL[c.papel] || c.papel}{c.numero ? ` ${c.numero}` : ''} · {c.items.length} {c.items.length === 1 ? 'producto' : 'productos'}{c.sin_precio > 0 ? <span className="text-amber-500"> · {c.sin_precio} sin precio</span> : null}</span>
                  <span className="shrink-0 font-medium">{formatCurrency(c.total)}</span>
                </div>
              )) : <p className="text-xs text-muted-foreground">Todavía no hay compras.</p>}
            </div>
          </div>
        )}
        <Pedido proveedorId={pedido ? id : null} onClose={() => setPedido(false)} />
      </DialogContent>
    </Dialog>
  );
}

// ---------- Pedido sugerido ----------
function Pedido({ proveedorId, onClose }) {
  const [d, setD] = useState(null); const [error, setError] = useState('');
  const [cant, setCant] = useState({});
  useEffect(() => {
    if (!proveedorId) return;
    setD(null); setError('');
    llamar('compraPedido', { proveedor_id: proveedorId }).then((r) => { setD(r); setCant(Object.fromEntries(r.items.map((x) => [x.id, x.cantidad]))); }).catch((e) => setError(e.message));
  }, [proveedorId]);
  const elegidos = (d?.items || []).filter((x) => Number(cant[x.id]) > 0);
  const total = elegidos.reduce((s, x) => s + x.costo * Number(cant[x.id]), 0);
  const texto = d ? [`Hola, te paso el pedido:`, '', ...elegidos.map((x) => `• ${Number(cant[x.id])} × ${x.nombre}${x.codigo ? ` (cód. ${x.codigo})` : ''}`), '', '¡Gracias!'].join('\n') : '';
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); alert('Pedido copiado'); } catch { alert(texto); } };
  return (
    <Dialog open={!!proveedorId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader><DialogTitle>Pedido{d ? ` para ${d.proveedor.nombre}` : ''}</DialogTitle></DialogHeader>
        {!d ? (error ? <p className="text-sm text-destructive">{error}</p> : <Cargando />) : d.items.length === 0 ? (
          <Vacio>No hace falta reponer nada de este proveedor: todo está por encima del stock mínimo y de lo que se vende en 2 semanas.</Vacio>
        ) : (
          <div className="space-y-3 min-w-0">
            <p className="text-xs text-muted-foreground">Sugerido para cubrir lo que se vende en 2 semanas (y nunca menos del doble del stock mínimo). Cambiá las cantidades o poné 0 para sacarlo.</p>
            <div className="divide-y divide-border rounded-xl border border-border">
              {d.items.map((x) => (
                <div key={x.id} className="p-2.5 text-xs space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground break-words">{x.nombre}</p>
                      <p className={x.bajo ? 'text-rose-400' : 'text-muted-foreground'}>Stock {x.stock}{x.minimo ? ` (mínimo ${x.minimo})` : ''} · vendiste {Math.round(x.vendido_14)} en 2 semanas</p>
                    </div>
                    <Input type="number" inputMode="numeric" min="0" value={cant[x.id] ?? ''} onChange={(e) => setCant({ ...cant, [x.id]: e.target.value })} className="h-9 w-20 text-center shrink-0" />
                  </div>
                  <p className="text-muted-foreground">Último precio {formatCurrency(x.costo)}</p>
                  {x.mas_barato && <p className="text-amber-500">Ojo: en {x.mas_barato.proveedor} lo pagaste {formatCurrency(x.mas_barato.costo)}</p>}
                </div>
              ))}
            </div>
            <p className="text-sm flex justify-between"><span className="text-muted-foreground">{elegidos.length} {elegidos.length === 1 ? 'producto' : 'productos'} · aprox.</span><b>{formatCurrency(total)}</b></p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a href={linkWhatsApp(d.proveedor.telefono, texto)} target="_blank" rel="noreferrer" className={elegidos.length ? '' : 'pointer-events-none opacity-50'}>
                <Button className="w-full gap-2 bg-emerald-600 hover:bg-emerald-500 text-white"><MessageCircle className="h-4 w-4" /> Mandar por WhatsApp</Button>
              </a>
              <Button variant="outline" onClick={copiar} disabled={!elegidos.length}>Copiar</Button>
            </div>
            {!d.proveedor.telefono && <p className="text-[11px] text-muted-foreground">Este proveedor no tiene WhatsApp cargado: se abre WhatsApp para que elijas el contacto.</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- Comparar ----------
function TabComparar() {
  const [q, setQ] = useState(''); const [varios, setVarios] = useState(true);
  const [d, setD] = useState(null); const [error, setError] = useState('');
  useEffect(() => {
    const t = setTimeout(() => { llamar('compraComparar', { q, solo_varios: varios }).then(setD).catch((e) => setError(e.message)); }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q, varios]);
  return (
    <div className="space-y-3">
      <div className="relative"><Search className="h-4 w-4 absolute left-2.5 top-3 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto o proveedor" className="pl-8 h-10" /></div>
      <div className="flex gap-1.5">
        {[[true, 'Con 2 o más proveedores'], [false, 'Todos']].map(([v, l]) => (
          <button key={l} type="button" onClick={() => setVarios(v)} className={`px-3 py-1.5 rounded-full text-xs font-medium border ${varios === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{l}</button>
        ))}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!d ? <Cargando /> : d.productos.length === 0 ? (
        <Vacio>{varios ? 'Todavía no hay productos comprados a más de un proveedor. A medida que ingreses mercadería de distintos proveedores, acá vas a ver dónde conviene cada uno.' : 'No hay compras registradas todavía.'}</Vacio>
      ) : d.productos.map((x) => (
        <div key={x.id} className="rounded-2xl border border-border bg-card p-3 space-y-2">
          <div className="flex justify-between gap-2"><p className="text-sm font-semibold break-words min-w-0">{x.nombre}</p><span className="text-xs text-muted-foreground shrink-0">vendés a {formatCurrency(x.precio_venta)}</span></div>
          <div className="grid grid-cols-2 gap-2">
            {x.proveedores.map((p, i) => (
              <div key={p.proveedor_id} className={`rounded-lg border p-2 min-w-0 ${i === 0 && x.proveedores.length > 1 ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-border bg-muted/30'}`}>
                <p className="text-xs font-semibold break-words leading-tight">{p.proveedor}</p>
                <p className={`text-base font-bold ${i === 0 && x.proveedores.length > 1 ? 'text-emerald-500' : ''}`}>{formatCurrency(p.costo)}</p>
                {i === 0 && x.proveedores.length > 1 && <p className="text-[10px] font-semibold text-emerald-500">CONVIENE</p>}
                {i > 0 && <p className="text-[10px] font-semibold text-rose-400">+{formatCurrency(p.costo - x.proveedores[0].costo)}</p>}
                <p className="text-[10px] text-muted-foreground">Compra del {fecha(p.fecha)}</p>
              </div>
            ))}
          </div>
          {x.diferencia > 0 && <p className="text-xs text-emerald-500">Comprando en {x.proveedores[0].proveedor} ahorrás {formatCurrency(x.diferencia)} por unidad ({x.pct}%).</p>}
        </div>
      ))}
    </div>
  );
}

// ---------- Aumentos ----------
function TabAumentos({ isAdmin, onCambio }) {
  const [l, setL] = useState(null); const [error, setError] = useState('');
  const [precios, setPrecios] = useState({}); const [listo, setListo] = useState({});
  const cargar = () => llamar('compraAumentos').then((r) => { setL(r.aumentos); setPrecios(Object.fromEntries(r.aumentos.map((a) => [a.id + a.proveedor, a.sugerido || a.precio_venta]))); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  const poner = async (a) => {
    try { await llamar('compraPrecioVenta', { repuesto_id: a.id, precio: precios[a.id + a.proveedor] }); setListo({ ...listo, [a.id + a.proveedor]: true }); onCambio(); }
    catch (e) { alert(e.message); }
  };
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!l) return <Cargando />;
  if (!l.length) return <Vacio>Ningún proveedor te subió precios en los últimos 45 días. Cuando una compra venga más cara que la anterior, aparece acá con el precio de venta sugerido.</Vacio>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Productos que te cobraron más caro que la compra anterior. El precio de venta no cambia solo: el sugerido mantiene la misma ganancia en % que tenías. Al cambiarlo, la etiqueta queda marcada para reimprimir.</p>
      {l.map((a) => {
        const k = a.id + a.proveedor;
        return (
          <div key={k} className="rounded-2xl border border-border bg-card p-3 space-y-2">
            <div className="flex justify-between gap-2"><p className="text-sm font-semibold break-words min-w-0">{a.nombre}</p><span className="text-xs font-bold text-rose-400 shrink-0">+{pct(a.pct)}</span></div>
            <p className="text-xs text-muted-foreground">{a.proveedor}: {formatCurrency(a.antes)} → <b className="text-foreground">{formatCurrency(a.ahora)}</b> · {fecha(a.fecha)}</p>
            <p className="text-xs">Lo vendés a {formatCurrency(a.precio_venta)}{a.ganancia != null && <span className={a.ganancia > 0 ? 'text-emerald-500' : 'text-rose-400'}> · ganás {formatCurrency(a.ganancia)} por unidad</span>}</p>
            {isAdmin && (listo[k] ? <p className="text-xs text-emerald-500 flex items-center gap-1"><Check className="h-3.5 w-3.5" /> Precio actualizado. Reimprimí la etiqueta.</p> : (
              <div className="flex items-end gap-2">
                <div className="flex-1"><Label className="text-[10px]">{a.sugerido ? 'Nuevo precio de venta (sugerido)' : 'Precio de venta'}</Label><Input type="number" inputMode="numeric" value={precios[k] ?? ''} onChange={(e) => setPrecios({ ...precios, [k]: e.target.value })} className="h-9" /></div>
                <Button size="sm" className="h-9" onClick={() => poner(a)} disabled={!(Number(precios[k]) > 0) || Number(precios[k]) === a.precio_venta}>Cambiar</Button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ---------- Compras ----------
function TabCompras({ onCambio }) {
  const [l, setL] = useState(null); const [error, setError] = useState('');
  const [completar, setCompletar] = useState(null);
  const cargar = () => llamar('compraLista').then((r) => setL(r.compras)).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!l) return <Cargando />;
  if (!l.length) return <Vacio>Todavía no hay compras. Se registran solas con cada "Ingresar mercadería".</Vacio>;
  return (
    <div className="space-y-2">
      {l.map((c) => (
        <div key={c.id} className={`rounded-2xl border p-3 space-y-1.5 ${c.sin_precio > 0 ? 'border-amber-500/50 bg-amber-500/5' : 'border-border bg-card'}`}>
          <div className="flex justify-between gap-2"><p className="text-sm font-semibold break-words min-w-0">{c.proveedor}</p><b className="text-sm shrink-0">{formatCurrency(c.total)}</b></div>
          <p className="text-xs text-muted-foreground">{fecha(c.fecha)} · {PAPEL[c.papel] || c.papel}{c.numero ? ` ${c.numero}` : ''} · {c.items.length} {c.items.length === 1 ? 'producto' : 'productos'} · cargó {c.cargado_por}</p>
          <p className="text-xs text-muted-foreground break-words">{c.items.slice(0, 4).map((i) => `${i.cantidad} × ${i.nombre}`).join(' · ')}{c.items.length > 4 ? ` · y ${c.items.length - 4} más` : ''}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {c.sin_precio > 0 && <Button size="sm" className="h-8 bg-amber-500 hover:bg-amber-400 text-black" onClick={() => setCompletar(c)}>Completar {c.sin_precio} {c.sin_precio === 1 ? 'precio' : 'precios'}</Button>}
            {c.imagen_url && <a href={c.imagen_url} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8">Ver foto</Button></a>}
          </div>
        </div>
      ))}
      <Completar compra={completar} onClose={() => setCompletar(null)} onListo={() => { setCompletar(null); cargar(); onCambio(); }} />
    </div>
  );
}

function Completar({ compra, onClose, onListo }) {
  const [p, setP] = useState({}); const [error, setError] = useState(''); const [guardando, setGuardando] = useState(false);
  useEffect(() => { setP({}); setError(''); }, [compra]);
  if (!compra) return null;
  const guardar = async () => {
    setError(''); setGuardando(true);
    try {
      const r = await llamar('compraCompletar', { id: compra.id, precios: p });
      if (r.aumentos?.length) alert(`Subieron ${r.aumentos.length}: ${r.aumentos.map((a) => `${a.nombre} +${pct(a.pct)}`).join(', ')}. Miralos en Aumentos.`);
      onListo();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };
  return (
    <Dialog open={!!compra} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Precios de la compra a {compra.proveedor}</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">Poné cuánto pagaste cada unidad (con IVA). Lo que dejes vacío queda para después.</p>
        {compra.imagen_url && <a href={compra.imagen_url} target="_blank" rel="noreferrer" className="text-xs text-sky-500 underline">Ver la foto del remito</a>}
        <div className="space-y-2">
          {compra.items.map((it, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="flex-1 min-w-0 text-xs"><p className="font-medium break-words">{it.nombre}</p><p className="text-muted-foreground">{it.cantidad} unidades</p></div>
              {it.costo > 0 ? <span className="text-xs font-medium">{formatCurrency(it.costo)}</span>
                : <Input type="number" inputMode="decimal" placeholder="$ c/u" value={p[i] ?? ''} onChange={(e) => setP({ ...p, [i]: e.target.value })} className="h-9 w-28" />}
            </div>
          ))}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button><Button className="flex-1" onClick={guardar} disabled={guardando || !Object.values(p).some((v) => Number(v) > 0)}>{guardando ? 'Guardando…' : 'Guardar precios'}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
