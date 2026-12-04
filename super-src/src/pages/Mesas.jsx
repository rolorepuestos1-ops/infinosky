import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/format';
import { g, ESTADO_ITEM, minutosDesde, textoMin, variantesTxt, imprimirPrecuenta, pitido } from '@/lib/gastro';
import VarianteDialog from '@/components/gastro/VarianteDialog';
import CobrarMesa from '@/components/gastro/CobrarMesa';
import { ArrowLeft, Bell, Check, ChefHat, Loader2, Minus, Plus, Printer, Receipt, Search, Send, Users, X, MoreHorizontal, BarChart3, Smartphone } from 'lucide-react';

// Mesas del bar / restaurante: quién está ocupado, qué falta llevar y quién llama
export default function Mesas() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [datos, setDatos] = useState(null);
  const [zona, setZona] = useState('Todas');
  const [abierta, setAbierta] = useState(null); // mesa elegida
  const [verResumen, setVerResumen] = useState(false);
  const avisosPrev = useRef('');

  const cargar = useCallback(async () => {
    try {
      const r = await g('gastroMesas');
      setDatos(r);
      // pitido cuando una mesa llama, pide la cuenta, hace un pedido por QR o hay platos listos nuevos
      const firma = r.mesas.filter((m) => m.cuenta).map((m) => `${m.id}:${m.cuenta.avisos.length}:${m.cuenta.por_confirmar}:${m.cuenta.listos}`).join('|');
      const suma = (f) => f.split('|').filter(Boolean).reduce((a, x) => { const [, av, pc, li] = x.split(':'); return a + Number(av) + Number(pc) + Number(li); }, 0);
      if (avisosPrev.current && suma(firma) > suma(avisosPrev.current)) pitido(2);
      avisosPrev.current = firma || ' ';
    } catch { /* sin conexión: se reintenta */ }
  }, []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 5000); return () => clearInterval(t); }, [cargar]);

  if (!datos) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (abierta) return <MesaCuenta mesa={abierta} conf={datos.conf} mesas={datos.mesas} onVolver={() => { setAbierta(null); cargar(); }} isAdmin={isAdmin} />;

  const zonas = ['Todas', ...new Set(datos.mesas.map((m) => m.zona))];
  const lista = datos.mesas.filter((m) => zona === 'Todas' || m.zona === zona);
  const ocupadas = datos.mesas.filter((m) => m.cuenta).length;
  const alertas = datos.mesas.filter((m) => m.cuenta && (m.cuenta.avisos.length || m.cuenta.por_confirmar || m.cuenta.listos));

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mesas</h1>
          <p className="text-sm text-muted-foreground">{ocupadas} {ocupadas === 1 ? 'ocupada' : 'ocupadas'} · {datos.mesas.length - ocupadas} {datos.mesas.length - ocupadas === 1 ? 'libre' : 'libres'}</p>
        </div>
        {isAdmin && <Button variant="outline" size="sm" onClick={() => setVerResumen(true)}><BarChart3 className="h-4 w-4" /> Hoy</Button>}
      </div>

      {datos.mesas.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-muted-foreground">
          Todavía no hay mesas. {isAdmin ? 'Cargalas en Configuración → Bar o restaurante.' : 'Pedile al dueño que las cargue.'}
        </div>
      )}

      {alertas.length > 0 && (
        <div className="space-y-2">
          {alertas.map((m) => (
            <button key={m.id} onClick={() => setAbierta(m)} className="w-full text-left rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm flex items-center gap-3">
              <Bell className="h-4 w-4 text-amber-400 shrink-0" />
              <span className="flex-1"><b>Mesa {m.nombre}:</b> {[
                m.cuenta.avisos.some((a) => a.tipo === 'mozo') && 'llama al mozo',
                m.cuenta.avisos.some((a) => a.tipo === 'cuenta') && 'pide la cuenta',
                m.cuenta.por_confirmar > 0 && `pidió por QR (${m.cuenta.por_confirmar} para confirmar)`,
                m.cuenta.listos > 0 && `${m.cuenta.listos} ${m.cuenta.listos === 1 ? 'plato listo' : 'platos listos'} para llevar`,
              ].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}

      {zonas.length > 2 && (
        <div className="flex gap-2 overflow-x-auto">
          {zonas.map((z) => <button key={z} onClick={() => setZona(z)} className={`rounded-full px-3 py-1.5 text-sm border whitespace-nowrap ${zona === z ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{z}</button>)}
        </div>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {lista.map((m) => {
          const c = m.cuenta;
          const llama = c && (c.avisos.length || c.por_confirmar);
          const cls = !c ? 'border-border bg-card' : llama ? 'border-amber-500 bg-amber-500/15' : c.listos ? 'border-emerald-500 bg-emerald-500/15' : 'border-sky-500/60 bg-sky-500/10';
          return (
            <button key={m.id} onClick={() => setAbierta(m)} className={`relative aspect-square rounded-2xl border-2 p-2 flex flex-col items-center justify-center text-center ${cls}`}>
              {llama ? <Bell className="absolute top-2 right-2 h-4 w-4 text-amber-400 animate-pulse" /> : c?.listos ? <ChefHat className="absolute top-2 right-2 h-4 w-4 text-emerald-400" /> : null}
              <span className="text-2xl font-bold leading-none">{m.nombre}</span>
              {c ? <>
                <span className="text-xs mt-1 font-semibold">{formatCurrency(c.total)}</span>
                <span className="text-[11px] text-muted-foreground">{textoMin(minutosDesde(c.abierta_at))}{c.personas ? ` · ${c.personas}p` : ''}</span>
              </> : <span className="text-[11px] text-muted-foreground mt-1">Libre</span>}
            </button>
          );
        })}
      </div>
      {verResumen && <ResumenDia onCerrar={() => setVerResumen(false)} />}
    </div>
  );
}

// ---------------- Una mesa ----------------
function MesaCuenta({ mesa, conf, mesas, onVolver, isAdmin }) {
  const { user } = useAuth();
  const yo = user?.full_name || user?.email;
  const [cuenta, setCuenta] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [personas, setPersonas] = useState(2);
  const [carta, setCarta] = useState(null);
  const [agregando, setAgregando] = useState(false);
  const [borrador, setBorrador] = useState([]);
  const [prod, setProd] = useState(null);
  const [cobrar, setCobrar] = useState(false);
  const [mas, setMas] = useState(false);
  const [msg, setMsg] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [comercio, setComercio] = useState(null);
  useEffect(() => { base44.entities.Config.list('-created_date', 1).then((r) => setComercio(r?.[0] || null)).catch(() => {}); }, []);

  const recargar = useCallback(async () => {
    try { const r = await g('gastroCuenta', { mesa_id: mesa.id }); setCuenta(r.vacia ? null : r); } catch (e) { setMsg(e.message); }
    setCargando(false);
  }, [mesa.id]);
  useEffect(() => { recargar(); const t = setInterval(() => { if (!document.hidden) recargar(); }, 6000); return () => clearInterval(t); }, [recargar]);
  useEffect(() => { if (agregando && !carta) g('gastroCarta').then((r) => setCarta(r.productos)).catch((e) => setMsg(e.message)); }, [agregando, carta]);

  const hacer = async (f, p, okMsg) => {
    setTrabajando(true); setMsg('');
    try { const r = await g(f, p); if (r?.id) setCuenta(r.estado === 'abierta' ? r : null); if (okMsg) setMsg('✅ ' + okMsg); return r; }
    catch (e) { setMsg('❌ ' + e.message); return null; }
    finally { setTrabajando(false); }
  };
  const abrir = () => hacer('gastroAbrir', { mesa_id: mesa.id, personas });
  const enviar = async () => {
    if (!borrador.length) return;
    const r = await hacer('gastroPedir', { cuenta_id: cuenta.id, items: borrador.map(({ repuesto_id, cantidad, variantes, nota }) => ({ repuesto_id, cantidad, variantes, nota })) }, 'Pedido enviado');
    if (r) { setBorrador([]); setAgregando(false); }
  };
  const anular = async (it) => {
    const min = minutosDesde(it.enviado_at || it.pedido_at);
    const libre = it.estado === 'por_confirmar' || (it.estado === 'enviado' && min <= conf.anular_minutos && it.por === yo);
    let motivo = '';
    if (!libre) {
      if (!isAdmin) { setMsg('❌ Ya pasó a la cocina. Lo tiene que anular el dueño o encargado.'); return; }
      motivo = window.prompt(`¿Por qué se anula "${it.nombre}"?`) || '';
      if (motivo.trim().length < 3) return;
    } else if (!window.confirm(`¿Anular "${it.nombre}"?`)) return;
    hacer('gastroItem', { cuenta_id: cuenta.id, item_id: it.id, accion: 'anular', motivo });
  };

  const items = cuenta?.items || [];
  const porConfirmar = items.filter((i) => i.estado === 'por_confirmar');
  const visibles = items.filter((i) => i.estado !== 'por_confirmar');
  const totalMesa = visibles.filter((i) => i.estado !== 'anulado').reduce((a, i) => a + i.precio * i.cantidad, 0);
  const pendiente = visibles.filter((i) => i.estado !== 'anulado' && !i.cobrado).reduce((a, i) => a + i.precio * i.cantidad, 0);
  const totalBorrador = borrador.reduce((a, i) => a + i.precio * i.cantidad, 0);

  // -------- Elegir de la carta --------
  if (agregando && cuenta) return (
    <CartaPicker carta={carta} borrador={borrador} setBorrador={setBorrador} total={totalBorrador} onElegir={(p) => {
      if (p.agotado) { setMsg('❌ ' + p.nombre + ' está agotado'); return; }
      if (p.variantes?.length) setProd(p);
      else setBorrador((b) => { const i = b.findIndex((x) => x.repuesto_id === p.id && !x.variantes.length && !x.nota); if (i >= 0) return b.map((x, j) => (j === i ? { ...x, cantidad: x.cantidad + 1 } : x)); return [...b, { key: Math.random(), repuesto_id: p.id, nombre: p.nombre, cantidad: 1, variantes: [], nota: '', precio: p.precio }]; });
    }} onVolver={() => setAgregando(false)} onEnviar={enviar} trabajando={trabajando} mesa={mesa.nombre} msg={msg}
      dialogo={prod && <VarianteDialog producto={prod} onCerrar={() => setProd(null)} onAgregar={(x) => { setBorrador((b) => [...b, { ...x, key: Math.random() }]); setProd(null); }} />} />
  );

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-center gap-3">
        <button onClick={onVolver} className="p-2 -ml-2 rounded-lg hover:bg-muted"><ArrowLeft className="h-5 w-5" /></button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold">Mesa {cuenta?.mesa_nombre || mesa.nombre}</h1>
          {cuenta && <p className="text-sm text-muted-foreground">{cuenta.mozo_nombre || 'Sin mozo'} · {textoMin(minutosDesde(cuenta.abierta_at))}{cuenta.personas ? ` · ${cuenta.personas} personas` : ''}</p>}
        </div>
        {cuenta && <Button variant="ghost" size="icon" onClick={() => setMas(!mas)}><MoreHorizontal className="h-5 w-5" /></Button>}
      </div>
      {msg && <p className="text-sm">{msg}</p>}

      {cargando ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground mx-auto" /> : !cuenta ? (
        <div className="rounded-2xl border border-border bg-card p-6 space-y-4 text-center">
          <p className="text-muted-foreground">Mesa libre</p>
          <div className="flex items-center justify-center gap-4">
            <Users className="h-5 w-5 text-muted-foreground" />
            <Button size="icon" variant="outline" onClick={() => setPersonas((n) => Math.max(1, n - 1))}><Minus className="h-4 w-4" /></Button>
            <span className="text-2xl font-bold w-8">{personas}</span>
            <Button size="icon" variant="outline" onClick={() => setPersonas((n) => Math.min(40, n + 1))}><Plus className="h-4 w-4" /></Button>
          </div>
          <Button className="w-full h-12" onClick={abrir} disabled={trabajando}>Abrir mesa</Button>
        </div>
      ) : (
        <>
          {mas && <MasOpciones cuenta={cuenta} mesas={mesas} hacer={hacer} onCerrar={() => setMas(false)} onLiberada={onVolver} yo={yo} />}

          {(cuenta.avisos || []).map((a) => (
            <div key={a.id} className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-2.5 flex items-center gap-3 text-sm">
              <Bell className="h-4 w-4 text-amber-400" />
              <span className="flex-1">{a.tipo === 'cuenta' ? 'Pide la cuenta' : 'Llama al mozo'} · hace {textoMin(minutosDesde(a.at))}</span>
              <Button size="sm" variant="outline" onClick={() => hacer('gastroAvisoVisto', { cuenta_id: cuenta.id, aviso_id: a.id })}>Voy</Button>
            </div>
          ))}

          {porConfirmar.length > 0 && (
            <div className="rounded-2xl border border-violet-500/50 bg-violet-500/10 p-3 space-y-2">
              <p className="text-sm font-semibold flex items-center gap-2"><Smartphone className="h-4 w-4" /> Pedido desde la carta QR: confirmalo en la mesa</p>
              {porConfirmar.map((i) => (
                <div key={i.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0">{i.cantidad} {i.nombre}{i.variantes?.length ? <small className="block text-muted-foreground">{variantesTxt(i)}</small> : null}{i.nota ? <small className="block text-amber-300">{i.nota}</small> : null}</span>
                  <span>{formatCurrency(i.precio * i.cantidad)}</span>
                  <button onClick={() => anular(i)} className="p-1 text-rose-400"><X className="h-4 w-4" /></button>
                </div>
              ))}
              <Button className="w-full" onClick={() => hacer('gastroConfirmar', { cuenta_id: cuenta.id, item_ids: porConfirmar.map((i) => i.id) }, 'Pedido confirmado y enviado')} disabled={trabajando}><Check className="h-4 w-4" /> Confirmar y mandar a cocina</Button>
            </div>
          )}

          {visibles.length === 0 ? <p className="text-center text-muted-foreground py-6">Todavía no pidieron nada</p> : (
            <div className="rounded-2xl border border-border bg-card divide-y divide-border">
              {visibles.map((i) => (
                <div key={i.id} className={`px-3 py-2.5 flex items-start gap-2 ${i.cobrado ? 'opacity-50' : ''}`}>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${i.estado === 'anulado' ? 'line-through text-muted-foreground' : ''}`}>{i.cantidad} {i.nombre}</p>
                    {i.variantes?.length > 0 && <p className="text-xs text-muted-foreground">{variantesTxt(i)}</p>}
                    {i.nota && <p className="text-xs text-amber-300">{i.nota}</p>}
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {i.cobrado ? <span className="text-[11px] rounded px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300">Cobrado</span>
                        : <span className={`text-[11px] rounded px-1.5 py-0.5 ${ESTADO_ITEM[i.estado]?.cls}`}>{ESTADO_ITEM[i.estado]?.txt}{i.sector && ['enviado', 'preparando'].includes(i.estado) ? ` · ${i.sector}` : ''}</span>}
                      {i.estado === 'anulado' && i.motivo && <span className="text-[11px] text-muted-foreground">{i.motivo}</span>}
                    </div>
                  </div>
                  <span className="text-sm whitespace-nowrap">{formatCurrency(i.precio * i.cantidad)}</span>
                  {!i.cobrado && i.estado === 'listo' && <Button size="sm" className="h-8" onClick={() => hacer('gastroItem', { cuenta_id: cuenta.id, item_id: i.id, accion: 'entregado' })}>Llevado</Button>}
                  {!i.cobrado && !['anulado', 'entregado', 'listo'].includes(i.estado) || (isAdmin && !i.cobrado && ['entregado', 'listo'].includes(i.estado))
                    ? <button onClick={() => anular(i)} className="p-1 text-muted-foreground hover:text-rose-400" title="Anular"><X className="h-4 w-4" /></button> : null}
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl bg-muted/40 p-3 flex justify-between items-center">
            <span className="text-sm text-muted-foreground">{pendiente !== totalMesa ? `Total ${formatCurrency(totalMesa)} · falta cobrar` : 'Total'}</span>
            <b className="text-xl">{formatCurrency(pendiente)}</b>
          </div>

          <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20">
            <div className="max-w-3xl mx-auto grid grid-cols-3 gap-2 bg-background/90 backdrop-blur p-2 rounded-2xl border border-border">
              <Button className="h-12" onClick={() => setAgregando(true)}><Plus className="h-5 w-5" /> Pedir</Button>
              <Button className="h-12" variant="outline" disabled={!pendiente} onClick={() => imprimirPrecuenta({ comercio, mesa: cuenta.mesa_nombre, mozo: cuenta.mozo_nombre, items: visibles.filter((i) => i.estado !== 'anulado' && !i.cobrado), total: pendiente, propinas: conf.propinas })}><Printer className="h-5 w-5" /> Cuenta</Button>
              <Button className="h-12 bg-emerald-600 hover:bg-emerald-700" disabled={!pendiente} onClick={() => setCobrar(true)}><Receipt className="h-5 w-5" /> Cobrar</Button>
            </div>
          </div>
        </>
      )}
      {cobrar && cuenta && <CobrarMesa cuenta={cuenta} propinas={conf.propinas} comercio={comercio} onCobrado={() => {}} onCerrar={(h) => { setCobrar(false); if (h?.cerrada) onVolver(); else recargar(); }} />}
    </div>
  );
}

function MasOpciones({ cuenta, mesas, hacer, onCerrar, onLiberada, yo }) {
  const [destino, setDestino] = useState('');
  const otras = mesas.filter((m) => m.id !== cuenta.mesa_id);
  return (
    <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-sm flex-1">Personas en la mesa</span>
        <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => hacer('gastroDatos', { cuenta_id: cuenta.id, personas: Math.max(0, (cuenta.personas || 0) - 1) })}><Minus className="h-4 w-4" /></Button>
        <span className="w-6 text-center font-bold">{cuenta.personas || 0}</span>
        <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => hacer('gastroDatos', { cuenta_id: cuenta.id, personas: (cuenta.personas || 0) + 1 })}><Plus className="h-4 w-4" /></Button>
      </div>
      {cuenta.mozo_nombre !== yo && <Button variant="outline" className="w-full" onClick={() => hacer('gastroDatos', { cuenta_id: cuenta.id, tomar: true }, 'Ahora la mesa es tuya')}>Tomar esta mesa</Button>}
      <div className="flex gap-2">
        <select value={destino} onChange={(e) => setDestino(e.target.value)} className="flex-1 rounded-md border border-border bg-background px-2 text-sm h-10">
          <option value="">Pasar a otra mesa…</option>
          {otras.map((m) => <option key={m.id} value={m.id}>Mesa {m.nombre}{m.cuenta ? ' (ocupada: se juntan)' : ''}</option>)}
        </select>
        <Button variant="outline" disabled={!destino} onClick={async () => {
          const m = otras.find((x) => x.id === destino);
          if (m?.cuenta && !window.confirm(`La mesa ${m.nombre} está ocupada. ¿Juntar las dos cuentas?`)) return;
          const r = await hacer('gastroMover', { cuenta_id: cuenta.id, mesa_id: destino }, m?.cuenta ? 'Mesas juntadas' : 'Mesa cambiada');
          if (r) { onCerrar(); onLiberada(); }
        }}>Pasar</Button>
      </div>
      <Button variant="ghost" className="w-full text-rose-400" onClick={async () => { if (!window.confirm('¿Liberar la mesa? Solo se puede si no quedó nada sin cobrar.')) return; const r = await hacer('gastroLiberar', { cuenta_id: cuenta.id }); if (r) onLiberada(); }}>Liberar mesa sin cobrar</Button>
    </div>
  );
}

function CartaPicker({ carta, borrador, setBorrador, total, onElegir, onVolver, onEnviar, trabajando, mesa, msg, dialogo }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const cats = useMemo(() => [...new Set((carta || []).map((p) => p.categoria))], [carta]);
  const sinT = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lista = (carta || []).filter((p) => (!cat || p.categoria === cat) && (!q || sinT(p.nombre).includes(sinT(q))));
  return (
    <div className="space-y-3 pb-48">
      <div className="flex items-center gap-3">
        <button onClick={onVolver} className="p-2 -ml-2 rounded-lg hover:bg-muted"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-xl font-bold flex-1">Pedido · Mesa {mesa}</h1>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
      <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la carta" className="pl-9 h-11" /></div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button onClick={() => setCat('')} className={`rounded-full px-3 py-1.5 text-sm border whitespace-nowrap ${!cat ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>Todo</button>
        {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1.5 text-sm border whitespace-nowrap ${cat === c ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{c}</button>)}
      </div>
      {!carta ? <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" /> : lista.length === 0 ? (
        <p className="text-center text-muted-foreground py-6">{carta.length ? 'No hay nada con ese nombre' : 'La carta está vacía. El dueño la arma en "Carta y recetas".'}</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {lista.map((p) => {
            const n = borrador.filter((b) => b.repuesto_id === p.id).reduce((a, b) => a + b.cantidad, 0);
            return (
              <button key={p.id} onClick={() => onElegir(p)} className={`relative rounded-xl border p-3 text-left min-h-[76px] ${p.agotado ? 'opacity-40 border-border' : n ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}>
                {n > 0 && <span className="absolute top-1.5 right-1.5 rounded-full bg-primary text-primary-foreground text-xs w-6 h-6 flex items-center justify-center font-bold">{n}</span>}
                <p className="text-sm font-medium leading-tight pr-6">{p.nombre}</p>
                <p className="text-xs text-muted-foreground mt-1">{p.agotado ? 'Agotado' : formatCurrency(p.precio)}{p.variantes?.length ? ' · opciones' : ''}</p>
              </button>
            );
          })}
        </div>
      )}
      {borrador.length > 0 && (
        <div className="fixed bottom-16 lg:bottom-4 left-0 right-0 lg:left-64 px-4 z-20">
          <div className="max-w-3xl mx-auto rounded-2xl border border-border bg-card shadow-xl p-3 space-y-2">
            <div className="max-h-36 overflow-y-auto space-y-1">
              {borrador.map((b) => (
                <div key={b.key} className="flex items-center gap-2 text-sm">
                  <button onClick={() => setBorrador((x) => x.map((y) => (y.key === b.key ? { ...y, cantidad: y.cantidad - 1 } : y)).filter((y) => y.cantidad > 0))} className="p-1"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-5 text-center font-bold">{b.cantidad}</span>
                  <button onClick={() => setBorrador((x) => x.map((y) => (y.key === b.key ? { ...y, cantidad: y.cantidad + 1 } : y)))} className="p-1"><Plus className="h-3.5 w-3.5" /></button>
                  <span className="flex-1 min-w-0 truncate">{b.nombre}{b.variantes.length ? ` (${b.variantes.map((v) => v.opcion).join(', ')})` : ''}{b.nota ? ` · ${b.nota}` : ''}</span>
                  <span>{formatCurrency(b.precio * b.cantidad)}</span>
                </div>
              ))}
            </div>
            <Button className="w-full h-12" onClick={onEnviar} disabled={trabajando}>{trabajando ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Send className="h-4 w-4" /> Enviar pedido · {formatCurrency(total)}</>}</Button>
          </div>
        </div>
      )}
      {dialogo}
    </div>
  );
}

function ResumenDia({ onCerrar }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { g('gastroResumen').then(setR).catch((e) => setErr(e.message)); }, []);
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center" onClick={onCerrar}>
      <div className="bg-card w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Resumen de hoy</h2><button onClick={onCerrar}><X className="h-5 w-5" /></button></div>
        {err && <p className="text-sm text-rose-400">{err}</p>}
        {!r ? !err && <Loader2 className="h-6 w-6 animate-spin mx-auto" /> : <>
          <div className="grid grid-cols-2 gap-2 text-center">
            {[['Mesas cobradas', r.mesas], ['Ocupadas ahora', r.abiertas], ['Cubiertos', r.cubiertos], ['Ticket promedio', formatCurrency(r.ticket_promedio)], ['Cobrado en mesas', formatCurrency(r.total)], ['Propinas', formatCurrency(r.propinas_total)]].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-muted/40 p-3"><p className="text-lg font-bold">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
            ))}
          </div>
          <div className="text-sm space-y-1">
            <p className="font-medium">Demora promedio (desde que se pide hasta que está listo)</p>
            <p className="text-muted-foreground">Cocina: {r.demora_cocina != null ? `${r.demora_cocina} min` : '—'} · Barra: {r.demora_barra != null ? `${r.demora_barra} min` : '—'}</p>
          </div>
          {Object.keys(r.propinas).length > 0 && (
            <div className="text-sm"><p className="font-medium mb-1">Propinas por mozo</p>
              {Object.entries(r.propinas).map(([m, v]) => <div key={m} className="flex justify-between"><span>{m}</span><span>{formatCurrency(v)}</span></div>)}</div>
          )}
          <div className="text-sm">
            <p className="font-medium mb-1">Anulaciones {r.anulaciones.length ? `(${formatCurrency(r.anulado_total)})` : ''}</p>
            {r.anulaciones.length === 0 ? <p className="text-muted-foreground">Ninguna</p> : r.anulaciones.map((a, i) => (
              <div key={i} className="border-t border-border py-1.5"><p>Mesa {a.mesa}: {a.cantidad} {a.producto} · {formatCurrency(a.importe)}</p>
                <p className="text-xs text-muted-foreground">Lo cargó {a.cargo}, lo anuló {a.por}{a.motivo ? ` · ${a.motivo}` : ''}{a.desde && a.desde !== 'enviado' ? ` · estaba ${a.desde}` : ''}</p></div>
            ))}
          </div>
        </>}
      </div>
    </div>
  );
}
