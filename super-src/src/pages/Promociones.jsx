import { useEffect, useMemo, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { aplicarPromos } from '@/lib/promos';
import { Loader2, Plus, Tag, Pencil, Trash2, X, Search, Minus, Tv, Copy, ExternalLink } from 'lucide-react';

// Promociones del súper: 2x1 / 3x2, 2da unidad al X %, combos a precio fijo.
// Se aplican solas en la caja y en el autocobro; se pueden limitar a ciertos días o fechas.
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const DIAS = [['Do', 0], ['Lu', 1], ['Ma', 2], ['Mi', 3], ['Ju', 4], ['Vi', 5], ['Sá', 6]];
const DIAS_TXT = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const TIPOS = { nxm: 'Lleva y paga menos', segunda: '2da unidad con descuento', combo: 'Combo a precio fijo' };
const fechaCorta = (f) => { if (!f) return ''; const [a, m, d] = f.split('-'); return `${d}/${m}/${a.slice(2)}`; };
const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const vacio = { id: '', tipo: 'nxm', nombre: '', n: 2, m: 1, pct: 50, precio: '', productos: [], componentes: [], dias: [], desde: '', hasta: '', activa: true };

function cuando(p) {
  const partes = [];
  if (p.dias?.length) partes.push('Solo ' + p.dias.slice().sort().map((d) => DIAS_TXT[d]).join(', '));
  if (p.desde && p.hasta) partes.push(`del ${fechaCorta(p.desde)} al ${fechaCorta(p.hasta)}`);
  else if (p.desde) partes.push(`desde el ${fechaCorta(p.desde)}`);
  else if (p.hasta) partes.push(`hasta el ${fechaCorta(p.hasta)}`);
  return partes.join(' · ') || 'Todos los días';
}

function BuscarProducto({ onElegir }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [cargando, setCargando] = useState(false);
  const t = useRef(null);
  useEffect(() => {
    clearTimeout(t.current);
    if (q.trim().length < 2) { setRes([]); return; }
    t.current = setTimeout(async () => {
      setCargando(true);
      try { const r = await llamar('stockBuscar', { q: q.trim(), limite: 8 }); setRes(r.exacto ? [r.exacto] : (r.resultados || [])); } catch { setRes([]); }
      setCargando(false);
    }, 300);
  }, [q]);
  return (
    <div className="space-y-1">
      <div className="relative">
        <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscá por nombre o escaneá el código" className="pl-9" />
        {cargando && <Loader2 className="h-4 w-4 animate-spin absolute right-3 top-3 text-muted-foreground" />}
      </div>
      {res.length > 0 && (
        <div className="rounded-lg border border-border divide-y divide-border max-h-56 overflow-y-auto">
          {res.map((r) => (
            <button key={r.id} type="button" onClick={() => { onElegir({ id: r.id, nombre: r.nombre, precio_venta: Number(r.precio_venta) || 0 }); setQ(''); setRes([]); }}
              className="w-full text-left px-3 py-2 text-sm flex justify-between gap-2 hover:bg-muted/40">
              <span className="break-words min-w-0">{r.nombre}</span><b className="whitespace-nowrap">{formatCurrency(r.precio_venta)}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Editor({ inicial, productos, onCerrar, onGuardado }) {
  const [f, setF] = useState(inicial);
  const [prods, setProds] = useState(productos); // id → { nombre, precio_venta }
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const c = (x) => setF((v) => ({ ...v, ...x }));
  const agregar = (r) => {
    setProds((p) => ({ ...p, [r.id]: r }));
    if (f.tipo === 'combo') c({ componentes: f.componentes.some((x) => x.repuesto_id === r.id) ? f.componentes.map((x) => (x.repuesto_id === r.id ? { ...x, cantidad: x.cantidad + 1 } : x)) : [...f.componentes, { repuesto_id: r.id, cantidad: 1 }] });
    else if (!f.productos.includes(r.id)) c({ productos: [...f.productos, r.id] });
  };
  const suelto = f.componentes.reduce((a, x) => a + (prods[x.repuesto_id]?.precio_venta || 0) * x.cantidad, 0);

  // Ejemplo con el primer producto, calculado igual que en la caja
  const ejemplo = useMemo(() => {
    if (f.tipo === 'combo') {
      if (!f.componentes.length || !(num(f.precio) > 0)) return null;
      const r = aplicarPromos(f.componentes.map((x) => ({ repuesto_id: x.repuesto_id, cantidad: x.cantidad, precio_unitario: prods[x.repuesto_id]?.precio_venta || 0 })), [{ id: 'x', nombre: '', tipo: 'combo', precio: num(f.precio), componentes: f.componentes }]);
      return `Suelto sale ${formatCurrency(suelto)} · con el combo paga ${formatCurrency(suelto - r.descuento)} (ahorra ${formatCurrency(r.descuento)})`;
    }
    const id = f.productos[0]; const pv = prods[id]?.precio_venta || 0;
    if (!id || !pv) return null;
    const n = f.tipo === 'segunda' ? 2 : Number(f.n);
    const r = aplicarPromos([{ repuesto_id: id, cantidad: n, precio_unitario: pv }], [{ id: 'x', nombre: '', tipo: f.tipo, n: Number(f.n), m: Number(f.m), pct: num(f.pct), productos: [id] }]);
    return `Ejemplo: lleva ${n} de ${formatCurrency(pv)} → paga ${formatCurrency(pv * n - r.descuento)} en vez de ${formatCurrency(pv * n)}`;
  }, [f, prods, suelto]);

  const guardar = async () => {
    setGuardando(true); setError('');
    try {
      await llamar('promoGuardar', { ...f, n: Number(f.n), m: Number(f.m), pct: num(f.pct), precio: num(f.precio) });
      onGuardado();
    } catch (e) { setError(e.message); }
    setGuardando(false);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{f.id ? 'Editar promoción' : 'Nueva promoción'}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(TIPOS).map(([k, t]) => (
              <button key={k} type="button" onClick={() => c({ tipo: k })}
                className={`rounded-lg border px-2 py-2 text-xs font-medium ${f.tipo === k ? 'border-primary bg-primary/15 text-foreground' : 'border-border text-muted-foreground'}`}>{t}</button>
            ))}
          </div>

          {f.tipo === 'nxm' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {[[2, 1], [3, 2], [4, 3], [6, 5]].map(([n, m]) => (
                  <button key={n} type="button" onClick={() => c({ n, m })} className={`rounded-full border px-3 py-1 text-sm ${Number(f.n) === n && Number(f.m) === m ? 'border-primary bg-primary/15' : 'border-border'}`}>{n}x{m}</button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-sm">Lleva <Input className="w-16" inputMode="numeric" value={f.n} onChange={(e) => c({ n: e.target.value.replace(/\D/g, '') })} /> y paga <Input className="w-16" inputMode="numeric" value={f.m} onChange={(e) => c({ m: e.target.value.replace(/\D/g, '') })} /></div>
              <p className="text-xs text-muted-foreground">Si elegís varios productos, se pueden mezclar (ej. 3x2 en yogures de cualquier sabor). Se regala el más barato.</p>
            </div>
          )}
          {f.tipo === 'segunda' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {[50, 70, 80, 100].map((p) => (
                  <button key={p} type="button" onClick={() => c({ pct: p })} className={`rounded-full border px-3 py-1 text-sm ${num(f.pct) === p ? 'border-primary bg-primary/15' : 'border-border'}`}>{p} %</button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-sm">La 2da unidad con <Input className="w-20" inputMode="decimal" value={f.pct} onChange={(e) => c({ pct: e.target.value })} /> % de descuento</div>
              <p className="text-xs text-muted-foreground">El descuento va sobre la unidad más barata de cada par.</p>
            </div>
          )}

          <div className="space-y-2">
            <Label>{f.tipo === 'combo' ? 'Productos del combo' : 'Productos de la promo'}</Label>
            <BuscarProducto onElegir={agregar} />
            {f.tipo === 'combo' ? (
              <div className="space-y-1">
                {f.componentes.map((x) => (
                  <div key={x.repuesto_id} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-sm">
                    <span className="flex-1 min-w-0 break-words">{prods[x.repuesto_id]?.nombre || 'Producto'}</span>
                    <button type="button" onClick={() => c({ componentes: f.componentes.map((y) => (y.repuesto_id === x.repuesto_id ? { ...y, cantidad: Math.max(1, y.cantidad - 1) } : y)) })} className="h-7 w-7 rounded border border-border flex items-center justify-center"><Minus className="h-3 w-3" /></button>
                    <b className="w-5 text-center">{x.cantidad}</b>
                    <button type="button" onClick={() => c({ componentes: f.componentes.map((y) => (y.repuesto_id === x.repuesto_id ? { ...y, cantidad: y.cantidad + 1 } : y)) })} className="h-7 w-7 rounded border border-border flex items-center justify-center"><Plus className="h-3 w-3" /></button>
                    <button type="button" onClick={() => c({ componentes: f.componentes.filter((y) => y.repuesto_id !== x.repuesto_id) })} className="text-muted-foreground"><X className="h-4 w-4" /></button>
                  </div>
                ))}
                {f.componentes.length > 0 && <p className="text-xs text-muted-foreground">Suelto sale {formatCurrency(suelto)}</p>}
                <div className="flex items-center gap-2 text-sm pt-1">Precio del combo $ <Input className="w-32" inputMode="decimal" value={f.precio} onChange={(e) => c({ precio: e.target.value })} /></div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {f.productos.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs max-w-full">
                    <span className="break-words min-w-0">{prods[id]?.nombre || 'Producto'}</span>
                    <button type="button" onClick={() => c({ productos: f.productos.filter((y) => y !== id) })}><X className="h-3 w-3" /></button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {ejemplo && <p className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-sm text-emerald-300">{ejemplo}</p>}

          <div className="space-y-2">
            <Label>¿Qué días? <span className="text-xs text-muted-foreground font-normal">(ninguno marcado = todos)</span></Label>
            <div className="flex gap-1.5">
              {DIAS.map(([t, d]) => (
                <button key={d} type="button" onClick={() => c({ dias: f.dias.includes(d) ? f.dias.filter((x) => x !== d) : [...f.dias, d] })}
                  className={`h-9 w-9 rounded-full border text-xs font-semibold ${f.dias.includes(d) ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground'}`}>{t}</button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label className="text-xs">Desde (opcional)</Label><Input type="date" value={f.desde} onChange={(e) => c({ desde: e.target.value })} /></div>
              <div><Label className="text-xs">Hasta (opcional)</Label><Input type="date" value={f.hasta} onChange={(e) => c({ hasta: e.target.value })} /></div>
            </div>
          </div>

          <div><Label className="text-xs">Nombre (opcional, se arma solo)</Label><Input value={f.nombre} onChange={(e) => c({ nombre: e.target.value })} placeholder="Ej: Martes 2x1 en gaseosas" /></div>

          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onCerrar}>Cancelar</Button>
            <Button className="flex-1" onClick={guardar} disabled={guardando}>{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Link secreto para el televisor del local (pantalla de ofertas que pasa sola)
function PantallaTV() {
  const [d, setD] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const pedir = (nuevo) => llamar('tvLink', { nuevo }).then(setD).catch(() => {});
  const url = d ? `${window.location.origin}/tv?t=${d.token}` : '';
  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-2">
      <p className="font-semibold flex items-center gap-2"><Tv className="h-4 w-4 text-primary" /> Pantalla para el televisor del local</p>
      <p className="text-sm text-muted-foreground">Un televisor o monitor con el navegador abierto en este link muestra solas las promos de hoy, los combos y las ofertas por vencimiento. Se actualiza sola: no hay que tocar nada.</p>
      {!d ? <Button variant="outline" onClick={() => pedir(false)} className="gap-2"><Tv className="h-4 w-4" /> Ver el link de la pantalla</Button> : (
        <div className="space-y-2">
          <p className="text-xs break-all rounded-lg bg-muted px-3 py-2">{url}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { navigator.clipboard?.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000); }} className="gap-1"><Copy className="h-3.5 w-3.5" /> {copiado ? 'Copiado' : 'Copiar'}</Button>
            <a href={url} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="gap-1"><ExternalLink className="h-3.5 w-3.5" /> Abrir</Button></a>
            <Button size="sm" variant="ghost" onClick={() => { if (confirm('El link viejo deja de andar. ¿Hacer uno nuevo?')) pedir(true); }}>Cambiar link</Button>
          </div>
          <p className="text-xs text-muted-foreground">Hoy muestra {d.cantidad} {d.cantidad === 1 ? 'oferta' : 'ofertas'}. En el televisor, tocá la pantalla una vez para que quede a pantalla completa.</p>
        </div>
      )}
    </div>
  );
}

export default function Promociones() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [editar, setEditar] = useState(null);
  const cargar = () => llamar('promoLista').then(setDatos).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  const prods = datos?.productos || {};
  const nombresDe = (p) => (p.tipo === 'combo' ? (p.componentes || []).map((x) => `${x.cantidad > 1 ? x.cantidad + ' ' : ''}${prods[x.repuesto_id]?.nombre || '?'}`) : (p.productos || []).map((id) => prods[id]?.nombre || '?'));

  const activar = async (p, v) => { setDatos((d) => ({ ...d, promos: d.promos.map((x) => (x.id === p.id ? { ...x, activa: v } : x)) })); await llamar('promoActivar', { id: p.id, activa: v }).catch(() => {}); cargar(); };
  const borrar = async (p) => { if (!confirm(`¿Borrar la promoción "${p.nombre}"?`)) return; await llamar('promoBorrar', { id: p.id }); cargar(); };

  return (
    <div className="space-y-4">
      <PageHeader title="Promociones" subtitle="2x1, 2da unidad y combos: se aplican solas en la caja y en el autocobro" />
      <Button onClick={() => setEditar({ ...vacio })} className="gap-2"><Plus className="h-4 w-4" /> Nueva promoción</Button>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!datos ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : datos.promos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">
          <Tag className="h-8 w-8 mx-auto mb-2 opacity-60" />
          Todavía no hay promociones. Creá la primera: por ejemplo un 2x1 en gaseosas los martes o un combo fernet + coca.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {datos.promos.map((p) => (
            <div key={p.id} className={`rounded-xl border p-4 space-y-2 ${p.activa ? 'border-border bg-card' : 'border-border/50 bg-card/50 opacity-70'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{p.nombre}</p>
                  <p className="text-xs text-muted-foreground">{TIPOS[p.tipo]}{p.tipo === 'combo' ? ` · ${formatCurrency(p.precio)}` : ''}</p>
                </div>
                <Switch checked={!!p.activa} onCheckedChange={(v) => activar(p, v)} />
              </div>
              <p className="text-sm text-muted-foreground break-words">{nombresDe(p).join(' · ')}</p>
              <p className="text-xs">{cuando(p)} · {p.activa ? (p.hoy ? <span className="text-emerald-400 font-semibold">rige hoy</span> : <span className="text-muted-foreground">hoy no rige</span>) : <span className="text-muted-foreground">pausada</span>}</p>
              <p className="text-xs text-muted-foreground">Últimos 30 días: {p.uso.ventas} {p.uso.ventas === 1 ? 'venta' : 'ventas'}{p.uso.descuento > 0 ? ` · descontado ${formatCurrency(p.uso.descuento)}` : ''}</p>
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditar({ ...vacio, ...p, precio: p.precio ? String(p.precio) : '', dias: p.dias || [], productos: p.productos || [], componentes: p.componentes || [] })}><Pencil className="h-3.5 w-3.5" /> Editar</Button>
                <Button size="sm" variant="ghost" className="gap-1 text-rose-400" onClick={() => borrar(p)}><Trash2 className="h-3.5 w-3.5" /> Borrar</Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <PantallaTV />
      {editar && <Editor inicial={editar} productos={prods} onCerrar={() => setEditar(null)} onGuardado={() => { setEditar(null); cargar(); }} />}
    </div>
  );
}
