import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import { imprimirHTML } from '@/lib/ticket';
import { useComercio } from '@/lib/comercio';
import { Loader2, ShoppingBag, Settings, MessageCircle, Printer, Copy, ExternalLink, Store, Truck } from 'lucide-react';

// Pedidos que llegan de la tienda online: preparar, avisar al cliente y entregar (al entregar se registra la venta).
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const ESTADOS = { sin_confirmar: 'Falta confirmar', esperando_pago: 'Esperando el pago', nuevo: 'Nuevo', preparando: 'Preparando', listo: 'Listo para retirar', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' };
const COLOR = { sin_confirmar: 'bg-amber-500/15 text-amber-400', esperando_pago: 'bg-amber-500/15 text-amber-400', nuevo: 'bg-sky-500/15 text-sky-400', preparando: 'bg-amber-500/15 text-amber-400', listo: 'bg-emerald-500/15 text-emerald-400', en_camino: 'bg-emerald-500/15 text-emerald-400', entregado: 'bg-muted text-muted-foreground', cancelado: 'bg-rose-500/15 text-rose-400' };
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function Config({ onCerrar }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { llamar('tiendaConfig').then(setD).catch((e) => setError(e.message)); }, []);
  const c = (x) => setD((v) => ({ ...v, conf: { ...v.conf, ...x } }));
  const guardar = async () => { setGuardando(true); setError(''); try { await llamar('tiendaConfig', { ...d.conf, guardar: true }); onCerrar(); } catch (e) { setError(e.message); } setGuardando(false); };
  const url = `${window.location.origin}/tienda`;
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Tienda online</DialogTitle></DialogHeader>
        {!d ? <Loader2 className="h-5 w-5 animate-spin" /> : (
          <div className="space-y-3 text-sm">
            <label className="flex items-center justify-between gap-3"><span className="font-semibold">Tienda abierta</span><Switch checked={!!d.conf.activa} onCheckedChange={(v) => c({ activa: v })} /></label>
            <div className="rounded-lg bg-muted px-3 py-2 flex items-center gap-2"><span className="flex-1 break-all text-xs">{url}</span>
              <button onClick={() => navigator.clipboard?.writeText(url)} title="Copiar"><Copy className="h-4 w-4" /></button>
              <a href={url} target="_blank" rel="noreferrer" title="Abrir"><ExternalLink className="h-4 w-4" /></a></div>
            <p className="text-xs text-muted-foreground">Se muestran los {d.productos} productos con stock y precio (lo que se vende por kilo no). Compartí el link por WhatsApp, Instagram o con un QR en la caja.</p>
            <label className="flex items-center justify-between"><span>Retiro en el local</span><Switch checked={!!d.conf.retiro} onCheckedChange={(v) => c({ retiro: v })} /></label>
            <label className="flex items-center justify-between"><span>Envío a domicilio</span><Switch checked={!!d.conf.envio} onCheckedChange={(v) => c({ envio: v })} /></label>
            {d.conf.envio && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-muted-foreground">Costo del envío<Input value={d.conf.costo_envio || ''} onChange={(e) => c({ costo_envio: e.target.value })} inputMode="decimal" /></label>
                <label className="text-xs text-muted-foreground">Gratis desde (opcional)<Input value={d.conf.envio_gratis_desde || ''} onChange={(e) => c({ envio_gratis_desde: e.target.value })} inputMode="decimal" /></label>
                <label className="text-xs text-muted-foreground col-span-2">Zona de envío<Input value={d.conf.zona} onChange={(e) => c({ zona: e.target.value })} placeholder="Ej: todo el pueblo" /></label>
              </div>
            )}
            <label className="text-xs text-muted-foreground block">Pedido mínimo (opcional)<Input value={d.conf.minimo || ''} onChange={(e) => c({ minimo: e.target.value })} inputMode="decimal" /></label>
            <label className="text-xs text-muted-foreground block">Horario de entrega o retiro<Input value={d.conf.horario} onChange={(e) => c({ horario: e.target.value })} placeholder="Ej: lunes a sábado de 9 a 20" /></label>
            <label className="text-xs text-muted-foreground block">Aviso arriba de la tienda (opcional)<Input value={d.conf.aviso} onChange={(e) => c({ aviso: e.target.value })} placeholder="Ej: los pedidos de la tarde salen al día siguiente" /></label>
            <label className="flex items-center justify-between"><span>Pago con Mercado Pago{!d.mp_listo && <span className="block text-xs text-amber-400">Primero configurá Mercado Pago en Autocobro</span>}</span><Switch checked={!!d.conf.pago_mp} onCheckedChange={(v) => c({ pago_mp: v })} disabled={!d.mp_listo} /></label>
            <label className="flex items-center justify-between"><span>Pago al recibir o retirar</span><Switch checked={!!d.conf.pago_entrega} onCheckedChange={(v) => c({ pago_entrega: v })} /></label>
            <label className="text-xs text-muted-foreground block">WhatsApp del local (los clientes nuevos confirman su pedido acá)<Input value={d.conf.whatsapp} onChange={(e) => c({ whatsapp: e.target.value })} placeholder="Ej: 2392 123456" inputMode="tel" /></label>
            <div className="rounded-lg border border-border p-2 space-y-2">
              <p className="text-xs font-semibold">Contra pedidos en broma</p>
              <p className="text-[11px] text-muted-foreground">Los clientes conocidos (con fiado, puntos o un pedido ya retirado) pagan al retirar como siempre. Los nuevos confirman por WhatsApp o pagan con Mercado Pago.</p>
              <label className="text-xs text-muted-foreground block">Pedidos sin pagar: hasta $ (0 = sin tope)<Input value={d.conf.tope_sin_pago ?? ''} onChange={(e) => c({ tope_sin_pago: e.target.value })} inputMode="decimal" /></label>
              <label className="text-xs text-muted-foreground block">Si no lo retira en estas horas, se cancela solo (0 = nunca)<Input value={d.conf.horas_retiro ?? ''} onChange={(e) => c({ horas_retiro: e.target.value })} inputMode="numeric" /></label>
              {Object.keys(d.bloqueados || {}).length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs">Tienen que pagar por adelantado (no retiraron):</p>
                  {Object.entries(d.bloqueados).map(([k, b]) => (
                    <p key={k} className="text-xs flex justify-between gap-2"><span>{b.nombre} · {b.telefono} · pedido #{b.pedido}</span>
                      <button className="text-sky-400 underline" onClick={async () => { const r = await llamar('tiendaConfig', { desbloquear: k }); setD(r); }}>Perdonar</button></p>
                  ))}
                </div>
              )}
            </div>
            {error && <p className="text-rose-400">{error}</p>}
            <Button onClick={guardar} disabled={guardando} className="w-full">{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function PedidosOnline() {
  const { user } = useAuth();
  const esAdmin = user?.role === 'admin';
  const comercio = useComercio();
  const [d, setD] = useState(null);
  const [ver, setVer] = useState('activos');
  const [config, setConfig] = useState(false);
  const [entregar, setEntregar] = useState(null);
  const [trabajando, setTrabajando] = useState('');
  const nuevosAntes = useRef(null);
  const cargar = () => llamar('tiendaPedidos').then((x) => {
    // Aviso con sonido cuando entra un pedido nuevo
    if (nuevosAntes.current != null && x.nuevos > nuevosAntes.current) {
      try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); o.frequency.value = 880; o.connect(a.destination); o.start(); setTimeout(() => { o.stop(); a.close(); }, 400); } catch { /* */ }
    }
    nuevosAntes.current = x.nuevos; setD(x);
  }).catch(() => {});
  useEffect(() => { cargar(); const i = setInterval(cargar, 20000); return () => clearInterval(i); }, []);

  const cambiar = async (p, estado, medio, cuenta, extra = {}) => {
    setTrabajando(p.id);
    try { await llamar('tiendaEstado', { id: p.id, estado, medio, cuenta_id: cuenta?.id || '', cuenta_nombre: cuenta?.nombre || '', ...extra }); await cargar(); } catch (e) { alert(e.message); }
    setTrabajando('');
  };
  // Fiado: elegir la cuenta del cliente (se busca sola por el teléfono del pedido)
  const [fiado, setFiado] = useState(null); // { cuentas, q, elegida }
  const abrirFiado = async () => {
    const t7 = String(entregar.telefono || '').replace(/\D/g, '').slice(-7);
    let cuentas = [];
    try { cuentas = (await llamar('ctaCliLista')).cuentas || []; } catch { /* */ }
    const elegida = cuentas.find((c) => t7.length === 7 && String(c.telefono || '').replace(/\D/g, '').slice(-7) === t7) || null;
    setFiado({ cuentas, q: elegida ? elegida.nombre : entregar.nombre, elegida });
  };
  const sinT = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const avisoWA = (p, estado) => {
    const txt = { preparando: `Hola ${p.nombre}! Estamos preparando tu pedido #${p.numero} de ${comercio}.`, listo: `Hola ${p.nombre}! Tu pedido #${p.numero} ya está listo para retirar en ${comercio}. Total ${formatCurrency(p.total)}${p.pagado ? ' (ya pagado)' : ''}.`, en_camino: `Hola ${p.nombre}! Tu pedido #${p.numero} de ${comercio} ya salió para tu casa.`, cancelado: `Hola ${p.nombre}, tuvimos que cancelar tu pedido #${p.numero}. Escribinos para resolverlo.` }[estado];
    return txt ? linkWhatsApp(p.telefono, txt) : '';
  };
  const imprimir = (p) => imprimirHTML(`<h2>Pedido #${p.numero}</h2><p>${esc(p.nombre)} · ${esc(p.telefono)}<br>${p.entrega === 'envio' ? `Envío: ${esc(p.direccion)}` : 'Retira en el local'}${p.nota ? `<br>Nota: ${esc(p.nota)}` : ''}</p><hr><table>${p.items.map((x) => `<tr><td>☐ ${x.cantidad} × ${esc(x.nombre)}</td></tr>`).join('')}</table><hr><p class="t">TOTAL ${formatCurrency(p.total)}</p><p>${p.pago === 'mp' ? (p.pagado ? 'PAGADO con Mercado Pago' : 'Mercado Pago: TODAVÍA NO PAGÓ') : 'Paga al ' + (p.entrega === 'envio' ? 'recibir' : 'retirar')}</p>`);

  const lista = (d?.pedidos || []).filter((p) => (ver === 'activos' ? !['entregado', 'cancelado'].includes(p.estado) : ['entregado', 'cancelado'].includes(p.estado)));
  return (
    <div className="space-y-4">
      <PageHeader title="Pedidos online" subtitle="Lo que piden los clientes desde la tienda online" action={esAdmin && <Button variant="outline" onClick={() => setConfig(true)} className="gap-2"><Settings className="h-4 w-4" /> Tienda online</Button>} />
      {d && !d.activa && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">La tienda online está cerrada.{esAdmin ? ' Abrila desde «Tienda online».' : ''}</p>}
      <div className="flex gap-2">{[['activos', 'Para atender'], ['cerrados', 'Entregados y cancelados']].map(([k, t]) => <Button key={k} size="sm" variant={ver === k ? 'default' : 'outline'} onClick={() => setVer(k)}>{t}</Button>)}</div>
      {!d ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : lista.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground"><ShoppingBag className="h-8 w-8 mx-auto mb-2 opacity-60" />{ver === 'activos' ? 'No hay pedidos para atender.' : 'Todavía no hay pedidos cerrados.'}</div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista.map((p) => {
            const sig = { nuevo: 'preparando', preparando: p.entrega === 'envio' ? 'en_camino' : 'listo' }[p.estado];
            return (
              <div key={p.id} className="rounded-xl border border-border bg-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold">#{p.numero} · {p.nombre}</p>
                    <p className="text-xs text-muted-foreground">{new Date(p.fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {p.telefono}</p>
                  </div>
                  <span className={`text-[11px] font-semibold px-2 py-1 rounded-full shrink-0 ${COLOR[p.estado]}`}>{ESTADOS[p.estado]}</span>
                </div>
                <p className="text-sm flex items-center gap-1.5">{p.entrega === 'envio' ? <><Truck className="h-4 w-4" /> Envío a {p.direccion}</> : <><Store className="h-4 w-4" /> Retira en el local</>}</p>
                {p.nota && <p className="text-sm text-amber-300">Nota: {p.nota}</p>}
                {p.estado === 'sin_confirmar' && <p className="text-xs text-amber-300">Cliente nuevo: no lo prepares hasta que llegue su WhatsApp «Confirmo mi pedido #{p.numero}». Si no confirma en 2 horas, se cancela solo.</p>}
                {p.estado === 'esperando_pago' && <p className="text-xs text-amber-300">Eligió pagar con Mercado Pago y todavía no pagó. Si no paga en 2 horas, se cancela solo.</p>}
                {p.estado === 'cancelado' && p.motivo_cancelacion && <p className="text-xs text-rose-400">Motivo: {p.motivo_cancelacion}</p>}
                <div className="text-sm border-t border-border/60 pt-2 space-y-0.5">
                  {p.items.map((x) => <p key={x.repuesto_id} className="flex justify-between gap-2"><span className="break-words min-w-0">{x.cantidad} × {x.nombre}</span><span className="text-muted-foreground">{formatCurrency(x.precio_unitario * x.cantidad)}</span></p>)}
                  {p.promos?.map((x) => <p key={x.promo_id} className="flex justify-between text-emerald-400"><span>{x.nombre}</span><span>−{formatCurrency(x.monto)}</span></p>)}
                  {p.envio > 0 && <p className="flex justify-between"><span>Envío</span><span>{formatCurrency(p.envio)}</span></p>}
                  <p className="flex justify-between font-bold"><span>Total</span><span>{formatCurrency(p.total)}</span></p>
                  <p className={`text-xs ${p.pago === 'mp' ? (p.pagado ? 'text-emerald-400' : 'text-amber-400') : 'text-muted-foreground'}`}>{p.pago === 'mp' ? (p.pagado ? '✓ Pagado con Mercado Pago' : 'Eligió Mercado Pago: todavía no pagó') : `Paga al ${p.entrega === 'envio' ? 'recibir' : 'retirar'}`}</p>
                </div>
                {!['entregado', 'cancelado'].includes(p.estado) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {p.estado === 'sin_confirmar' && <Button size="sm" disabled={trabajando === p.id} onClick={() => cambiar(p, 'nuevo')}>Llegó el WhatsApp: confirmar</Button>}
                    {sig && <Button size="sm" disabled={trabajando === p.id} onClick={() => cambiar(p, sig)}>{sig === 'preparando' ? 'Empezar a preparar' : sig === 'listo' ? 'Está listo' : 'Salió el envío'}</Button>}
                    {['listo', 'en_camino', 'preparando'].includes(p.estado) && <Button size="sm" variant="outline" disabled={trabajando === p.id} onClick={() => (p.pagado ? cambiar(p, 'entregado') : setEntregar(p))} className="border-emerald-500/50">Entregado</Button>}
                    {avisoWA(p, p.estado === 'nuevo' ? 'preparando' : p.estado) && <a href={avisoWA(p, p.estado === 'nuevo' ? 'preparando' : p.estado)} target="_blank" rel="noreferrer"><Button size="sm" variant="ghost" className="gap-1"><MessageCircle className="h-3.5 w-3.5" /> Avisar</Button></a>}
                    <Button size="sm" variant="ghost" onClick={() => imprimir(p)} className="gap-1"><Printer className="h-3.5 w-3.5" /> Imprimir</Button>
                    {p.estado === 'listo' && !p.pagado && <Button size="sm" variant="ghost" className="text-rose-400" onClick={() => { if (confirm(`¿${p.nombre} no retiró el pedido #${p.numero}? Se cancela y la próxima vez va a tener que pagar por adelantado.`)) cambiar(p, 'cancelado', undefined, undefined, { no_retiro: true }); }}>No lo retiró</Button>}
                    <Button size="sm" variant="ghost" className="text-rose-400" onClick={() => { if (confirm(`¿Cancelar el pedido #${p.numero}?${p.pagado ? ' Ya lo pagó: la devolución se hace desde Mercado Pago.' : ''}`)) cambiar(p, 'cancelado'); }}>Cancelar</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {entregar && (
        <Dialog open onOpenChange={(o) => { if (!o) { setEntregar(null); setFiado(null); } }}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>¿Cómo pagó el pedido #{entregar.numero}?</DialogTitle></DialogHeader>
            <p className="text-2xl font-bold">{formatCurrency(entregar.total)}</p>
            <div className="grid grid-cols-2 gap-2">
              {[['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['transferencia', 'Transferencia'], ['mercadopago', 'QR Mercado Pago']].map(([k, t]) => (
                <Button key={k} variant="outline" onClick={() => { const p = entregar; setEntregar(null); setFiado(null); cambiar(p, 'entregado', k); }}>{t}</Button>
              ))}
              <Button variant="outline" onClick={abrirFiado} className={fiado ? 'border-primary' : ''}>Fiado (cuenta corriente)</Button>
            </div>
            {fiado && (() => {
              const q = sinT(fiado.q);
              const sug = q.length >= 2 ? fiado.cuentas.filter((c) => sinT(c.nombre).includes(q)).slice(0, 5) : [];
              const exacta = fiado.elegida || fiado.cuentas.find((c) => sinT(c.nombre) === q) || null;
              return (
                <div className="space-y-2 rounded-lg border border-border p-2">
                  <Input value={fiado.q} onChange={(e) => setFiado({ ...fiado, q: e.target.value, elegida: null })} placeholder="Nombre del cliente" />
                  {!exacta && sug.map((c) => <button key={c.id} onClick={() => setFiado({ ...fiado, q: c.nombre, elegida: c })} className="block w-full text-left text-sm rounded px-2 py-1 hover:bg-muted">{c.nombre} <span className="text-xs text-muted-foreground">· debe {formatCurrency(c.saldo)}</span></button>)}
                  {exacta ? <p className="text-xs text-muted-foreground">Cuenta de {exacta.nombre}: debe {formatCurrency(exacta.saldo)}{exacta.limite > 0 ? ` · límite ${formatCurrency(exacta.limite)}` : ''}</p>
                    : fiado.q.trim().length >= 3 && <p className="text-xs text-amber-400">No tiene cuenta: se le abre una nueva a nombre de «{fiado.q.trim()}».</p>}
                  <Button className="w-full" disabled={fiado.q.trim().length < 3} onClick={() => { const p = entregar; const c = exacta ? { id: exacta.id, nombre: exacta.nombre } : { id: '', nombre: fiado.q.trim() }; setEntregar(null); setFiado(null); cambiar(p, 'entregado', 'cuenta_corriente', c); }}>Fiar {formatCurrency(entregar.total)}</Button>
                </div>
              );
            })()}
            <p className="text-xs text-muted-foreground">Al marcarlo entregado se descuenta el stock y entra la plata a la caja.</p>
          </DialogContent>
        </Dialog>
      )}
      {config && <Config onCerrar={() => { setConfig(false); cargar(); }} />}
    </div>
  );
}
