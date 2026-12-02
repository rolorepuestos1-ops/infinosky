import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Mic, Square, Sparkles, Car, PackageCheck, PackageX, HelpCircle, CreditCard, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { formatCurrency } from '@/lib/format';
import { useAuth } from '@/lib/AuthContext';
import MemoriaDialog from '@/components/repuestos/MemoriaDialog';

const CASA = '⭐ MARCA DE LA CASA';

// Captura de pantalla de TecDoc (u otro catálogo): lee los códigos y muestra cuáles hay en la casa, con precio y stock
function CapturaCatalogo({ onVer, onPresupuestar }) {
  const ref = useRef(null);
  const [estado, setEstado] = useState('');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const leer = async (file) => {
    if (!file) return;
    setError(''); setRes(null); setEstado('Subiendo la captura…');
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const r = await base44.functions.invoke('stockLeerCaptura', { file_url }, { onEstado: (t) => t && setEstado(t) });
      setRes(r.data);
    } catch (e) { setError(e.message); } finally { setEstado(''); if (ref.current) ref.current.value = ''; }
  };
  const hay = (res?.items || []).filter((i) => i.en_catalogo.length);
  return (
    <div className="rounded-xl border border-violet-500/40 bg-violet-500/5 p-3 space-y-2 min-w-0">
      <p className="text-xs font-medium">📷 ¿Lo buscaste en TecDoc u otro catálogo?</p>
      <p className="text-[11px] text-muted-foreground">Sacá una captura de pantalla de la lista de repuestos y subila: leo los códigos y te muestro cuáles tenés, a qué precio y con qué stock.</p>
      <Button type="button" variant="secondary" onClick={() => ref.current?.click()} disabled={!!estado} className="w-full gap-2 h-auto py-2 whitespace-normal">
        {estado ? <><Loader2 className="h-4 w-4 animate-spin" /> {estado}</> : 'Subir captura de pantalla'}
      </Button>
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => leer(e.target.files?.[0])} />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {res && (
        <div className="space-y-2">
          {res.vehiculo && <p className="text-xs flex items-center gap-1.5"><Car className="h-3.5 w-3.5" /> {res.vehiculo}</p>}
          <p className="text-[11px] text-muted-foreground">Leí {res.items.length} {res.items.length === 1 ? 'código' : 'códigos'} · <b className="text-emerald-400">{hay.length} en tu catálogo</b></p>
          {res.items.map((i, k) => (
            <div key={k} className={`rounded-lg border p-2 min-w-0 ${i.en_catalogo.length ? 'border-emerald-500/50' : 'border-border opacity-80'}`}>
              <p className="text-xs font-semibold break-words">{i.marca} {i.codigo}{i.original ? <span className="ml-1 text-[10px] text-sky-400">ORIGINAL</span> : ''}{i.preferida && <span className="ml-1.5 text-[10px] font-bold text-amber-400">{CASA}</span>}</p>
              {i.descripcion && <p className="text-[11px] text-muted-foreground break-words">{i.descripcion}</p>}
              {i.en_catalogo.length === 0 ? <p className="text-[10px] text-rose-400">No está en tu catálogo</p> : i.en_catalogo.map((r) => (
                <div key={r.id} className="mt-1"><Articulo r={r} onClick={onVer} /></div>
              ))}
            </div>
          ))}
          {hay.length > 0 && onPresupuestar && (
            <Button type="button" size="sm" variant="outline" className="w-full h-8 text-xs" onClick={() => onPresupuestar({ vehiculo: res.vehiculo || '', items: hay.map((i) => i.en_catalogo[0]).map((r) => ({ repuesto_id: r.id, codigo: r.codigo || '', marca: r.marca || '', descripcion: r.nombre || '', cantidad: '1', precio_unitario: String(Math.round(Number(r.precio_venta) || 0)), disponible: Number(r.cantidad) > 0 })) })}>
              💲 Armar presupuesto con los que tengo
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Articulo({ r, motivo, sello, preferida, elegido, onClick }) {
  if (!r) return null;
  return (
    <button type="button" onClick={() => onClick?.(r)} className={`w-full text-left rounded-lg border p-2.5 hover:bg-muted/50 min-w-0 ${sello ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-border'}`}>
      {sello && <p className="text-[10px] font-bold text-emerald-400 mb-0.5">{sello}</p>}
      <div className="flex justify-between gap-2 min-w-0">
        <p className="text-xs font-semibold break-words min-w-0">{r.codigo} · {r.marca}{preferida && <span className="ml-1.5 text-[10px] font-bold text-amber-400">{CASA}</span>}{elegido > 0 && <span className="ml-1.5 text-[10px] font-bold text-sky-400">🧠 ELEGIDO {elegido} {elegido === 1 ? 'VEZ' : 'VECES'}</span>}</p>
        <p className="text-sm font-bold shrink-0">{formatCurrency(r.precio_venta)}</p>
      </div>
      <p className="text-[11px] text-muted-foreground break-words">{r.nombre}</p>
      <p className="text-[11px] mt-0.5">
        <span className={Number(r.cantidad) > 0 ? 'text-emerald-400' : 'text-rose-400'}>{Number(r.cantidad) > 0 ? `${r.cantidad} en stock` : 'Sin stock'}</span>
        {motivo ? <span className="text-muted-foreground"> · {motivo}</span> : null}
      </p>
    </button>
  );
}

// Asesor de repuestos con IA: "rodamiento rueda delantera Ford Focus 2018" o un número de chasis,
// y responde qué repuesto lleva, las referencias de cada marca y qué hay en el catálogo (stock y precio).
export default function AsesorDialog({ open, onOpenChange, onVerEnCatalogo, onEncargar, onPresupuestar, inicial }) {
  const { user } = useAuth();
  const esDueno = user?.role === 'admin';
  const [marcas, setMarcas] = useState([]);
  const [editMarcas, setEditMarcas] = useState(null);
  useEffect(() => { if (open) base44.functions.invoke('stockMarcasPreferidas', {}).then((r) => setMarcas(r?.data?.marcas || [])).catch(() => {}); }, [open]);
  const guardarMarcas = async () => {
    try {
      const r = await base44.functions.invoke('stockMarcasPreferidas', { marcas: editMarcas.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) });
      setMarcas(r?.data?.marcas || []); setEditMarcas(null);
    } catch (e) { alert(e.message); }
  };
  const [verMemoria, setVerMemoria] = useState(false);
  const [consulta, setConsulta] = useState('');
  const [contexto, setContexto] = useState('');
  const [res, setRes] = useState(null);
  const [trabajando, setTrabajando] = useState('');
  const [error, setError] = useState('');
  const [grabando, setGrabando] = useState(false);
  const [parcial, setParcial] = useState('');
  const dictado = useRef(null);
  const cedulaRef = useRef(null);
  const [vehiculo, setVehiculo] = useState(null); // datos de la cédula verde
  const [chasis, setChasis] = useState('');
  const [leyendo, setLeyendo] = useState(false);

  // Datos firmes del auto (cédula o chasis) que se mandan con cada consulta
  const datosAuto = () => {
    const v = vehiculo || {};
    return [
      [v.marca, v.modelo, v.tipo, v.anio && `año ${v.anio}`].filter(Boolean).join(' '),
      v.motor_numero && `número de motor ${v.motor_numero}${v.motor_marca ? ` (${v.motor_marca})` : ''}`,
      (chasis || v.chasis_numero) && `número de chasis ${(chasis || v.chasis_numero).toUpperCase()}`,
    ].filter(Boolean).join(', ');
  };

  const leerCedula = async (file) => {
    if (!file) return;
    setError(''); setLeyendo(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const r = await base44.functions.invoke('stockLeerCedula', { file_url });
      setVehiculo(r.data.vehiculo);
      if (r.data.vehiculo?.chasis_numero) setChasis(r.data.vehiculo.chasis_numero);
    } catch (e) { setError(e.message); }
    finally { setLeyendo(false); if (cedulaRef.current) cedulaRef.current.value = ''; }
  };

  useEffect(() => { if (!open) { dictado.current?.stop(); setGrabando(false); } }, [open]);

  // al tocar un artículo, la casa aprende que eso es lo que va para este pedido
  // Abierto desde la ficha de un cliente: ya viene con su auto (patente, chasis, motor)
  const [clienteDe, setClienteDe] = useState(null);
  useEffect(() => {
    if (!open) return;
    if (!inicial) { setClienteDe(null); return; }
    const v = inicial.vehiculo || {};
    setVehiculo({ marca: v.marca || '', modelo: v.modelo || '', tipo: v.tipo || '', dominio: v.patente || '', motor_numero: v.motor || '', anio: v.anio || '' });
    setChasis(v.chasis || ''); setRes(null); setConsulta('');
    setClienteDe(inicial.cliente || null);
  }, [open, inicial]);
  const datosParaGuardar = () => {
    const v = res?.vehiculo || {};
    return {
      ...(clienteDe ? { cliente: clienteDe.nombre || '', telefono: clienteDe.telefono || '', cliente_id: clienteDe.id || '' } : {}),
      patente: vehiculo?.dominio || '', chasis: chasis || '', motor: vehiculo?.motor_numero || '',
      auto_marca: v.marca || vehiculo?.marca || '', auto_modelo: v.modelo || vehiculo?.modelo || '', auto_anio: String(v.anio || vehiculo?.anio || ''),
    };
  };
  const elegir = (r) => {
    if (res?.memoria?.id && r?.id) base44.functions.invoke('stockAsesorElegido', { memoria_id: res.memoria.id, repuesto_id: r.id }).catch(() => {});
    onVerEnCatalogo?.(r);
  };
  const preguntar = async (texto, ctx = contexto, refrescar = false) => {
    const q = (texto ?? consulta).trim();
    if (q.length < 3) { setError('Escribí o decí qué necesita el cliente y para qué auto.'); return; }
    setError(''); setTrabajando('Empezando la consulta…'); setRes(null);
    try {
      const contextoTodo = [datosAuto(), ctx].filter(Boolean).join('. ');
      const onEstado = (t) => t && setTrabajando(t);
      // 1) investigar (o sale al instante desde la memoria) · 2) verificar y cruzar con el catálogo: dos tareas cortas
      const r1 = await base44.functions.invoke('stockAsesor', { consulta: q, contexto: contextoTodo, paso: 'investigar', refrescar }, { onEstado });
      if (!r1.data?.investigacion) { setRes(r1.data); return; }
      setTrabajando('Verificando cada código…');
      const r2 = await base44.functions.invoke('stockAsesorVerificar', { consulta: q, contexto: contextoTodo, investigacion: r1.data.investigacion, clave_memoria: r1.data.clave_memoria }, { onEstado });
      setRes(r2.data);
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); }
  };

  const voz = () => {
    if (grabando) { dictado.current?.stop(); return; }
    setError(''); setParcial('');
    try {
      const d = new Dictado();
      d.onparcial = setParcial;
      d.onstop = () => {
        setGrabando(false);
        const t = (d.texto || '').trim();
        if (!t) { setError(d.error || 'No se escuchó nada. Probá de nuevo.'); return; }
        setConsulta(t); preguntar(t);
      };
      d.start(); dictado.current = d; setGrabando(true);
    } catch (e) { setError(e.message); }
  };

  const v = res?.vehiculo || {};
  const auto = [v.marca, v.modelo, v.anio, v.motor, v.version].filter(Boolean).join(' ');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-sky-400" /> Asesor de repuestos</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          {/* 1) El auto: cédula verde o chasis (lo más preciso) */}
          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-xs font-medium">1. El auto <span className="text-muted-foreground font-normal">(lo más preciso: la cédula verde)</span></p>
            {clienteDe && <p className="text-[11px] text-emerald-400">👤 {clienteDe.nombre}{clienteDe.telefono ? ` · ${clienteDe.telefono}` : ''}</p>}
            {vehiculo ? (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 p-2 space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-emerald-400 font-medium flex items-center gap-1.5"><Car className="h-3.5 w-3.5" /> Datos leídos de la cédula: revisalos y corregí si hace falta</p>
                  <button type="button" onClick={() => { setVehiculo(null); setChasis(''); }} className="p-1 text-muted-foreground"><X className="h-4 w-4" /></button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 [&>*]:min-w-0">
                  {[['marca', 'Marca'], ['modelo', 'Modelo'], ['tipo', 'Tipo'], ['dominio', 'Patente'], ['motor_numero', 'Nº de motor'], ['anio', 'Año']].map(([k, et]) => (
                    <label key={k} className="text-[10px] text-muted-foreground">{et}
                      <Input value={vehiculo[k] || ''} onChange={(e) => setVehiculo({ ...vehiculo, [k]: e.target.value.toUpperCase() })} className="h-8 text-xs font-mono mt-0.5" />
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <Button type="button" variant="secondary" onClick={() => cedulaRef.current?.click()} disabled={leyendo || !!trabajando} className="w-full gap-2 h-auto py-2 whitespace-normal">
                {leyendo ? <><Loader2 className="h-4 w-4 animate-spin" /> Leyendo la cédula…</> : <><CreditCard className="h-4 w-4" /> Foto de la cédula verde</>}
              </Button>
            )}
            <input ref={cedulaRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => leerCedula(e.target.files?.[0])} />
            <label className="text-[10px] text-muted-foreground block">Nº de chasis
              <Input value={chasis} onChange={(e) => setChasis(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="17 caracteres (si no tenés la cédula)" className="font-mono text-xs mt-0.5" />
            </label>
            {chasis && chasis.length !== 17 && <p className="text-[10px] text-amber-400">El chasis tiene {chasis.length} caracteres: debería tener 17. Revisalo.</p>}
            {chasis && /[IOQ]/.test(chasis) && <p className="text-[10px] text-amber-400">El chasis no lleva las letras I, O ni Q: puede ser 1 o 0. Revisalo.</p>}
          </div>

          {/* 2) El repuesto */}
          <p className="text-xs font-medium">2. Qué necesita {vehiculo || chasis ? '' : <span className="text-muted-foreground font-normal">(si no tenés cédula ni chasis, poné también el auto: marca, modelo, año, motor)</span>}</p>
          <Textarea value={consulta} onChange={(e) => { setConsulta(e.target.value); setContexto(''); }} rows={2}
            placeholder={vehiculo || chasis ? 'Ej: bomba de agua · kit de distribución · pastillas delanteras' : 'Ej: rodamiento rueda delantera Ford Focus 2018 2.0'} />
          {grabando && <p className="text-xs text-rose-400">Escuchando… {parcial}</p>}
          <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
            {dictadoSoportado() && (
              <Button type="button" variant={grabando ? 'destructive' : 'secondary'} onClick={voz} disabled={!!trabajando} className="gap-2">
                {grabando ? <><Square className="h-4 w-4" /> Listo</> : <><Mic className="h-4 w-4" /> Decirlo</>}
              </Button>
            )}
            <Button type="button" onClick={() => preguntar()} disabled={!!trabajando || grabando} className={`gap-2 ${dictadoSoportado() ? '' : 'col-span-2'}`}>
              <Sparkles className="h-4 w-4" /> Consultar
            </Button>
          </div>
          {trabajando && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin shrink-0" /> {trabajando}</p>}
          {error && <div className="rounded-lg bg-destructive/10 text-destructive text-sm p-3">{error}</div>}

          {res && (
            <div className="space-y-3">
              {res.memoria?.desde_memoria && (
                <div className="rounded-xl border border-sky-500/50 bg-sky-500/5 p-2.5 text-[11px] space-y-1.5">
                  <p className="text-sky-300 break-words">🧠 Esto ya se averiguó el {res.memoria.fecha} (consultado {res.memoria.veces} veces): sale al instante desde la memoria de la casa, con el stock y los precios de hoy.</p>
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={!!trabajando} onClick={() => preguntar(undefined, contexto, true)}>Volver a buscar en internet</Button>
                </div>
              )}
              <div className="rounded-xl border border-border p-3 space-y-1">
                {auto && <p className="text-sm font-semibold flex items-center gap-2"><Car className="h-4 w-4 shrink-0" /> <span className="break-words">{auto}</span></p>}
                {res.repuesto && <p className="text-sm text-foreground break-words">{res.repuesto}</p>}
                {res.explicacion && <p className="text-xs text-muted-foreground break-words">{res.explicacion}</p>}
                {res.especificaciones && <p className="text-xs text-foreground break-words"><b>Especificaciones:</b> {res.especificaciones}</p>}
                {onEncargar && (
                  <Button size="sm" variant="outline" className="mt-1.5 h-8 text-xs gap-1"
                    onClick={() => onEncargar({ texto: [res.repuesto || consulta, ...(res.opciones || []).filter((o) => o.confirmado).slice(0, 2).map((o) => `${o.marca} ${o.codigo}`)].filter(Boolean).join(' · '), vehiculo: [auto, vehiculo?.dominio].filter(Boolean).join(' · '), ...datosParaGuardar() })}>
                    📝 No hay: anotar como encargue
                  </Button>
                )}
                {onPresupuestar && res.encontrados?.length > 0 && (
                  <Button size="sm" variant="outline" className="mt-1.5 ml-1.5 h-8 text-xs gap-1"
                    onClick={() => {
                      const recoId = res.asesoramiento?.recomendacion?.id;
                      const lista = res.encontrados.map((e) => e.repuesto);
                      const elegidos = [lista.find((r) => r.id === recoId) || lista[0]];
                      onPresupuestar({ vehiculo: [auto, vehiculo?.dominio].filter(Boolean).join(' · '), ...datosParaGuardar(),
                        items: elegidos.map((r) => ({ repuesto_id: r.id, codigo: r.codigo || '', marca: r.marca || '', descripcion: r.nombre || '', cantidad: '1', precio_unitario: String(Math.round(Number(r.precio_venta) || 0)), disponible: Number(r.cantidad) > 0 })) });
                    }}>
                    💲 Armar presupuesto
                  </Button>
                )}
              </div>

              {res.asesoramiento ? (() => {
                const a = res.asesoramiento;
                const porId = Object.fromEntries((res.encontrados || []).map((e) => [e.repuesto.id, e.repuesto]));
                const reco = porId[a.recomendacion?.id]; const eco = porId[a.economica?.id];
                return (
                  <div className="rounded-xl border border-sky-500/50 bg-sky-500/5 p-3 space-y-3">
                    <p className="text-sm font-semibold text-sky-300 flex items-center gap-1.5"><Sparkles className="h-4 w-4" /> Asesoramiento</p>
                    {a.resumen && <p className="text-xs text-foreground break-words">{a.resumen}</p>}
                    {reco && <div className="space-y-1"><Articulo r={reco} sello="★ RECOMENDADO" onClick={elegir} />{a.recomendacion?.por_que && <p className="text-[11px] text-muted-foreground break-words">{a.recomendacion.por_que}</p>}</div>}
                    {eco && eco.id !== reco?.id && <div className="space-y-1"><Articulo r={eco} sello="$ OPCIÓN MÁS ECONÓMICA" onClick={elegir} />{a.economica?.por_que && <p className="text-[11px] text-muted-foreground break-words">{a.economica.por_que}</p>}</div>}
                    {a.diferencias?.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium">Diferencias entre las opciones</p>
                        {a.diferencias.map((d, i) => <p key={i} className="text-[11px] break-words"><b>{d.titulo}:</b> <span className="text-muted-foreground">{d.detalle}</span></p>)}
                      </div>
                    )}
                    {a.confirmar?.length > 0 && (
                      <div className="rounded-lg border border-amber-500/50 bg-amber-500/5 p-2 space-y-1.5">
                        <p className="text-xs font-medium text-amber-300 flex items-center gap-1.5"><HelpCircle className="h-3.5 w-3.5" /> Confirmá antes de vender</p>
                        {a.confirmar.map((c, i) => (
                          <div key={i} className="text-[11px] break-words">
                            <p className="text-foreground font-medium">• {c.que}</p>
                            {c.como_saberlo && <p className="text-muted-foreground pl-2">Cómo saberlo: {c.como_saberlo}</p>}
                            {c.segun_el_caso && <p className="text-muted-foreground pl-2">{c.segun_el_caso}</p>}
                          </div>
                        ))}
                        <p className="text-[10px] text-muted-foreground">Con el dato, agregalo arriba y volvé a consultar.</p>
                      </div>
                    )}
                    {a.complementarios?.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-medium">También conviene ofrecer</p>
                        {a.complementarios.map((c, i) => (
                          <div key={i} className="space-y-1">
                            <p className="text-[11px] break-words"><b>{c.repuesto}</b>{c.por_que ? <span className="text-muted-foreground"> — {c.por_que}</span> : null}</p>
                            {(c.en_catalogo || []).map((r) => <Articulo key={r.id} r={r} onClick={onVerEnCatalogo} />)}
                          </div>
                        ))}
                      </div>
                    )}
                    {a.consejos?.filter(Boolean).length > 0 && (
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium">Consejos</p>
                        {a.consejos.filter(Boolean).map((c, i) => <p key={i} className="text-[11px] text-muted-foreground break-words">• {c}</p>)}
                      </div>
                    )}
                  </div>
                );
              })() : res.preguntas?.length > 0 && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-500/5 p-3 space-y-2">
                  <p className="text-xs font-medium text-amber-300 flex items-center gap-1.5"><HelpCircle className="h-3.5 w-3.5" /> Preguntale al cliente</p>
                  {res.preguntas.map((p, i) => <p key={i} className="text-xs text-foreground break-words">• {p}</p>)}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium flex items-center gap-1.5"><PackageCheck className="h-3.5 w-3.5 text-emerald-400" /> Todo lo que hay en tu catálogo para ese auto</p>
                {res.encontrados?.length ? res.encontrados.map(({ repuesto: r, motivo, preferida, elegido }) => (
                  <Articulo key={r.id} r={r} motivo={motivo} preferida={preferida} elegido={elegido} onClick={elegir}
                    sello={r.id === res.asesoramiento?.recomendacion?.id ? '★ RECOMENDADO' : ''} />
                )) : <p className="text-xs text-muted-foreground flex items-center gap-1.5"><PackageX className="h-3.5 w-3.5" /> No encontré ninguno en tu catálogo para ese auto.</p>}
              </div>

              {res.opciones?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium">Referencias por marca</p>
                  {res.opciones.map((o, i) => (
                    <div key={i} className={`rounded-lg border p-2 min-w-0 ${o.confirmado ? 'border-emerald-500/50' : 'border-amber-500/50'}`}>
                      <div className="flex justify-between gap-2 min-w-0">
                        <p className="text-xs font-semibold break-words min-w-0">{o.marca} {o.codigo}{o.preferida && <span className="ml-1.5 text-[10px] font-bold text-amber-400">{CASA}</span>}</p>
                        <span className={`text-[10px] font-semibold shrink-0 ${o.confirmado ? 'text-emerald-400' : 'text-amber-400'}`}>{o.confirmado ? '✓ VERIFICADO' : 'SIN CONFIRMAR'}</span>
                      </div>
                      {o.especificaciones && <p className="text-[11px] text-foreground break-words">{o.especificaciones}</p>}
                      {o.nota && <p className="text-[11px] text-muted-foreground break-words">{o.nota}</p>}
                      {o.comentario && <p className="text-[11px] text-muted-foreground break-words">{o.comentario}</p>}
                      {[o.fuente_verificacion, o.fuente].filter((f, k, arr) => f && /^https?:/.test(f) && arr.indexOf(f) === k).map((f) => (
                        <a key={f} href={f} target="_blank" rel="noreferrer" className="block text-[10px] text-sky-400 underline break-all">{f}</a>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[10px] text-muted-foreground">Solo se ofrecen de tu catálogo los códigos verificados. Tocá las fuentes para ver el dato original.</p>
            </div>
          )}

          <CapturaCatalogo onVer={onVerEnCatalogo} onPresupuestar={onPresupuestar} />

          <Button type="button" variant="ghost" size="sm" onClick={() => setVerMemoria(true)} className="w-full text-[11px] h-8">🧠 Memoria de la casa: lo que ya se averiguó y las notas del equipo</Button>
          <MemoriaDialog open={verMemoria} onOpenChange={setVerMemoria} esDueno={esDueno} />

          {/* Marcas con las que trabaja la casa */}
          <div className="rounded-xl border border-border p-2.5 text-[11px] min-w-0">
            {editMarcas === null ? (
              <div className="flex items-start justify-between gap-2 min-w-0">
                <p className="text-muted-foreground break-words min-w-0">⭐ Marcas de la casa (se buscan y se muestran primero): <span className="text-foreground font-medium">{marcas.join(', ') || '—'}</span></p>
                {esDueno && <button type="button" onClick={() => setEditMarcas(marcas.join(', '))} className="text-sky-400 underline shrink-0">Cambiar</button>}
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-muted-foreground">Escribilas separadas por coma, en orden de preferencia:</p>
                <Input value={editMarcas} onChange={(e) => setEditMarcas(e.target.value)} className="h-8 text-xs" />
                <div className="flex gap-2">
                  <Button size="sm" onClick={guardarMarcas} className="flex-1">Guardar</Button>
                  <Button size="sm" variant="outline" onClick={() => setEditMarcas(null)}>Cancelar</Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
