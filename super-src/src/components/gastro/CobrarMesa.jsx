import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import MedioPago, { pagoInicial, pagosDe, errorPago, nombreMedio } from '@/components/MedioPago';
import { formatCurrency } from '@/lib/format';
import { htmlFactura } from '@/lib/ticket';
import { dibujarQR } from '@/lib/qr';
import { g, variantesTxt, imprimirCobro } from '@/lib/gastro';
import { Loader2, Printer, Minus, Plus, CheckCircle2 } from 'lucide-react';

const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const redondear = (n) => Math.round(n * 100) / 100;

// Cobrar la mesa: todo o algunos platos, dividir en partes iguales, propina, fiado y factura de ARCA
export default function CobrarMesa({ cuenta, propinas, comercio, onCerrar, onCobrado }) {
  const pendientes = useMemo(() => (cuenta.items || []).filter((i) => !i.cobrado && !['anulado', 'por_confirmar'].includes(i.estado)), [cuenta]);
  const [sel, setSel] = useState(() => new Set(pendientes.map((i) => i.id)));
  const [previa, setPrevia] = useState(null);
  const [partes, setPartes] = useState(1);
  const [pago, setPago] = useState(pagoInicial());
  const [propPct, setPropPct] = useState(0);
  const [propManual, setPropManual] = useState('');
  const [propMedio, setPropMedio] = useState('efectivo');
  const [cliente, setCliente] = useState('');
  const [arca, setArca] = useState(null);
  const [fact, setFact] = useState({ pedir: false, doc: '', cond: 5 });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState(null);

  useEffect(() => { base44.functions.invoke('arcaEstadoCaja', {}).then((r) => { setArca(r.data); setFact((f) => ({ ...f, pedir: !!r.data?.auto })); }).catch(() => {}); }, []);
  const ids = useMemo(() => [...sel], [sel]);
  useEffect(() => {
    if (!ids.length) { setPrevia(null); return; }
    let vivo = true;
    g('gastroCobrar', { cuenta_id: cuenta.id, item_ids: ids, previa: true }).then((r) => vivo && setPrevia(r)).catch((e) => vivo && setError(e.message));
    return () => { vivo = false; };
  }, [ids, cuenta.id]);
  const total = previa?.total || 0;
  const propina = propManual !== '' ? num(propManual) : redondear(Math.round(total * propPct / 100));
  // dividir en partes iguales: un renglón de pago por persona (cada uno puede pagar distinto)
  useEffect(() => {
    if (partes <= 1) { setPago((p) => (p.modo === 'mixto' && p.dividido ? pagoInicial() : p)); return; }
    const cada = Math.floor(total / partes);
    setPago({ modo: 'mixto', dividido: true, partes: Array.from({ length: partes }, (_, i) => ({ medio: 'efectivo', monto: String(i === partes - 1 ? redondear(total - cada * (partes - 1)) : cada) })) });
  }, [partes, total]);
  const conFiado = pagosDe(pago, total).some((x) => x.medio === 'cuenta_corriente');

  const cobrar = async () => {
    setError('');
    const ep = errorPago(pago, total); if (ep) { setError(ep); return; }
    if (conFiado && cliente.trim().length < 3) { setError('Para fiar, poné el nombre del cliente'); return; }
    setGuardando(true);
    try {
      const r = await g('gastroCobrar', { cuenta_id: cuenta.id, item_ids: ids, medio_pago: pago.modo === 'uno' ? pago.medio : 'mixto', pagos: pagosDe(pago, total),
        propina, propina_medio: propMedio, cliente_nombre: cliente.trim() });
      const textoPago = pago.modo === 'uno' ? nombreMedio(pago.medio) : pagosDe(pago, total).map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + ');
      const h = { ...r, pago: textoPago, facturaEstado: null };
      setHecho(h);
      onCobrado(r);
      if (arca?.activa && fact.pedir && r.venta_id) {
        setHecho((x) => ({ ...x, facturaEstado: 'pidiendo' }));
        base44.functions.invoke('arcaFacturar', { venta_id: r.venta_id, doc: fact.doc, cond: fact.cond, nombre: cliente.trim() })
          .then((f) => setHecho((x) => ({ ...x, facturaEstado: f.data.estado, factura: f.data.factura || null, facturaError: f.data.error || '' })))
          .catch((e) => setHecho((x) => ({ ...x, facturaEstado: 'pendiente', facturaError: e.message })));
      }
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  };
  const imprimir = async () => {
    const factura = hecho.factura ? htmlFactura(hecho.factura, await dibujarQR(hecho.factura.qr, 240)) : '';
    imprimirCobro({ comercio, mesa: hecho.mesa, mozo: hecho.mozo, items: hecho.items, bruto: hecho.bruto, promos: hecho.promos || [], total: hecho.total, pago: hecho.pago, propina: hecho.propina, factura });
  };

  if (hecho) return (
    <Dialog open onOpenChange={(o) => !o && onCerrar(hecho)}>
      <DialogContent>
        <div className="text-center space-y-3 py-2">
          <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
          <p className="text-2xl font-bold">{formatCurrency(hecho.total)}</p>
          <p className="text-sm text-muted-foreground">{hecho.pago}{hecho.propina > 0 ? ` · propina ${formatCurrency(hecho.propina)}` : ''}</p>
          {hecho.facturaEstado === 'pidiendo' && <p className="text-sm flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Pidiendo la factura a ARCA…</p>}
          {hecho.factura && <p className="text-sm text-emerald-400">Factura {hecho.factura.letra} {String(hecho.factura.pv).padStart(5, '0')}-{String(hecho.factura.numero).padStart(8, '0')} · CAE {hecho.factura.cae}</p>}
          {hecho.facturaEstado === 'rechazada' && <p className="text-sm text-rose-400">ARCA rechazó la factura: {hecho.facturaError}</p>}
          {hecho.facturaEstado === 'pendiente' && <p className="text-sm text-amber-400">ARCA no respondió: la factura queda pendiente y se hace sola.</p>}
          {hecho.cerrada ? <p className="text-sm text-emerald-400">Mesa cerrada y libre.</p> : <p className="text-sm text-amber-400">Queda {formatCurrency(hecho.queda)} por cobrar en la mesa.</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={imprimir}><Printer className="h-4 w-4" /> Ticket</Button>
            <Button className="flex-1" onClick={() => onCerrar(hecho)}>Listo</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar(null)}>
      <DialogContent className="max-h-[94vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Cobrar mesa {cuenta.mesa_nombre}</DialogTitle></DialogHeader>
        <div className="space-y-4 min-w-0">
          <div>
            <div className="flex justify-between items-center mb-1">
              <p className="text-sm font-medium">¿Qué se cobra?</p>
              <button className="text-xs text-primary" onClick={() => setSel(sel.size === pendientes.length ? new Set() : new Set(pendientes.map((i) => i.id)))}>{sel.size === pendientes.length ? 'Ninguno' : 'Todo'}</button>
            </div>
            <div className="rounded-xl border border-border divide-y divide-border max-h-52 overflow-y-auto">
              {pendientes.map((i) => (
                <label key={i.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input type="checkbox" checked={sel.has(i.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })} className="h-4 w-4" />
                  <span className="flex-1 min-w-0">{i.cantidad} {i.nombre}{i.variantes?.length ? <small className="block text-muted-foreground">{variantesTxt(i)}</small> : null}</span>
                  <span>{formatCurrency(i.precio * i.cantidad)}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Para dividir por consumo, tildá solo lo de una persona y cobrá; después el resto.</p>
          </div>

          {previa && (
            <div className="rounded-xl bg-muted/40 p-3 text-sm space-y-1">
              {previa.descuento > 0 && <><div className="flex justify-between"><span>Subtotal</span><span>{formatCurrency(previa.bruto)}</span></div>
                {previa.promos.map((x) => <div key={x.promo_id} className="flex justify-between text-emerald-400"><span>{x.nombre}</span><span>−{formatCurrency(x.monto)}</span></div>)}</>}
              <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{formatCurrency(total)}</span></div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Dividir en partes iguales</span>
            <div className="flex items-center gap-2">
              <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => setPartes((n) => Math.max(1, n - 1))}><Minus className="h-4 w-4" /></Button>
              <span className="w-6 text-center font-bold">{partes}</span>
              <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => setPartes((n) => Math.min(20, n + 1))}><Plus className="h-4 w-4" /></Button>
            </div>
          </div>
          {partes > 1 && <p className="text-xs text-muted-foreground -mt-2">Cada uno paga {formatCurrency(total / partes)}. Abajo elegí con qué paga cada uno.</p>}

          <MedioPago total={total} value={pago} onChange={setPago} />
          {conFiado && <Input value={cliente} onChange={(e) => setCliente(e.target.value)} placeholder="Nombre del cliente al que se le fía" />}

          <div>
            <p className="text-sm font-medium mb-1.5">Propina</p>
            <div className="flex flex-wrap gap-2">
              {(propinas || [0, 10]).map((p) => (
                <button key={p} type="button" onClick={() => { setPropPct(p); setPropManual(''); }}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${propManual === '' && propPct === p ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{p === 0 ? 'Sin propina' : `${p}%`}</button>
              ))}
              <Input value={propManual} onChange={(e) => setPropManual(e.target.value)} inputMode="decimal" placeholder="Otro $" className="w-24 h-9" />
            </div>
            {propina > 0 && (
              <div className="flex items-center gap-2 mt-2 text-sm">
                <span>{formatCurrency(propina)} pagada con</span>
                <select value={propMedio} onChange={(e) => setPropMedio(e.target.value)} className="rounded-md border border-border bg-background px-2 py-1">
                  {['efectivo', 'debito', 'credito', 'mercadopago', 'transferencia'].map((m) => <option key={m} value={m}>{nombreMedio(m)}</option>)}
                </select>
              </div>
            )}
          </div>

          {arca?.activa && (
            <div className="rounded-xl border border-border p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fact.pedir} onChange={(e) => setFact({ ...fact, pedir: e.target.checked })} className="h-4 w-4" /> Hacer factura electrónica (ARCA)</label>
              {fact.pedir && <Input value={fact.doc} onChange={(e) => setFact({ ...fact, doc: e.target.value.replace(/\D/g, '') })} inputMode="numeric" placeholder="CUIT o DNI (vacío = consumidor final)" />}
            </div>
          )}

          {error && <p className="text-sm text-rose-400">{error}</p>}
          <Button className="w-full h-12 text-base" disabled={guardando || !previa || !ids.length} onClick={cobrar}>
            {guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : `Cobrar ${formatCurrency(total + propina)}${propina > 0 ? ' (con propina)' : ''}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
