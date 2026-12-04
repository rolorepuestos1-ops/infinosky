import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CheckCircle2, Loader2, MessageCircle, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';
import ClienteCampos from '@/components/repuestos/ClienteCampos';
import ReciboDialog from '@/components/ReciboDialog';
import { Zap, Printer } from 'lucide-react';
import { marca } from '@/lib/rubro';

const vacioCli = { cliente: '', telefono: '', vehiculo: '', cliente_id: '', vehiculo_cliente_id: '', patente: '', chasis: '', motor: '', auto_marca: '', auto_modelo: '', auto_anio: '', cliente_dni: '' };

const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const pesos = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');

// Venta directa (desde la ficha del cliente, o "Venta rápida" del mostrador con cliente opcional): varios artículos (del stock o del catálogo), descuento y forma de pago (uno o mixto).
// Queda en el historial del cliente, descuenta el stock si lo hay y entra a la caja (o a su cuenta corriente).
export default function VentaClienteDialog({ open, onOpenChange, inicial, onHecho, rapida = false }) {
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [busq, setBusq] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [todos, setTodos] = useState(false);
  const [vehAplicado, setVehAplicado] = useState('');
  const [descuento, setDescuento] = useState('');
  const [pago, setPago] = useState(pagoInicial());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState(null);
  const [cli, setCli] = useState(vacioCli);
  const [recibo, setRecibo] = useState(false);
  const c = rapida ? cli : (inicial || {});
  const vehiculo = c.vehiculo || [c.auto_marca, c.auto_modelo, c.auto_anio].filter(Boolean).join(' ');

  useEffect(() => {
    if (!open) return;
    setItems([]); setQ(''); setBusq([]); setTodos(false); setDescuento(''); setPago(pagoInicial()); setError(''); setHecho(null); setCli(vacioCli); setRecibo(false);
  }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) { setBusq([]); return; }
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await base44.functions.invoke('stockBuscar', { q, limite: 25, vehiculo: todos ? '' : vehiculo });
        setBusq(r.data.exacto ? [r.data.exacto] : r.data.resultados || []);
        setVehAplicado(r.data.vehiculo_aplicado || '');
      } catch { setBusq([]); } finally { setBuscando(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [q, open, todos, vehiculo]);

  const agregar = (r) => {
    setItems((l) => [...l, { repuesto_id: r.id, codigo: r.codigo || '', marca: r.marca || '', descripcion: r.nombre || '', cantidad: '1', precio_unitario: String(Math.round(Number(r.precio_venta) || 0)), stock: Number(r.cantidad) || 0 }]);
    setQ(''); setBusq([]); setTodos(false);
  };
  const manual = () => { setItems((l) => [...l, { repuesto_id: '', codigo: '', marca: '', descripcion: q.trim(), cantidad: '1', precio_unitario: '', stock: null }]); setQ(''); setBusq([]); };
  const cambiar = (i, k, v) => setItems((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const sub = items.reduce((a, i) => a + num(i.cantidad) * num(i.precio_unitario), 0);
  const total = Math.round(sub * (1 - num(descuento) / 100) * 100) / 100;

  const vender = async () => {
    setError('');
    if (!items.length) { setError('Agregá al menos un artículo.'); return; }
    if (items.some((i) => !i.descripcion.trim())) { setError('Hay un renglón sin descripción.'); return; }
    if (items.some((i) => num(i.precio_unitario) <= 0)) { setError('Hay un artículo sin precio.'); return; }
    const ep = errorPago(pago, total); if (ep) { setError('Forma de pago: ' + ep); return; }
    setGuardando(true);
    try {
      const r = await base44.functions.invoke('stockVentaCliente', {
        ...c, cliente: (c.cliente || '').trim() || 'Consumidor final', vehiculo, descuento: num(descuento),
        items: items.map((i) => ({ repuesto_id: i.repuesto_id, codigo: i.codigo, descripcion: i.descripcion.trim(), cantidad: num(i.cantidad), precio_unitario: num(i.precio_unitario) })),
        pagos: pagosDe(pago, total),
      });
      setHecho(r.data);
      onHecho?.(r.data);
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };

  const comprobante = () => {
    const l = [`Hola${c.cliente ? ' ' + c.cliente.split(' ')[0] : ''}, gracias por tu compra en ${marca()}.`, ''];
    (hecho?.lineas || []).forEach((x) => l.push('• ' + x));
    l.push('', `*Total: ${pesos(hecho?.total || 0)}*`, `Pago: ${hecho?.detalle || ''}`, '', '¡Gracias!');
    return l.join('\n');
  };

  return (
    <>
    <Dialog open={open} onOpenChange={(o) => !guardando && onOpenChange(o)}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle className="flex items-center gap-2">{rapida ? <><Zap className="h-5 w-5 text-amber-400" /> Venta rápida de mostrador</> : <><ShoppingCart className="h-5 w-5 text-amber-400" /> Nueva venta</>}</DialogTitle></DialogHeader>
        {rapida && !hecho ? (
          <div className="rounded-xl border border-border p-2.5 space-y-2 min-w-0">
            <p className="text-xs font-medium">Cliente <span className="text-muted-foreground font-normal">(opcional: si lo dejás vacío, queda como consumidor final)</span></p>
            <ClienteCampos value={cli} onChange={setCli} />
            <Input value={cli.cliente_dni || ''} onChange={(e) => setCli({ ...cli, cliente_dni: e.target.value })} placeholder="DNI / CUIT (opcional)" inputMode="numeric" className="text-xs" />
          </div>
        ) : (
          <div className="rounded-xl border border-border p-2.5 text-xs min-w-0">
            <p className="font-semibold text-sm break-words">{(c.cliente || '').trim() || 'Consumidor final'}</p>
            <p className="text-muted-foreground break-words">{[c.telefono, vehiculo && `🚗 ${vehiculo}`, c.patente].filter(Boolean).join(' · ')}</p>
          </div>
        )}

        {hecho ? (
          <div className="space-y-3 min-w-0">
            <div className="rounded-xl border-2 border-emerald-500/60 bg-emerald-500/5 p-3 space-y-1">
              <p className="text-sm font-bold flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Venta registrada: {formatCurrency(hecho.total)}</p>
              <p className="text-xs">{hecho.detalle}</p>
              {hecho.a_cuenta > 0 && <p className="text-xs text-amber-300">{formatCurrency(hecho.a_cuenta)} quedaron en la cuenta corriente del cliente.</p>}
              {hecho.sin_stock > 0 && <p className="text-[11px] text-muted-foreground">{hecho.sin_stock} {hecho.sin_stock === 1 ? 'artículo no estaba' : 'artículos no estaban'} en stock: se registró la venta igual (sin descontar).</p>}
              <p className="text-[11px] text-muted-foreground">{(c.cliente || '').trim() ? 'Ya figura en el historial del cliente y en la caja de hoy.' : 'Ya figura en las ventas y en la caja de hoy.'}</p>
            </div>
            <Button variant="outline" className="w-full gap-2" onClick={() => setRecibo(true)}><Printer className="h-4 w-4" /> Ver / imprimir comprobante</Button>
            {c.telefono && <a href={linkWhatsApp(c.telefono, comprobante())} target="_blank" rel="noreferrer" className="block"><Button variant="outline" className="w-full gap-2"><MessageCircle className="h-4 w-4" /> Mandarle el detalle por WhatsApp</Button></a>}
            <Button onClick={() => onOpenChange(false)} className="w-full">Listo</Button>
          </div>
        ) : (
          <div className="space-y-3 min-w-0">
            <div className="rounded-xl border border-border p-2.5 space-y-2">
              <p className="text-xs font-medium">Agregar artículos</p>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código o descripción (busca en tu stock y en el catálogo)" className="pl-8" autoFocus />
              </div>
              {buscando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              {q.trim().length >= 2 && !buscando && (vehAplicado || todos) && (
                <p className="text-[11px] text-muted-foreground">
                  {todos ? 'Mostrando de todos los autos. ' : <>Mostrando los que son para <b className="text-foreground">{vehAplicado}</b>. </>}
                  <button type="button" className="text-sky-400 underline" onClick={() => setTodos(!todos)}>{todos ? 'Ver solo los de este auto' : 'Ver de todos los autos'}</button>
                </p>
              )}
              {busq.map((r) => (
                <button key={r.id} type="button" onClick={() => agregar(r)} className="w-full text-left rounded-lg border border-border p-2 hover:bg-muted/50 min-w-0">
                  <div className="flex justify-between gap-2 min-w-0">
                    <p className="text-xs font-semibold break-words min-w-0">{r.codigo} · {r.marca}</p>
                    <p className="text-xs font-bold shrink-0">{formatCurrency(r.precio_venta)}</p>
                  </div>
                  <p className="text-[11px] text-muted-foreground break-words">{r.nombre}</p>
                  <p className={`text-[10px] ${Number(r.cantidad) > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{Number(r.cantidad) > 0 ? `${r.cantidad} en stock` : 'Sin stock (se vende igual, sin descontar)'}</p>
                </button>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={manual} className="w-full h-8 text-xs gap-1">
                <Plus className="h-3.5 w-3.5" /> {q.trim().length >= 2 ? `Agregar "${q.trim()}" a mano` : 'Agregar un renglón a mano (otro artículo, mano de obra…)'}
              </Button>
            </div>

            {items.map((i, k) => (
              <div key={k} className="rounded-lg border border-border p-2 space-y-1.5 min-w-0">
                <div className="flex gap-2 min-w-0">
                  <Input value={i.descripcion} onChange={(e) => cambiar(k, 'descripcion', e.target.value)} placeholder="Descripción" autoFocus={!i.descripcion && !i.repuesto_id} className="h-8 text-xs flex-1 min-w-0" />
                  <button type="button" onClick={() => setItems((l) => l.filter((_, j) => j !== k))} className="p-1 text-muted-foreground hover:text-destructive shrink-0" aria-label="Quitar"><Trash2 className="h-4 w-4" /></button>
                </div>
                {(i.codigo || i.marca) && <p className="text-[10px] text-muted-foreground">{i.marca} {i.codigo}{i.stock != null ? ` · ${i.stock > 0 ? i.stock + ' en stock' : 'sin stock'}` : ''}</p>}
                <div className="grid grid-cols-3 gap-2 items-center [&>*]:min-w-0">
                  <label className="text-[10px] text-muted-foreground">Cant.<Input value={i.cantidad} onChange={(e) => cambiar(k, 'cantidad', e.target.value)} className="h-8 text-xs" inputMode="decimal" /></label>
                  <label className="text-[10px] text-muted-foreground">Precio c/u<Input value={i.precio_unitario} onChange={(e) => cambiar(k, 'precio_unitario', e.target.value)} className="h-8 text-xs" inputMode="decimal" /></label>
                  <p className={`text-sm font-bold text-right ${num(i.precio_unitario) > 0 ? '' : 'text-amber-400'}`}>{num(i.precio_unitario) > 0 ? pesos(num(i.cantidad) * num(i.precio_unitario)) : 'Falta precio'}</p>
                </div>
              </div>
            ))}

            {items.length > 0 && (
              <>
                <label className="text-[10px] text-muted-foreground block w-32">Descuento %<Input value={descuento} onChange={(e) => setDescuento(e.target.value)} className="h-8 text-xs" inputMode="decimal" placeholder="0" /></label>
                <div className="rounded-xl bg-muted/50 p-3 flex justify-between items-center">
                  <span className="text-sm">Total{num(descuento) > 0 ? ` (con ${num(descuento)}% off)` : ''}</span>
                  <span className="text-xl font-bold">{pesos(total)}</span>
                </div>
                <div className="rounded-xl border border-border p-2.5 space-y-1.5">
                  <p className="text-xs font-medium">Forma de pago</p>
                  <MedioPago total={total} value={pago} onChange={setPago} />
                </div>
              </>
            )}
            {error && <p className="text-xs text-destructive">{error}</p>}
            <Button onClick={vender} disabled={guardando || !items.length} className="w-full h-11 gap-2 bg-amber-500 hover:bg-amber-600 text-white">
              {guardando ? <><Loader2 className="h-4 w-4 animate-spin" /> Registrando…</> : <><ShoppingCart className="h-4 w-4" /> Cobrar y registrar la venta{items.length ? ` (${pesos(total)})` : ''}</>}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <ReciboDialog open={recibo && !!hecho} onOpenChange={setRecibo} recibo={hecho ? {
      tipo: 'Comprobante de venta', numero: `REP-${String(hecho.id || Date.now()).slice(-6).toUpperCase()}`, fecha: new Date().toISOString().slice(0, 10),
      cliente: (c.cliente || '').trim() || 'Consumidor final', cliente_telefono: c.telefono || '', negocio: 'repuestos',
      detalle: [...(hecho.lineas || []).map((l, i) => ({ label: i === 0 ? 'Artículos' : '', value: l })), ...(c.cliente_dni ? [{ label: 'DNI/CUIT', value: c.cliente_dni }] : []), { label: 'Forma de pago', value: hecho.detalle || '' }],
      monto: hecho.total, saldoRestante: null,
    } : null} />
    </>
  );
}
