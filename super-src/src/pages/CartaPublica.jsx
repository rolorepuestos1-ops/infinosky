import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { tiendaApi } from '@/pages/Tienda';
import VarianteDialog from '@/components/gastro/VarianteDialog';
import { formatCurrency } from '@/lib/format';
import { LOGO, logoOnError } from '@/lib/logo';
import { Loader2, Bell, Receipt, ShoppingBag, Minus, Plus, X, Check } from 'lucide-react';

const ESTADO = { por_confirmar: 'Esperando al mozo', enviado: 'En preparación', preparando: 'En preparación', listo: 'Ya sale', entregado: 'Entregado' };

// Carta del bar en el celular del cliente (QR de la mesa). Sin la mesa, sirve como carta para redes.
export default function CartaPublica() {
  const [params] = useSearchParams();
  const m = params.get('m') || '';
  const clave = 'carta_' + m;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [cat, setCat] = useState('');
  const [prod, setProd] = useState(null);
  const [pedido, setPedido] = useState(() => { try { return JSON.parse(window.sessionStorage.getItem(clave) || '[]'); } catch { return []; } });
  const [verPedido, setVerPedido] = useState(false);
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = useCallback(() => tiendaApi('carta_datos', { m }).then(setD).catch((e) => setError(e.message)), [m]);
  useEffect(() => { cargar(); const t = setInterval(() => { if (!document.hidden) cargar(); }, 20000); return () => clearInterval(t); }, [cargar]);
  useEffect(() => { try { window.sessionStorage.setItem(clave, JSON.stringify(pedido)); } catch { /* */ } }, [pedido, clave]);
  const cats = useMemo(() => [...new Set((d?.productos || []).map((p) => p.categoria))], [d]);
  const mesa = d?.mesa;
  const total = pedido.reduce((a, x) => a + x.precio * x.cantidad, 0);

  const llamar = async (tipo) => {
    setMsg('');
    try { await tiendaApi('carta_llamar', { m, tipo }); setMsg(tipo === 'cuenta' ? '✅ Le avisamos al mozo que querés la cuenta.' : '✅ El mozo ya viene.'); cargar(); } catch (e) { setMsg('❌ ' + e.message); }
  };
  const elegir = (p) => {
    if (p.agotado || !mesa?.pedir) return;
    if (p.variantes?.length) setProd(p);
    else setPedido((x) => { const i = x.findIndex((y) => y.repuesto_id === p.id && !y.variantes.length); if (i >= 0) return x.map((y, j) => (j === i ? { ...y, cantidad: y.cantidad + 1 } : y)); return [...x, { key: Math.random(), repuesto_id: p.id, nombre: p.nombre, cantidad: 1, variantes: [], nota: '', precio: p.precio }]; });
  };
  const enviar = async () => {
    setEnviando(true); setMsg('');
    try {
      const r = await tiendaApi('carta_pedir', { m, items: pedido.map(({ repuesto_id, cantidad, variantes, nota }) => ({ repuesto_id, cantidad, variantes, nota })) });
      setPedido([]); try { window.sessionStorage.removeItem(clave); } catch { /* */ }
      setVerPedido(false); setMsg('✅ ' + r.aviso); cargar();
    } catch (e) { setMsg('❌ ' + e.message); }
    setEnviando(false);
  };

  if (error) return <div className="min-h-screen flex items-center justify-center p-6 text-center text-muted-foreground">{error}</div>;
  if (!d) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;

  return (
    <div className="min-h-screen bg-background pb-28">
      <header className="sticky top-0 z-30 bg-card/95 backdrop-blur border-b border-border px-4 py-3 space-y-2">
        <div className="flex items-center gap-3">
          <img src={d.comercio.logo || LOGO} onError={logoOnError} alt="" className="h-9 w-auto" />
          <div className="min-w-0 flex-1"><p className="font-bold leading-tight break-words">{d.comercio.nombre}</p>{mesa && <p className="text-xs text-muted-foreground">Mesa {mesa.nombre}</p>}</div>
        </div>
        {mesa?.llamar && (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => llamar('mozo')} className="rounded-xl border border-border py-2 text-sm flex items-center justify-center gap-1.5"><Bell className="h-4 w-4" /> Llamar al mozo</button>
            <button onClick={() => llamar('cuenta')} className="rounded-xl border border-border py-2 text-sm flex items-center justify-center gap-1.5"><Receipt className="h-4 w-4" /> Pedir la cuenta</button>
          </div>
        )}
        <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5">
          <button onClick={() => setCat('')} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${!cat ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>Todo</button>
          {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full border px-3 py-1 text-xs ${cat === c ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{c}</button>)}
        </div>
      </header>

      <main className="px-4 py-3 space-y-5 max-w-2xl mx-auto">
        {msg && <p className="text-sm rounded-xl bg-muted/50 px-3 py-2">{msg}</p>}
        {mesa?.pedido?.length > 0 && (
          <div className="rounded-2xl border border-border bg-card p-3">
            <p className="text-sm font-semibold mb-1">Lo que pidió la mesa</p>
            {mesa.pedido.map((x, i) => (
              <div key={i} className="flex justify-between text-sm py-0.5 gap-2"><span className="min-w-0">{x.cantidad} {x.nombre}{x.variantes?.length ? ` (${x.variantes.map((v) => v.opcion).join(', ')})` : ''}</span><span className="text-xs text-muted-foreground whitespace-nowrap">{ESTADO[x.estado] || ''}</span></div>
            ))}
            {mesa.total > 0 && <div className="flex justify-between font-bold border-t border-border mt-2 pt-2"><span>Total</span><span>{formatCurrency(mesa.total)}</span></div>}
          </div>
        )}
        {cats.filter((c) => !cat || c === cat).map((c) => (
          <section key={c}>
            <h2 className="text-lg font-bold mb-2">{c}</h2>
            <div className="space-y-2">
              {d.productos.filter((p) => p.categoria === c).map((p) => {
                const n = pedido.filter((x) => x.repuesto_id === p.id).reduce((a, x) => a + x.cantidad, 0);
                return (
                  <button key={p.id} onClick={() => elegir(p)} disabled={p.agotado || !mesa?.pedir} className={`w-full text-left rounded-2xl border bg-card p-3 flex gap-3 ${n ? 'border-primary' : 'border-border'} ${p.agotado ? 'opacity-50' : ''}`}>
                    {p.foto && <img src={p.foto} alt="" className="h-20 w-20 rounded-xl object-cover shrink-0" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold leading-tight">{p.nombre}</p>
                      {p.descripcion && <p className="text-sm text-muted-foreground mt-0.5">{p.descripcion}</p>}
                      <p className="mt-1 font-bold">{p.agotado ? 'Agotado' : formatCurrency(p.precio)}</p>
                    </div>
                    {n > 0 && <span className="self-start rounded-full bg-primary text-primary-foreground text-xs w-6 h-6 flex items-center justify-center font-bold">{n}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
        {d.productos.length === 0 && <p className="text-center text-muted-foreground py-10">La carta todavía no está cargada.</p>}
      </main>

      {pedido.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 p-3 bg-background/95 border-t border-border">
          <button onClick={() => setVerPedido(true)} className="w-full max-w-2xl mx-auto h-12 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2"><ShoppingBag className="h-5 w-5" /> Ver mi pedido · {formatCurrency(total)}</button>
        </div>
      )}
      {verPedido && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center" onClick={() => setVerPedido(false)}>
          <div className="bg-card w-full max-w-2xl rounded-t-2xl p-4 space-y-3 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><p className="text-lg font-bold">Tu pedido</p><button onClick={() => setVerPedido(false)}><X className="h-5 w-5" /></button></div>
            {pedido.map((x) => (
              <div key={x.key} className="flex items-center gap-2 text-sm">
                <button onClick={() => setPedido((p) => p.map((y) => (y.key === x.key ? { ...y, cantidad: y.cantidad - 1 } : y)).filter((y) => y.cantidad > 0))} className="p-1.5 rounded border border-border"><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-5 text-center font-bold">{x.cantidad}</span>
                <button onClick={() => setPedido((p) => p.map((y) => (y.key === x.key ? { ...y, cantidad: y.cantidad + 1 } : y)))} className="p-1.5 rounded border border-border"><Plus className="h-3.5 w-3.5" /></button>
                <span className="flex-1 min-w-0">{x.nombre}{x.variantes.length ? <small className="block text-muted-foreground">{x.variantes.map((v) => v.opcion).join(', ')}</small> : null}{x.nota ? <small className="block text-amber-400">{x.nota}</small> : null}</span>
                <span>{formatCurrency(x.precio * x.cantidad)}</span>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">El mozo confirma el pedido en la mesa antes de mandarlo a la cocina.</p>
            <button onClick={enviar} disabled={enviando} className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2">{enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Check className="h-5 w-5" /> Enviar pedido · {formatCurrency(total)}</>}</button>
          </div>
        </div>
      )}
      {prod && <VarianteDialog producto={prod} onCerrar={() => setProd(null)} onAgregar={(x) => { setPedido((p) => [...p, { ...x, key: Math.random() }]); setProd(null); }} />}
    </div>
  );
}
