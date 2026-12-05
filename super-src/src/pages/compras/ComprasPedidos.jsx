import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { k, useCoord, descPedido, cuandoPara, EST_PEDIDO, Chip } from '@/lib/coord';
import { Loader2, ShoppingCart, X } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';
const sel = 'w-full rounded-md border border-border bg-background px-2 h-11 text-sm';

// Pedidos: el comprador elige los que va a comprar juntos y arma la compra
export default function ComprasPedidos() {
  const { d, error, cargar } = useCoord();
  const nav = useNavigate();
  const [elegidos, setElegidos] = useState([]);
  const [lugar, setLugar] = useState('');
  const [verCerrados, setVerCerrados] = useState(false);
  const [armar, setArmar] = useState(null);
  const [rech, setRech] = useState(null);
  const [msg, setMsg] = useState('');
  const pend = useMemo(() => (d?.pedidos || []).filter((p) => p.estado === 'pendiente' && (!lugar || p.lugar_id === lugar)), [d, lugar]);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const otros = d.pedidos.filter((p) => p.estado !== 'pendiente' && (!lugar || p.lugar_id === lugar));
  const abiertos = otros.filter((p) => ['en_compra', 'comprado'].includes(p.estado));
  const cerrados = otros.filter((p) => !['en_compra', 'comprado'].includes(p.estado));
  const tog = (id) => setElegidos((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const crear = async () => {
    try {
      const c = await k('coordCompraCrear', { ...armar, pedidos: elegidos });
      setArmar(null); setElegidos([]); cargar();
      nav(`/compras/compras?ver=${c.id}`);
    } catch (e) { setMsg('❌ ' + e.message); }
  };
  const rechazar = async () => { try { await k('coordPedidoCancelar', { id: rech.id, motivo: rech.motivo }); setRech(null); cargar(); } catch (e) { setMsg('❌ ' + e.message); } };
  const fila = (p, conCheck) => (
    <div key={p.id} className="px-3 py-2.5 flex items-start gap-2">
      {conCheck && d.soy_comprador && <input type="checkbox" className="mt-1 h-5 w-5" checked={elegidos.includes(p.id)} onChange={() => tog(p.id)} />}
      <div className="flex-1 min-w-0" onClick={() => conCheck && d.soy_comprador && tog(p.id)}>
        <p className="text-sm font-medium">{descPedido(p)}{p.urgente && p.estado === 'pendiente' ? <span className="ml-2 text-[11px] text-rose-300 font-bold">URGENTE</span> : null}</p>
        <p className="text-xs text-muted-foreground">{[p.lugar, p.para && ['pendiente', 'en_compra'].includes(p.estado) ? cuandoPara(p.para) : '', `pidió ${p.por}`, p.nota].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <Chip e={p.estado} mapa={EST_PEDIDO} />
        {conCheck && d.soy_comprador && <button className="text-[11px] text-muted-foreground underline" onClick={() => setRech({ id: p.id, item: descPedido(p), motivo: '' })}>No comprar</button>}
      </div>
    </div>
  );
  return (
    <div className="space-y-4 pb-28 max-w-2xl">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Pedidos</h1>
        {d.lugares.length > 0 && <select value={lugar} onChange={(e) => setLugar(e.target.value)} className="rounded-md border border-border bg-background px-2 h-9 text-sm"><option value="">Todos los lugares</option>{d.lugares.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}</select>}
      </div>
      {d.soy_comprador && <p className="text-sm text-muted-foreground">Marcá los que vas a comprar juntos (por ejemplo, todo lo de un mismo proveedor) y tocá <b>Armar compra</b>.</p>}
      {msg && <p className="text-sm">{msg}</p>}
      <div><p className="font-semibold mb-1">Sin comprar ({pend.length})</p>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">{pend.map((p) => fila(p, true))}{!pend.length && <p className="px-3 py-3 text-sm text-muted-foreground">No hay pedidos sin comprar.</p>}</div></div>
      {abiertos.length > 0 && <div><p className="font-semibold mb-1">En compra o comprados ({abiertos.length})</p><div className="rounded-2xl border border-border bg-card divide-y divide-border">{abiertos.map((p) => fila(p, false))}</div></div>}
      {cerrados.length > 0 && <div><button className="text-sm text-muted-foreground" onClick={() => setVerCerrados(!verCerrados)}>{verCerrados ? 'Ocultar' : 'Ver'} entregados y cancelados ({cerrados.length})</button>
        {verCerrados && <div className="mt-1 rounded-2xl border border-border bg-card divide-y divide-border">{cerrados.slice(0, 100).map((p) => fila(p, false))}</div>}</div>}
      {elegidos.length > 0 && (
        <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20"><div className="max-w-2xl mx-auto bg-background/95 backdrop-blur p-2 rounded-2xl border border-border flex gap-2">
          <Button variant="ghost" onClick={() => setElegidos([])}><X className="h-4 w-4" /></Button>
          <Button className="flex-1 h-12 text-base" onClick={() => setArmar({ proveedor: '', monto: '', moneda: 'ARS', entrega: '', nota: '' })}><ShoppingCart className="h-5 w-5" /> Armar compra ({elegidos.length})</Button>
        </div></div>
      )}
      <Dialog open={!!armar} onOpenChange={(v) => !v && setArmar(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Armar compra</DialogTitle></DialogHeader>
          {armar && <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{d.pedidos.filter((p) => elegidos.includes(p.id)).map(descPedido).join(' · ')}</p>
            <div><label className={lbl}>Proveedor</label><Input value={armar.proveedor} onChange={(e) => setArmar({ ...armar, proveedor: e.target.value })} className="h-11" /></div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2"><label className={lbl}>Monto total</label><Input value={armar.monto} onChange={(e) => setArmar({ ...armar, monto: e.target.value })} inputMode="decimal" className="h-11" /></div>
              <div><label className={lbl}>Moneda</label><select value={armar.moneda} onChange={(e) => setArmar({ ...armar, moneda: e.target.value })} className={sel}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></div>
            </div>
            <div><label className={lbl}>Entrega estimada</label><Input type="date" value={armar.entrega} onChange={(e) => setArmar({ ...armar, entrega: e.target.value })} className="h-11" /></div>
            <div><label className={lbl}>Nota</label><Input value={armar.nota} onChange={(e) => setArmar({ ...armar, nota: e.target.value })} className="h-11" /></div>
            <p className="text-xs text-muted-foreground">Desde {armar.moneda === 'USD' ? `US$ ${Number(d.conf.monto_aprobacion_usd).toLocaleString('es-AR')}` : `$ ${Number(d.conf.monto_aprobacion).toLocaleString('es-AR')}`} (o sin monto) le llega al dueño para aprobar.</p>
            <Button className="w-full h-11" onClick={crear}>Crear compra</Button>
          </div>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!rech} onOpenChange={(v) => !v && setRech(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>No comprar</DialogTitle></DialogHeader>
          {rech && <div className="space-y-3"><p className="text-sm">{rech.item}</p><div><label className={lbl}>Motivo (le llega al que lo pidió)</label><Input value={rech.motivo} onChange={(e) => setRech({ ...rech, motivo: e.target.value })} className="h-11" placeholder="Ej: ya hay en el depósito" /></div><Button variant="destructive" className="w-full" onClick={rechazar}>No comprar</Button></div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
