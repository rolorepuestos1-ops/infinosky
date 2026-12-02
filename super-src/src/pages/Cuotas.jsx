import { useAuth } from '@/lib/AuthContext';
import { useEffect, useState } from 'react';
import MedioPago, { pagoInicial, pagosDe, errorPago, nombreMedio } from '@/components/MedioPago';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate, todayISO, monthLabel, vencimientoCuota, formatVencimiento } from '@/lib/format';
import { waLink, buildRecordatorioCuotaVenceHoy } from '@/lib/whatsapp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Wallet, Search, CheckCircle2, Clock, Pencil, Trash2 } from 'lucide-react';
import VoiceAssistant from '@/components/VoiceAssistant';
import WhatsAppConfirm from '@/components/WhatsAppConfirm';
import ReciboDialog from '@/components/ReciboDialog';
import ExportButton from '@/components/ExportButton';
import { FileText, MessageCircle, Plus } from 'lucide-react';
import CuotaVoiceButton from '@/components/CuotaVoiceButton';
import SearchSelect from '@/components/SearchSelect';
import CuotaClienteCard from '@/components/cuotas/CuotaClienteCard';
import { getEliminadosIds } from '@/lib/eliminados';

export default function Cuotas() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [cuotas, setCuotas] = useState([]);
  const [ventas, setVentas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filtro, setFiltro] = useState('pendiente');
  const [pagar, setPagar] = useState(null);
  const [pagoForm, setPagoForm] = useState({ fecha_pago: todayISO(), medio_pago: 'efectivo' });
  const [saving, setSaving] = useState(false);
  const [pagoHecho, setPagoHecho] = useState(null);
  const [recibo, setRecibo] = useState(null);
  const [reciboOpen, setReciboOpen] = useState(false);
  const [editando, setEditando] = useState(null);
  const [editForm, setEditForm] = useState({ monto: '', periodo: '' });
  const [nuevaOpen, setNuevaOpen] = useState(false);
  const [nuevaForm, setNuevaForm] = useState({ venta_id: '', monto: '', periodo: '', estado: 'pendiente', fecha_pago: todayISO(), medio_pago: 'efectivo' });

  const load = async () => {
    setLoading(true);
    try {
      const [c, v, elimVentas] = await Promise.all([
        base44.entities.Cuota.list('-created_date', 20000),
        base44.entities.Venta.list('-created_date', 20000),
        getEliminadosIds('venta'),
      ]);
      const cuotasActivas = c.filter((cu) => !elimVentas.has(cu.venta_id));
      setCuotas(cuotasActivas); setVentas(v);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const ventaMap = Object.fromEntries(ventas.map((v) => [v.id, v]));
  const nowYM = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
  const todayDay = new Date().getDate();

  const enriched = cuotas.map((c) => {
    const v = ventaMap[c.venta_id];
    const vencida = c.estado === 'pendiente' && c.periodo && c.periodo < nowYM;
    const venceHoy = c.estado === 'pendiente' && c.periodo === nowYM && vencimientoCuota(c.periodo, v?.vencimiento_dia)?.getDate() === todayDay;
    let diasVenc = null;
    if (c.periodo) {
      const vencDate = vencimientoCuota(c.periodo, v?.vencimiento_dia);
      if (vencDate) diasVenc = Math.ceil((vencDate.getTime() - Date.now()) / 86400000);
    }
    const waHabilitado = c.estado === 'pendiente' && (vencida || (diasVenc !== null && diasVenc <= 5));
    return { ...c, venta: v, vencida, venceHoy, diasVenc, waHabilitado };
  });

  const filtered = enriched.filter((c) => {
    const q = search.toLowerCase();
    const matchQ = !q || `${c.venta?.cliente_nombre || ''} ${c.venta?.vehiculo_descripcion || ''} cuota ${c.numero}`.toLowerCase().includes(q);
    const matchF = filtro === 'todos' || (filtro === 'pendiente' && c.estado === 'pendiente') || (filtro === 'pagada' && c.estado === 'pagada') || (filtro === 'vencida' && c.vencida) || (filtro === 'vence_hoy' && c.venceHoy);
    return matchQ && matchF;
  }).sort((a, b) => (a.estado === 'pendiente' ? -1 : 1) - (b.estado === 'pendiente' ? -1 : 1) || (a.periodo || '').localeCompare(b.periodo || ''));

  const totalPendiente = filtered.filter((c) => c.estado === 'pendiente').reduce((s, c) => s + Number(c.monto || 0), 0);
  const totalFinanciado = enriched.reduce((s, c) => s + Number(c.monto || 0), 0);

  const todasPorVenta = {};
  enriched.forEach((c) => {
    const key = c.venta_id || 'sin-venta';
    (todasPorVenta[key] ||= { venta: c.venta, cuotas: [] }).cuotas.push(c);
  });
  const grupos = Object.values(todasPorVenta).map((g) => {
    const pendientes = g.cuotas.filter((c) => c.estado === 'pendiente');
    const cuotasVisibles = g.cuotas.filter((c) => {
      if (filtro === 'todos') return true;
      if (filtro === 'pendiente') return c.estado === 'pendiente';
      if (filtro === 'pagada') return c.estado === 'pagada';
      if (filtro === 'vencida') return c.vencida;
      if (filtro === 'vence_hoy') return c.venceHoy;
      return true;
    }).sort((a, b) => (a.estado === 'pendiente' ? -1 : 1) - (b.estado === 'pendiente' ? -1 : 1) || (a.periodo || '').localeCompare(b.periodo || ''));
    return {
      venta: g.venta,
      saldoPendiente: pendientes.reduce((s, c) => s + Number(c.monto || 0), 0),
      cantidadPendiente: pendientes.length,
      totalCuotas: g.cuotas.length,
      cuotasVisibles,
    };
  }).filter((g) => {
    const q = search.toLowerCase();
    const matchQ = !q || `${g.venta?.cliente_nombre || ''} ${g.venta?.vehiculo_descripcion || ''}`.toLowerCase().includes(q);
    const matchF = filtro === 'todos' || g.cuotasVisibles.length > 0;
    return matchQ && matchF;
  }).sort((a, b) => b.saldoPendiente - a.saldoPendiente);

  const [pagoCuota, setPagoCuota] = useState(pagoInicial());
  const openPagar = (c) => { setPagar(c); setPagoForm({ fecha_pago: todayISO(), medio_pago: 'efectivo' }); setPagoCuota(pagoInicial()); };

  const confirmPagar = async () => {
    if (!pagar) return;
    const montoCuota = Number(pagar.monto || 0);
    const ep = errorPago(pagoCuota, montoCuota); if (ep) { alert('Medio de pago: ' + ep); return; }
    const partes = pagosDe(pagoCuota, montoCuota);
    const medioTxt = partes.length > 1 ? 'mixto' : (partes[0]?.medio || 'efectivo');
    const detalleTxt = partes.length > 1 ? partes.map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + ') : nombreMedio(medioTxt);
    setSaving(true);
    try {
      // Todo junto en el servidor: la cuota queda pagada, se suma a lo pagado de la venta y entra a la caja
      // (si dos personas la cobran a la vez, la segunda recibe un aviso y no se cobra dos veces)
      const venta = pagar.venta;
      await base44.functions.invoke('cuotaCobrar', { id: pagar.id, fecha_pago: pagoForm.fecha_pago, pagos: partes });

      // Buscar teléfono del cliente para WhatsApp
      let cliente_telefono = '';
      try {
        if (venta?.cliente_id) {
          const cliente = await base44.entities.Cliente.get(venta.cliente_id);
          cliente_telefono = cliente?.telefono || '';
        }
      } catch (e) {}

      const cuotasPendientesCount = cuotas.filter(
        (cu) => cu.venta_id === venta?.id && cu.estado === 'pendiente' && cu.id !== pagar.id
      ).length;
      const saldoRestante = venta ? cuotasPendientesCount * Number(pagar.monto || 0) : 0;
      setPagoHecho({
        cuota_id: pagar.id,
        cliente_nombre: venta?.cliente_nombre || '',
        cliente_telefono,
        cuota_numero: pagar.numero,
        cantidad_cuotas: venta?.cantidad_cuotas || 0,
        cuotas_pendientes: cuotasPendientesCount,
        periodo: pagar.periodo,
        vehiculo_descripcion: venta?.vehiculo_descripcion || '',
        monto: Number(pagar.monto || 0),
        medio_pago: detalleTxt,
        fecha_pago: pagoForm.fecha_pago,
        saldo_restante: saldoRestante,
      });
      setPagar(null);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const buildReciboCuota = (c, telefono) => ({
    tipo: 'Recibo de cobro de cuota',
    numero: `COB-${String(c.id || '').slice(-6).toUpperCase()}`,
    fecha: c.fecha_pago,
    cliente: c.venta?.cliente_nombre || '',
    cliente_telefono: telefono || '',
    negocio: 'agencia',
    detalle: [
      { label: 'Cuota', value: `Cuota ${c.numero} de ${c.venta?.cantidad_cuotas || '—'}` },
      { label: 'Mes / Vencimiento', value: monthLabel(c.periodo) },
      { label: 'Vehículo', value: c.venta?.vehiculo_descripcion || '—' },
      { label: 'Medio de pago', value: c.medio_pago || '—' },
      { label: 'Cuotas pendientes', value: String(cuotas.filter((cu) => cu.venta_id === c.venta_id && cu.estado === 'pendiente').length) },
    ],
    monto: Number(c.monto || 0),
    saldoRestante: c.venta
      ? cuotas.filter((cu) => cu.venta_id === c.venta_id && cu.estado === 'pendiente').length *
        Number(c.monto || 0)
      : null,
  });

  const generarReciboCuota = async (c) => {
    let telefono = '';
    try {
      if (c.venta?.cliente_id) {
        const cli = await base44.entities.Cliente.get(c.venta.cliente_id);
        telefono = cli?.telefono || '';
      }
    } catch (e) {}
    setRecibo(buildReciboCuota(c, telefono));
    setReciboOpen(true);
  };

  const abrirReciboPago = () => {
    if (!pagoHecho) return;
    setRecibo({
      tipo: 'Recibo de cobro de cuota',
      numero: `COB-${String(pagoHecho.cuota_id || '').slice(-6).toUpperCase()}`,
      fecha: pagoHecho.fecha_pago,
      cliente: pagoHecho.cliente_nombre,
      cliente_telefono: pagoHecho.cliente_telefono || '',
      negocio: 'agencia',
      detalle: [
        { label: 'Cuota', value: `Cuota ${pagoHecho.cuota_numero} de ${pagoHecho.cantidad_cuotas || '—'}` },
        { label: 'Mes / Vencimiento', value: monthLabel(pagoHecho.periodo) },
        { label: 'Vehículo', value: pagoHecho.vehiculo_descripcion || '—' },
        { label: 'Medio de pago', value: pagoHecho.medio_pago || '—' },
        { label: 'Cuotas pendientes', value: String(pagoHecho.cuotas_pendientes || 0) },
      ],
      monto: pagoHecho.monto,
      saldoRestante: pagoHecho.saldo_restante,
    });
    setReciboOpen(true);
  };

  const recordarCobroCuota = async (c) => {
    let telefono = '';
    try {
      if (c.venta?.cliente_id) {
        const cli = await base44.entities.Cliente.get(c.venta.cliente_id);
        telefono = cli?.telefono || '';
      }
    } catch (e) {}
    if (!telefono) { alert('El cliente no tiene teléfono de WhatsApp cargado'); return; }
    const fechaVenc = formatVencimiento(c.periodo, c.venta?.vencimiento_dia);
    const msg = buildRecordatorioCuotaVenceHoy({
      cliente_nombre: c.venta?.cliente_nombre || '',
      cuota_numero: c.numero,
      monto: c.monto,
      fecha_vencimiento: fechaVenc,
      vehiculo: c.venta?.vehiculo_descripcion || '',
    });
    window.open(waLink(telefono, msg), '_blank');
  };

  const openEditar = (c) => {
    setEditando(c);
    setEditForm({ monto: c.monto || '', periodo: c.periodo || '' });
  };

  const guardarEdicion = async () => {
    if (!editando) return;
    setSaving(true);
    try {
      await base44.entities.Cuota.update(editando.id, {
        monto: Number(editForm.monto) || 0,
        periodo: editForm.periodo || null,
      });
      setEditando(null);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  // Anular un cobro cargado por error: la cuota vuelve a pendiente y el ingreso sale de la caja (queda en la papelera)
  const anularCobro = async (c) => {
    if (!confirm(`¿Anular el cobro de la cuota #${c.numero} de ${c.venta?.cliente_nombre || ''} (${formatCurrency(c.monto)})?\n\nLa cuota vuelve a pendiente y ese ingreso sale de la caja del ${formatDate(c.fecha_pago)}.`)) return;
    try { await base44.functions.invoke('cuotaAnularCobro', { id: c.id }); await load(); }
    catch (e) { alert('No se pudo anular: ' + e.message); }
  };

  const eliminarCuota = async (c) => {
    if (!confirm(`¿Eliminar la cuota #${c.numero} de ${c.venta?.cliente_nombre || ''}?${c.estado === 'pagada' ? '\n\nEstá pagada: primero se anula el cobro (sale de la caja) y después se borra.' : ''}`)) return;
    try {
      if (c.estado === 'pagada') await base44.functions.invoke('cuotaAnularCobro', { id: c.id });
      await base44.entities.Cuota.delete(c.id);
      await load();
    } catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const openNueva = () => {
    setNuevaForm({ venta_id: '', monto: '', periodo: '', estado: 'pendiente', fecha_pago: todayISO(), medio_pago: 'efectivo' });
    setNuevaOpen(true);
  };

  const guardarNueva = async () => {
    if (!nuevaForm.venta_id) { alert('Seleccioná una venta'); return; }
    if (!nuevaForm.monto) { alert('Ingresá el monto de la cuota'); return; }
    setSaving(true);
    try {
      const cuotasVenta = cuotas.filter((c) => c.venta_id === nuevaForm.venta_id);
      const numero = cuotasVenta.length > 0 ? Math.max(...cuotasVenta.map((c) => c.numero)) + 1 : 1;
      const payload = {
        venta_id: nuevaForm.venta_id,
        numero,
        periodo: nuevaForm.periodo || null,
        monto: Number(nuevaForm.monto) || 0,
        estado: 'pendiente',
      };
      const nueva = await base44.entities.Cuota.create(payload);
      // si ya está pagada, se cobra igual que las demás: suma a lo pagado de la venta y entra a la caja de esa fecha
      if (nuevaForm.estado === 'pagada') {
        await base44.functions.invoke('cuotaCobrar', { id: nueva.id, fecha_pago: nuevaForm.fecha_pago, medio_pago: nuevaForm.medio_pago });
      }
      setNuevaOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const aplicarVozCuota = (data) => {
    const hint = (data.cliente_hint || '').toLowerCase().trim();
    let ventaId = '';
    if (hint) {
      const match = ventas.find((v) => {
        const nombre = (v.cliente_nombre || '').toLowerCase();
        return nombre && (nombre.includes(hint) || hint.includes(nombre));
      });
      if (match) ventaId = match.id;
    }
    setNuevaForm((f) => ({
      ...f,
      venta_id: ventaId || f.venta_id,
      monto: data.monto != null ? String(data.monto) : f.monto,
      periodo: data.periodo || f.periodo,
    }));
  };

  const cuotasColumns = [
    { label: 'N° cuota', key: 'numero' },
    { label: 'Cliente', value: (c) => c.venta?.cliente_nombre || '' },
    { label: 'Vehículo', value: (c) => c.venta?.vehiculo_descripcion || '' },
    { label: 'Período', key: 'periodo' },
    { label: 'Monto', key: 'monto' },
    { label: 'Estado', key: 'estado' },
    { label: 'Vencida', value: (c) => (c.vencida ? 'Sí' : 'No') },
    { label: 'Fecha de pago', key: 'fecha_pago' },
    { label: 'Medio de pago', key: 'medio_pago' },
  ];

  return (
    <div>
      <PageHeader title="Cuotas" subtitle="Cobranza y seguimiento de planes" action={
        <Button onClick={openNueva} className="gap-2">
          <Plus className="h-4 w-4" /> Nueva cuota
        </Button>
      } />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
          <p className="text-[11px] font-medium text-sky-400 uppercase">Monto financiado</p>
          <p className="text-sm font-bold text-sky-300 mt-0.5 break-words leading-tight tabular-nums">{formatCurrency(totalFinanciado)}</p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
          <p className="text-[11px] font-medium text-amber-400 uppercase">Pendiente filtrado</p>
          <p className="text-sm font-bold text-amber-300 mt-0.5 break-words leading-tight tabular-nums">{formatCurrency(totalPendiente)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-medium text-muted-foreground uppercase">Total cuotas</p>
          <p className="text-lg font-bold text-foreground mt-0.5">{cuotas.length}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
          <p className="text-[11px] font-medium text-emerald-400 uppercase">Pagadas</p>
          <p className="text-lg font-bold text-emerald-300 mt-0.5">{cuotas.filter((c) => c.estado === 'pagada').length}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
          <Input placeholder="Buscar por cliente o vehículo..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="sm:w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="vence_hoy">Vencen hoy</SelectItem>
            <SelectItem value="pendiente">Pendientes</SelectItem>
            <SelectItem value="vencida">Vencidas</SelectItem>
            <SelectItem value="pagada">Pagadas</SelectItem>
            <SelectItem value="todos">Todas</SelectItem>
          </SelectContent>
        </Select>
        <ExportButton filename="cobros-cuotas" columns={cuotasColumns} rows={filtered} />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : grupos.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Wallet className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay planes para mostrar</p>
        </div>
      ) : (
        <div className="space-y-2">
          {grupos.map((g, i) => (
            <CuotaClienteCard
              key={g.venta?.id || i}
              grupo={g}
              onCobrar={openPagar}
              onWhatsApp={recordarCobroCuota}
              onRecibo={generarReciboCuota}
              onCorregir={openEditar}
              onEliminar={eliminarCuota}
              onAnular={isAdmin ? anularCobro : null}
            />
          ))}
        </div>
      )}

      <Dialog open={!!pagar} onOpenChange={(o) => !o && setPagar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar cobro</DialogTitle>
          </DialogHeader>
          {pagar && (
            <div className="py-2 space-y-3">
              <div className="rounded-xl bg-muted/40 border border-border p-3">
                <p className="text-sm font-semibold text-foreground">Cuota #{pagar.numero} — {formatCurrency(pagar.monto)}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{pagar.venta?.cliente_nombre} · {monthLabel(pagar.periodo)}</p>
              </div>
              <div>
                <Label>Fecha de pago</Label>
                <Input type="date" value={pagoForm.fecha_pago} onChange={(e) => setPagoForm({ ...pagoForm, fecha_pago: e.target.value })} />
              </div>
              <div>
                <Label>Medio de pago</Label>
                <MedioPago total={Number(pagar.monto || 0)} value={pagoCuota} onChange={setPagoCuota} sinCuentaCorriente />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPagar(null)}>Cancelar</Button>
            <Button onClick={confirmPagar} disabled={saving} className="gap-2">
              <Clock className="h-4 w-4" /> {saving ? 'Registrando...' : 'Confirmar cobro'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pagoHecho} onOpenChange={(o) => !o && setPagoHecho(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pago registrado</DialogTitle>
          </DialogHeader>
          {pagoHecho && (
            <div className="py-2">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-4 mb-4 space-y-1.5">
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Cliente</span><span className="font-medium text-foreground">{pagoHecho.cliente_nombre}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Cuota</span><span className="font-medium text-foreground">#{pagoHecho.cuota_numero} — {monthLabel(pagoHecho.periodo)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Monto</span><span className="font-bold text-foreground">{formatCurrency(pagoHecho.monto)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Medio</span><span className="font-medium text-foreground capitalize">{pagoHecho.medio_pago}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Fecha</span><span className="font-medium text-foreground">{formatDate(pagoHecho.fecha_pago)}</span></div>
              </div>
              <WhatsAppConfirm pago={pagoHecho} />
              <Button onClick={abrirReciboPago} variant="outline" className="w-full gap-2">
                <FileText className="h-4 w-4" /> Generar recibo / comprobante
              </Button>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setPagoHecho(null)} className="w-full">Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={nuevaOpen} onOpenChange={setNuevaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva cuota manual</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <CuotaVoiceButton onResult={aplicarVozCuota} />
            <div>
              <Label>Venta / Cliente *</Label>
              <SearchSelect
                value={nuevaForm.venta_id}
                onValueChange={(val) => setNuevaForm({ ...nuevaForm, venta_id: val })}
                placeholder="Seleccionar venta..."
                options={ventas.map((v) => ({ value: v.id, label: `${v.cliente_nombre} — ${v.vehiculo_descripcion}` }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Monto *</Label>
                <Input type="number" value={nuevaForm.monto} onChange={(e) => setNuevaForm({ ...nuevaForm, monto: e.target.value })} />
              </div>
              <div>
                <Label>Período (AAAA-MM)</Label>
                <Input value={nuevaForm.periodo} onChange={(e) => setNuevaForm({ ...nuevaForm, periodo: e.target.value })} placeholder="2026-09" />
              </div>
            </div>
            <div>
              <Label>Estado</Label>
              <Select value={nuevaForm.estado} onValueChange={(val) => setNuevaForm({ ...nuevaForm, estado: val })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="pendiente">Pendiente</SelectItem>
                  <SelectItem value="pagada">Pagada</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {nuevaForm.estado === 'pagada' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Fecha de pago</Label>
                  <Input type="date" value={nuevaForm.fecha_pago} onChange={(e) => setNuevaForm({ ...nuevaForm, fecha_pago: e.target.value })} />
                </div>
                <div>
                  <Label>Medio de pago</Label>
                  <Select value={nuevaForm.medio_pago} onValueChange={(val) => setNuevaForm({ ...nuevaForm, medio_pago: val })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="efectivo">Efectivo</SelectItem>
                      <SelectItem value="transferencia">Transferencia</SelectItem>
                      <SelectItem value="cheque">Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNuevaOpen(false)}>Cancelar</Button>
            <Button onClick={guardarNueva} disabled={saving}>{saving ? 'Guardando...' : 'Crear cuota'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editando} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Corregir cuota #{editando?.numero}</DialogTitle>
          </DialogHeader>
          {editando && (
            <div className="py-2 space-y-3">
              <div className="rounded-xl bg-muted/40 border border-border p-3">
                <p className="text-xs text-muted-foreground">{editando.venta?.cliente_nombre} · {editando.venta?.vehiculo_descripcion}</p>
              </div>
              <div>
                <Label>Monto de la cuota</Label>
                <Input type="number" value={editForm.monto} onChange={(e) => setEditForm({ ...editForm, monto: e.target.value })} />
              </div>
              <div>
                <Label>Período (AAAA-MM)</Label>
                <Input value={editForm.periodo} onChange={(e) => setEditForm({ ...editForm, periodo: e.target.value })} placeholder="2026-03" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(null)}>Cancelar</Button>
            <Button onClick={guardarEdicion} disabled={saving}>{saving ? 'Guardando...' : 'Guardar corrección'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReciboDialog open={reciboOpen} onOpenChange={setReciboOpen} recibo={recibo} />

      <VoiceAssistant />
    </div>
  );
}