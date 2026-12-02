import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeft, Car, CreditCard, Loader2, MessageCircle, Pencil, Plus, Search, ShoppingCart, Sparkles } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import { autoTexto } from '@/components/repuestos/ClienteCampos';
import VentaClienteDialog from '@/components/repuestos/VentaClienteDialog';
import { useComercio } from '@/lib/comercio';

const vacioAuto = { patente: '', chasis: '', motor: '', marca: '', modelo: '', anio: '', version: '', nota: '' };
const icono = { venta: '🛒', presupuesto: '💲', encargue: '📝', auto: '🚗' };
const fecha = (f) => (f ? new Date(String(f).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR') : '');

// Clientes del mostrador: buscar por nombre, teléfono, patente o chasis; ver sus autos y todo lo que compró o pidió.
export default function ClientesRepDialog({ open, onOpenChange, onAsesor, onPresupuesto, onEncargue }) {
  const comercio = useComercio();
  const [q, setQ] = useState('');
  const [lista, setLista] = useState(null);
  const [ficha, setFicha] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [auto, setAuto] = useState(null); // auto en edición
  const [leyendo, setLeyendo] = useState(false);
  const cedulaRef = useRef(null);
  const [venta, setVenta] = useState(null); // datos del cliente para la venta

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      base44.functions.invoke('stockClientesBuscar', { q }).then((r) => setLista(r.data.clientes || [])).catch(() => setLista([]));
    }, 300);
    return () => clearTimeout(t);
  }, [open, q]);
  useEffect(() => { if (!open) { setFicha(null); setAuto(null); } }, [open]);

  const abrir = async (id) => {
    setCargando(true);
    try { const r = await base44.functions.invoke('stockClienteFicha', { id }); setFicha(r.data); } catch (e) { alert(e.message); } finally { setCargando(false); }
  };
  const guardarAuto = async () => {
    try {
      await base44.functions.invoke('stockClienteVehiculo', { cliente_id: ficha.cliente.id, vehiculo: auto });
      setAuto(null); abrir(ficha.cliente.id);
    } catch (e) { alert(e.message); }
  };
  const leerCedula = async (file) => {
    if (!file) return;
    setLeyendo(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const r = await base44.functions.invoke('stockLeerCedula', { file_url });
      const v = r.data.vehiculo || {};
      setAuto((a) => ({ ...(a || vacioAuto), marca: v.marca || '', modelo: v.modelo || '', anio: v.anio || '', patente: v.dominio || '', motor: v.motor_numero || '', chasis: v.chasis_numero || '', version: v.tipo || '' }));
    } catch (e) { alert(e.message); } finally { setLeyendo(false); }
  };

  const c = ficha?.cliente;
  const paraForm = (v) => ({ cliente: c.nombre, telefono: c.telefono || '', cliente_id: c.id, vehiculo: v ? autoTexto(v) : '', vehiculo_cliente_id: v?.id || '',
    patente: v?.patente || '', chasis: v?.chasis || '', motor: v?.motor || '', auto_marca: v?.marca || '', auto_modelo: v?.modelo || '', auto_anio: v?.anio || '' });

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>👤 Clientes</DialogTitle></DialogHeader>

        {!ficha ? (
          <div className="space-y-3 min-w-0">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, teléfono, DNI, patente o nº de chasis" className="pl-8" autoFocus />
            </div>
            <p className="text-[11px] text-muted-foreground">Cada presupuesto, encargue o venta queda guardado en la ficha del cliente, con su auto.</p>
            {cargando && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
            {lista === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : lista.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">{q ? 'No encontré ningún cliente con eso.' : 'Todavía no hay clientes guardados.'}</p>
            ) : lista.map((x) => (
              <button key={x.id} type="button" onClick={() => abrir(x.id)} className="w-full text-left rounded-xl border border-border p-3 hover:bg-muted/40 min-w-0">
                <p className="text-sm font-semibold break-words">{x.nombre}</p>
                <p className="text-[11px] text-muted-foreground">{[x.telefono, x.dni_cuit && `DNI/CUIT ${x.dni_cuit}`].filter(Boolean).join(' · ')}</p>
                {x.vehiculos?.length > 0 && <p className="text-[11px] mt-0.5 break-words">🚗 {x.vehiculos.map(autoTexto).join(' / ')}</p>}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3 min-w-0">
            <button type="button" onClick={() => setFicha(null)} className="text-xs text-muted-foreground flex items-center gap-1"><ArrowLeft className="h-3.5 w-3.5" /> Volver a la búsqueda</button>
            <div className="rounded-xl border border-border p-3 space-y-1">
              <p className="text-base font-bold break-words">{c.nombre}</p>
              <p className="text-xs text-muted-foreground">{[c.telefono, c.dni_cuit && `DNI/CUIT ${c.dni_cuit}`, c.direccion].filter(Boolean).join(' · ')}</p>
              {ficha.total_repuestos > 0 && <p className="text-xs">Compró en repuestos: <b>{formatCurrency(ficha.total_repuestos)}</b></p>}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button size="sm" className="h-8 gap-1 bg-amber-500 hover:bg-amber-600 text-white" onClick={() => setVenta(paraForm(ficha.vehiculos.length === 1 ? ficha.vehiculos[0] : null))}><ShoppingCart className="h-3.5 w-3.5" /> Nueva venta</Button>
                {c.telefono && <a href={linkWhatsApp(c.telefono, `Hola ${c.nombre.split(' ')[0]}, te escribimos de ${comercio}.`)} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8 gap-1"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</Button></a>}
                <Button size="sm" variant="outline" className="h-8" onClick={() => onPresupuesto?.(paraForm(ficha.vehiculos.length === 1 ? ficha.vehiculos[0] : null))}>💲 Presupuesto</Button>
                <Button size="sm" variant="outline" className="h-8" onClick={() => onEncargue?.(paraForm(ficha.vehiculos.length === 1 ? ficha.vehiculos[0] : null))}>📝 Encargue</Button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium flex items-center gap-1.5"><Car className="h-3.5 w-3.5" /> Autos</p>
                {!auto && <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setAuto({ ...vacioAuto })}><Plus className="h-3.5 w-3.5" /> Agregar auto</Button>}
              </div>
              {auto && (
                <div className="rounded-xl border border-sky-500/50 bg-sky-500/5 p-3 space-y-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => cedulaRef.current?.click()} disabled={leyendo} className="w-full gap-2">
                    {leyendo ? <><Loader2 className="h-4 w-4 animate-spin" /> Leyendo la cédula…</> : <><CreditCard className="h-4 w-4" /> Cargar con foto de la cédula verde</>}
                  </Button>
                  <input ref={cedulaRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => leerCedula(e.target.files?.[0])} />
                  <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                    {[['marca', 'Marca'], ['modelo', 'Modelo'], ['anio', 'Año'], ['version', 'Versión / tipo'], ['patente', 'Patente'], ['motor', 'Nº de motor']].map(([k, et]) => (
                      <label key={k} className="text-[10px] text-muted-foreground">{et}
                        <Input value={auto[k] || ''} onChange={(e) => setAuto({ ...auto, [k]: e.target.value.toUpperCase() })} className="h-8 text-xs font-mono mt-0.5" />
                      </label>
                    ))}
                  </div>
                  <label className="text-[10px] text-muted-foreground block">Nº de chasis (VIN)
                    <Input value={auto.chasis || ''} onChange={(e) => setAuto({ ...auto, chasis: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} className="h-8 text-xs font-mono mt-0.5" placeholder="17 caracteres" />
                  </label>
                  {auto.chasis && auto.chasis.length !== 17 && <p className="text-[10px] text-amber-400">El chasis tiene {auto.chasis.length} caracteres: debería tener 17.</p>}
                  <Input value={auto.nota || ''} onChange={(e) => setAuto({ ...auto, nota: e.target.value })} placeholder="Nota (ej: tiene GNC, motor cambiado…)" className="text-xs" />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={guardarAuto} className="flex-1">Guardar auto</Button>
                    <Button size="sm" variant="outline" onClick={() => setAuto(null)}>Cancelar</Button>
                  </div>
                </div>
              )}
              {ficha.vehiculos.length === 0 && !auto && <p className="text-xs text-muted-foreground">Sin autos cargados.</p>}
              {ficha.vehiculos.map((v, i) => (
                <div key={v.id || i} className="rounded-xl border border-border p-3 min-w-0 space-y-1">
                  <div className="flex justify-between gap-2 min-w-0">
                    <p className="text-sm font-semibold break-words min-w-0">{[v.marca, v.modelo, v.anio].filter(Boolean).join(' ') || 'Auto'}{v.version ? <span className="text-muted-foreground font-normal"> · {v.version}</span> : ''}</p>
                    {v.id && <button type="button" onClick={() => setAuto({ ...vacioAuto, ...v })} className="p-1 text-muted-foreground shrink-0"><Pencil className="h-3.5 w-3.5" /></button>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-3 text-[11px] font-mono">
                    <span>Patente: <b>{v.patente || '—'}</b></span>
                    <span className="break-all">Chasis: <b>{v.chasis || '—'}</b></span>
                    <span className="break-all">Motor: <b>{v.motor || '—'}</b></span>
                  </div>
                  {v.origen && <p className="text-[10px] text-emerald-400">{v.origen}</p>}
                  {v.nota && <p className="text-[11px] text-muted-foreground">{v.nota}</p>}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <Button size="sm" className="h-8 gap-1 bg-sky-600 hover:bg-sky-700 text-white" onClick={() => onAsesor?.({ cliente: { id: c.id, nombre: c.nombre, telefono: c.telefono }, vehiculo: v })}><Sparkles className="h-3.5 w-3.5" /> Buscar repuesto para este auto</Button>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setVenta(paraForm(v))}><ShoppingCart className="h-3.5 w-3.5" /> Venta</Button>
                    <Button size="sm" variant="outline" className="h-8" onClick={() => onPresupuesto?.(paraForm(v))}>💲</Button>
                    <Button size="sm" variant="outline" className="h-8" onClick={() => onEncargue?.(paraForm(v))}>📝</Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium">Historial</p>
              {ficha.historial.length === 0 ? <p className="text-xs text-muted-foreground">Todavía no hay movimientos.</p> : ficha.historial.map((h, i) => (
                <div key={i} className="flex gap-2 text-xs border-b border-border/50 py-1.5 min-w-0">
                  <span className="shrink-0">{icono[h.tipo]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words">{h.titulo}</p>
                    <p className="text-[10px] text-muted-foreground">{fecha(h.fecha)}{h.vehiculo ? ` · ${h.vehiculo}` : ''}{h.estado ? ` · ${h.estado}` : ''}
                      {h.token && <> · <a href={`/api/presupuesto.php?t=${h.token}`} target="_blank" rel="noreferrer" className="text-sky-400 underline">ver</a></>}</p>
                  </div>
                  {h.monto != null && h.monto > 0 && <span className="shrink-0 font-semibold">{formatCurrency(h.monto)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <VentaClienteDialog open={!!venta} onOpenChange={(o) => !o && setVenta(null)} inicial={venta} onHecho={() => ficha && abrir(ficha.cliente.id)} />
    </>
  );
}
