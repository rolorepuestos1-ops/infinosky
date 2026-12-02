import { useState } from 'react';
import MedioPago, { pagoInicial, pagosDe, errorPago, nombreMedio } from '@/components/MedioPago';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Zap, Loader2 } from 'lucide-react';
import MoneyInput from '@/components/MoneyInput';
import SearchSelect from '@/components/SearchSelect';
import ReciboDialog from '@/components/ReciboDialog';
import { formatCurrency, todayISO } from '@/lib/format';

const empty = {
  repuesto_id: '', cantidad: '1', precio_unitario: '',
  cliente_nombre: '', cliente_dni: '', medio_pago: 'efectivo', fecha: todayISO(),
};

// Venta rápida de mostrador para Casa de Repuestos:
// repuesto + cantidad + cliente/DNI + forma de pago, descuenta stock al instante.
export default function VentaMostradorDialog({ open, onOpenChange, repuestos, onSaved }) {
  const [form, setForm] = useState(empty);
  const [pago, setPago] = useState(pagoInicial());
  const [saving, setSaving] = useState(false);
  const [recibo, setRecibo] = useState(null);
  const [reciboOpen, setReciboOpen] = useState(false);

  const onRepuesto = (id) => {
    const r = repuestos.find((x) => x.id === id);
    setForm((f) => ({ ...f, repuesto_id: id, precio_unitario: r ? String(r.precio_venta || '') : '' }));
  };

  const total = (Number(form.precio_unitario) || 0) * (Number(form.cantidad) || 0);

  const save = async () => {
    const rep = repuestos.find((r) => r.id === form.repuesto_id);
    if (!rep) { alert('Seleccioná un repuesto'); return; }
    const cant = Number(form.cantidad) || 0;
    if (cant <= 0) { alert('La cantidad debe ser mayor a 0'); return; }
    if (cant > Number(rep.cantidad || 0)) { alert(`Stock insuficiente. Disponible: ${rep.cantidad}`); return; }
    if (!form.cliente_nombre) { alert('El nombre del cliente es obligatorio'); return; }
    if (!form.cliente_dni) { alert('El DNI/CUIT del cliente es obligatorio'); return; }
    const ep = errorPago(pago, total); if (ep) { alert('Forma de pago: ' + ep); return; }
    setSaving(true);
    const pu = Number(form.precio_unitario) || 0;
    const montoTotal = pu * cant;
    try {
      // El servidor descuenta el stock, registra la venta y la caja en un solo paso
      const r = await base44.functions.invoke('stockSalida', {
        items: [{ repuesto_id: rep.id, cantidad: cant, precio_unitario: pu }],
        tipo: 'venta_mostrador',
        fecha: form.fecha,
        cliente_nombre: form.cliente_nombre,
        cliente_dni: form.cliente_dni,
        medio_pago: pago.modo === 'uno' ? pago.medio : 'mixto',
        pagos: pagosDe(pago, total),
      });
      const salida = r.data.salidas[0];
      setRecibo({
        tipo: 'Comprobante de venta',
        numero: `REP-${String(salida.id || '').slice(-6).toUpperCase()}`,
        fecha: salida.fecha,
        cliente: form.cliente_nombre,
        cliente_telefono: '',
        negocio: 'repuestos',
        detalle: [
          { label: 'Repuesto', value: salida.repuesto_nombre || '—' },
          { label: 'Cantidad', value: `${cant} u.` },
          { label: 'Precio unitario', value: formatCurrency(pu) },
          { label: 'DNI/CUIT', value: form.cliente_dni },
          { label: 'Forma de pago', value: pago.modo === 'uno' ? nombreMedio(pago.medio) : pagosDe(pago, total).map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + ') },
        ],
        monto: montoTotal,
        saldoRestante: null,
      });
      setForm(empty); setPago(pagoInicial());
      onOpenChange(false);
      setReciboOpen(true);
      onSaved?.();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400" /> Venta rápida de mostrador
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Label>Repuesto *</Label>
              <SearchSelect
                value={form.repuesto_id}
                onValueChange={onRepuesto}
                placeholder="Seleccionar repuesto..."
                options={repuestos.map((r) => ({ value: r.id, label: `${r.codigo ? r.codigo + ' - ' : ''}${r.nombre} (${r.cantidad} u.)`, keywords: r.codigo }))}
              />
            </div>
            <div>
              <Label>Cantidad *</Label>
              <Input type="number" inputMode="numeric" value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} />
            </div>
            <div>
              <Label>Precio unitario</Label>
              <MoneyInput value={form.precio_unitario} onChange={(val) => setForm({ ...form, precio_unitario: val })} />
            </div>
            <div>
              <Label>Cliente *</Label>
              <Input value={form.cliente_nombre} onChange={(e) => setForm({ ...form, cliente_nombre: e.target.value })} placeholder="Nombre y apellido" />
            </div>
            <div>
              <Label>DNI / CUIT *</Label>
              <Input value={form.cliente_dni} onChange={(e) => setForm({ ...form, cliente_dni: e.target.value })} placeholder="Obligatorio" inputMode="numeric" />
            </div>
            <div className="col-span-2">
              <Label>Forma de pago</Label>
              <MedioPago total={total} value={pago} onChange={setPago} />
            </div>
            <div>
              <Label>Fecha</Label>
              <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div className="col-span-2 p-3 rounded-xl bg-primary/5 border border-primary/20 flex justify-between text-sm">
              <span className="text-muted-foreground">Total de la venta</span>
              <span className="font-bold text-foreground">{formatCurrency(total)}</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving} className="gap-2 bg-amber-500 hover:bg-amber-600 text-white">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {saving ? 'Procesando...' : 'Vender y descontar stock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReciboDialog open={reciboOpen} onOpenChange={setReciboOpen} recibo={recibo} />
    </>
  );
}