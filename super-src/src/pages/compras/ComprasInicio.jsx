import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { k, useCoord, descPedido, cuandoPara, EST_PEDIDO, EST_COMPRA, Chip, plataC } from '@/lib/coord';
import { InstalarYAvisos } from '@/components/AvisosCelular';
import { Mic, Send, Loader2, CheckCircle2, Undo2, ShoppingCart, ClipboardList, BadgeCheck, Truck, AlertTriangle } from 'lucide-react';

const Reconocedor = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

// Inicio: pedir hablando, ver cómo van mis pedidos y (para el comprador y el dueño) lo que espera
export default function ComprasInicio() {
  const { d, error, cargar } = useCoord();
  const [txt, setTxt] = useState('');
  const [oyendo, setOyendo] = useState(false);
  const [trab, setTrab] = useState(false);
  const [hecho, setHecho] = useState(null);
  const [msg, setMsg] = useState('');
  const rec = useRef(null);
  const enviar = async (texto = txt) => {
    if (texto.trim().length < 2) return;
    setTrab(true); setMsg(''); setHecho(null);
    try {
      const r = await k('coordPedir', { texto: texto.trim(), cid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` });
      setHecho(r.pedidos); setTxt(''); cargar();
    } catch (e) { setMsg('❌ ' + e.message); }
    setTrab(false);
  };
  const escuchar = () => {
    if (!Reconocedor) { document.getElementById('coord-pedir')?.focus(); setMsg('Tocá el micrófono 🎤 del teclado, hablá y después la flechita.'); return; }
    if (oyendo) { rec.current?.stop(); return; }
    const r = new Reconocedor(); r.lang = 'es-AR'; r.interimResults = true; r.continuous = false;
    let dicho = '';
    r.onresult = (e) => { dicho = Array.from(e.results).map((x) => x[0].transcript).join(' '); setTxt(dicho); };
    r.onend = () => { setOyendo(false); if (dicho.trim().length >= 2) enviar(dicho); };
    r.onerror = () => setOyendo(false);
    rec.current = r; setOyendo(true); setHecho(null); setMsg(''); r.start();
  };
  const deshacer = async () => { try { for (const p of hecho) await k('coordPedidoCancelar', { id: p.id, borrar: true }); setHecho(null); setMsg('Listo, lo borré.'); cargar(); } catch (e) { setMsg('❌ ' + e.message); } };
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const mios = d.pedidos.filter((p) => p.por_id === d.yo_id);
  const abiertosMios = mios.filter((p) => ['pendiente', 'en_compra', 'comprado'].includes(p.estado));
  const llegados = mios.filter((p) => p.estado === 'entregado').slice(0, 3);
  const sinComprar = d.pedidos.filter((p) => p.estado === 'pendiente');
  const urg = sinComprar.filter((p) => p.urgente || (p.para && cuandoPara(p.para).startsWith('atrasado')));
  const paraAprobar = d.compras.filter((c) => c.estado === 'esperando_aprobacion');
  const paraComprar = d.compras.filter((c) => c.estado === 'aprobada');
  const enCamino = d.compras.filter((c) => ['comprada', 'en_camino'].includes(c.estado));
  const esDueno = d.usuarios.length > 0;
  return (
    <div className="space-y-4 pb-24 max-w-2xl">
      <div><h1 className="text-2xl font-bold tracking-tight">Compras</h1><p className="text-sm text-muted-foreground">Hola {d.yo.split(' ')[0]}</p></div>
      <div className="rounded-2xl border border-primary/40 bg-card p-3 space-y-2">
        <p className="text-sm font-medium">¿Qué necesitás? Decilo y le llega al comprador</p>
        <button onClick={escuchar} className={`w-full rounded-2xl py-4 flex items-center justify-center gap-2 text-lg font-semibold ${oyendo ? 'bg-rose-600 text-white animate-pulse' : 'bg-primary text-primary-foreground'}`}>
          <Mic className="h-6 w-6" /> {oyendo ? 'Te escucho… tocá para terminar' : 'Tocá y hablá'}
        </button>
        <div className="flex gap-2">
          <textarea id="coord-pedir" value={txt} rows={1} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }} placeholder='O escribí: "necesito 2 filtros de aceite para el campo norte para el viernes"' className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm resize-none" />
          <Button size="icon" onClick={() => enviar()} disabled={trab || txt.trim().length < 2} className="h-11 w-11">{trab ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}</Button>
        </div>
        {hecho && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3 flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="text-sm flex-1 space-y-1">{hecho.map((p) => <p key={p.id}><b>Pedido enviado:</b> {descPedido(p)}{p.lugar ? ` · ${p.lugar}` : ''}{p.para ? ` · ${cuandoPara(p.para)}` : ''}{p.urgente ? ' · URGENTE' : ''}</p>)}</div>
            <Button size="sm" variant="ghost" onClick={deshacer}><Undo2 className="h-4 w-4" /> Deshacer</Button>
          </div>
        )}
        {msg && <p className="text-sm">{msg}</p>}
      </div>
      <InstalarYAvisos />
      {(esDueno || d.soy_comprador) && (
        <div className="grid grid-cols-2 gap-2">
          {esDueno && <Tarjeta to="/compras/compras?filtro=esperando_aprobacion" n={paraAprobar.length} t="Para aprobar" icon={BadgeCheck} alerta={paraAprobar.length > 0} />}
          {d.soy_comprador && <Tarjeta to="/compras/pedidos" n={sinComprar.length} t="Pedidos sin comprar" icon={ClipboardList} alerta={urg.length > 0} extra={urg.length ? `${urg.length} urgente${urg.length > 1 ? 's' : ''}` : ''} />}
          {d.soy_comprador && <Tarjeta to="/compras/compras?filtro=aprobada" n={paraComprar.length} t="Aprobadas, para comprar" icon={ShoppingCart} />}
          <Tarjeta to="/compras/compras?filtro=en_camino" n={enCamino.length} t="Compradas / en camino" icon={Truck} />
        </div>
      )}
      {paraAprobar.length > 0 && esDueno && (
        <div className="rounded-2xl border border-amber-500/40 bg-card divide-y divide-border">
          <p className="px-3 py-2 font-semibold text-sm flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-300" /> Esperan tu aprobación</p>
          {paraAprobar.slice(0, 5).map((c) => <Link key={c.id} to={`/compras/compras?ver=${c.id}`} className="block px-3 py-2 text-sm"><b>{plataC(c.monto, c.moneda)}</b> · {c.titulo}{c.proveedor ? ` · ${c.proveedor}` : ''} <span className="text-muted-foreground">· {c.por}</span></Link>)}
        </div>
      )}
      <div>
        <p className="font-semibold mb-2">Mis pedidos</p>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {abiertosMios.map((p) => <FilaPedido key={p.id} p={p} d={d} />)}
          {llegados.map((p) => <FilaPedido key={p.id} p={p} d={d} />)}
          {!abiertosMios.length && !llegados.length && <p className="px-3 py-3 text-sm text-muted-foreground">No tenés pedidos. Tocá el botón y decí qué necesitás.</p>}
        </div>
      </div>
    </div>
  );
}

function Tarjeta({ to, n, t, icon: I, alerta, extra }) {
  return <Link to={to} className={`rounded-2xl border bg-card p-3 ${alerta ? 'border-amber-500/50' : 'border-border'}`}><I className={`h-5 w-5 ${alerta ? 'text-amber-300' : 'text-primary'}`} /><p className="text-2xl font-bold mt-1">{n}</p><p className="text-xs text-muted-foreground">{t}{extra ? <span className="text-amber-300"> · {extra}</span> : null}</p></Link>;
}

export function FilaPedido({ p, d }) {
  const compra = p.compra_id ? d.compras.find((c) => c.id === p.compra_id) : null;
  return (
    <div className="px-3 py-2.5 flex items-start gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium">{descPedido(p)}{p.urgente && p.estado === 'pendiente' ? <span className="ml-2 text-[11px] text-rose-300 font-bold">URGENTE</span> : null}</p>
        <p className="text-xs text-muted-foreground">{[p.lugar, p.para && !['entregado', 'cancelado', 'rechazado'].includes(p.estado) ? cuandoPara(p.para) : '', compra?.entrega && ['comprado'].includes(p.estado) ? `llega el ${compra.entrega.split('-').reverse().slice(0, 2).join('/')}` : '', p.motivo ? `motivo: ${p.motivo}` : ''].filter(Boolean).join(' · ')}</p>
      </div>
      <Chip e={p.estado} mapa={EST_PEDIDO} />
    </div>
  );
}
export { EST_COMPRA };
