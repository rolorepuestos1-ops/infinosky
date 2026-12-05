import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { a, useAgro, cant, num, fecha, estadoVto, envasesDe, sinTilde, imprimirRemito, CLASES } from '@/lib/agro';
import { Loader2, Plus, Trash2, Printer, CheckCircle2, ScanBarcode } from 'lucide-react';

const vacio = () => ({ deposito: '', cliente: { razon_social: '', cuit: '', domicilio: '', localidad: '' }, establecimiento: '', localidad: '', receta: { numero: '', profesional: '', matricula: '' },
  transporte: { transportista: '', chofer: '', dni: '', patente: '', acoplado: '', retira_cliente: false }, cot: '', observaciones: '', items: [] });
const lbl = 'text-xs text-muted-foreground mb-1 block';

// Remito de salida del depósito: cliente, receta, transporte y productos por lote
export default function AgroRemitoNuevo() {
  const { d, error, cargar } = useAgro();
  const [f, setF] = useState(vacio);
  const [buscar, setBuscar] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [err, setErr] = useState('');
  const [hecho, setHecho] = useState(null);
  const set = (c) => setF((x) => ({ ...x, ...c }));
  const dep = f.deposito || d?.conf.depositos[0] || '';
  const prod = useMemo(() => Object.fromEntries((d?.productos || []).map((p) => [p.id, p])), [d]);
  const lotesDe = (pid) => (d?.lotes || []).filter((l) => l.producto_id === pid && l.deposito === dep).sort((x, y) => String(x.vencimiento).localeCompare(String(y.vencimiento)));
  const disponible = (pid) => lotesDe(pid).filter((l) => estadoVto(l.vencimiento).txt !== 'Vencido').reduce((s, l) => s + Number(l.cantidad), 0);
  const candidatos = buscar.trim().length >= 2 ? (d?.productos || []).filter((p) => !p.inactivo && (sinTilde(p.nombre + ' ' + p.principio_activo).includes(sinTilde(buscar)) || (p.codigo_barras && p.codigo_barras === buscar.trim()))).slice(0, 8) : [];
  const cliSug = f.cliente.razon_social.length >= 2 ? (d?.clientes || []).filter((c) => sinTilde(c.razon_social).includes(sinTilde(f.cliente.razon_social)) && c.razon_social !== f.cliente.razon_social).slice(0, 5) : [];
  const cliElegido = (d?.clientes || []).find((c) => c.razon_social === f.cliente.razon_social);
  const pideReceta = f.items.some((i) => prod[i.producto_id]?.requiere_receta);

  const agregar = (p) => { set({ items: [...f.items, { key: Math.random(), producto_id: p.id, envases: '1', cantidad: String(p.contenido), lote_id: '' }] }); setBuscar(''); };
  const setItem = (k, c) => set({ items: f.items.map((i) => (i.key === k ? { ...i, ...c } : i)) });
  const emitir = async () => {
    setErr(''); setGuardando(true);
    try {
      const r = await a('agroRemito', { ...f, deposito: dep, items: f.items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(String(i.cantidad).replace(',', '.')), lote_id: i.lote_id })) });
      setHecho(r); cargar();
    } catch (e) { setErr(e.message); }
    setGuardando(false);
  };

  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (hecho) return (
    <div className="max-w-lg mx-auto text-center space-y-4 py-8">
      <CheckCircle2 className="h-14 w-14 text-emerald-400 mx-auto" />
      <h1 className="text-2xl font-bold">Remito {hecho.numero}</h1>
      <p className="text-muted-foreground">{hecho.cliente.razon_social} · {hecho.items.length} {hecho.items.length === 1 ? 'renglón' : 'renglones'} · {hecho.envases} envases</p>
      <div className="rounded-xl border border-border bg-card p-3 text-left text-sm space-y-1">
        {hecho.items.map((i, k) => <div key={k} className="flex justify-between gap-2"><span>{i.producto} <small className="text-muted-foreground">lote {i.lote}</small></span><b>{cant(i.cantidad, i.unidad)}</b></div>)}
      </div>
      <Button className="w-full h-12" onClick={() => imprimirRemito(hecho)}><Printer className="h-5 w-5" /> Imprimir remito (original y duplicado)</Button>
      <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => { setHecho(null); setF(vacio()); }}>Otro remito</Button><Button variant="ghost" className="flex-1" asChild><Link to="/agro/remitos">Ver remitos</Link></Button></div>
    </div>
  );

  return (
    <div className="space-y-5 pb-28 max-w-3xl">
      <h1 className="text-2xl font-bold tracking-tight">Nuevo remito de salida</h1>
      {d.conf.depositos.length > 1 && (
        <div className="flex gap-2 flex-wrap">{d.conf.depositos.map((x) => <button key={x} onClick={() => set({ deposito: x, items: f.items.map((i) => ({ ...i, lote_id: '' })) })} className={`rounded-full border px-3 py-1.5 text-sm ${dep === x ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{x}</button>)}</div>
      )}

      <Seccion titulo="Cliente">
        <div className="relative">
          <label className={lbl}>Productor / razón social</label>
          <Input value={f.cliente.razon_social} onChange={(e) => set({ cliente: { ...f.cliente, razon_social: e.target.value } })} placeholder="Buscá o escribí uno nuevo" />
          {cliSug.length > 0 && <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl">{cliSug.map((c) => (
            <button key={c.id} className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50" onClick={() => set({ cliente: { razon_social: c.razon_social, cuit: c.cuit || '', domicilio: c.domicilio || '', localidad: c.localidad || '' }, localidad: f.localidad || c.localidad || '' })}>{c.razon_social} <small className="text-muted-foreground">{c.cuit}</small></button>
          ))}</div>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>CUIT</label><Input value={f.cliente.cuit} onChange={(e) => set({ cliente: { ...f.cliente, cuit: e.target.value.replace(/\D/g, '').slice(0, 11) } })} inputMode="numeric" /></div>
          <div><label className={lbl}>Localidad</label><Input value={f.cliente.localidad} onChange={(e) => set({ cliente: { ...f.cliente, localidad: e.target.value } })} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>Establecimiento / campo de destino</label><Input value={f.establecimiento} onChange={(e) => set({ establecimiento: e.target.value })} list="ests" /><datalist id="ests">{(cliElegido?.establecimientos || []).map((x) => <option key={x} value={x} />)}</datalist></div>
          <div><label className={lbl}>Localidad del campo</label><Input value={f.localidad} onChange={(e) => set({ localidad: e.target.value })} /></div>
        </div>
      </Seccion>

      <Seccion titulo="Productos">
        <div className="relative">
          <ScanBarcode className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && candidatos[0]) agregar(candidatos[0]); }} placeholder="Buscar producto o escanear el código" className="pl-9" />
          {candidatos.length > 0 && <div className="absolute z-20 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl max-h-72 overflow-y-auto">{candidatos.map((p) => (
            <button key={p.id} onClick={() => agregar(p)} className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50 flex justify-between gap-2"><span>{p.nombre}<small className="block text-muted-foreground">{p.principio_activo}</small></span><span className="text-xs text-muted-foreground whitespace-nowrap">hay {cant(disponible(p.id), p.unidad)}</span></button>
          ))}</div>}
        </div>
        {f.items.length === 0 && <p className="text-sm text-muted-foreground">Agregá los productos que salen.</p>}
        {f.items.map((i) => {
          const p = prod[i.producto_id]; const ls = lotesDe(p.id);
          return (
            <div key={i.key} className="rounded-xl border border-border p-3 space-y-2">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0"><p className="font-medium text-sm">{p.nombre}</p><p className="text-xs text-muted-foreground">{p.principio_activo} · {p.envase} de {num(p.contenido)} {p.unidad}{p.clase_tox ? '' : ''}</p></div>
                {p.clase_tox && <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 ${CLASES[p.clase_tox]?.cls}`}>{p.clase_tox}</span>}
                <button onClick={() => set({ items: f.items.filter((x) => x.key !== i.key) })}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lbl}>Envases</label><Input value={i.envases} inputMode="numeric" onChange={(e) => { const n = e.target.value.replace(/\D/g, ''); setItem(i.key, { envases: n, cantidad: String(Number(n || 0) * p.contenido) }); }} /></div>
                <div><label className={lbl}>Cantidad ({p.unidad})</label><Input value={i.cantidad} inputMode="decimal" onChange={(e) => { const c = e.target.value; setItem(i.key, { cantidad: c, envases: String(envasesDe(p, Number(c.replace(',', '.')) || 0)) }); }} /></div>
              </div>
              <div><label className={lbl}>Lote</label>
                <select value={i.lote_id} onChange={(e) => setItem(i.key, { lote_id: e.target.value })} className="w-full rounded-md border border-border bg-background px-2 h-10 text-sm">
                  <option value="">Automático: el que vence primero</option>
                  {ls.map((l) => { const v = estadoVto(l.vencimiento, d.conf.dias_vto); return <option key={l.id} value={l.id} disabled={v.txt === 'Vencido'}>{l.lote} · vence {fecha(l.vencimiento)} · hay {cant(l.cantidad, p.unidad)}{v.txt ? ` · ${v.txt}` : ''}</option>; })}
                </select>
              </div>
              {Number(String(i.cantidad).replace(',', '.')) > disponible(p.id) && <p className="text-xs text-rose-400">No alcanza: hay {cant(disponible(p.id), p.unidad)} sin vencer en {dep}.</p>}
            </div>
          );
        })}
      </Seccion>

      {pideReceta && (
        <Seccion titulo="Receta agronómica">
          <p className="text-xs text-muted-foreground -mt-1">Algunos productos se entregan solo con receta firmada por un ingeniero agrónomo.</p>
          <div className="grid grid-cols-3 gap-2">
            <div><label className={lbl}>N.º de receta</label><Input value={f.receta.numero} onChange={(e) => set({ receta: { ...f.receta, numero: e.target.value } })} /></div>
            <div className="col-span-2"><label className={lbl}>Ingeniero agrónomo</label><Input value={f.receta.profesional} onChange={(e) => set({ receta: { ...f.receta, profesional: e.target.value } })} /></div>
          </div>
          <div className="w-40"><label className={lbl}>Matrícula</label><Input value={f.receta.matricula} onChange={(e) => set({ receta: { ...f.receta, matricula: e.target.value } })} /></div>
        </Seccion>
      )}

      <Seccion titulo="Transporte">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.transporte.retira_cliente} onChange={(e) => set({ transporte: { ...f.transporte, retira_cliente: e.target.checked } })} className="h-4 w-4" /> Lo retira el cliente</label>
        {!f.transporte.retira_cliente && <>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Patente</label><Input value={f.transporte.patente} list="pats" onChange={(e) => { const v = e.target.value.toUpperCase(); const t = d.transportes.find((x) => x.patente === v); set({ transporte: t ? { ...f.transporte, ...t, retira_cliente: false } : { ...f.transporte, patente: v } }); }} />
              <datalist id="pats">{d.transportes.map((t) => <option key={t.patente} value={t.patente}>{t.chofer}</option>)}</datalist></div>
            <div><label className={lbl}>Acoplado</label><Input value={f.transporte.acoplado} onChange={(e) => set({ transporte: { ...f.transporte, acoplado: e.target.value.toUpperCase() } })} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>Chofer</label><Input value={f.transporte.chofer} onChange={(e) => set({ transporte: { ...f.transporte, chofer: e.target.value } })} /></div>
            <div><label className={lbl}>DNI del chofer</label><Input value={f.transporte.dni} inputMode="numeric" onChange={(e) => set({ transporte: { ...f.transporte, dni: e.target.value.replace(/\D/g, '') } })} /></div>
          </div>
          <div><label className={lbl}>Transportista (empresa)</label><Input value={f.transporte.transportista} onChange={(e) => set({ transporte: { ...f.transporte, transportista: e.target.value } })} /></div>
        </>}
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>COT de ARBA (si corresponde)</label><Input value={f.cot} onChange={(e) => set({ cot: e.target.value })} /></div>
        </div>
        <div><label className={lbl}>Observaciones</label><Input value={f.observaciones} onChange={(e) => set({ observaciones: e.target.value })} maxLength={300} /></div>
      </Seccion>

      {err && <p className="text-sm text-rose-400">{err}</p>}
      <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20">
        <div className="max-w-3xl mx-auto bg-background/90 backdrop-blur p-2 rounded-2xl border border-border">
          <Button className="w-full h-12" onClick={emitir} disabled={guardando || !f.items.length}>{guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : `Emitir remito · ${f.items.reduce((s, i) => s + Number(i.envases || 0), 0)} envases`}</Button>
        </div>
      </div>
    </div>
  );
}

function Seccion({ titulo, children }) {
  return <div className="rounded-2xl border border-border bg-card p-4 space-y-3"><p className="font-semibold">{titulo}</p>{children}</div>;
}
