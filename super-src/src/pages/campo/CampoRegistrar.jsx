import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCampo, registrar, TIPOS, MOVS, hoy } from '@/lib/campo';
import { ArrowLeft, Loader2, Plus, Trash2 } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';
const sel = 'w-full rounded-md border border-border bg-background px-2 h-11 text-sm';
const GRUPOS = [
  ['Agricultura', ['lluvia', 'siembra', 'aplicacion', 'fertilizacion', 'cosecha', 'labor', 'pastoreo']],
  ['Hacienda', ['hacienda', 'sanidad', 'caravanas']],
  ['Clientes (trabajos para otros)', ['servicio', 'cobro']],
  ['Galpón y plata', ['compra_insumo', 'gasto', 'ingreso', 'nota']],
];

// Formulario único para cualquier registro (llega prellenado desde la anotación rápida)
export default function CampoRegistrar() {
  const [sp] = useSearchParams();
  const loc = useLocation();
  const nav = useNavigate();
  const { d, error } = useCampo();
  const pre = loc.state?.propuesta || {};
  const [f, setF] = useState(() => ({ fecha: hoy(), tipo: sp.get('tipo') || pre.tipo || '', ...pre, productos: pre.productos || [], tratamientos: pre.tratamientos || [] }));
  const [err, setErr] = useState('');
  const [guardando, setGuardando] = useState(false);
  const set = (x) => setF((v) => ({ ...v, ...x }));
  useEffect(() => { if (d && !f.campo_id && d.campos.length === 1) set({ campo_id: d.campos[0].id }); }, [d]);
  const lotes = useMemo(() => (d?.lotes || []).filter((l) => !f.campo_id || l.campo_id === f.campo_id), [d, f.campo_id]);
  const insumosDe = (tipos) => (d?.insumos || []).filter((i) => !tipos || tipos.includes(i.tipo));

  const guardar = async () => {
    setErr(''); setGuardando(true);
    try {
      const r = await registrar(f);
      nav('/campo', { replace: true, state: { aviso: r.pendiente ? 'Guardado en el celular: se manda solo cuando haya señal.' : 'Guardado.' } });
    } catch (e) { setErr(e.message); }
    setGuardando(false);
  };
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (!f.tipo) return (
    <div className="space-y-5 pb-24">
      <Cabeza titulo="¿Qué querés anotar?" onVolver={() => nav(-1)} />
      {GRUPOS.map(([g, ts]) => (
        <div key={g}><p className="text-sm font-semibold mb-2">{g}</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{ts.map((t) => <button key={t} onClick={() => set({ tipo: t })} className="rounded-xl border border-border bg-card p-4 text-left font-medium">{TIPOS[t]}</button>)}</div>
        </div>
      ))}
    </div>
  );

  const t = f.tipo;
  const conLote = ['siembra', 'aplicacion', 'fertilizacion', 'cosecha', 'labor', 'pastoreo'].includes(t);
  const loteSel = d.lotes.find((l) => l.id === f.lote_id);
  return (
    <div className="space-y-4 pb-28 max-w-xl">
      <Cabeza titulo={TIPOS[t]} onVolver={() => (sp.get('tipo') || pre.tipo ? nav(-1) : set({ tipo: '' }))} />
      {pre.nota && pre.tipo && <p className="text-xs text-muted-foreground rounded-lg bg-muted/40 px-3 py-2">Anotaste: “{pre.nota}”. Revisá que esté bien y guardá.</p>}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>Fecha</label><Input type="date" value={f.fecha} onChange={(e) => set({ fecha: e.target.value })} className="h-11" /></div>
          {d.campos.length > 1 && <div><label className={lbl}>Campo</label><select value={f.campo_id || ''} onChange={(e) => set({ campo_id: e.target.value, lote_id: '' })} className={sel}><option value="">Elegí</option>{d.campos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></div>}
        </div>
        {(conLote || ['gasto', 'ingreso'].includes(t)) && (
          <div><label className={lbl}>{t === 'pastoreo' ? 'Lote o potrero' : 'Lote'}{['gasto', 'ingreso'].includes(t) ? ' (si es de un lote)' : ''}</label>
            <select value={f.lote_id || ''} onChange={(e) => set({ lote_id: e.target.value, ha: '' })} className={sel}><option value="">{['gasto', 'ingreso'].includes(t) ? 'No es de un lote' : 'Elegí el lote'}</option>{lotes.map((l) => <option key={l.id} value={l.id}>{l.nombre} · {l.ha} ha{l.cultivo ? ` · ${l.cultivo}` : ''}</option>)}</select></div>
        )}

        {t === 'lluvia' && <Campo label="Milímetros" v={f.mm} on={(v) => set({ mm: v })} num grande />}
        {t === 'siembra' && <>
          <div className="grid grid-cols-2 gap-2"><Campo label="Cultivo" v={f.cultivo} on={(v) => set({ cultivo: v })} lista={['Soja', 'Maíz', 'Trigo', 'Girasol', 'Cebada', 'Sorgo', 'Avena', 'Centeno', 'Alfalfa']} /><Campo label="Variedad o híbrido" v={f.variedad} on={(v) => set({ variedad: v })} /></div>
          <div className="grid grid-cols-2 gap-2"><Campo label="Hectáreas" v={f.ha ?? loteSel?.ha ?? ''} on={(v) => set({ ha: v })} num /><Campo label="Densidad" v={f.densidad} on={(v) => set({ densidad: v })} /></div>
          <Semilla f={f} set={set} insumosDe={insumosDe} />
        </>}
        {(t === 'aplicacion' || t === 'fertilizacion') && <>
          <Campo label="Hectáreas" v={f.ha ?? loteSel?.ha ?? ''} on={(v) => set({ ha: v })} num />
          <Productos f={f} set={set} lista={insumosDe(t === 'fertilizacion' ? ['fertilizante'] : ['agroquimico', 'otro'])} />
          {t === 'aplicacion' && <Campo label="N.º de receta agronómica" v={f.receta} on={(v) => set({ receta: v })} />}
        </>}
        {t === 'servicio' && <>
          <Cliente f={f} set={set} d={d} />
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Trabajo</label><select value={(f.trabajo || '').replace(/ \(.*$/, '')} onChange={(e) => set({ trabajo: e.target.value })} className={sel}><option value="">Elegí</option>{(d.trabajos || []).map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
            <Campo label="Cultivo" v={f.cultivo} on={(v) => set({ cultivo: v })} lista={['Soja', 'Maíz', 'Trigo', 'Girasol', 'Cebada', 'Sorgo', 'Alfalfa']} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Campo label="Hectáreas" v={f.ha} on={(v) => set({ ha: v })} num />
            <div><label className={lbl}>Moneda</label><select value={f.moneda || 'ARS'} onChange={(e) => set({ moneda: e.target.value })} className={sel}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></div>
            <Campo label="Precio por ha" v={f.precio_ha} on={(v) => set({ precio_ha: v })} num />
          </div>
          <Campo label="Total (si no es por hectárea)" v={f.monto || ''} on={(v) => set({ monto: v })} num />
          <Campo label="Campo o lote del cliente" v={f.lugar} on={(v) => set({ lugar: v })} />
          {['Fumigación', 'Fertilización', 'Siembra'].some((x) => (f.trabajo || '').startsWith(x)) && <>
            <Productos f={f} set={set} lista={insumosDe(null)} titulo="Producto que pusiste vos (dosis por hectárea)" />
            {f.productos.length > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.cobra_productos !== false} onChange={(e) => set({ cobra_productos: e.target.checked })} /> Se lo cobro al cliente (a lo que me costó)</label>}
            <Campo label="N.º de receta agronómica" v={f.receta} on={(v) => set({ receta: v })} />
          </>}
        </>}
        {t === 'cobro' && <>
          <Cliente f={f} set={set} d={d} soloExistentes />
          <div className="grid grid-cols-2 gap-2">
            <Campo label="Cuánto te pagó" v={f.monto} on={(v) => set({ monto: v })} num grande />
            <div><label className={lbl}>Moneda</label><select value={f.moneda || 'ARS'} onChange={(e) => set({ moneda: e.target.value })} className={sel}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></div>
          </div>
          <Campo label="Forma (efectivo, transferencia, cheque…)" v={f.forma} on={(v) => set({ forma: v })} />
        </>}
        {t === 'cosecha' && <div className="grid grid-cols-2 gap-2"><Campo label="Toneladas" v={f.tn} on={(v) => set({ tn: v })} num grande /><Campo label="Hectáreas" v={f.ha ?? loteSel?.ha ?? ''} on={(v) => set({ ha: v })} num /><Campo label="Cultivo" v={f.cultivo ?? loteSel?.cultivo ?? ''} on={(v) => set({ cultivo: v })} /><Campo label="Destino (silo bolsa, acopio…)" v={f.destino} on={(v) => set({ destino: v })} /></div>}
        {t === 'labor' && <><Campo label="Labor" v={f.labor} on={(v) => set({ labor: v })} lista={['Pulverización', 'Siembra de verdeo', 'Rastra', 'Desmalezado', 'Embolsado', 'Enrollado', 'Picado']} /><Campo label="Hectáreas" v={f.ha ?? loteSel?.ha ?? ''} on={(v) => set({ ha: v })} num /></>}
        {t === 'pastoreo' && <div className="grid grid-cols-2 gap-2"><Campo label="Cantidad de animales" v={f.cabezas} on={(v) => set({ cabezas: v })} num /><Campo label="Días" v={f.dias} on={(v) => set({ dias: v })} num /></div>}

        {t === 'hacienda' && <>
          <div><label className={lbl}>Movimiento</label><select value={f.mov || ''} onChange={(e) => set({ mov: e.target.value })} className={sel}><option value="">Elegí</option>{Object.entries(MOVS).filter(([k]) => k !== 'destete').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>{f.mov === 'cambio' ? 'De' : 'Categoría'}</label><select value={f.categoria || ''} onChange={(e) => set({ categoria: e.target.value })} className={sel}><option value="">Elegí</option>{Object.entries(d.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <Campo label={f.mov === 'recuento' ? 'Cuántos hay' : 'Cantidad'} v={f.cantidad} on={(v) => set({ cantidad: v })} num grande />
          </div>
          {f.mov === 'cambio' && <div><label className={lbl}>Pasan a</label><select value={f.a_categoria || ''} onChange={(e) => set({ a_categoria: e.target.value })} className={sel}><option value="">Elegí</option>{Object.entries(d.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>}
          {['compra', 'venta'].includes(f.mov) && <div className="grid grid-cols-2 gap-2"><Campo label="Kilos totales" v={f.kg} on={(v) => set({ kg: v })} num /><Campo label="Importe total $" v={f.precio} on={(v) => set({ precio: v })} num /><div className="col-span-2"><Campo label={f.mov === 'venta' ? 'Comprador / remate' : 'Vendedor'} v={f.contraparte} on={(v) => set({ contraparte: v })} /></div></div>}
          {f.mov === 'muerte' && <Campo label="Causa" v={f.causa} on={(v) => set({ causa: v })} />}
        </>}
        {t === 'sanidad' && <>
          <Campo label="Vacuna o tratamiento" v={f.tratamiento} on={(v) => set({ tratamiento: v })} lista={['Aftosa', 'Brucelosis', 'Carbunclo', 'Mancha y gangrena', 'Clostridiales', 'Desparasitación', 'Reproductiva', 'Tacto', 'Sangrado']} />
          <div className="grid grid-cols-2 gap-2">
            <Campo label="Cantidad de animales" v={f.cabezas} on={(v) => set({ cabezas: v })} num />
            <div><label className={lbl}>Categoría</label><select value={f.categoria || ''} onChange={(e) => set({ categoria: e.target.value })} className={sel}><option value="">Todas / varias</option>{Object.entries(d.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Producto del galpón (opcional)</label><select value={f.insumo_id || ''} onChange={(e) => set({ insumo_id: e.target.value })} className={sel}><option value="">—</option>{insumosDe(['veterinario']).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></div>
            {f.insumo_id && <Campo label="Cantidad usada" v={f.cantidad_insumo ?? f.cabezas} on={(v) => set({ cantidad_insumo: v })} num />}
          </div>
          <div><label className={lbl}>Repetir el (para que te avise)</label><Input type="date" value={f.proxima || ''} onChange={(e) => set({ proxima: e.target.value })} className="h-11" /></div>
        </>}
        {t === 'caravanas' && <>
          <Campo label="Animales caravaneados" v={f.cantidad} on={(v) => set({ cantidad: v })} num grande />
          <div className="grid grid-cols-2 gap-2"><Campo label="Desde N.º" v={f.desde} on={(v) => set({ desde: v })} /><Campo label="Hasta N.º" v={f.hasta} on={(v) => set({ hasta: v })} /></div>
          <p className="text-xs text-muted-foreground">Te aviso hasta cuándo tenés para declararlas en SENASA: 10 días hábiles (sin fines de semana ni feriados nacionales).</p>
        </>}
        {t === 'compra_insumo' && <>
          <div><label className={lbl}>Insumo</label><select value={f.insumo_id || ''} onChange={(e) => set({ insumo_id: e.target.value })} className={sel}><option value="">Elegí</option>{d.insumos.map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.unidad})</option>)}</select></div>
          <div className="grid grid-cols-2 gap-2"><Campo label="Cantidad" v={f.cantidad} on={(v) => set({ cantidad: v })} num /><Campo label="Precio por unidad $" v={f.precio_unit} on={(v) => set({ precio_unit: v })} num /></div>
          <Campo label="Proveedor" v={f.proveedor} on={(v) => set({ proveedor: v })} />
        </>}
        {(t === 'gasto' || t === 'ingreso') && <>
          <Campo label="Concepto" v={f.concepto} on={(v) => set({ concepto: v })} />
          <Campo label="Monto $" v={f.monto} on={(v) => set({ monto: v })} num grande />
          {!f.lote_id && <div><label className={lbl}>Es de</label><select value={f.actividad || 'general'} onChange={(e) => set({ actividad: e.target.value })} className={sel}><option value="general">General del campo</option><option value="agricultura">Agricultura</option><option value="ganaderia">Ganadería</option></select></div>}
        </>}
        {['aplicacion', 'siembra', 'cosecha', 'labor', 'fertilizacion'].includes(t) && <div className="grid grid-cols-2 gap-2"><Campo label="Contratista" v={f.contratista} on={(v) => set({ contratista: v })} /><Campo label="Costo de la labor $" v={f.costo} on={(v) => set({ costo: v })} num /></div>}
        <Campo label={t === 'nota' ? 'Nota' : 'Observaciones'} v={f.nota} on={(v) => set({ nota: v })} />
      </div>
      {err && <p className="text-sm text-rose-400">{err}</p>}
      <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20"><div className="max-w-xl mx-auto bg-background/90 backdrop-blur p-2 rounded-2xl border border-border">
        <Button className="w-full h-12 text-base" onClick={guardar} disabled={guardando}>{guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Guardar'}</Button></div></div>
    </div>
  );
}

function Productos({ f, set, lista, titulo = 'Productos (dosis por hectárea)' }) {
  return <>
    <p className="text-sm font-medium">{titulo}</p>
    {f.productos.map((p, i) => (
      <div key={i} className="flex gap-2 items-end">
        <div className="flex-1"><select value={p.insumo_id} onChange={(e) => set({ productos: f.productos.map((x, j) => (j === i ? { ...x, insumo_id: e.target.value } : x)) })} className={sel}><option value="">Producto del galpón</option>{lista.map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.unidad})</option>)}</select></div>
        <Input value={p.dosis} onChange={(e) => set({ productos: f.productos.map((x, j) => (j === i ? { ...x, dosis: e.target.value } : x)) })} inputMode="decimal" placeholder="Dosis/ha" className="w-24 h-11" />
        <button onClick={() => set({ productos: f.productos.filter((_, j) => j !== i) })} className="pb-3"><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
      </div>
    ))}
    <Button variant="outline" size="sm" onClick={() => set({ productos: [...f.productos, { insumo_id: '', dosis: '' }] })}><Plus className="h-4 w-4" /> Producto</Button>
    {!lista.length && <p className="text-xs text-amber-400">Primero cargá los productos en el Galpón.</p>}
  </>;
}
// Semilla del galpón y curasemilla / inoculante (cada 100 kg de semilla)
function Semilla({ f, set, insumosDe }) {
  const sems = insumosDe(['semilla']);
  const trs = f.tratamientos || [];
  return <>
    <div className="grid grid-cols-3 gap-2">
      <div className="col-span-2"><label className={lbl}>Semilla del galpón (opcional)</label><select value={f.semilla_id || ''} onChange={(e) => set({ semilla_id: e.target.value })} className={sel}><option value="">—</option>{sems.map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.unidad})</option>)}</select></div>
      {f.semilla_id && <Campo label="Por hectárea" v={f.semilla_dosis} on={(v) => set({ semilla_dosis: v })} num />}
    </div>
    {f.semilla_id && <>
      <p className="text-sm font-medium">Curasemilla / inoculante (dosis cada 100 kg de semilla)</p>
      {trs.map((p, i) => (
        <div key={i} className="flex gap-2 items-end">
          <div className="flex-1"><select value={p.insumo_id} onChange={(e) => set({ tratamientos: trs.map((x, j) => (j === i ? { ...x, insumo_id: e.target.value } : x)) })} className={sel}><option value="">Producto del galpón</option>{insumosDe(['agroquimico', 'otro']).map((x) => <option key={x.id} value={x.id}>{x.nombre} ({x.unidad})</option>)}</select></div>
          <Input value={p.dosis} onChange={(e) => set({ tratamientos: trs.map((x, j) => (j === i ? { ...x, dosis: e.target.value } : x)) })} inputMode="decimal" placeholder="c/100 kg" className="w-24 h-11" />
          <button onClick={() => set({ tratamientos: trs.filter((_, j) => j !== i) })} className="pb-3"><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={() => set({ tratamientos: [...trs, { insumo_id: '', dosis: '' }] })}><Plus className="h-4 w-4" /> Curasemilla o inoculante</Button>
    </>}
  </>;
}
function Cliente({ f, set, d, soloExistentes }) {
  const cls = d.clientes || [];
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className={soloExistentes ? 'col-span-2' : ''}><label className={lbl}>Cliente</label><select value={f.cliente_id || ''} onChange={(e) => set({ cliente_id: e.target.value, cliente_nuevo: '' })} className={sel}><option value="">{soloExistentes ? 'Elegí' : 'Elegí o escribí uno nuevo →'}</option>{cls.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></div>
      {!soloExistentes && !f.cliente_id && <Campo label="Cliente nuevo" v={f.cliente_nuevo} on={(v) => set({ cliente_nuevo: v })} />}
    </div>
  );
}

function Cabeza({ titulo, onVolver }) {
  return <div className="flex items-center gap-3"><button onClick={onVolver} className="p-2 -ml-2 rounded-lg hover:bg-muted"><ArrowLeft className="h-5 w-5" /></button><h1 className="text-2xl font-bold">{titulo}</h1></div>;
}
function Campo({ label, v, on, num, grande, lista }) {
  const id = lista ? 'l' + label.replace(/\W/g, '') : undefined;
  return (
    <div><label className={lbl}>{label}</label>
      <Input value={v ?? ''} onChange={(e) => on(e.target.value)} inputMode={num ? 'decimal' : undefined} list={id} className={grande ? 'h-12 text-lg font-semibold' : 'h-11'} />
      {lista && <datalist id={id}>{lista.map((x) => <option key={x} value={x} />)}</datalist>}
    </div>
  );
}
