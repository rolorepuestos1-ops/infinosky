import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { aplicarPromos } from '@/lib/promos';
import { CATEGORIAS_SUPER } from '@/lib/super';
import { LOGO, logoOnError } from '@/lib/logo';
import { Search, Plus, Minus, ShoppingCart, X, Loader2, Tag, Store, Truck } from 'lucide-react';

// Tienda online del súper (sin usuario): el cliente arma el pedido desde el celular y lo retira o se lo llevan.
// Precios, stock y promos salen del sistema; el total final lo calcula el servidor.
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });
export async function tiendaApi(accion, cuerpo = {}) {
  const r = await fetch(`/api/index.php?accion=${accion}`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-NF-App': '1' }, body: JSON.stringify(cuerpo) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error || 'Sin conexión. Probá de nuevo.');
  return d;
}
const CARRITO = 'tienda_carrito';
const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function Tienda() {
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [carrito, setCarrito] = useState(() => { try { return JSON.parse(localStorage.getItem(CARRITO) || '{}'); } catch { return {}; } });
  const [verCarrito, setVerCarrito] = useState(false);
  const [f, setF] = useState(() => { try { return { entrega: 'retiro', pago: 'mp', nombre: '', telefono: '', direccion: '', nota: '', ...JSON.parse(localStorage.getItem('tienda_cliente') || '{}') }; } catch { return { entrega: 'retiro', pago: 'mp', nombre: '', telefono: '', direccion: '', nota: '' }; } });
  const [enviando, setEnviando] = useState(false);
  const [errEnvio, setErrEnvio] = useState('');

  useEffect(() => { tiendaApi('tienda_datos').then(setD).catch((e) => setError(e.message)); }, []);
  useEffect(() => { try { localStorage.setItem(CARRITO, JSON.stringify(carrito)); } catch { /* */ } }, [carrito]);
  useEffect(() => {
    if (!d?.conf) return;
    setF((x) => ({ ...x, entrega: d.conf.retiro ? (x.entrega === 'envio' && d.conf.envio ? 'envio' : 'retiro') : 'envio', pago: d.conf.pago_mp ? x.pago : 'entrega' }));
  }, [d?.conf]);

  const porId = useMemo(() => Object.fromEntries((d?.productos || []).map((p) => [p.id, p])), [d]);
  const cats = useMemo(() => [...new Set((d?.productos || []).map((p) => p.categoria))], [d]);
  const conPromo = useMemo(() => new Set((d?.promos || []).flatMap((p) => [...(p.productos || []), ...(p.componentes || []).map((c) => c.repuesto_id)]).map(String)), [d]);
  const lista = useMemo(() => {
    const pal = sinTildes(q).split(/\s+/).filter((x) => x.length >= 2);
    return (d?.productos || []).filter((p) => (!cat || p.categoria === cat) && pal.every((x) => sinTildes(`${p.nombre} ${p.marca}`).includes(x)));
  }, [d, q, cat]);
  const lineas = Object.entries(carrito).filter(([id, n]) => porId[id] && n > 0).map(([id, n]) => ({ repuesto_id: id, cantidad: Math.min(n, porId[id].stock), precio_unitario: porId[id].precio }));
  const promo = useMemo(() => aplicarPromos(lineas, d?.promos || []), [JSON.stringify(lineas), d]);
  const sub = lineas.reduce((a, l) => a + l.precio_unitario * l.cantidad, 0) - promo.descuento;
  const envio = f.entrega === 'envio' && d?.conf ? (d.conf.envio_gratis_desde > 0 && sub >= d.conf.envio_gratis_desde ? 0 : d.conf.costo_envio) : 0;
  const unidades = lineas.reduce((a, l) => a + l.cantidad, 0);
  const poner = (id, n) => setCarrito((c) => { const x = { ...c }; const s = porId[id]?.stock ?? 0; if (n <= 0) delete x[id]; else x[id] = Math.min(n, s); return x; });

  const pedir = async () => {
    setEnviando(true); setErrEnvio('');
    try {
      try { localStorage.setItem('tienda_cliente', JSON.stringify({ nombre: f.nombre, telefono: f.telefono, direccion: f.direccion })); } catch { /* */ }
      const r = await tiendaApi('tienda_pedir', { ...f, items: lineas.map((l) => ({ id: l.repuesto_id, cantidad: l.cantidad })) });
      // El pedido ya se hizo: el carrito se borra del celular en el acto (antes de salir de la página)
      try { localStorage.removeItem(CARRITO); } catch { /* */ }
      setCarrito({});
      if (r.pago_link) window.location.href = r.pago_link;
      else nav(`/tienda/pedido?t=${r.token}`);
    } catch (e) { setErrEnvio(e.message); }
    setEnviando(false);
  };

  if (error) return <div className="min-h-screen flex items-center justify-center p-6 text-center text-muted-foreground">{error}</div>;
  if (!d) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  if (!d.activa) return <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center gap-2"><Store className="h-10 w-10 text-muted-foreground" /><p className="text-lg font-semibold">{d.comercio.nombre}</p><p className="text-muted-foreground">La tienda online no está abierta en este momento.</p></div>;

  return (
    <div className="min-h-screen bg-background pb-28">
      <header className="sticky top-0 z-30 bg-card/95 backdrop-blur border-b border-border px-4 py-3 space-y-2">
        <div className="flex items-center gap-3">
          <img src={d.comercio.logo || LOGO} onError={logoOnError} alt="" className="h-9 w-auto" />
          <div className="min-w-0"><p className="font-bold leading-tight break-words">{d.comercio.nombre}</p><p className="text-xs text-muted-foreground">{[d.conf.retiro && 'Retiro en el local', d.conf.envio && 'Envío a domicilio'].filter(Boolean).join(' · ')}{d.conf.horario ? ` · ${d.conf.horario}` : ''}</p></div>
        </div>
        <div className="relative"><Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar (ej: yerba, leche)" className="w-full h-10 rounded-xl border border-input bg-background pl-9 pr-3 text-sm" /></div>
        <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5">
          <button onClick={() => setCat('')} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${!cat ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>Todo</button>
          {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${cat === c ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{CATEGORIAS_SUPER[c] || c}</button>)}
        </div>
      </header>
      {d.conf.aviso && <p className="mx-4 mt-3 rounded-xl bg-amber-500/10 border border-amber-500/40 px-3 py-2 text-sm text-amber-200">{d.conf.aviso}</p>}
      <main className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {lista.slice(0, 300).map((p) => {
          const n = carrito[p.id] || 0;
          return (
            <div key={p.id} className="rounded-2xl border border-border bg-card p-2.5 flex flex-col">
              <div className="relative aspect-square rounded-xl bg-white flex items-center justify-center overflow-hidden">
                {p.foto ? <img src={p.foto} alt="" loading="lazy" className="h-full w-full object-contain" /> : <ShoppingCart className="h-8 w-8 text-gray-300" />}
                {conPromo.has(String(p.id)) && <span className="absolute top-1.5 left-1.5 rounded-full bg-amber-400 text-black text-[10px] font-bold px-2 py-0.5 flex items-center gap-1"><Tag className="h-3 w-3" /> Promo</span>}
              </div>
              <p className="text-sm font-medium mt-2 leading-tight line-clamp-2 break-words">{p.nombre}</p>
              <p className="text-base font-bold mt-auto pt-1">{pesos(p.precio)}</p>
              {n === 0 ? <button onClick={() => poner(p.id, 1)} className="mt-1.5 h-9 rounded-xl bg-primary text-primary-foreground text-sm font-semibold">Agregar</button> : (
                <div className="mt-1.5 flex items-center justify-between">
                  <button onClick={() => poner(p.id, n - 1)} className="h-9 w-9 rounded-xl border border-border flex items-center justify-center"><Minus className="h-4 w-4" /></button>
                  <b>{n}</b>
                  <button onClick={() => poner(p.id, n + 1)} disabled={n >= p.stock} className="h-9 w-9 rounded-xl border border-border flex items-center justify-center disabled:opacity-40"><Plus className="h-4 w-4" /></button>
                </div>
              )}
            </div>
          );
        })}
        {lista.length === 0 && <p className="col-span-full text-center text-muted-foreground py-10">No encontramos productos con esa búsqueda.</p>}
      </main>

      {unidades > 0 && !verCarrito && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-background/95 border-t border-border">
          <button onClick={() => setVerCarrito(true)} className="w-full h-14 rounded-2xl bg-emerald-600 text-white font-bold text-lg flex items-center justify-between px-5">
            <span className="flex items-center gap-2"><ShoppingCart className="h-5 w-5" /> {unidades} {unidades === 1 ? 'producto' : 'productos'}</span><span>Ver pedido · {pesos(sub)}</span>
          </button>
        </div>
      )}

      {verCarrito && (
        <div className="fixed inset-0 z-40 bg-background overflow-y-auto">
          <div className="max-w-lg mx-auto p-4 space-y-4 pb-10">
            <div className="flex items-center justify-between"><p className="text-xl font-bold">Tu pedido</p><button onClick={() => setVerCarrito(false)} className="p-2"><X className="h-5 w-5" /></button></div>
            <div className="space-y-2">
              {lineas.map((l, i) => (
                <div key={l.repuesto_id} className="flex items-center gap-2 rounded-xl border border-border p-2">
                  <span className="flex-1 min-w-0 text-sm break-words">{porId[l.repuesto_id].nombre}</span>
                  <button onClick={() => poner(l.repuesto_id, l.cantidad - 1)} className="h-8 w-8 rounded-lg border border-border flex items-center justify-center"><Minus className="h-3.5 w-3.5" /></button>
                  <b className="w-5 text-center">{l.cantidad}</b>
                  <button onClick={() => poner(l.repuesto_id, l.cantidad + 1)} className="h-8 w-8 rounded-lg border border-border flex items-center justify-center"><Plus className="h-3.5 w-3.5" /></button>
                  <span className="w-20 text-right text-sm">{promo.por_linea[i] ? <><s className="text-muted-foreground block text-xs">{pesos(l.precio_unitario * l.cantidad)}</s><b className="text-emerald-500">{pesos(l.precio_unitario * l.cantidad - promo.por_linea[i])}</b></> : <b>{pesos(l.precio_unitario * l.cantidad)}</b>}</span>
                </div>
              ))}
            </div>
            {promo.detalle.map((x) => <p key={x.promo_id} className="text-sm text-emerald-500 flex justify-between"><span className="flex items-center gap-1"><Tag className="h-4 w-4" /> {x.nombre}</span><b>−{pesos(x.monto)}</b></p>)}

            <div className="grid grid-cols-2 gap-2">
              {d.conf.retiro && <button onClick={() => setF({ ...f, entrega: 'retiro' })} className={`rounded-xl border p-3 text-sm flex flex-col items-center gap-1 ${f.entrega === 'retiro' ? 'border-primary bg-primary/10' : 'border-border'}`}><Store className="h-5 w-5" /> Retiro en el local</button>}
              {d.conf.envio && <button onClick={() => setF({ ...f, entrega: 'envio' })} className={`rounded-xl border p-3 text-sm flex flex-col items-center gap-1 ${f.entrega === 'envio' ? 'border-primary bg-primary/10' : 'border-border'}`}><Truck className="h-5 w-5" /> Envío {d.conf.costo_envio > 0 ? pesos(d.conf.costo_envio) : 'gratis'}</button>}
            </div>
            {f.entrega === 'envio' && d.conf.zona && <p className="text-xs text-muted-foreground">Zona de envío: {d.conf.zona}{d.conf.envio_gratis_desde > 0 ? ` · Gratis desde ${pesos(d.conf.envio_gratis_desde)}` : ''}</p>}
            <div className="space-y-2">
              <input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Tu nombre" className="w-full h-11 rounded-xl border border-input bg-background px-3" />
              <input value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} placeholder="Tu teléfono (con código de área)" inputMode="tel" className="w-full h-11 rounded-xl border border-input bg-background px-3" />
              {f.entrega === 'envio' && <input value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} placeholder="Dirección de entrega" className="w-full h-11 rounded-xl border border-input bg-background px-3" />}
              <input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Aclaraciones (opcional)" className="w-full h-11 rounded-xl border border-input bg-background px-3" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {d.conf.pago_mp && <button onClick={() => setF({ ...f, pago: 'mp' })} className={`rounded-xl border p-3 text-sm ${f.pago === 'mp' ? 'border-primary bg-primary/10' : 'border-border'}`}>Pagar ahora con Mercado Pago</button>}
              {d.conf.pago_entrega && <button onClick={() => setF({ ...f, pago: 'entrega' })} className={`rounded-xl border p-3 text-sm ${f.pago === 'entrega' ? 'border-primary bg-primary/10' : 'border-border'}`}>Pagar {f.entrega === 'envio' ? 'al recibir' : 'al retirar'}</button>}
            </div>
            <div className="rounded-xl bg-muted/40 p-3 space-y-1 text-sm">
              <p className="flex justify-between"><span>Productos</span><span>{pesos(sub)}</span></p>
              {f.entrega === 'envio' && <p className="flex justify-between"><span>Envío</span><span>{envio > 0 ? pesos(envio) : 'Gratis'}</span></p>}
              <p className="flex justify-between text-lg font-bold"><span>Total</span><span>{pesos(sub + envio)}</span></p>
              {d.conf.minimo > 0 && sub < d.conf.minimo && <p className="text-xs text-amber-500">El pedido mínimo es de {pesos(d.conf.minimo)}</p>}
            </div>
            {f.pago === 'entrega' && (
              <p className="text-xs text-muted-foreground">
                {d.conf.tope_sin_pago > 0 && sub + envio > d.conf.tope_sin_pago ? `Los pedidos de más de ${pesos(d.conf.tope_sin_pago)} se pagan por adelantado con Mercado Pago. ` : ''}
                {d.conf.confirma_whatsapp ? 'Si es tu primer pedido, te vamos a pedir que lo confirmes por WhatsApp con un toque.' : ''}
              </p>
            )}
            {errEnvio && <p className="text-sm text-rose-500">{errEnvio}</p>}
            <button onClick={pedir} disabled={enviando || !lineas.length || (d.conf.minimo > 0 && sub < d.conf.minimo)} className="w-full h-14 rounded-2xl bg-emerald-600 text-white font-bold text-lg disabled:opacity-50">
              {enviando ? <Loader2 className="h-5 w-5 animate-spin mx-auto" /> : f.pago === 'mp' ? 'Hacer el pedido y pagar' : 'Hacer el pedido'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
