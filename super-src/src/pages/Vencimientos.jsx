import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { categoriasDelRubro, nombreCategoria } from '@/lib/super';
import { Loader2, AlertTriangle, CalendarClock, Tag, Trash2, Check, Settings2, X } from 'lucide-react';

// Vencimientos: lo que hay que retirar hoy, lo que conviene poner en oferta y los días de aviso por categoría.
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const fecha = (f) => { const [a, m, d] = f.split('-'); return `${d}/${m}/${a.slice(2)}`; };
const cant = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });
const cuando = (d) => (d < 0 ? `Venció hace ${-d} día${d === -1 ? '' : 's'}` : d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${d} días`);

function Lote({ l, isAdmin, onHecho }) {
  const [abrir, setAbrir] = useState(null); // 'retirar' | 'oferta'
  const [pct, setPct] = useState(30); const [hasta, setHasta] = useState(l.dias >= 0 ? l.fecha : '');
  const [error, setError] = useState(''); const [trabajando, setTrabajando] = useState(false);
  const hacer = async (f, p) => {
    setError(''); setTrabajando(true);
    try { await llamar(f, { repuesto_id: l.repuesto_id, ...p }); setAbrir(null); onHecho(); } catch (e) { setError(e.message); } finally { setTrabajando(false); }
  };
  const precioOferta = Math.max(10, Math.round((l.oferta?.precio_anterior || l.precio) * (1 - pct / 100) / 10) * 10);
  return (
    <div className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium leading-tight">{l.nombre}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{nombreCategoria(l.categoria) || 'Otros'} · quedan ~{cant(l.cantidad)} · vence {fecha(l.fecha)}</p>
          {l.oferta && <p className="text-xs text-amber-600 mt-0.5">En oferta −{l.oferta.porcentaje}%: {formatCurrency(l.oferta.precio)} (antes {formatCurrency(l.oferta.precio_anterior)}) hasta {fecha(l.oferta.hasta)}</p>}
        </div>
        <span className={`shrink-0 text-xs font-semibold px-2 py-1 rounded-md ${l.dias < 0 ? 'bg-rose-500/15 text-rose-500' : l.dias <= 1 ? 'bg-orange-500/15 text-orange-500' : 'bg-amber-500/15 text-amber-600'}`}>{cuando(l.dias)}</span>
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {isAdmin && l.dias >= 0 && !l.oferta && <Button size="sm" variant="outline" className="h-8 gap-1 border-amber-500/50 text-amber-600" onClick={() => setAbrir('oferta')}><Tag className="h-3.5 w-3.5" /> Poner en oferta</Button>}
        {isAdmin && l.oferta && <Button size="sm" variant="ghost" className="h-8 gap-1" disabled={trabajando} onClick={() => hacer('vencQuitarOferta')}><X className="h-3.5 w-3.5" /> Quitar oferta</Button>}
        <Button size="sm" variant={l.dias < 0 ? 'default' : 'outline'} className="h-8 gap-1" onClick={() => setAbrir('retirar')}><Check className="h-3.5 w-3.5" /> Ya lo revisé</Button>
      </div>
      {error && <p className="text-xs text-rose-500 mt-1">{error}</p>}

      <Dialog open={abrir === 'retirar'} onOpenChange={(o) => !o && setAbrir(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{l.nombre}</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Lote que vence el {fecha(l.fecha)} · según el sistema quedan ~{cant(l.cantidad)}.</p>
          <Button className="h-11 gap-2 bg-rose-600 hover:bg-rose-500" disabled={trabajando} onClick={() => hacer('vencRetirado', { fecha: l.fecha, baja: true, cantidad: l.cantidad })}>
            <Trash2 className="h-4 w-4" /> Lo tiré: dar de baja {cant(l.cantidad)}
          </Button>
          <Button variant="outline" className="h-11" disabled={trabajando} onClick={() => hacer('vencRetirado', { fecha: l.fecha, baja: false })}>Ya no quedaba (se vendió): sacar del aviso</Button>
          <p className="text-[11px] text-muted-foreground">Si tiraste otra cantidad, dala de baja desde Productos → Baja.</p>
        </DialogContent>
      </Dialog>

      <Dialog open={abrir === 'oferta'} onOpenChange={(o) => !o && setAbrir(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Oferta: {l.nombre}</DialogTitle></DialogHeader>
          <div className="flex gap-2">{[20, 30, 40, 50].map((x) => <button key={x} type="button" onClick={() => setPct(x)} className={`flex-1 h-11 rounded-lg border font-semibold ${pct === x ? 'border-amber-500 bg-amber-500 text-white' : 'border-border'}`}>−{x}%</button>)}</div>
          <p className="text-center"><span className="text-muted-foreground line-through mr-2">{formatCurrency(l.precio)}</span><span className="text-2xl font-bold">{formatCurrency(precioOferta)}</span></p>
          <label className="text-sm">Hasta<Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="mt-1" /></label>
          <p className="text-[11px] text-muted-foreground">Ese día a la noche vuelve solo al precio anterior. Acordate de cambiar la etiqueta de la góndola: Productos → Etiquetas → "Precio cambiado".</p>
          <Button className="h-11" disabled={trabajando || !hasta} onClick={() => hacer('vencOferta', { porcentaje: pct, hasta })}>{trabajando && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Poner a {formatCurrency(precioOferta)}</Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Avisos({ cats, onGuardado }) {
  const [f, setF] = useState(cats); const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  useEffect(() => setF(cats), [cats]);
  const guardar = async () => {
    setError(''); setMsg('');
    try { const r = await llamar('vencConfig', { categorias: f }); onGuardado(r.categorias); setMsg('Guardado'); setTimeout(() => setMsg(''), 2000); } catch (e) { setError(e.message); }
  };
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="font-semibold">Avisos por categoría</p>
      <p className="text-xs text-muted-foreground mb-2">Cuántos días antes avisar, y si al ingresar mercadería se pide la fecha con la cámara.</p>
      <div className="divide-y divide-border">
        {Object.entries(categoriasDelRubro()).map(([k, n]) => f[k] && (
          <div key={k} className="py-2 grid grid-cols-[1fr_4.5rem_auto] items-center gap-3 text-sm">
            <span>{n}</span>
            <Input inputMode="numeric" value={f[k].dias} onChange={(e) => setF({ ...f, [k]: { ...f[k], dias: e.target.value.replace(/\D/g, '') } })} className="h-9 text-center" />
            <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={f[k].pedir} onCheckedChange={(v) => setF({ ...f, [k]: { ...f[k], pedir: v } })} /> Pedir</label>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 mt-3"><Button onClick={guardar}>Guardar</Button>{msg && <span className="text-sm text-emerald-500">{msg}</span>}{error && <span className="text-sm text-rose-500">{error}</span>}</div>
    </div>
  );
}

export default function Vencimientos() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [d, setD] = useState(null); const [error, setError] = useState(''); const [verAvisos, setVerAvisos] = useState(false);
  const cargar = () => llamar('vencLista').then((r) => { setD(r); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { cargar(); }, []);
  const lotes = d?.lotes || [];
  const retirar = lotes.filter((l) => l.dias <= 0);
  const pronto = lotes.filter((l) => l.dias > 0);
  return (
    <div>
      <PageHeader title="Vencimientos" subtitle="Lo que hay que retirar y lo que conviene vender ya"
        action={isAdmin && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setVerAvisos(!verAvisos)}><Settings2 className="h-4 w-4" /> Días de aviso</Button>} />
      {error && <p className="text-sm text-rose-500 mb-3">{error}</p>}
      {!d && !error && <Loader2 className="h-5 w-5 animate-spin" />}
      {d && (
        <div className="space-y-4">
          {verAvisos && isAdmin && <Avisos cats={d.categorias} onGuardado={(c) => { setD({ ...d, categorias: c }); cargar(); }} />}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3"><p className="text-[11px] text-rose-500 uppercase">Retirar hoy</p><p className="text-2xl font-bold">{retirar.length}</p></div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"><p className="text-[11px] text-amber-600 uppercase">Por vencer</p><p className="text-2xl font-bold">{pronto.length}</p></div>
          </div>
          {retirar.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-card px-4">
              <p className="pt-3 font-semibold flex items-center gap-2 text-rose-500"><AlertTriangle className="h-4 w-4" /> Retirar de la góndola</p>
              <div className="divide-y divide-border">{retirar.map((l) => <Lote key={l.repuesto_id + l.fecha} l={l} isAdmin={isAdmin} onHecho={cargar} />)}</div>
            </div>
          )}
          <div className="rounded-xl border border-border bg-card px-4">
            <p className="pt-3 font-semibold flex items-center gap-2"><CalendarClock className="h-4 w-4 text-amber-500" /> Por vencer</p>
            {!pronto.length && <p className="text-sm text-muted-foreground py-4">Nada por vencer dentro de los días de aviso.</p>}
            <div className="divide-y divide-border">{pronto.map((l) => <Lote key={l.repuesto_id + l.fecha} l={l} isAdmin={isAdmin} onHecho={cargar} />)}</div>
          </div>
          <p className="text-xs text-muted-foreground">"Quedan" es una estimación: el sistema supone que se vende primero lo que vence antes. Las fechas se cargan al ingresar mercadería (con la cámara o a mano).</p>
        </div>
      )}
    </div>
  );
}
