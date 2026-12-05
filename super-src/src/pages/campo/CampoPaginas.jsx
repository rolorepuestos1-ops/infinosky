import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAuth } from '@/lib/AuthContext';
import { c, useCampo, describir, num, plata, fecha, fechaLarga, diasHasta } from '@/lib/campo';
import { Loader2, Plus, ChevronRight, Pencil, CloudRain } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';
const sel = 'w-full rounded-md border border-border bg-background px-2 h-10 text-sm';
const Cargando = () => <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
const MESES = ['Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun'];

function SelectorCampana({ d, campana, setCampana }) {
  if (!d || d.campanas.length < 2) return null;
  return <select value={campana || d.campana} onChange={(e) => setCampana(e.target.value)} className="rounded-md border border-border bg-background px-2 h-9 text-sm">{d.campanas.map((x) => <option key={x}>{x}</option>)}</select>;
}

// ---------------- Campos y lotes ----------------
export function CampoLotes() {
  const { user } = useAuth(); const admin = user?.role === 'admin';
  const [campana, setCampana] = useState('');
  const { d, error, cargar } = useCampo(campana);
  const [ed, setEd] = useState(null); const [edC, setEdC] = useState(null); const [ver, setVer] = useState(null); const [err, setErr] = useState('');
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <Cargando />;
  const guardarLote = async () => { setErr(''); try { await c('campoLoteGuardar', ed); setEd(null); cargar(); } catch (e) { setErr(e.message); } };
  const guardarCampo = async () => { setErr(''); try { await c('campoCampoGuardar', edC); setEdC(null); cargar(); } catch (e) { setErr(e.message); } };
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Campos y lotes</h1><SelectorCampana d={d} campana={campana} setCampana={setCampana} /></div>
      {admin && <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => setEdC({ nombre: '', localidad: '', renspa: '', ha: '' })}><Plus className="h-4 w-4" /> Campo</Button>{d.campos.length > 0 && <Button size="sm" onClick={() => setEd({ campo_id: d.campos[0].id, nombre: '', ha: '', uso: 'cultivo', propio: true, arrendamiento: '' })}><Plus className="h-4 w-4" /> Lote</Button>}</div>}
      {d.campos.length === 0 && <p className="text-muted-foreground">Empezá cargando un campo (establecimiento) y después sus lotes y potreros.</p>}
      {d.campos.map((cp) => { const ls = d.lotes.filter((l) => l.campo_id === cp.id); return (
        <div key={cp.id} className="space-y-2">
          <div className="flex items-center gap-2"><p className="font-semibold flex-1">{cp.nombre} <span className="text-sm font-normal text-muted-foreground">· {num(ls.reduce((a, l) => a + l.ha, 0), 0)} ha{cp.localidad ? ` · ${cp.localidad}` : ''}</span></p>{admin && <button onClick={() => setEdC(cp)}><Pencil className="h-4 w-4 text-muted-foreground" /></button>}</div>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border">
            {ls.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">Sin lotes</p>}
            {ls.map((l) => { const e = d.saldos.estado[l.id]; const m = d.saldos.margen[l.id] || {}; return (
              <button key={l.id} onClick={() => setVer(l)} className="w-full text-left px-3 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0"><p className="text-sm font-medium">{l.nombre} <span className="text-muted-foreground font-normal">· {num(l.ha, 0)} ha</span></p>
                  <p className="text-xs text-muted-foreground">{e && e.campana === d.campana ? `${e.cultivo} sembrado ${fecha(e.siembra)}${e.cosecha ? ` · cosechado ${fecha(e.cosecha)}` : ''}` : d.usos[l.uso]}{!l.propio ? ' · alquilado' : ''}</p></div>
                {m.costos > 0 && <span className="text-xs text-muted-foreground whitespace-nowrap">{plata(m.costos / l.ha)}/ha</span>}
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>); })}
          </div>
        </div>); })}
      {ver && <LoteDetalle l={ver} d={d} admin={admin} onCerrar={() => setVer(null)} onEditar={() => { setEd(ver); setVer(null); }} />}
      {edC && (
        <Dialog open onOpenChange={(o) => !o && setEdC(null)}><DialogContent><DialogHeader><DialogTitle>{edC.id ? edC.nombre : 'Campo nuevo'}</DialogTitle></DialogHeader>
          <Input value={edC.nombre} onChange={(e) => setEdC({ ...edC, nombre: e.target.value })} placeholder="Nombre del campo (ej: La Esperanza)" />
          <Input value={edC.localidad} onChange={(e) => setEdC({ ...edC, localidad: e.target.value })} placeholder="Localidad / partido" />
          <Input value={edC.renspa} onChange={(e) => setEdC({ ...edC, renspa: e.target.value })} placeholder="RENSPA (opcional)" />
          {err && <p className="text-sm text-rose-400">{err}</p>}
          <DialogFooter><Button className="w-full" onClick={guardarCampo}>Guardar</Button></DialogFooter></DialogContent></Dialog>
      )}
      {ed && (
        <Dialog open onOpenChange={(o) => !o && setEd(null)}><DialogContent><DialogHeader><DialogTitle>{ed.id ? ed.nombre : 'Lote nuevo'}</DialogTitle></DialogHeader>
          {d.campos.length > 1 && <select value={ed.campo_id} onChange={(e) => setEd({ ...ed, campo_id: e.target.value })} className={sel}>{d.campos.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>}
          <div className="grid grid-cols-2 gap-2"><Input value={ed.nombre} onChange={(e) => setEd({ ...ed, nombre: e.target.value })} placeholder="Nombre (ej: Lote 3)" /><Input value={ed.ha} onChange={(e) => setEd({ ...ed, ha: e.target.value })} inputMode="decimal" placeholder="Hectáreas" /></div>
          <select value={ed.uso} onChange={(e) => setEd({ ...ed, uso: e.target.value })} className={sel}>{Object.entries(d.usos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!ed.propio} onChange={(e) => setEd({ ...ed, propio: !e.target.checked })} className="h-4 w-4" /> Es alquilado</label>
          {!ed.propio && <Input value={ed.arrendamiento} onChange={(e) => setEd({ ...ed, arrendamiento: e.target.value })} placeholder="Alquiler (ej: 10 qq de soja por ha)" />}
          {err && <p className="text-sm text-rose-400">{err}</p>}
          <DialogFooter><Button className="w-full" onClick={guardarLote}>Guardar</Button></DialogFooter></DialogContent></Dialog>
      )}
    </div>
  );
}

function LoteDetalle({ l, d, admin, onCerrar, onEditar }) {
  const [regs, setRegs] = useState(null);
  useEffect(() => { c('campoRegistros', { lote_id: l.id }).then((r) => setRegs(r.registros)).catch(() => setRegs([])); }, [l.id]);
  const m = d.saldos.margen[l.id] || { costos: 0, ingresos: 0, kg: 0 };
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>{l.nombre} · {num(l.ha, 0)} ha</DialogTitle></DialogHeader>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-muted/40 p-2"><p className="font-bold">{plata(m.costos / l.ha)}</p><p className="text-[11px] text-muted-foreground">Costo por ha</p></div>
          <div className="rounded-xl bg-muted/40 p-2"><p className="font-bold">{m.kg ? num(m.kg / l.ha, 0) : '—'}</p><p className="text-[11px] text-muted-foreground">Rinde kg/ha</p></div>
          <div className="rounded-xl bg-muted/40 p-2"><p className={`font-bold ${m.ingresos - m.costos < 0 ? 'text-rose-400' : ''}`}>{m.ingresos ? plata((m.ingresos - m.costos) / l.ha) : '—'}</p><p className="text-[11px] text-muted-foreground">Margen por ha</p></div>
        </div>
        {(d.tareas || []).filter((t) => t.lote_id === l.id).length > 0 && (
          <div className="rounded-xl border border-border p-2 space-y-1">
            <p className="text-sm font-semibold">Para hacer en este lote</p>
            {(d.tareas || []).filter((t) => t.lote_id === l.id).map((t) => <p key={t.id} className="text-sm">• {t.titulo}{t.vence ? <span className="text-xs text-muted-foreground"> · {fecha(t.vence)}</span> : null}{t.asignado ? <span className="text-xs text-muted-foreground"> · {t.asignado}</span> : null}</p>)}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Campaña {d.campana}. Los insumos se cuentan al precio de la última compra.{!l.propio && l.arrendamiento ? ` Alquiler: ${l.arrendamiento} (cargalo como gasto del lote).` : ''}</p>
        <p className="font-semibold text-sm">Historial del lote</p>
        {!regs ? <Loader2 className="h-5 w-5 animate-spin" /> : regs.length === 0 ? <p className="text-sm text-muted-foreground">Sin registros</p> : (
          <div className="divide-y divide-border text-sm">{regs.map((r) => <div key={r.id} className={`py-2 ${r.anulado ? 'line-through opacity-50' : ''}`}><span className="text-muted-foreground">{fechaLarga(r.fecha)}</span> · {describir(r, d.categorias)}{r.costo ? <span className="text-muted-foreground"> · {plata(r.costo)}</span> : null}{r.contratista ? <small className="block text-muted-foreground">{r.contratista}</small> : null}</div>)}</div>
        )}
        <DialogFooter className="gap-2">{admin && <Button variant="outline" onClick={onEditar}>Editar lote</Button>}<Button asChild><Link to="/campo/nuevo">Anotar algo</Link></Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Hacienda ----------------
export function CampoHacienda() {
  const { d, error, cargar } = useCampo();
  const [regs, setRegs] = useState([]);
  useEffect(() => { c('campoRegistros', { tipo: ['hacienda', 'sanidad', 'caravanas'] }).then((r) => setRegs(r.registros)).catch(() => {}); }, [d]);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <Cargando />;
  const S = d.saldos;
  const proximas = S.avisos.filter((a) => a.tipo === 'sanidad' || a.tipo === 'caravanas');
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold tracking-tight">Hacienda</h1><Button size="sm" asChild><Link to="/campo/nuevo?tipo=hacienda"><Plus className="h-4 w-4" /> Movimiento</Link></Button></div>
      {d.campos.map((cp) => { const h = S.hacienda[cp.id] || {}; const tot = Object.values(h).reduce((a, b) => a + b, 0); if (!tot && d.campos.length > 1) return null; return (
        <div key={cp.id} className="rounded-2xl border border-border bg-card p-4">
          <div className="flex justify-between mb-2"><p className="font-semibold">{cp.nombre}</p><p className="font-bold">{tot} cabezas</p></div>
          {tot === 0 ? <p className="text-sm text-muted-foreground">Sin hacienda. Empezá con un "Recuento" por categoría.</p> : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">{Object.entries(d.categorias).filter(([k]) => h[k]).map(([k, v]) => <div key={k} className={`rounded-xl p-2 text-center ${h[k] < 0 ? 'bg-rose-500/15' : 'bg-muted/40'}`}><p className="text-lg font-bold">{h[k]}</p><p className="text-[11px] text-muted-foreground">{v}</p></div>)}</div>
          )}
        </div>); })}
      <div className="grid grid-cols-3 gap-2">
        <Button variant="outline" asChild><Link to="/campo/nuevo?tipo=sanidad">Sanidad</Link></Button>
        <Button variant="outline" asChild><Link to="/campo/nuevo?tipo=caravanas">Caravanas</Link></Button>
        <Button variant="outline" asChild><Link to="/campo/nuevo?tipo=pastoreo">Pastoreo</Link></Button>
      </div>
      {proximas.length > 0 && <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2"><p className="font-semibold text-amber-300">Próximo</p>{proximas.map((a) => (
        <div key={a.tipo + a.id} className="flex items-center gap-2 text-sm"><span className="flex-1">{a.texto} · {diasHasta(a.fecha) < 0 ? <span className="text-rose-400">venció</span> : `${fecha(a.fecha)}`}</span>{a.tipo === 'caravanas' && <Button size="sm" variant="outline" onClick={async () => { await c('campoDeclarado', { id: a.id }); cargar(); }}>Ya lo declaré</Button>}</div>
      ))}</div>}
      <div><p className="font-semibold mb-2">Movimientos y sanidad</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">
        {regs.slice(0, 60).map((r) => <div key={r.id} className={`px-3 py-2 ${r.anulado ? 'line-through opacity-50' : ''}`}><span className="text-muted-foreground">{fecha(r.fecha)}</span> · {describir(r, d.categorias)}{r.causa ? ` · ${r.causa}` : ''}{r.contraparte ? ` · ${r.contraparte}` : ''}</div>)}
        {regs.length === 0 && <p className="px-3 py-3 text-muted-foreground">Sin movimientos</p>}
      </div></div>
    </div>
  );
}

// ---------------- Lluvias ----------------
export function CampoLluvias() {
  const [campana, setCampana] = useState('');
  const { d, error } = useCampo(campana);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <Cargando />;
  const [a1] = d.campana.split('/').map(Number);
  const mesesCamp = MESES.map((m, i) => { const mes = i < 6 ? i + 7 : i - 5; const y = i < 6 ? a1 : a1 + 1; return [m, `${y}-${String(mes).padStart(2, '0')}`]; });
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Lluvias</h1><div className="flex gap-2"><SelectorCampana d={d} campana={campana} setCampana={setCampana} /><Button size="sm" asChild><Link to="/campo/nuevo?tipo=lluvia"><Plus className="h-4 w-4" /> Lluvia</Link></Button></div></div>
      {d.campos.map((cp) => { const ll = d.saldos.lluvia[cp.id] || {}; const max = Math.max(1, ...mesesCamp.map(([, k]) => ll.meses?.[k] || 0)); return (
        <div key={cp.id} className="rounded-2xl border border-border bg-card p-4">
          <div className="flex justify-between mb-3"><p className="font-semibold">{cp.nombre}</p><p className="font-bold flex items-center gap-1"><CloudRain className="h-4 w-4 text-sky-400" />{num(ll.campana || 0, 0)} mm en la campaña</p></div>
          <div className="flex items-end gap-1 h-36">{mesesCamp.map(([m, k]) => { const v = ll.meses?.[k] || 0; return (
            <div key={k} className="flex-1 flex flex-col items-center justify-end h-full"><span className="text-[10px] text-muted-foreground">{v ? num(v, 0) : ''}</span><div className="w-full rounded-t bg-sky-500/70" style={{ height: `${(v / max) * 80}%`, minHeight: v ? 3 : 0 }} /><span className="text-[10px] mt-1">{m}</span></div>
          ); })}</div>
        </div>); })}
    </div>
  );
}

// ---------------- Galpón ----------------
export function CampoGalpon() {
  const { d, error, cargar } = useCampo();
  const [ed, setEd] = useState(null); const [err, setErr] = useState('');
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <Cargando />;
  const guardar = async () => { setErr(''); try { await c('campoInsumoGuardar', ed); setEd(null); cargar(); } catch (e) { setErr(e.message); } };
  const grupos = Object.entries(d.tipos_insumo).map(([k, v]) => [v, d.insumos.filter((i) => i.tipo === k)]).filter(([, l]) => l.length);
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Galpón</h1><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setEd({ nombre: '', tipo: 'agroquimico', unidad: 'L', costo: '', minimo: '' })}><Plus className="h-4 w-4" /> Insumo</Button><Button size="sm" asChild><Link to="/campo/nuevo?tipo=compra_insumo">Compra</Link></Button></div></div>
      <p className="text-sm text-muted-foreground">El stock baja solo cuando anotás una aplicación, fertilización o sanidad con ese producto.</p>
      {grupos.length === 0 && <p className="text-muted-foreground">Cargá los insumos que tenés en el galpón.</p>}
      {grupos.map(([g, l]) => (
        <div key={g}><p className="font-semibold mb-2">{g}</p><div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {l.map((i) => { const st = d.saldos.stock[i.id] || 0; const bajo = i.minimo > 0 && st < i.minimo; return (
            <button key={i.id} onClick={() => setEd(i)} className="w-full text-left px-3 py-3 flex items-center gap-3"><div className="flex-1 min-w-0"><p className="text-sm font-medium">{i.nombre}</p><p className="text-xs text-muted-foreground">{i.costo ? `${plata(i.costo)} por ${i.unidad}` : 'Sin precio'}{i.minimo ? ` · avisa con menos de ${num(i.minimo)}` : ''}</p></div><b className={st < 0 ? 'text-rose-400' : bajo ? 'text-amber-400' : ''}>{num(st)} {i.unidad}</b></button>
          ); })}
        </div></div>
      ))}
      {ed && (
        <Dialog open onOpenChange={(o) => !o && setEd(null)}><DialogContent><DialogHeader><DialogTitle>{ed.id ? ed.nombre : 'Insumo nuevo'}</DialogTitle></DialogHeader>
          <Input value={ed.nombre} onChange={(e) => setEd({ ...ed, nombre: e.target.value })} placeholder="Nombre (ej: Glifosato 66%)" />
          <div className="grid grid-cols-2 gap-2"><select value={ed.tipo} onChange={(e) => setEd({ ...ed, tipo: e.target.value })} className={sel}>{Object.entries(d.tipos_insumo).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <Input value={ed.unidad} onChange={(e) => setEd({ ...ed, unidad: e.target.value })} placeholder="Unidad (L, kg, dosis, bolsa)" /></div>
          <div className="grid grid-cols-2 gap-2"><div><label className={lbl}>Precio por unidad $</label><Input value={ed.costo} onChange={(e) => setEd({ ...ed, costo: e.target.value })} inputMode="decimal" /></div><div><label className={lbl}>Avisar si baja de</label><Input value={ed.minimo} onChange={(e) => setEd({ ...ed, minimo: e.target.value })} inputMode="decimal" /></div></div>
          {err && <p className="text-sm text-rose-400">{err}</p>}
          <DialogFooter><Button className="w-full" onClick={guardar}>Guardar</Button></DialogFooter></DialogContent></Dialog>
      )}
    </div>
  );
}

// ---------------- Plata ----------------
export function CampoPlata() {
  const [campana, setCampana] = useState('');
  const { d, error } = useCampo(campana);
  const [regs, setRegs] = useState([]);
  useEffect(() => { c('campoRegistros', { tipo: ['gasto', 'ingreso'] }).then((r) => setRegs(r.registros)).catch(() => {}); }, [d]);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <Cargando />;
  const A = d.saldos.actividad;
  const lotes = d.lotes.map((l) => ({ l, m: d.saldos.margen[l.id] })).filter((x) => x.m && (x.m.costos || x.m.ingresos));
  const fila = (t, x) => (
    <div className="py-2">
      <div className="flex justify-between text-sm"><span className="font-medium">{t}</span><b className={x.ingresos - x.costos < 0 ? 'text-rose-400' : ''}>{plata(x.ingresos - x.costos)}</b></div>
      <p className="text-xs text-muted-foreground">entró <span className="text-emerald-400">{plata(x.ingresos)}</span> · salió <span className="text-rose-300">{plata(x.costos)}</span></p>
    </div>
  );
  const S = A.servicios || { ingresos: 0, costos: 0, ingresos_usd: 0 };
  const tot = { ingresos: A.agricultura.ingresos + A.ganaderia.ingresos + A.general.ingresos + S.ingresos, costos: A.agricultura.costos + A.ganaderia.costos + A.general.costos + S.costos };
  const porCobrar = Object.values(d.saldos.clientes || {}).reduce((a, s) => ({ ARS: a.ARS + Math.max(0, s.ARS || 0), USD: a.USD + Math.max(0, s.USD || 0) }), { ARS: 0, USD: 0 });
  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold tracking-tight">Plata</h1><div className="flex gap-2"><SelectorCampana d={d} campana={campana} setCampana={setCampana} /><Button size="sm" variant="outline" asChild><Link to="/campo/nuevo?tipo=ingreso">Ingreso</Link></Button><Button size="sm" asChild><Link to="/campo/nuevo?tipo=gasto">Gasto</Link></Button></div></div>
      <div className="rounded-2xl border border-border bg-card p-4">
        <p className="font-semibold mb-1">Campaña {d.campana}: lo que quedó</p>
        {fila('Agricultura', A.agricultura)}{fila('Ganadería', A.ganaderia)}{(S.ingresos || S.costos || S.ingresos_usd) ? <>{fila('Trabajos para clientes', S)}{S.ingresos_usd ? <p className="text-xs text-muted-foreground -mt-1 mb-1">+ US$ {num(S.ingresos_usd, 2)} facturados en dólares (no sumados al total en pesos)</p> : null}</> : null}{fila('Gastos generales', A.general)}
        <div className="border-t border-border mt-1 pt-1">{fila('Total', tot)}</div>
        <p className="text-[11px] text-muted-foreground mt-2">Los insumos cuentan cuando se usan (al precio de la última compra), no cuando se compran. Ganadería incluye compras, ventas, sanidad y sus gastos.</p>
      </div>
      {(porCobrar.ARS > 0 || porCobrar.USD > 0) && <Link to="/campo/clientes" className="block rounded-2xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">Te deben tus clientes: <b>{[porCobrar.ARS > 0 ? plata(porCobrar.ARS) : '', porCobrar.USD > 0 ? `US$ ${num(porCobrar.USD, 2)}` : ''].filter(Boolean).join(' + ')}</b> <span className="text-primary">· Ver clientes</span></Link>}
      {lotes.length > 0 && <div><p className="font-semibold mb-2">Por lote</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">
        {lotes.map(({ l, m }) => <div key={l.id} className="px-3 py-2 flex justify-between gap-2"><span>{l.nombre} <small className="text-muted-foreground">{num(l.ha, 0)} ha{m.kg ? ` · ${num(m.kg / l.ha, 0)} kg/ha` : ''}</small></span><span className="text-right">costo {plata(m.costos / l.ha)}/ha{m.ingresos ? <b className="block">{plata((m.ingresos - m.costos) / l.ha)}/ha</b> : null}</span></div>)}
      </div></div>}
      <div><p className="font-semibold mb-2">Gastos e ingresos</p><div className="rounded-2xl border border-border bg-card divide-y divide-border text-sm">
        {regs.slice(0, 80).map((r) => <div key={r.id} className={`px-3 py-2 flex justify-between gap-2 ${r.anulado ? 'line-through opacity-50' : ''}`}><span><span className="text-muted-foreground">{fecha(r.fecha)}</span> · {r.concepto}{r.lote ? ` · ${r.lote}` : ''}</span><b className={r.tipo === 'ingreso' ? 'text-emerald-400' : ''}>{r.tipo === 'gasto' ? '−' : '+'}{plata(r.monto)}</b></div>)}
        {regs.length === 0 && <p className="px-3 py-3 text-muted-foreground">Sin gastos ni ingresos anotados</p>}
      </div></div>
    </div>
  );
}
