import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { k, useCoord, descPedido, EST_COMPRA, EST_PEDIDO, Chip, plataC, fechaC } from '@/lib/coord';
import { Loader2, ChevronDown, ChevronUp } from 'lucide-react';

const FILTROS = [['', 'Abiertas'], ['esperando_aprobacion', 'Para aprobar'], ['aprobada', 'Para comprar'], ['en_camino', 'Compradas / en camino'], ['cerradas', 'Cerradas']];
const lbl = 'text-xs text-muted-foreground mb-1 block';

// Compras: cada una con su estado, quién la aprobó, cuándo llega y quién la recibió
export default function ComprasCompras() {
  const { d, error, cargar } = useCoord();
  const [sp, setSp] = useSearchParams();
  const [filtro, setFiltro] = useState(sp.get('filtro') || '');
  const [abierta, setAbierta] = useState(sp.get('ver') || '');
  useEffect(() => { if (sp.get('ver')) { setAbierta(sp.get('ver')); setFiltro(''); } }, [sp]);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const pasa = (c) => filtro === '' ? !['entregada', 'rechazada', 'cancelada'].includes(c.estado) || c.id === abierta
    : filtro === 'en_camino' ? ['comprada', 'en_camino'].includes(c.estado)
    : filtro === 'cerradas' ? ['entregada', 'rechazada', 'cancelada'].includes(c.estado) : c.estado === filtro;
  const lista = d.compras.filter(pasa);
  const esDueno = d.usuarios.length > 0;
  return (
    <div className="space-y-4 pb-24 max-w-2xl">
      <h1 className="text-2xl font-bold tracking-tight">Compras</h1>
      <div className="flex gap-2 overflow-x-auto pb-1">{FILTROS.map(([f, t]) => <button key={f} onClick={() => { setFiltro(f); setSp({}); }} className={`whitespace-nowrap rounded-full px-3 py-1 text-sm border ${filtro === f ? 'bg-primary text-primary-foreground border-primary' : 'border-border'}`}>{t} ({d.compras.filter((c) => (f === '' ? !['entregada', 'rechazada', 'cancelada'].includes(c.estado) : f === 'en_camino' ? ['comprada', 'en_camino'].includes(c.estado) : f === 'cerradas' ? ['entregada', 'rechazada', 'cancelada'].includes(c.estado) : c.estado === f)).length})</button>)}</div>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border">
        {lista.map((c) => <Compra key={c.id} c={c} d={d} abierta={abierta === c.id} onAbrir={() => setAbierta(abierta === c.id ? '' : c.id)} cargar={cargar} esDueno={esDueno} />)}
        {!lista.length && <p className="px-3 py-3 text-sm text-muted-foreground">No hay compras acá.{d.soy_comprador ? ' Se arman desde Pedidos.' : ''}</p>}
      </div>
    </div>
  );
}

function Compra({ c, d, abierta, onAbrir, cargar, esDueno }) {
  const [f, setF] = useState({ monto: c.monto || '', proveedor: c.proveedor || '', entrega: c.entrega || '', nota: '', recibio: d.yo });
  const [msg, setMsg] = useState('');
  const [trab, setTrab] = useState(false);
  const peds = d.pedidos.filter((p) => (c.pedidos || []).includes(p.id));
  const accion = async (a, extra = {}) => { setTrab(true); setMsg(''); try { await k('coordCompraEstado', { id: c.id, accion: a, nota: f.nota, ...extra }); await cargar(); setF((v) => ({ ...v, nota: '' })); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false); };
  return (
    <div>
      <button className="w-full px-3 py-3 flex items-start gap-2 text-left" onClick={onAbrir}>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">{c.titulo}</p>
          <p className="text-xs text-muted-foreground">{[c.monto ? plataC(c.monto, c.moneda) : 'sin monto', c.proveedor, c.entrega && !['entregada', 'cancelada', 'rechazada'].includes(c.estado) ? `llega el ${fechaC(c.entrega)}` : '', `armó ${c.por}`].filter(Boolean).join(' · ')}</p>
        </div>
        <Chip e={c.estado} mapa={EST_COMPRA} />
        {abierta ? <ChevronUp className="h-4 w-4 mt-0.5" /> : <ChevronDown className="h-4 w-4 mt-0.5" />}
      </button>
      {abierta && (
        <div className="px-3 pb-3 space-y-3">
          {peds.length > 0 && <div className="rounded-xl border border-border divide-y divide-border text-sm">{peds.map((p) => <div key={p.id} className="px-3 py-2 flex justify-between gap-2"><span>{descPedido(p)}<span className="text-xs text-muted-foreground"> · {[p.lugar, `pidió ${p.por}`].filter(Boolean).join(' · ')}</span></span><Chip e={p.estado} mapa={EST_PEDIDO} /></div>)}</div>}
          {c.nota && <p className="text-xs text-muted-foreground">Nota: {c.nota}</p>}
          <ol className="text-xs text-muted-foreground space-y-0.5">{(c.historial || []).map((h, i) => <li key={i}>{new Date(h.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {EST_COMPRA[h.estado]?.[0] || h.estado} · {h.por}{h.nota ? ` · "${h.nota}"` : ''}</li>)}</ol>
          {c.estado === 'esperando_aprobacion' && esDueno && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2"><div><label className={lbl}>Monto</label><Input value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} inputMode="decimal" className="h-11" /></div><div><label className={lbl}>Comentario</label><Input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} className="h-11" /></div></div>
              <div className="flex gap-2"><Button className="flex-1" disabled={trab} onClick={() => accion('aprobar', { monto: f.monto })}>Aprobar</Button><Button className="flex-1" variant="destructive" disabled={trab} onClick={() => accion('rechazar')}>Rechazar</Button></div>
            </div>
          )}
          {c.estado === 'esperando_aprobacion' && !esDueno && <p className="text-sm text-amber-300">Esperando que la apruebe el dueño.</p>}
          {d.soy_comprador && ['aprobada', 'comprada', 'en_camino'].includes(c.estado) && (
            <div className="space-y-2">
              {c.estado === 'aprobada' && <div className="grid grid-cols-2 gap-2">
                <div><label className={lbl}>Monto final</label><Input value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} inputMode="decimal" className="h-11" /></div>
                <div><label className={lbl}>Proveedor</label><Input value={f.proveedor} onChange={(e) => setF({ ...f, proveedor: e.target.value })} className="h-11" /></div>
                <div className="col-span-2"><label className={lbl}>Llega el</label><Input type="date" value={f.entrega} onChange={(e) => setF({ ...f, entrega: e.target.value })} className="h-11" /></div>
              </div>}
              {['comprada', 'en_camino'].includes(c.estado) && <div><label className={lbl}>Lo recibió</label><Input value={f.recibio} onChange={(e) => setF({ ...f, recibio: e.target.value })} className="h-11" /></div>}
              <div className="flex flex-wrap gap-2">
                {c.estado === 'aprobada' && <Button disabled={trab} onClick={() => accion('comprada', { monto: f.monto, proveedor: f.proveedor, entrega: f.entrega })}>Ya la compré</Button>}
                {c.estado === 'comprada' && <Button variant="outline" disabled={trab} onClick={() => accion('en_camino')}>Está en camino</Button>}
                {['comprada', 'en_camino'].includes(c.estado) && <Button disabled={trab} onClick={() => accion('entregada', { recibio: f.recibio })}>Llegó / entregada</Button>}
                <Button variant="ghost" disabled={trab} onClick={() => { if (window.confirm('¿Cancelar esta compra? Los pedidos vuelven a "sin comprar".')) accion('cancelar'); }}>Cancelar</Button>
              </div>
            </div>
          )}
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
