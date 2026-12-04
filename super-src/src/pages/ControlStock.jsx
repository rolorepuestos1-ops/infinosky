import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/format';
import { categoriasDelRubro, nombreCategoria, normalizarEAN } from '@/lib/super';
import { Loader2, CheckCircle2, ClipboardCheck, TrendingDown, Search } from 'lucide-react';

// Control diario contra el robo hormiga: el sistema elige qué contar; el empleado cuenta sin ver cuántos debería haber.
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const n = (v) => Number(String(v ?? '').replace(',', '.'));
const fmt = (x) => Number(x || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });

function Item({ x, esAdmin, onGuardado }) {
  const [v, setV] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef(null);
  const guardar = async () => {
    if (v === '' || !(n(v) >= 0)) { setError('Poné cuántos hay (0 si no hay ninguno)'); return; }
    setGuardando(true); setError('');
    try { await llamar('conteoGuardar', { repuesto_id: x.id, cantidad: v }); setV(''); onGuardado(); }
    catch (e) { setError(e.message); }
    setGuardando(false);
  };
  const hecho = x.contado != null;
  return (
    <div id={`c-${x.id}`} className={`rounded-xl border p-3 flex gap-3 ${hecho ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-border bg-card'}`}>
      {x.foto ? <img src={x.foto} alt="" className="h-14 w-14 rounded-lg bg-white object-contain border border-border shrink-0" /> : <div className="h-14 w-14 rounded-lg bg-muted shrink-0" />}
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className="font-medium break-words leading-tight">{x.nombre}</p>
        <p className="text-xs text-muted-foreground">{[x.marca, x.codigo_barras].filter(Boolean).join(' · ')}</p>
        {hecho ? (
          <div className="text-sm">
            <p className="text-emerald-400 flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Contado: {fmt(x.contado)} {x.por ? `· ${x.por}` : ''}</p>
            {esAdmin && x.diferencia != null && (
              <p className={x.diferencia < 0 ? 'text-rose-400 font-semibold' : x.diferencia > 0 ? 'text-amber-400' : 'text-muted-foreground'}>
                {x.diferencia === 0 ? 'Coincide con el sistema' : `${x.diferencia < 0 ? 'Faltan' : 'Sobran'} ${fmt(Math.abs(x.diferencia))} (el sistema decía ${fmt(x.esperado)}) · ${formatCurrency(Math.abs(x.valor))}`}
              </p>
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            <Input ref={ref} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && guardar()} placeholder="¿Cuántos hay?" inputMode="decimal" className="h-10 w-32" />
            <Button onClick={guardar} disabled={guardando} className="h-10">{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          </div>
        )}
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
}

function Resumen() {
  const [dias, setDias] = useState(7);
  const [r, setR] = useState(null);
  const [cant, setCant] = useState('');
  useEffect(() => { setR(null); llamar('conteoResumen', { dias }).then((x) => { setR(x); setCant(String(x.cantidad_diaria)); }).catch(() => {}); }, [dias]);
  if (!r) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {[7, 30, 90].map((d) => <button key={d} onClick={() => setDias(d)} className={`rounded-full border px-3 py-1 text-sm ${dias === d ? 'border-primary bg-primary/15' : 'border-border'}`}>{d} días</button>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3"><p className="text-xs text-muted-foreground">Faltó mercadería por</p><p className="text-2xl font-bold text-rose-400">{formatCurrency(r.faltante)}</p><p className="text-[11px] text-muted-foreground">a precio de costo</p></div>
        <div className="rounded-xl border border-border bg-card p-3"><p className="text-xs text-muted-foreground">Productos contados</p><p className="text-2xl font-bold">{r.contados}</p><p className="text-[11px] text-muted-foreground">{r.con_diferencia} con diferencia{r.sobrante > 0 ? ` · sobró ${formatCurrency(r.sobrante)}` : ''}</p></div>
      </div>
      {r.productos.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <p className="text-sm font-semibold flex items-center gap-1.5"><TrendingDown className="h-4 w-4 text-rose-400" /> Lo que más falta</p>
          {r.productos.map((p, i) => <p key={i} className="text-sm flex justify-between gap-2"><span className="break-words min-w-0">{p.nombre} · {fmt(p.unidades)} u.</span><b className="text-rose-400 whitespace-nowrap">{formatCurrency(p.valor)}</b></p>)}
        </div>
      )}
      {Object.keys(r.categorias).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <p className="text-sm font-semibold">Por categoría</p>
          {Object.entries(r.categorias).map(([k, v]) => <p key={k} className="text-sm flex justify-between"><span>{nombreCategoria(k) || k}</span><b>{formatCurrency(v)}</b></p>)}
        </div>
      )}
      {r.ultimos.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <p className="text-sm font-semibold">Últimos conteos</p>
          {r.ultimos.map((u) => (
            <p key={u.id} className="text-xs flex justify-between gap-2 border-b border-border/40 py-1">
              <span className="break-words min-w-0">{u.fecha.split('-').reverse().slice(0, 2).join('/')} · {u.nombre} · {u.por}</span>
              <span className={`whitespace-nowrap ${u.diferencia < 0 ? 'text-rose-400' : u.diferencia > 0 ? 'text-amber-400' : 'text-muted-foreground'}`}>{u.diferencia === 0 ? 'ok' : `${u.diferencia > 0 ? '+' : ''}${fmt(u.diferencia)}`}</span>
            </p>
          ))}
        </div>
      )}
      <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-2 text-sm">
        <span className="flex-1">Productos a contar por día</span>
        <Input value={cant} onChange={(e) => setCant(e.target.value.replace(/\D/g, ''))} className="w-16 h-9" inputMode="numeric" />
        <Button size="sm" variant="outline" onClick={() => llamar('conteoConfig', { cantidad: Number(cant) }).then((x) => setCant(String(x.cantidad)))}>Guardar</Button>
      </div>
    </div>
  );
}

export default function ControlStock() {
  const { user } = useAuth();
  const esAdmin = user?.role === 'admin';
  const verPlata = esAdmin || user?.ver_ganancias;
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('hoy');
  const [buscar, setBuscar] = useState('');
  const [error, setError] = useState('');
  const cargar = () => llamar('conteoHoy').then(setD).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  // Escanear un código: lleva al producto de la lista
  const ir = (e) => {
    e.preventDefault();
    const c = normalizarEAN(buscar.trim()); const t = buscar.trim().toLowerCase();
    const x = d?.productos.find((p) => (c && normalizarEAN(p.codigo_barras) === c) || (t.length >= 3 && p.nombre.toLowerCase().includes(t)));
    if (x) { document.getElementById(`c-${x.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => document.querySelector(`#c-${x.id} input`)?.focus(), 400); setBuscar(''); }
    else setError('Ese producto no está en el control de hoy');
  };
  return (
    <div className="space-y-4">
      <PageHeader title="Control de stock" subtitle="Cada día se cuentan unos pocos productos: así se descubre lo que falta" />
      {verPlata && (
        <div className="flex gap-2">
          {[['hoy', 'Contar hoy'], ['resumen', 'Lo que falta']].map(([k, t]) => <Button key={k} variant={tab === k ? 'default' : 'outline'} size="sm" onClick={() => setTab(k)}>{t}</Button>)}
        </div>
      )}
      {tab === 'resumen' && verPlata ? <Resumen /> : !d ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : (
        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-3">
            <ClipboardCheck className="h-6 w-6 text-primary shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">{d.hechos === d.total && d.total > 0 ? '¡Listo! Ya se contó todo lo de hoy' : `Hoy: ${d.hechos} de ${d.total} contados`}</p>
              <p className="text-xs text-muted-foreground">Contá lo que hay en góndola y en el depósito. Anotá el número real, aunque sea 0.</p>
            </div>
          </div>
          <form onSubmit={ir} className="relative">
            <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
            <Input value={buscar} onChange={(e) => { setBuscar(e.target.value); setError(''); }} placeholder="Escaneá el producto para ir directo" className="pl-9" />
          </form>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          {d.productos.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay productos con stock para controlar.</p>}
          {d.productos.map((x) => <Item key={x.id} x={x} esAdmin={esAdmin} onGuardado={cargar} />)}
        </div>
      )}
    </div>
  );
}
