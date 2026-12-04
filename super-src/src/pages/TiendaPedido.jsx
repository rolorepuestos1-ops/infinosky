import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { tiendaApi } from '@/pages/Tienda';
import { Loader2, CheckCircle2, Circle, MessageCircle } from 'lucide-react';

// Seguimiento del pedido online: el cliente ve en qué estado está y si ya se registró el pago.
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });

export default function TiendaPedido() {
  const [sp] = useSearchParams();
  const t = sp.get('t') || '';
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let vivo = true;
    const cargar = () => tiendaApi('tienda_estado', { t }).then((x) => { if (vivo) setD(x); }).catch((e) => { if (vivo) setError(e.message); });
    cargar(); const i = setInterval(cargar, 15000);
    return () => { vivo = false; clearInterval(i); };
  }, [t]);
  if (error && !d) return <div className="min-h-screen flex items-center justify-center p-6 text-center text-muted-foreground">{error}</div>;
  if (!d) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  const p = d.pedido;
  const pasos = p.estado === 'cancelado' ? [['cancelado', 'Cancelado']] : [[p.estado === 'sin_confirmar' ? 'sin_confirmar' : p.estado === 'esperando_pago' ? 'esperando_pago' : 'nuevo', p.estado === 'sin_confirmar' ? 'Recibido (falta confirmar)' : p.estado === 'esperando_pago' ? 'Recibido (falta el pago)' : 'Recibido'], ['preparando', 'Preparando'], p.entrega === 'envio' ? ['en_camino', 'En camino'] : ['listo', 'Listo para retirar'], ['entregado', 'Entregado']];
  const orden = pasos.map((x) => x[0]); const actual = ['sin_confirmar', 'esperando_pago'].includes(p.estado) ? -1 : orden.indexOf(p.estado);
  const wa = d.whatsapp ? `https://wa.me/${d.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, consulto por mi pedido #${p.numero} (${p.nombre})`)}` : '';
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-md mx-auto p-5 space-y-4">
        <p className="text-sm text-muted-foreground">{d.comercio.nombre}</p>
        <h1 className="text-2xl font-bold">Pedido #{p.numero}</h1>
        <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
          {pasos.map(([k, txt], i) => (
            <p key={k} className={`flex items-center gap-2 ${i <= actual ? 'text-foreground font-semibold' : 'text-muted-foreground'}`}>
              {i <= actual ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5" />} {txt}
            </p>
          ))}
        </div>
        {p.estado === 'sin_confirmar' && d.whatsapp && (
          <div className="rounded-2xl border border-emerald-500/50 bg-emerald-500/10 p-4 space-y-2">
            <p className="font-semibold">Falta un paso: confirmá tu pedido por WhatsApp</p>
            <p className="text-sm text-muted-foreground">Tocá el botón y mandá el mensaje que se escribe solo. Hasta que no llegue, el local no lo prepara (si no se confirma en 2 horas, se cancela).</p>
            <a href={`https://wa.me/${d.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Confirmo mi pedido #${p.numero} (${p.nombre}) por ${pesos(p.total)}`)}`} target="_blank" rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white font-bold py-3"><MessageCircle className="h-5 w-5" /> Confirmar por WhatsApp</a>
          </div>
        )}
        {p.estado === 'cancelado' && p.motivo_cancelacion && <p className="text-sm text-rose-400">Motivo: {p.motivo_cancelacion}</p>}
        {p.pago === 'mp' && (p.pagado
          ? <p className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 px-3 py-2 text-sm text-emerald-500">Pago con Mercado Pago recibido ✓</p>
          : <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 px-3 py-2 text-sm space-y-2"><p>Todavía no recibimos el pago.</p>{p.pago_link && p.estado !== 'cancelado' && <a href={p.pago_link} className="block text-center rounded-xl bg-sky-500 text-white font-semibold py-2.5">Pagar con Mercado Pago</a>}</div>)}
        {p.pago === 'entrega' && <p className="text-sm text-muted-foreground">Pagás {p.entrega === 'envio' ? 'cuando lo recibís' : 'cuando lo retirás'}.</p>}
        <div className="rounded-2xl border border-border bg-card p-4 space-y-1 text-sm">
          {p.items.map((x) => <p key={x.repuesto_id} className="flex justify-between gap-2"><span className="break-words min-w-0">{x.cantidad} × {x.nombre}</span><span>{pesos(x.precio_unitario * x.cantidad)}</span></p>)}
          {p.promos.map((x) => <p key={x.promo_id} className="flex justify-between text-emerald-500"><span>{x.nombre}</span><span>−{pesos(x.monto)}</span></p>)}
          {p.envio > 0 && <p className="flex justify-between"><span>Envío</span><span>{pesos(p.envio)}</span></p>}
          <p className="flex justify-between font-bold text-base pt-1"><span>Total</span><span>{pesos(p.total)}</span></p>
        </div>
        {wa && <a href={wa} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-sm"><MessageCircle className="h-4 w-4" /> Escribirle al súper</a>}
        <Link to="/tienda" className="block text-center text-sm text-muted-foreground underline">Volver a la tienda</Link>
      </div>
    </div>
  );
}
