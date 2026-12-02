import { useEffect, useState, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useNegocio } from '@/lib/negocioContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Image as ImageComponent } from '@/components/ui/image';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { ReceiptText, Camera, Upload, ScanLine, Sparkles, Trash2, Plus, Car, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import MoneyInput from '@/components/MoneyInput';
import { moverAEliminados } from '@/lib/papelera';
import SearchSelect from '@/components/SearchSelect';
import SearchBar from '@/components/SearchBar';

const tipos = [
  { value: 'factura_a', label: 'Factura A' },
  { value: 'factura_b', label: 'Factura B' },
  { value: 'factura_c', label: 'Factura C' },
  { value: 'recibo', label: 'Recibo' },
  { value: 'boleta', label: 'Boleta' },
  { value: 'otro', label: 'Otro' },
];
const categorias = [
  { value: 'taller', label: 'Taller' },
  { value: 'nafta', label: 'Nafta' },
  { value: 'alquiler', label: 'Alquiler' },
  { value: 'impuestos', label: 'Impuestos' },
  { value: 'cobro_cuotas', label: 'Cuota cobrada' },
  { value: 'sueldos', label: 'Sueldos' },
  { value: 'otros', label: 'Otros' },
  { value: 'venta_auto', label: 'Venta de auto' },
  { value: 'aporte_capital', label: 'Aporte de capital' },
  { value: 'gestoria', label: 'Gestoría' },
  { value: 'gastos_generales', label: 'Gastos generales' },
  { value: 'compra_vehiculo', label: 'Compra de vehículo' },
  { value: 'compra_repuesto', label: 'Compra de repuestos' },
];

const empty = {
  tipo: 'otro', tipo_movimiento: '', proveedor: '', cuit: '', numero_factura: '',
  neto: '', iva_alicuota: 21, iva_debito: 0, iva_credito: 0, impuestos_internos: '',
  monto_total: '', fecha: todayISO(), categoria: '',
  vehiculo_id: '', imagen_url: '', descripcion: '', negocio: 'agencia', medio_pago: 'efectivo',
};

export default function Comprobantes() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [comprobantes, setComprobantes] = useState([]);
  const [vehiculos, setVehiculos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const fileRef = useRef(null);
  const { negocio } = useNegocio();
  const [detalle, setDetalle] = useState(null);
  const [step, setStep] = useState('tipo');
  const [search, setSearch] = useState('');

  const vinculoIngreso = ['cobro_cuotas', 'venta_auto', 'aporte_capital'];
  const vinculoEgreso = ['gastos_generales', 'taller', 'gestoria', 'compra_vehiculo', 'compra_repuesto'];
  const categoriasForm = categorias.filter((c) =>
    (form.tipo_movimiento === 'ingreso' ? vinculoIngreso : vinculoEgreso).includes(c.value)
  );

  const load = async () => {
    setLoading(true);
    try {
      const [comps, vehs] = await Promise.all([
        base44.entities.Comprobante.list('-created_date', 20000),
        base44.entities.Vehiculo.list('-created_date', 20000),
      ]);
      setComprobantes(comps.filter((c) => (c.negocio || 'agencia') === negocio && c.imagen_url));
      setVehiculos(vehs);
    }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [negocio]);

  const openNew = () => { setForm({ ...empty, negocio }); setStep('tipo'); setOpen(true); };

  const comprobantesFiltrados = comprobantes.filter((c) => {
    const q = search.toLowerCase();
    if (!q) return true;
    return `${c.proveedor || ''} ${c.descripcion || ''} ${c.numero_factura || ''} ${c.cuit || ''}`.toLowerCase().includes(q);
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('scan') === '1') {
      setForm({ ...empty, negocio });
      setStep('tipo');
      setOpen(true);
    }
  }, []);

  const handleFile = async (file) => {
    if (!file) return;
    setScanning(true);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      setForm((f) => ({ ...f, imagen_url: file_url }));

      // Llamar a la función de OCR
      const res = await base44.functions.invoke('escanearComprobante', { file_url });
      const data = res.data?.data || res.data;
      if (data) {
        setForm((f) => ({
          ...f,
          imagen_url: file_url,
          tipo: data.tipo && tipos.some((t) => t.value === data.tipo) ? data.tipo : f.tipo,
          proveedor: data.proveedor || f.proveedor,
          cuit: data.cuit || f.cuit,
          numero_factura: data.numero_factura || f.numero_factura,
          neto: data.neto || f.neto,
          iva_alicuota: [0, 10.5, 21].includes(data.iva_alicuota) ? data.iva_alicuota : f.iva_alicuota,
          iva_debito: data.iva_debito || 0,
          iva_credito: data.iva_credito || 0,
          impuestos_internos: data.impuestos_internos || f.impuestos_internos,
          monto_total: data.monto_total || f.monto_total,
          fecha: data.fecha || f.fecha,
          categoria: data.categoria && categorias.some((c) => c.value === data.categoria) ? data.categoria : f.categoria,
        }));
      }
    } catch (e) {
      alert('Error al escanear: ' + e.message);
    } finally { setScanning(false); }
  };

  const recalcular = () => {
    const neto = Number(form.neto) || 0;
    const alicuota = Number(form.iva_alicuota) || 0;
    const internos = Number(form.impuestos_internos) || 0;
    const iva = Math.round((neto * alicuota) * 100) / 100 / 100;
    const total = Math.round((neto + iva + internos) * 100) / 100;
    setForm((f) => ({
      ...f,
      iva_credito: f.tipo_movimiento === 'egreso' ? iva : 0,
      iva_debito: f.tipo_movimiento === 'ingreso' ? iva : 0,
      monto_total: total,
    }));
  };

  const save = async () => {
    if (!form.monto_total || !form.fecha) { alert('Completá monto y fecha'); return; }
    setSaving(true);
    try {
      const neto = Number(form.neto) || 0;
      const alicuota = Number(form.iva_alicuota) || 0;
      // Fallback: si es egreso y no se cargó iva_credito, calcularlo para que impacte en el Libro IVA
      let ivaCredito = Number(form.iva_credito) || 0;
      if (form.tipo_movimiento === 'egreso' && ivaCredito === 0 && neto > 0 && alicuota > 0) {
        ivaCredito = Math.round((neto * alicuota) * 100) / 100 / 100;
      }
      const payload = {
        ...form,
        neto,
        iva_alicuota: alicuota,
        impuestos_internos: Number(form.impuestos_internos) || 0,
        monto_total: Number(form.monto_total) || 0,
        medio_pago: form.medio_pago || 'efectivo',
        iva_debito: Number(form.iva_debito) || 0,
        iva_credito: ivaCredito,
        vehiculo_id: form.vehiculo_id || null,
      };
      const comp = await base44.entities.Comprobante.create(payload);

      // Movimiento de caja (con el medio con que se pagó). Si todavía no se pagó, queda solo en el libro.
      if ((form.medio_pago || 'efectivo') !== 'pendiente' && (Number(form.monto_total) || 0) > 0) {
        await base44.entities.Movimiento.create({
          tipo: form.tipo_movimiento,
          concepto: `${form.proveedor || tipos.find((t) => t.value === form.tipo)?.label || 'Comprobante'}${form.descripcion ? ' — ' + form.descripcion : ''}`,
          monto: Number(form.monto_total) || 0,
          fecha: form.fecha,
          categoria: form.categoria,
          medio_pago: form.medio_pago || 'efectivo',
          comprobante_id: comp.id,
          negocio: form.negocio,
        });
      }

      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const remove = async (c) => {
    if (!confirm('¿Eliminar este comprobante? Se moverá a la papelera, y su movimiento de caja también.')) return;
    try {
      // su movimiento de caja también sale (si no, la caja seguiría contando un comprobante borrado)
      let movs = [];
      try { movs = await base44.entities.Movimiento.filter({ comprobante_id: c.id }); } catch (e) {}
      for (const m of movs) { try { await moverAEliminados('movimiento', m, user); } catch (e) {} }
      await moverAEliminados('comprobante', c, user); await load();
    }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  return (
    <div>
      <PageHeader
        title="Comprobantes"
        subtitle="Escaneo con IA y libro de IVA"
        action={
          <Button onClick={openNew} className="gap-2">
            <Plus className="h-4 w-4" /> Cargar
          </Button>
        }
      />

      <div className="mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar por proveedor, descripción o N°..." />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : comprobantesFiltrados.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <ReceiptText className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay comprobantes cargados</p>
          <p className="text-xs mt-1">Cargá una boleta y la IA extrae los datos automáticamente</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {comprobantesFiltrados.map((c) => (
            <div key={c.id} onClick={() => setDetalle(c)} className="rounded-2xl border border-border bg-card p-4 flex gap-3 cursor-pointer hover:border-primary/40 transition-colors">
              {c.imagen_url && (
                <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-muted">
                  <ImageComponent src={c.imagen_url} className="w-full h-full" fittingType="fill" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">{c.proveedor || tipos.find((t) => t.value === c.tipo)?.label}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(c.fecha)} · {categorias.find((cat) => cat.value === c.categoria)?.label}</p>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 border ${c.tipo_movimiento === 'ingreso' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                    {c.tipo_movimiento === 'ingreso' ? <ArrowDownLeft className="h-3 w-3" /> : <ArrowUpRight className="h-3 w-3" />}
                    {c.tipo_movimiento === 'ingreso' ? 'Ingreso' : 'Egreso'}
                  </span>
                </div>
                <div className="mt-2 flex items-end justify-between">
                  <div>
                    <p className="text-sm font-bold text-foreground">{formatCurrency(c.monto_total)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {Number(c.neto) > 0 && `Neto: ${formatCurrency(c.neto)}`}
                      {Number(c.neto) > 0 && (Number(c.iva_credito) > 0 || Number(c.iva_debito) > 0) && ' · '}
                      {Number(c.iva_credito) > 0 && `IVA crédito: ${formatCurrency(c.iva_credito)}`}
                      {Number(c.iva_debito) > 0 && `IVA débito: ${formatCurrency(c.iva_debito)}`}
                    </p>
                  </div>
                  {isAdmin && (
                    <button onClick={(e) => { e.stopPropagation(); remove(c); }} className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Cargar comprobante</DialogTitle>
          </DialogHeader>
          {step === 'tipo' ? (
            <div className="space-y-4 py-3">
              <p className="text-sm text-muted-foreground text-center">¿Qué tipo de comprobante vas a cargar?</p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => { setForm({ ...form, tipo_movimiento: 'ingreso', categoria: 'cobro_cuotas' }); setStep('form'); }}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/10 p-6 hover:bg-emerald-500/20 transition-colors"
                >
                  <ArrowDownLeft className="h-8 w-8 text-emerald-400" />
                  <span className="text-sm font-semibold text-emerald-400">Ingreso (Entrante)</span>
                </button>
                <button
                  onClick={() => { setForm({ ...form, tipo_movimiento: 'egreso', categoria: 'gastos_generales' }); setStep('form'); }}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-rose-500/30 bg-rose-500/10 p-6 hover:bg-rose-500/20 transition-colors"
                >
                  <ArrowUpRight className="h-8 w-8 text-rose-400" />
                  <span className="text-sm font-semibold text-rose-400">Egreso (Salida)</span>
                </button>
              </div>
            </div>
          ) : (
          <div className="space-y-3 py-1 max-h-[70vh] overflow-y-auto">
            {/* Escaneo */}
            {!form.imagen_url ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 hover:border-border hover:bg-muted/40 transition-colors"
                >
                  <Camera className="h-6 w-6 text-muted-foreground/70" />
                  <span className="text-xs font-medium text-muted-foreground">Tomar foto</span>
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 hover:border-border hover:bg-muted/40 transition-colors"
                >
                  <Upload className="h-6 w-6 text-muted-foreground/70" />
                  <span className="text-xs font-medium text-muted-foreground">Subir imagen</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => handleFile(e.target.files?.[0])}
                />
              </div>
            ) : (
              <div className="relative rounded-xl overflow-hidden border border-border">
                <ImageComponent src={form.imagen_url} className="w-full max-h-48" fittingType="fit" />
                <button
                  onClick={() => setForm({ ...form, imagen_url: '' })}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/50 text-white hover:bg-black/70"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                {scanning && (
                  <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-2 text-white">
                    <ScanLine className="h-6 w-6 animate-pulse" />
                    <span className="text-xs">Analizando con IA...</span>
                  </div>
                )}
                {!scanning && (
                  <div className="absolute bottom-2 left-2 flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500 text-white text-[11px] font-medium">
                    <Sparkles className="h-3 w-3" /> Datos extraídos
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Tipo</Label>
                <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {tipos.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Movimiento</Label>
                <Select value={form.tipo_movimiento || 'egreso'} onValueChange={(v) => setForm({ ...form, tipo_movimiento: v, categoria: v === 'ingreso' ? 'cobro_cuotas' : 'gastos_generales' })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="egreso">Egreso (Salida)</SelectItem>
                    <SelectItem value="ingreso">Ingreso (Entrante)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <Label>Proveedor / Emisor</Label>
                <Input value={form.proveedor} onChange={(e) => setForm({ ...form, proveedor: e.target.value })} />
              </div>
              <div>
                <Label>CUIT</Label>
                <Input value={form.cuit} onChange={(e) => setForm({ ...form, cuit: e.target.value })} placeholder="30712345678" />
              </div>
              <div>
                <Label>N° de factura</Label>
                <Input value={form.numero_factura} onChange={(e) => setForm({ ...form, numero_factura: e.target.value })} placeholder="0001-00012345" />
              </div>
              <div className="col-span-2">
                <Label>Negocio</Label>
                <Select value={form.negocio} onValueChange={(v) => setForm({ ...form, negocio: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="repuestos">Casa de repuestos</SelectItem>
                    <SelectItem value="agencia">Agencia</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <Label>{form.tipo_movimiento === 'ingreso' ? '¿Cómo lo cobraste?' : '¿Cómo lo pagaste?'}</Label>
                <Select value={form.medio_pago || 'efectivo'} onValueChange={(v) => setForm({ ...form, medio_pago: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="efectivo">Efectivo (de la caja)</SelectItem>
                    <SelectItem value="transferencia">Transferencia</SelectItem>
                    <SelectItem value="tarjeta">Tarjeta</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                    <SelectItem value="pendiente">{form.tipo_movimiento === 'ingreso' ? 'Todavía no lo cobré' : 'Todavía no lo pagué (queda solo en el libro)'}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-muted-foreground mt-1">Así la caja y el cierre del día cuadran con lo que realmente salió o entró.</p>
              </div>
              <div>
                <Label>Neto gravado</Label>
                <MoneyInput value={form.neto} onChange={(val) => setForm({ ...form, neto: val })} />
              </div>
              <div>
                <Label>Alícuota IVA</Label>
                <Select value={String(form.iva_alicuota)} onValueChange={(v) => setForm({ ...form, iva_alicuota: Number(v) })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="21">21%</SelectItem>
                    <SelectItem value="10.5">10.5%</SelectItem>
                    <SelectItem value="0">0% (exento / no gravado)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Imp. internos / Percepciones</Label>
                <MoneyInput value={form.impuestos_internos} onChange={(val) => setForm({ ...form, impuestos_internos: val })} />
              </div>
              <div className="flex items-end">
                <Button type="button" variant="secondary" size="sm" onClick={recalcular} className="w-full">Calcular IVA y total</Button>
              </div>
              <div>
                <Label>IVA crédito fiscal</Label>
                <MoneyInput value={form.iva_credito} onChange={(val) => setForm({ ...form, iva_credito: val })} />
              </div>
              <div>
                <Label>IVA débito fiscal</Label>
                <MoneyInput value={form.iva_debito} onChange={(val) => setForm({ ...form, iva_debito: val })} />
              </div>
              <div>
                <Label>Total final</Label>
                <MoneyInput value={form.monto_total} onChange={(val) => setForm({ ...form, monto_total: val })} />
              </div>
              <div>
                <Label>Fecha</Label>
                <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
              </div>
              <div className="col-span-2">
                <Label>Vinculación</Label>
                <Select value={form.categoria} onValueChange={(v) => setForm({ ...form, categoria: v })}>
                  <SelectTrigger><SelectValue placeholder="Elegir vinculación" /></SelectTrigger>
                  <SelectContent>
                    {categoriasForm.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.tipo_movimiento === 'egreso' && (
                <div className="col-span-2">
                  <Label className="flex items-center gap-1.5"><Car className="h-3.5 w-3.5" /> Vincular a vehículo (reacondicionamiento)</Label>
                  <SearchSelect
                    value={form.vehiculo_id || ''}
                    onValueChange={(v) => setForm({ ...form, vehiculo_id: v })}
                    placeholder="Sin vincular"
                    options={[{ value: '', label: 'Sin vincular' }, ...vehiculos.map((v) => ({ value: v.id, label: `${v.marca} ${v.modelo} · ${v.patente}`, keywords: v.patente }))]}
                  />
                </div>
              )}
              <div className="col-span-2">
                <Label>Descripción (opcional)</Label>
                <Textarea rows={2} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} />
              </div>
            </div>
          </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving || scanning}>
              {saving ? 'Guardando...' : scanning ? 'Analizando...' : 'Guardar comprobante'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detalle} onOpenChange={(o) => !o && setDetalle(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Detalle del comprobante</DialogTitle>
          </DialogHeader>
          {detalle && (
            <div className="space-y-3 py-1 max-h-[70vh] overflow-y-auto">
              {detalle.imagen_url && (
                <div className="rounded-xl overflow-hidden border border-border">
                  <ImageComponent src={detalle.imagen_url} className="w-full max-h-52" fittingType="fit" />
                </div>
              )}
              <div>
                <p className="font-semibold text-foreground">{detalle.proveedor || 'Sin proveedor'}</p>
                <p className="text-xs text-muted-foreground">
                  {tipos.find((t) => t.value === detalle.tipo)?.label} · {formatDate(detalle.fecha)}
                </p>
                {detalle.cuit && <p className="text-xs text-muted-foreground">CUIT: {detalle.cuit}</p>}
                {detalle.numero_factura && <p className="text-xs text-muted-foreground">N°: {detalle.numero_factura}</p>}
              </div>
              <div className="rounded-xl border border-border divide-y divide-border">
                <Fila label="Neto gravado (Subtotal)" value={formatCurrency(detalle.neto)} />
                <Fila label={`IVA Crédito/Débito (${detalle.iva_alicuota || 0}%)`} value={formatCurrency(Number(detalle.iva_credito) || Number(detalle.iva_debito) || 0)} />
                <Fila label="Imp. internos / Percepciones" value={formatCurrency(detalle.impuestos_internos)} />
                <Fila label="Total final" value={formatCurrency(detalle.monto_total)} bold />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className={`px-2 py-0.5 rounded-full ${detalle.tipo_movimiento === 'ingreso' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                  {detalle.tipo_movimiento === 'ingreso' ? 'Ingreso (Venta)' : 'Egreso (Compra)'}
                </span>
                <span className="text-muted-foreground">{categorias.find((cat) => cat.value === detalle.categoria)?.label}</span>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetalle(null)} className="w-full">Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Fila({ label, value, bold }) {
  return (
    <div className="flex items-center justify-between px-3 py-2.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`text-sm ${bold ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>{value}</span>
    </div>
  );
}