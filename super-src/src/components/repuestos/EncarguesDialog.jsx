import { useEffect, useRef, useState } from 'react';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CheckCircle2, Loader2, Mic, Square, Trash2, RotateCcw, MessageCircle, Plus, Truck } from 'lucide-react';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import ClienteCampos from '@/components/repuestos/ClienteCampos';
import SearchBar from '@/components/SearchBar';
import { useComercio } from '@/lib/comercio';

const vacio = { texto: '', cliente: '', telefono: '', vehiculo: '', cantidad: '1', sena: '', nota: '', cliente_id: '', vehiculo_cliente_id: '', patente: '', chasis: '', motor: '', auto_marca: '', auto_modelo: '', auto_anio: '' };

const hace = (iso) => {
  if (!iso) return '';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`;
};
const fecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) : '');
const wa = (tel, texto) => (String(tel || '').replace(/\D/g, '') ? linkWhatsApp(tel, texto) : null);

// Encargues: lo que pidió un cliente y no había. Rojo = pendiente, verde = resuelto. Y lo más pedido en el tiempo.
export default function EncarguesDialog({ open, onOpenChange, inicial, onCambio }) {
  const comercio = useComercio();
  const { user } = useAuth();
  const esDueno = user?.role === 'admin';
  const [tab, setTab] = useState('pendientes');
  const [bq, setBq] = useState('');
  const [lista, setLista] = useState(null);
  const [form, setForm] = useState(vacio);
  const [nuevo, setNuevo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [grabando, setGrabando] = useState(false);
  const dictado = useRef(null);
  const [dias, setDias] = useState(30);
  const [ranking, setRanking] = useState(null);
  const [rankEstado, setRankEstado] = useState('');

  const cargar = async () => {
    try {
      const r = await base44.entities.Encargue.list('-created_date', 500);
      setLista(r || []);
      onCambio?.((r || []).filter((x) => x.estado !== 'resuelto').length);
    } catch (e) { setError(e.message); setLista([]); }
  };
  useEffect(() => {
    if (!open) { dictado.current?.stop(); setGrabando(false); return; }
    cargar();
    if (inicial) { setForm({ ...vacio, ...inicial }); setNuevo(true); setTab('pendientes'); }
  }, [open]);

  useEffect(() => {
    if (!open || tab !== 'ranking') return;
    setRanking(null); setRankEstado('Calculando…');
    base44.functions.invoke('stockEncarguesRanking', { dias }, { onEstado: (t) => t && setRankEstado(t) })
      .then((r) => setRanking(r.data)).catch((e) => setRankEstado(e.message));
  }, [open, tab, dias]);

  const guardar = async () => {
    if (form.texto.trim().length < 2) { setError('Escribí qué encargó el cliente.'); return; }
    setGuardando(true); setError('');
    try {
      const nuevoEnc = await base44.entities.Encargue.create({
        texto: form.texto.trim(), cliente: (form.cliente || '').trim(), telefono: (form.telefono || '').trim(), vehiculo: (form.vehiculo || '').trim(),
        cliente_id: form.cliente_id || '', vehiculo_cliente_id: form.vehiculo_cliente_id || '', patente: form.patente || '', chasis: form.chasis || '', motor: form.motor || '',
        auto_marca: form.auto_marca || '', auto_modelo: form.auto_modelo || '', auto_anio: form.auto_anio || '',
        cantidad: Number(String(form.cantidad).replace(',', '.')) || 1, sena: 0,
        nota: form.nota.trim(), estado: 'pendiente', pedido_proveedor: false,
        anotado_por: user?.full_name || user?.email || '',
      });
      const sena = Number(String(form.sena).replace(/\./g, '').replace(',', '.')) || 0;
      if (sena > 0) await base44.functions.invoke('stockEncargueSena', { id: nuevoEnc.id, monto: sena, medio_pago: 'efectivo' }); // la seña entra a la caja hoy
      setForm(vacio); setNuevo(false); await cargar();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };

  const [concretando, setConcretando] = useState(null); // { id, medio, monto }
  const [procesando, setProcesando] = useState(false);
  const totalEnc = (e) => (e.items?.length ? e.items.reduce((a, i) => a + (Number(i.cantidad) || 1) * (Number(i.precio_unitario) || 0), 0) * (1 - (Number(e.descuento) || 0) / 100) : 0);
  const concretar = async (e) => {
    const c = concretando;
    setProcesando(true);
    try {
      const monto = Number(String(c.monto || '').replace(/\./g, '').replace(',', '.')) || 0;
      const aCobrar = Math.max(0, (e.items?.length ? totalEnc(e) : monto) - (Number(e.sena_registrada) || 0));
      const ep = errorPago(c.pago, aCobrar); if (ep) { alert('Forma de pago: ' + ep); setProcesando(false); return; }
      const r = await base44.functions.invoke('stockConcretarEncargue', { id: e.id, medio_pago: c.pago?.modo === 'mixto' ? 'mixto' : c.pago?.medio, pagos: pagosDe(c.pago, aCobrar), monto });
      const d = r.data;
      setConcretando(null); await cargar();
      alert(`✓ Venta registrada: ${formatCurrency(d.total)}.` + (d.sena ? ` Ya había dejado ${formatCurrency(d.sena)} de seña.` : '') + (d.cobrado_ahora ? ` Entran ${formatCurrency(d.cobrado_ahora)} a la caja.` : '') + (d.a_cuenta ? ` Se sumaron ${formatCurrency(d.a_cuenta)} a su cuenta corriente.` : '') + (d.detalle && d.detalle.includes('+') ? `\n${d.detalle}` : '') + (d.sin_stock ? `\n(${d.sin_stock} artículo${d.sin_stock === 1 ? '' : 's'} no estaba${d.sin_stock === 1 ? '' : 'n'} cargado${d.sin_stock === 1 ? '' : 's'} en el stock: se vendió igual sin descontar.)` : ''));
    } catch (x) { alert(x.message); } finally { setProcesando(false); }
  };
  const dejarSena = async (e) => {
    const m = prompt('¿Cuánto dejó de seña? (entra hoy a la caja, en efectivo)');
    const monto = Number(String(m || '').replace(/\./g, '').replace(',', '.')) || 0;
    if (monto <= 0) return;
    try { await base44.functions.invoke('stockEncargueSena', { id: e.id, monto, medio_pago: 'efectivo' }); await cargar(); } catch (x) { alert(x.message); }
  };
  const cambiar = async (e, datos) => {
    try { await base44.entities.Encargue.update(e.id, datos); await cargar(); } catch (x) { alert(x.message); }
  };
  const resolver = (e) => {
    if (!confirm(`¿Cerrar el encargue "${e.texto}" SIN registrar venta? (por ejemplo, el cliente no lo quiso más). Si se vendió, usá "Concretado".`)) return;
    cambiar(e, { estado: 'resuelto', resuelto_por: user?.full_name || user?.email || '', fecha_resuelto: new Date().toISOString() });
  };
  const borrar = async (e) => {
    if (!confirm('¿Borrar este encargue?')) return;
    try { await base44.entities.Encargue.delete(e.id); await cargar(); } catch (x) { alert(x.message); }
  };

  const voz = () => {
    if (grabando) { dictado.current?.stop(); return; }
    try {
      const d = new Dictado();
      d.onparcial = (t) => setForm((f) => ({ ...f, texto: t }));
      d.onstop = () => { setGrabando(false); const t = (d.texto || '').trim(); if (t) setForm((f) => ({ ...f, texto: t })); };
      d.start(); dictado.current = d; setGrabando(true);
    } catch (e) { setError(e.message); }
  };

  const pend = (lista || []).filter((x) => x.estado !== 'resuelto');
  const res = (lista || []).filter((x) => x.estado === 'resuelto');
  const verTodos = tab === 'pendientes' ? pend : res;
  const ver = verTodos.filter((e) => { const t = `${e.texto || ''} ${e.vehiculo || ''} ${e.cliente || ''} ${e.telefono || ''} ${(e.items || []).map((i) => `${i.codigo || ''} ${i.nombre || ''} ${i.marca || ''}`).join(' ')}`.toLowerCase(); return bq.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w)); });
  const maxVeces = Math.max(1, ...(ranking?.grupos || []).map((g) => g.veces));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>📝 Encargues</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <div className="grid grid-cols-3 gap-1.5">
            {[['pendientes', `Pendientes (${pend.length})`, 'bg-rose-600 hover:bg-rose-700'], ['resueltos', `Resueltos (${res.length})`, 'bg-emerald-600 hover:bg-emerald-700'], ['ranking', 'Lo más pedido', 'bg-sky-600 hover:bg-sky-700']].map(([k, t, c]) => (
              <button key={k} type="button" onClick={() => setTab(k)}
                className={`rounded-lg px-2 py-2 text-xs font-semibold ${tab === k ? `${c} text-white` : 'bg-muted text-muted-foreground'}`}>{t}</button>
            ))}
          </div>

          {tab !== 'ranking' && (
            <>
              {!nuevo ? (
                <Button onClick={() => setNuevo(true)} className="w-full gap-2"><Plus className="h-4 w-4" /> Anotar un encargue</Button>
              ) : (
                <div className="rounded-xl border border-rose-500/50 bg-rose-500/5 p-3 space-y-2">
                  <p className="text-xs font-medium">¿Qué encargó el cliente?</p>
                  <Textarea value={form.texto} onChange={(e) => setForm({ ...form, texto: e.target.value })} rows={2} placeholder="Ej: kit de distribución SKF para Gol Trend 1.6 2012" autoFocus />
                  {dictadoSoportado() && (
                    <Button type="button" variant="secondary" size="sm" onClick={voz} className="gap-2">
                      {grabando ? <><Square className="h-3.5 w-3.5" /> Terminar</> : <><Mic className="h-3.5 w-3.5" /> Decirlo</>}
                    </Button>
                  )}
                  <ClienteCampos value={form} onChange={setForm} />
                  <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                    <Input value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} placeholder="Cantidad" inputMode="decimal" />
                    <Input value={form.sena} onChange={(e) => setForm({ ...form, sena: e.target.value })} placeholder="Seña $" inputMode="decimal" />
                  </div>
                  <Input value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} placeholder="Nota (proveedor, cuándo lo necesita…)" />
                  {error && <p className="text-xs text-destructive">{error}</p>}
                  <div className="flex gap-2">
                    <Button onClick={guardar} disabled={guardando} className="flex-1">{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar encargue'}</Button>
                    <Button variant="outline" onClick={() => { setNuevo(false); setForm(vacio); setError(''); }}>Cancelar</Button>
                  </div>
                </div>
              )}

              {lista !== null && verTodos.length > 0 && <SearchBar value={bq} onChange={setBq} placeholder="Buscar encargue (cliente, teléfono, repuesto, vehículo)" />}
              {lista === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : ver.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">{bq && verTodos.length ? `Ningún encargue coincide con «${bq}».` : tab === 'pendientes' ? '¡No hay encargues pendientes!' : 'Todavía no hay encargues resueltos.'}</p>
              ) : ver.map((e) => {
                const ok = e.estado === 'resuelto';
                const link = wa(e.telefono, `Hola${e.cliente ? ' ' + e.cliente : ''}, te escribimos de ${comercio}: ya tenemos tu pedido (${e.texto}${e.vehiculo ? ' para ' + e.vehiculo : ''}). Podés pasar a retirarlo.`);
                return (
                  <div key={e.id} className={`rounded-xl border-2 p-3 min-w-0 space-y-1.5 ${ok ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-rose-500/60 bg-rose-500/5'}`}>
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <p className="font-semibold text-sm break-words min-w-0">{Number(e.cantidad) > 1 ? `${e.cantidad} × ` : ''}{e.texto}</p>
                      <span className={`text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded ${ok ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}`}>{ok ? '✓ RESUELTO' : 'PENDIENTE'}</span>
                    </div>
                    {e.vehiculo && <p className="text-xs break-words">🚗 {e.vehiculo}</p>}
                    {(e.cliente || e.telefono) && <p className="text-xs break-words">👤 {e.cliente}{e.cliente && e.telefono ? ' · ' : ''}{e.telefono}</p>}
                    {e.items?.length > 0 && (
                      <div className="rounded-lg bg-background/50 border border-border/60 p-2 space-y-0.5">
                        {e.items.map((i, k) => (
                          <div key={k} className="flex justify-between gap-2 text-[11px] min-w-0">
                            <span className="break-words min-w-0">{Number(i.cantidad) !== 1 ? `${i.cantidad} × ` : ''}{i.descripcion}{i.codigo ? <span className="text-muted-foreground"> · {i.marca} {i.codigo}</span> : ''}
                              {!ok && <span className={`ml-1 font-semibold ${i.en_stock ? 'text-emerald-400' : 'text-amber-400'}`}>{i.en_stock ? 'en stock' : 'a pedir'}</span>}</span>
                            <span className="shrink-0">{formatCurrency((Number(i.cantidad) || 1) * (Number(i.precio_unitario) || 0))}</span>
                          </div>
                        ))}
                        <p className="text-xs font-bold text-right pt-0.5">Total {formatCurrency(totalEnc(e))}{e.presupuesto_numero ? <span className="font-normal text-muted-foreground"> · presupuesto N° {String(e.presupuesto_numero).padStart(6, '0')}</span> : ''}</p>
                      </div>
                    )}
                    {Number(e.sena) > 0 && <p className="text-xs text-amber-400">Dejó seña: {formatCurrency(e.sena)}</p>}
                    {ok && e.concretado && <p className="text-xs font-semibold text-emerald-400">💰 Venta registrada: {formatCurrency(e.venta_total)} · {({ efectivo: 'efectivo', transferencia: 'transferencia', tarjeta: 'tarjeta', cheque: 'cheque', cuenta_corriente: 'cuenta corriente', mixto: 'mixto' })[e.venta_medio] || e.venta_medio}{e.venta_pagos?.length > 1 ? ` (${e.venta_pagos.map((x) => `${formatCurrency(x.monto)} ${x.medio.replace('_', ' ')}`).join(' + ')})` : ''}</p>}
                    {ok && !e.concretado && <p className="text-[11px] text-muted-foreground">Cerrado sin venta</p>}
                    {e.nota && <p className="text-xs text-muted-foreground break-words">{e.nota}</p>}
                    <p className="text-[10px] text-muted-foreground">
                      Anotó {e.anotado_por || e.created_by || '—'} el {fecha(e.created_date)} ({hace(e.created_date)})
                      {ok && ` · Resolvió ${e.resuelto_por || '—'} el ${fecha(e.fecha_resuelto)}`}
                    </p>
                    {!ok && e.pedido_proveedor && <p className="text-[11px] font-semibold text-amber-400 flex items-center gap-1"><Truck className="h-3.5 w-3.5" /> Ya se pidió al proveedor</p>}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {!ok && <Button size="sm" onClick={() => setConcretando({ id: e.id, pago: pagoInicial(), monto: '' })} className="gap-1 bg-emerald-600 hover:bg-emerald-700 text-white h-8"><CheckCircle2 className="h-3.5 w-3.5" /> Concretado (se vendió)</Button>}
                      {!ok && <Button size="sm" variant="outline" className="h-8" onClick={() => dejarSena(e)}>💵 Dejó seña</Button>}
                      {!ok && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => cambiar(e, { pedido_proveedor: !e.pedido_proveedor })}><Truck className="h-3.5 w-3.5" /> {e.pedido_proveedor ? 'No se pidió' : 'Ya lo pedí'}</Button>}
                      {link && <a href={link} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8 gap-1"><MessageCircle className="h-3.5 w-3.5" /> Avisar por WhatsApp</Button></a>}
                      {ok && <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={() => cambiar(e, { estado: 'pendiente' })}><RotateCcw className="h-3.5 w-3.5" /> Volver a pendiente</Button>}
                      {!ok && <Button size="sm" variant="ghost" className="h-8 text-[11px] text-muted-foreground" onClick={() => resolver(e)}>Cerrar sin venta</Button>}
                      {esDueno && <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => borrar(e)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                    </div>
                    {concretando?.id === e.id && (() => {
                      const tot = totalEnc(e); const sen = Number(e.sena_registrada) || 0;
                      return (
                        <div className="rounded-xl border border-emerald-500/60 bg-emerald-500/10 p-3 space-y-2 mt-1">
                          <p className="text-sm font-semibold">Registrar la venta</p>
                          {e.items?.length ? (
                            <p className="text-xs">Total <b>{formatCurrency(tot)}</b>{sen > 0 ? <> · ya dejó {formatCurrency(sen)} de seña · <b>cobrar {formatCurrency(Math.max(0, tot - sen))}</b></> : ''}</p>
                          ) : (
                            <label className="text-[11px] text-muted-foreground block">¿Cuánto es el total de la venta?{sen > 0 ? ` (ya dejó ${formatCurrency(sen)} de seña, se descuenta sola)` : ''}
                              <Input value={concretando.monto} onChange={(x) => setConcretando({ ...concretando, monto: x.target.value })} inputMode="decimal" placeholder="$" className="mt-0.5" autoFocus />
                            </label>
                          )}
                          <MedioPago total={Math.max(0, (e.items?.length ? tot : (Number(String(concretando.monto || '').replace(/\./g, '').replace(',', '.')) || 0)) - sen)} value={concretando.pago} onChange={(pg) => setConcretando({ ...concretando, pago: pg })} />
                          <p className="text-[10px] text-muted-foreground">Se descuenta del stock lo que esté cargado, queda en Ventas, en la caja del día y en la ficha del cliente.</p>
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => concretar(e)} disabled={procesando} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white">{procesando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirmar venta'}</Button>
                            <Button size="sm" variant="outline" onClick={() => setConcretando(null)}>Cancelar</Button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </>
          )}

          {tab === 'ranking' && (
            <div className="space-y-3">
              <div className="flex gap-1.5">
                {[[30, 'Último mes'], [90, '3 meses'], [365, 'Año']].map(([d, t]) => (
                  <button key={d} type="button" onClick={() => setDias(d)} className={`flex-1 rounded-lg py-1.5 text-xs ${dias === d ? 'bg-sky-600 text-white' : 'bg-muted text-muted-foreground'}`}>{t}</button>
                ))}
              </div>
              {!ranking ? <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {rankEstado}</p> : (
                <>
                  {ranking.sugerencia && <div className="rounded-xl border border-sky-500/50 bg-sky-500/5 p-3 text-xs break-words">💡 {ranking.sugerencia}</div>}
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Lo más encargado ({ranking.total} encargues)</p>
                    {ranking.grupos.length === 0 && <p className="text-xs text-muted-foreground">No hay encargues en este período.</p>}
                    {ranking.grupos.map((g, i) => (
                      <div key={i} className="rounded-lg border border-border p-2 min-w-0">
                        <div className="flex justify-between gap-2 min-w-0">
                          <p className="text-xs font-semibold break-words min-w-0">{i + 1}. {g.nombre}</p>
                          <p className="text-xs font-bold shrink-0">{g.veces} {g.veces === 1 ? 'vez' : 'veces'}</p>
                        </div>
                        <div className="h-1.5 rounded bg-muted mt-1"><div className="h-1.5 rounded bg-sky-500" style={{ width: `${(g.veces / maxVeces) * 100}%` }} /></div>
                        <p className="text-[10px] text-muted-foreground mt-0.5">{g.rubro ? `${g.rubro} · ` : ''}{g.unidades} {Number(g.unidades) === 1 ? 'unidad' : 'unidades'}{g.pendientes ? ` · ${g.pendientes} ${g.pendientes === 1 ? 'pendiente' : 'pendientes'}` : ''}</p>
                      </div>
                    ))}
                  </div>
                  {ranking.vendidos?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium">Lo más vendido en el mostrador</p>
                      {ranking.vendidos.map((v, i) => (
                        <div key={i} className="flex justify-between gap-2 text-xs border-b border-border/50 py-1 min-w-0">
                          <span className="break-words min-w-0">{i + 1}. {v.nombre}</span>
                          <span className="shrink-0 text-muted-foreground">{v.cantidad} u.{v.monto ? ` · ${formatCurrency(v.monto)}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
