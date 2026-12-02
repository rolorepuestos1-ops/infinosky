import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate, todayISO, monthLabel, parseLocalDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Plus, ShoppingCart, Eye, Wallet, FileText, UserCheck, UserPlus, Trash2 } from 'lucide-react';
import { moverAEliminados } from '@/lib/papelera';
import { getEliminadosIds } from '@/lib/eliminados';
import { canSeeGanancias } from '@/lib/permissions';
import { Link } from 'react-router-dom';
import ReciboDialog from '@/components/ReciboDialog';
import VentaDetalleDialog from '@/components/ventas/VentaDetalleDialog';
import ExportButton from '@/components/ExportButton';
import StatCard from '@/components/StatCard';
import { Switch } from '@/components/ui/switch';
import MoneyInput from '@/components/MoneyInput';
import SearchSelect from '@/components/SearchSelect';
import SearchBar from '@/components/SearchBar';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';

const empty = {
  cliente_id: '', vehiculo_id: '', fecha: todayISO(),
  precio_venta: '', forma_pago: 'contado', medio_pago: 'efectivo',
  cantidad_cuotas: 0, monto_cuota: 0, vencimiento_dia: 10,
  anticipo: 0, mixto_efectivo: 0, mixto_transferencia: 0,
  permuta: false, permuta_detalle: '', permuta_valor: 0, permuta_tipo: 'auto',
  permuta_marca: '', permuta_modelo: '', permuta_anio: '', permuta_patente: '',
  nuevo_nombre: '', nuevo_apellido: '', nuevo_dni: '', nuevo_telefono: '', nuevo_direccion: '',
  condicion_venta: 'informal', tipo_comprobante: 'recibo', cuit: '', razon_social: '',
};

export default function Ventas() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const verGanancias = canSeeGanancias(user);
  const [ventas, setVentas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [vehiculos, setVehiculos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [recibo, setRecibo] = useState(null);
  const [reciboOpen, setReciboOpen] = useState(false);
  const [clienteTab, setClienteTab] = useState('existente');
  const [filtroCondicion, setFiltroCondicion] = useState('todas');
  const [search, setSearch] = useState('');
  const [pagoContado, setPagoContado] = useState(pagoInicial());

  const load = async () => {
    setLoading(true);
    try {
      const [v, c, vh, elimVentas] = await Promise.all([
        base44.entities.Venta.list('-created_date', 20000),
        base44.entities.Cliente.list('-created_date', 20000),
        base44.entities.Vehiculo.list('-created_date', 20000),
        getEliminadosIds('venta'),
      ]);
      setVentas(v.filter((x) => !elimVentas.has(x.id))); setClientes(c); setVehiculos(vh);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // Auto-abrir el modal de nueva venta si viene desde el acceso directo del Inicio.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('nueva') === '1') {
      setForm(empty); setClienteTab('existente'); setOpen(true);
      // limpiar el query param para no reabrir al volver
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const vehiculosDisponibles = vehiculos.filter((v) => v.estado === 'en_stock' || v.estado === 'reservado');

  const openNew = () => { setForm(empty); setClienteTab('existente'); setPagoContado(pagoInicial()); setOpen(true); };

  const onVehiculo = (id) => {
    const v = vehiculos.find((x) => x.id === id);
    setForm({ ...form, vehiculo_id: id, precio_venta: v ? v.precio_venta || '' : form.precio_venta });
  };

  const permutaNum = form.permuta ? (Number(form.permuta_valor) || 0) : 0;
  // Cálculo de IVA para ventas facturadas
  const precioBase = Number(form.precio_venta || 0);
  const facturada = form.condicion_venta === 'facturada';
  const ivaCalc = (() => {
    if (!facturada) return { neto: precioBase, iva: 0, total: precioBase };
    if (form.tipo_comprobante === 'factura_a') {
      // Factura A: el precio cargado es el neto, IVA se suma
      const neto = precioBase;
      const iva = Math.round(neto * 0.21);
      return { neto, iva, total: neto + iva };
    }
    // Factura B: el precio cargado es el total (IVA incluido)
    const neto = Math.round(precioBase / 1.21);
    const iva = precioBase - neto;
    return { neto, iva, total: precioBase };
  })();
  const totalVenta = facturada ? ivaCalc.total : precioBase;
  const efectivoNum = Number(form.mixto_efectivo) || 0;
  const transferenciaNum = Number(form.mixto_transferencia) || 0;
  const cantCuotas = Number(form.cantidad_cuotas) || 0;
  const montoCuotaNum = Number(form.monto_cuota) || 0;
  const financiado = cantCuotas > 0 ? cantCuotas * montoCuotaNum : 0;
  const entregaInicialNum = form.forma_pago === 'cuotas'
    ? permutaNum
    : form.forma_pago === 'mixto'
      ? permutaNum + efectivoNum + transferenciaNum
      : 0;
  const totalOperacionNum = form.forma_pago === 'contado' ? totalVenta : entregaInicialNum + financiado;
  const interesNum = form.forma_pago === 'contado' ? 0 : Math.max(0, totalOperacionNum - totalVenta);
  const montoTotal = totalOperacionNum;
  const montoPagadoInicial = form.forma_pago === 'contado' ? totalVenta : entregaInicialNum;

  const save = async () => {
    if (!form.vehiculo_id) { alert('Elegí un vehículo'); return; }
    if (clienteTab === 'nuevo') {
      if (!form.nuevo_dni) { alert('El DNI/CUIT del cliente es obligatorio'); return; }
      if (!form.nuevo_nombre) { alert('Ingresá el nombre del cliente'); return; }
    } else if (!form.cliente_id) {
      alert('Elegí un cliente o creá uno nuevo'); return;
    }
    if (form.condicion_venta === 'facturada') {
      if (!form.cuit) { alert('Ingresá el CUIT del cliente para la factura'); return; }
      if (!form.razon_social) { alert('Ingresá la razón social del cliente'); return; }
    }
    if (form.permuta) {
      if (!form.permuta_marca || !form.permuta_modelo || !form.permuta_patente) { alert('Completá marca, modelo y patente del vehículo tomado en permuta'); return; }
      if (!form.permuta_valor) { alert('Ingresá el valor de toma del vehículo'); return; }
    }
    // contado: lo que se cobra (total menos la permuta) se puede repartir en varios medios
    const aCobrarContado = Math.max(0, totalVenta - permutaNum);
    if (form.forma_pago === 'contado') { const ep = errorPago(pagoContado, aCobrarContado); if (ep) { alert('Forma de pago: ' + ep); return; } }
    setSaving(true);
    try {
      let clienteId = form.cliente_id;
      let clienteNombre = '';

      if (clienteTab === 'nuevo') {
        const dniNorm = (form.nuevo_dni || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
        const existente = clientes.find((c) => {
          const d = (c.dni_cuit || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
          return d && d === dniNorm;
        });
        if (existente) {
          clienteId = existente.id;
          clienteNombre = `${existente.nombre} ${existente.apellido || ''}`.trim();
          const updates = {};
          if (!existente.telefono && form.nuevo_telefono) updates.telefono = form.nuevo_telefono;
          if (!existente.direccion && form.nuevo_direccion) updates.direccion = form.nuevo_direccion;
          if (Object.keys(updates).length) {
            try { await base44.entities.Cliente.update(existente.id, updates); } catch (e) {}
          }
        } else {
          const cli = await base44.entities.Cliente.create({
            nombre: form.nuevo_nombre,
            apellido: form.nuevo_apellido,
            dni_cuit: form.nuevo_dni,
            telefono: form.nuevo_telefono,
            direccion: form.nuevo_direccion,
            negocio: 'agencia',
          });
          clienteId = cli.id;
          clienteNombre = `${form.nuevo_nombre} ${form.nuevo_apellido || ''}`.trim();
        }
      } else {
        const cliente = clientes.find((c) => c.id === clienteId);
        clienteNombre = cliente ? `${cliente.nombre} ${cliente.apellido || ''}`.trim() : '';
      }

      const vehiculo = vehiculos.find((v) => v.id === form.vehiculo_id);
      const cant = Number(form.cantidad_cuotas) || 0;
      const montoCuota = Number(form.monto_cuota) || 0;
      const precio = Number(form.precio_venta) || 0;
      const permutaValor = form.permuta ? (Number(form.permuta_valor) || 0) : 0;
      const esFacturada = form.condicion_venta === 'facturada';
      const efectivoCalc = Number(form.mixto_efectivo) || 0;
      const transferenciaCalc = Number(form.mixto_transferencia) || 0;
      const totalVentaCalc = esFacturada ? ivaCalc.total : precio;
      const saldoCalc = Math.max(0, totalVentaCalc - permutaValor);

      const financiadoCalc = (form.forma_pago === 'cuotas' || form.forma_pago === 'mixto') ? cant * montoCuota : 0;
      const entregaInicialCalc = form.forma_pago === 'cuotas'
        ? permutaValor
        : form.forma_pago === 'mixto'
          ? permutaValor + efectivoCalc + transferenciaCalc
          : 0;
      let montoTotalCalc, montoPagadoCalc;
      if (form.forma_pago === 'contado') {
        montoTotalCalc = totalVentaCalc;
        montoPagadoCalc = totalVentaCalc;
      } else {
        // Total de la operación = entrega inicial + monto financiado (incluye interés por financiación)
        montoTotalCalc = entregaInicialCalc + financiadoCalc;
        montoPagadoCalc = entregaInicialCalc;
      }

      // Período de cada cuota (mes a mes desde la fecha de venta)
      const cuotas = [];
      if ((form.forma_pago === 'cuotas' || form.forma_pago === 'mixto') && cant > 0) {
        const base = parseLocalDate(form.fecha) || new Date();
        for (let i = 1; i <= cant; i++) {
          const mesIdx = base.getMonth() + i;
          const anio = base.getFullYear() + Math.floor(mesIdx / 12);
          const mes = ((mesIdx % 12) + 12) % 12;
          cuotas.push({ numero: i, periodo: `${anio}-${String(mes + 1).padStart(2, '0')}`, monto: montoCuota, estado: 'pendiente' });
        }
      }

      // Movimientos de caja: solo el dinero recibido (la permuta no es dinero)
      const desc = `${vehiculo?.marca} ${vehiculo?.modelo} (${vehiculo?.patente})`;
      const movimientos = [];
      if (form.forma_pago === 'contado' && saldoCalc > 0) {
        const partes = pagosDe(pagoContado, saldoCalc);
        partes.forEach((x) => movimientos.push({ tipo: 'ingreso', concepto: `Venta contado${partes.length > 1 ? ` (${x.medio})` : ''}: ${desc}`, monto: x.monto, fecha: form.fecha, categoria: 'venta_auto', medio_pago: x.medio, negocio: 'agencia' }));
      } else if (form.forma_pago === 'mixto') {
        if (efectivoCalc > 0) movimientos.push({ tipo: 'ingreso', concepto: `Venta mixto (efectivo): ${desc}`, monto: efectivoCalc, fecha: form.fecha, categoria: 'venta_auto', medio_pago: 'efectivo', negocio: 'agencia' });
        if (transferenciaCalc > 0) movimientos.push({ tipo: 'ingreso', concepto: `Venta mixto (transferencia): ${desc}`, monto: transferenciaCalc, fecha: form.fecha, categoria: 'venta_auto', medio_pago: 'transferencia', negocio: 'agencia' });
      }

      // Todo se guarda junto en el servidor (si algo falla, no se guarda nada):
      // la venta, las cuotas, el auto vendido sale del stock, el usado entra al stock
      // con su valor de toma y la caja. El costo y la ganancia los calcula el servidor.
      await base44.functions.invoke('registrarVenta', {
        venta: {
          cliente_id: clienteId,
          cliente_nombre: clienteNombre,
          vehiculo_id: form.vehiculo_id,
          vehiculo_descripcion: vehiculo ? `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio || ''} (${vehiculo.patente})` : '',
          fecha: form.fecha,
          precio_venta: precio,
          condicion_venta: form.condicion_venta,
          tipo_comprobante: esFacturada ? form.tipo_comprobante : 'recibo',
          neto: esFacturada ? ivaCalc.neto : 0,
          iva: esFacturada ? ivaCalc.iva : 0,
          cuit: esFacturada ? form.cuit : '',
          razon_social: esFacturada ? form.razon_social : '',
          forma_pago: form.forma_pago,
          medio_pago: form.forma_pago === 'cuotas' ? 'efectivo' : form.forma_pago === 'contado' ? (pagoContado.modo === 'mixto' ? 'mixto' : pagoContado.medio) : form.medio_pago,
          ...(form.forma_pago === 'contado' ? { pagos: pagosDe(pagoContado, saldoCalc) } : {}),
          anticipo: form.forma_pago === 'mixto' ? (efectivoCalc + transferenciaCalc) : 0,
          permuta: form.permuta,
          permuta_detalle: form.permuta ? form.permuta_detalle : '',
          permuta_valor: permutaValor,
          permuta_marca: form.permuta ? form.permuta_marca : '',
          permuta_modelo: form.permuta ? form.permuta_modelo : '',
          permuta_anio: form.permuta ? (Number(form.permuta_anio) || 0) : 0,
          permuta_patente: form.permuta ? (form.permuta_patente || '').toUpperCase().replace(/\s+/g, '') : '',
          mixto_efectivo: form.forma_pago === 'mixto' ? efectivoCalc : 0,
          mixto_transferencia: form.forma_pago === 'mixto' ? transferenciaCalc : 0,
          cantidad_cuotas: cant,
          monto_cuota: montoCuota,
          vencimiento_dia: Number(form.vencimiento_dia) || 10,
          monto_total: montoTotalCalc,
          monto_pagado: montoPagadoCalc,
        },
        cuotas,
        movimientos,
        permuta_vehiculo: form.permuta ? {
          tipo: form.permuta_tipo || 'auto',
          marca: form.permuta_marca || '',
          modelo: form.permuta_modelo || '',
          anio: Number(form.permuta_anio) || 0,
          patente: (form.permuta_patente || '').toUpperCase().replace(/\s+/g, ''),
          precio_compra: permutaValor,
          precio_venta: 0,
          estado: 'reacondicionamiento',
        } : null,
      });

      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const verDetalle = async (v) => {
    try {
      const cuotas = await base44.entities.Cuota.filter({ venta_id: v.id });
      let cliente = null;
      if (v.cliente_id) { try { cliente = await base44.entities.Cliente.get(v.cliente_id); } catch (e) {} }
      const vehiculo = vehiculos.find((x) => x.id === v.vehiculo_id) || null;
      setDetalle({ venta: v, cuotas: cuotas.sort((a, b) => a.numero - b.numero), cliente, vehiculo });
    } catch (e) { alert('Error: ' + e.message); }
  };

  const scrollTotalIntoView = () => {
    setTimeout(() => {
      document.getElementById('total-venta-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 300);
  };

  const remove = async (v) => {
    if (!confirm(`¿Eliminar la venta de ${v.vehiculo_descripcion}? El vehículo vuelve al stock, se borran sus movimientos de caja y, si el usado en permuta todavía no se vendió, también se elimina. Podrás restaurarla desde la papelera.`)) return;
    try {
      let cuotas = [];
      try { cuotas = await base44.entities.Cuota.filter({ venta_id: v.id }); } catch (e) {}

      // Movimientos de caja generados por esta venta (contado / mixto)
      let movimientos = [];
      try {
        const patente = ((v.vehiculo_descripcion || '').match(/\(([^)]+)\)\s*$/) || [])[1] || '';
        if (patente) {
          const delDia = await base44.entities.Movimiento.filter({ categoria: 'venta_auto', fecha: v.fecha });
          movimientos = delDia.filter((m) => (m.concepto || '').includes(`(${patente})`));
        }
      } catch (e) {}

      // Vehículo recibido en permuta, solo si todavía no se vendió
      let vehiculoPermuta = null;
      try {
        if (v.permuta && v.permuta_patente) {
          const permutas = await base44.entities.Vehiculo.filter({ patente: v.permuta_patente });
          vehiculoPermuta = permutas.find((x) => x.estado !== 'vendido') || null;
        }
      } catch (e) {}

      await moverAEliminados('venta', v, user, { cuotas, movimientos, vehiculoPermuta });

      for (const c of cuotas) { try { await base44.entities.Cuota.delete(c.id); } catch (e) {} }
      for (const m of movimientos) { try { await base44.entities.Movimiento.delete(m.id); } catch (e) {} }
      if (vehiculoPermuta) { try { await base44.entities.Vehiculo.delete(vehiculoPermuta.id); } catch (e) {} }
      try { await base44.entities.Vehiculo.update(v.vehiculo_id, { estado: 'en_stock', cliente_id: '' }); } catch (e) {}

      await load();
    } catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const generarReciboVenta = async (v) => {
    let telefono = '';
    try {
      if (v.cliente_id) {
        const cli = await base44.entities.Cliente.get(v.cliente_id);
        telefono = cli?.telefono || '';
      }
    } catch (e) {}
    const facturada = v.condicion_venta === 'facturada';
    const tipoComp = facturada
      ? (v.tipo_comprobante === 'factura_a' ? 'Factura A' : 'Factura B')
      : 'Boleto de venta';
    const detalle = [
      { label: 'Vehículo', value: v.vehiculo_descripcion || '—' },
      { label: 'Forma de pago', value: formaPagoLabel(v) },
    ];
    if (facturada) {
      detalle.push(
        { label: 'CUIT', value: v.cuit || '—' },
        { label: 'Razón social', value: v.razon_social || '—' },
        { label: 'Subtotal neto', value: formatCurrency(v.neto || 0) },
        { label: 'IVA (21%)', value: formatCurrency(v.iva || 0) },
      );
    }
    setRecibo({
      tipo: tipoComp,
      facturada,
      numero: `VTA-${String(v.id || '').slice(-6).toUpperCase()}`,
      fecha: v.fecha,
      cliente: v.cliente_nombre || '',
      cliente_telefono: telefono,
      negocio: 'agencia',
      detalle,
      monto: Number(v.monto_total || v.precio_venta || 0),
      saldoRestante: v.cantidad_cuotas > 0 ? Math.max(0, Number(v.monto_total || 0) - Number(v.monto_pagado || 0)) : 0,
    });
    setReciboOpen(true);
  };

  const formaPagoLabel = (v) => {
    const partes = [];
    if (v.permuta) partes.push('Permuta');
    if (v.forma_pago === 'mixto') {
      if (Number(v.mixto_efectivo) > 0) partes.push('Efectivo');
      if (Number(v.mixto_transferencia) > 0) partes.push('Transferencia');
      if ((v.cantidad_cuotas || 0) > 0) partes.push(`${v.cantidad_cuotas} cuotas`);
      return partes.length ? partes.join(' + ') : 'Mixto';
    }
    if (v.forma_pago === 'cuotas' || (v.cantidad_cuotas || 0) > 0) { partes.push(`${v.cantidad_cuotas} cuotas`); return partes.join(' + '); }
    partes.push('Contado');
    return partes.join(' + ');
  };

  const ventasFiltradas = ventas.filter((v) => {
    const matchCond = filtroCondicion === 'todas' ? true : (v.condicion_venta || 'informal') === filtroCondicion;
    const q = search.toLowerCase();
    const matchQ = !q || `${v.cliente_nombre || ''} ${v.vehiculo_descripcion || ''}`.toLowerCase().includes(q);
    return matchCond && matchQ;
  });

  const totalVendido = ventas.reduce((s, v) => s + Number(v.monto_total || v.precio_venta || 0), 0);
  // Ganancia neta = precio de venta - costo de compra - gastos del vehículo (la calcula el servidor al vender)
  const gananciaNeta = verGanancias ? ventas.reduce((sum, v) => {
    if (v.ganancia_neta !== undefined && v.ganancia_neta !== null) return sum + Number(v.ganancia_neta || 0);
    const veh = vehiculos.find((x) => x.id === v.vehiculo_id);
    return sum + (Number(v.precio_venta || 0) - (veh ? Number(veh.precio_compra || 0) : 0));
  }, 0) : 0;

  const ventasColumns = [
    { label: 'Fecha', key: 'fecha' },
    { label: 'Cliente', key: 'cliente_nombre' },
    { label: 'Vehículo', key: 'vehiculo_descripcion' },
    { label: 'Precio de venta', key: 'precio_venta' },
    { label: 'Cuotas', key: 'cantidad_cuotas' },
    { label: 'Monto cuota', key: 'monto_cuota' },
    { label: 'Total financiado', key: 'monto_total' },
    { label: 'Pagado', key: 'monto_pagado' },
    { label: 'Saldo', value: (v) => Math.max(0, Number(v.monto_total || v.precio_venta || 0) - Number(v.monto_pagado || 0)) },
  ];

  return (
    <div>
      <PageHeader
        title="Ventas"
        subtitle={`${ventas.length} ventas registradas`}
        action={
          <div className="flex gap-2">
            <ExportButton filename="ventas" columns={ventasColumns} rows={ventas} />
            <Button onClick={openNew} className="gap-2">
              <Plus className="h-4 w-4" /> Nueva venta
            </Button>
          </div>
        }
      />

      <div className="mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar por cliente o vehículo..." />
      </div>

      {verGanancias && ventas.length > 0 && (
        <div className={`grid gap-3 mb-4 ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <StatCard label="Ganancia neta" value={formatCurrency(gananciaNeta)} tone="positive" hint="Descontando costo de compra y gastos del auto" />
          {isAdmin && (
            <StatCard label="Total vendido" value={formatCurrency(totalVendido)} hint={`${ventas.length} ventas`} />
          )}
        </div>
      )}

      {isAdmin && ventas.length > 0 && (
        <div className="flex items-center gap-2 mb-4">
          <span className="text-xs text-muted-foreground">Filtrar por condición:</span>
          <Select value={filtroCondicion} onValueChange={setFiltroCondicion}>
            <SelectTrigger className="w-44 h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="informal">Informales</SelectItem>
              <SelectItem value="facturada">Facturadas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : ventasFiltradas.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <ShoppingCart className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay ventas para mostrar</p>
        </div>
      ) : (
        <div className="space-y-3">
          {ventasFiltradas.map((v) => {
            const pagado = Number(v.monto_pagado || 0);
            const total = Number(v.monto_total || v.precio_venta || 0);
            const pct = total > 0 ? Math.min(100, (pagado / total) * 100) : 0;
            return (
              <div key={v.id} className="rounded-2xl border border-border bg-card p-4">
                <div onClick={() => verDetalle(v)} className="flex items-start justify-between gap-3 cursor-pointer hover:opacity-90">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">{v.vehiculo_descripcion}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{v.cliente_nombre} · {formatDate(v.fecha)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-foreground">{formatCurrency(total)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {formaPagoLabel(v)}
                    </p>
                    <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded-full mt-1 ${(v.condicion_venta || 'informal') === 'facturada' ? 'bg-sky-500/15 text-sky-400' : 'bg-muted text-muted-foreground'}`}>
                      {(v.condicion_venta || 'informal') === 'facturada' ? (v.tipo_comprobante === 'factura_a' ? 'Factura A' : 'Factura B') : 'Informal'}
                    </span>
                  </div>
                </div>
                {v.cantidad_cuotas > 0 && (
                  <div className="mt-3">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-muted-foreground">Pagado: {formatCurrency(pagado)}</span>
                      <span className="text-muted-foreground">{pct.toFixed(0)}%</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}
                <div className="flex gap-2 mt-3 pt-3 border-t border-border/60">
                  <button onClick={() => verDetalle(v)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                    <Eye className="h-3.5 w-3.5" /> Ver detalle
                  </button>
                  <button onClick={() => generarReciboVenta(v)} className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-primary hover:bg-primary/10 text-xs font-medium">
                    <FileText className="h-3.5 w-3.5" /> Comprobante
                  </button>
                  {v.cantidad_cuotas > 0 && (
                    <Link to="/cuotas" className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-primary hover:bg-primary/10 text-xs font-medium">
                      <Wallet className="h-3.5 w-3.5" /> Cobrar
                    </Link>
                  )}
                  {isAdmin && (
                    <button onClick={() => remove(v)} className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 text-xs font-medium">
                      <Trash2 className="h-3.5 w-3.5" /> Eliminar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal nueva venta */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva venta</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 pb-4">
            {/* Condición de venta */}
            <div>
              <Label className="mb-1.5 block">Condición de venta *</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, condicion_venta: 'informal', tipo_comprobante: 'recibo' })}
                  className={`py-2.5 rounded-lg text-xs font-medium border transition-colors ${form.condicion_venta === 'informal' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
                >
                  Sin Factura / Recibo Informal
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, condicion_venta: 'facturada', tipo_comprobante: form.tipo_comprobante === 'recibo' ? 'factura_b' : form.tipo_comprobante })}
                  className={`py-2.5 rounded-lg text-xs font-medium border transition-colors ${form.condicion_venta === 'facturada' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
                >
                  Venta Facturada / Formal
                </button>
              </div>
            </div>

            {/* Tipo de comprobante (solo facturada) */}
            {form.condicion_venta === 'facturada' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Tipo de comprobante *</Label>
                  <Select value={form.tipo_comprobante} onValueChange={(val) => setForm({ ...form, tipo_comprobante: val })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="factura_a">Factura A</SelectItem>
                      <SelectItem value="factura_b">Factura B</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>CUIT del cliente *</Label>
                  <Input value={form.cuit} onChange={(e) => setForm({ ...form, cuit: e.target.value })} placeholder="30-12345678-9" />
                </div>
                <div className="col-span-2">
                  <Label>Razón social *</Label>
                  <Input value={form.razon_social} onChange={(e) => setForm({ ...form, razon_social: e.target.value })} placeholder="Nombre o razón social del cliente" />
                </div>
              </div>
            )}

            {/* Cliente */}
            <div>
              <Label className="mb-1.5 block">Cliente *</Label>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => setClienteTab('existente')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium border transition-colors ${clienteTab === 'existente' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
                >
                  <UserCheck className="h-3.5 w-3.5" /> Buscar existente
                </button>
                <button
                  type="button"
                  onClick={() => setClienteTab('nuevo')}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium border transition-colors ${clienteTab === 'nuevo' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Crear nuevo
                </button>
              </div>
              {clienteTab === 'existente' ? (
                <SearchSelect
                  value={form.cliente_id}
                  onValueChange={(val) => setForm({ ...form, cliente_id: val })}
                  placeholder="Elegir cliente..."
                  options={clientes.filter((c) => (c.negocio || 'agencia') === 'agencia').map((c) => ({ value: c.id, label: `${c.nombre} ${c.apellido} — ${c.dni_cuit}`, keywords: c.dni_cuit }))}
                />
              ) : (
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-border p-3 bg-muted/30">
                  <div>
                    <Label className="text-[11px]">Nombre / Razón social *</Label>
                    <Input value={form.nuevo_nombre} onChange={(e) => setForm({ ...form, nuevo_nombre: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-[11px]">Apellido</Label>
                    <Input value={form.nuevo_apellido} onChange={(e) => setForm({ ...form, nuevo_apellido: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-[11px]">DNI / CUIT *</Label>
                    <Input value={form.nuevo_dni} onChange={(e) => setForm({ ...form, nuevo_dni: e.target.value })} placeholder="Obligatorio" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Teléfono</Label>
                    <Input value={form.nuevo_telefono} onChange={(e) => setForm({ ...form, nuevo_telefono: e.target.value })} />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Dirección</Label>
                    <Input value={form.nuevo_direccion} onChange={(e) => setForm({ ...form, nuevo_direccion: e.target.value })} />
                  </div>
                </div>
              )}
            </div>

            {/* Vehículo */}
            <div>
              <Label className="mb-1.5 block">Vehículo *</Label>
              <SearchSelect
                value={form.vehiculo_id}
                onValueChange={onVehiculo}
                placeholder="Elegir vehículo..."
                options={vehiculosDisponibles.map((v) => ({ value: v.id, label: `${v.marca} ${v.modelo} ${v.anio || ''} (${v.patente})`, keywords: v.patente }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Fecha</Label>
                <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
              </div>
              <div>
                <Label>{form.condicion_venta === 'facturada' && form.tipo_comprobante === 'factura_a' ? 'Subtotal neto' : 'Precio de venta'}</Label>
                <MoneyInput value={form.precio_venta} onChange={(val) => setForm({ ...form, precio_venta: val })} />
              </div>
            </div>

            {/* Toma de usado en parte de pago */}
            <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-foreground">Recibir vehículo en parte de pago</p>
                <p className="text-[11px] text-muted-foreground">Toma de usado como parte del pago</p>
              </div>
              <Switch checked={form.permuta} onCheckedChange={(val) => setForm({ ...form, permuta: val })} />
            </div>
            {form.permuta && (
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2">
                <p className="text-xs font-medium text-amber-400">Datos del vehículo entrante</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px]">Tipo *</Label>
                    <Select value={form.permuta_tipo} onValueChange={(val) => setForm({ ...form, permuta_tipo: val })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto</SelectItem>
                        <SelectItem value="moto">Moto</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px]">Marca *</Label>
                    <Input value={form.permuta_marca} onChange={(e) => setForm({ ...form, permuta_marca: e.target.value })} placeholder="Ej: Peugeot" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Modelo *</Label>
                    <Input value={form.permuta_modelo} onChange={(e) => setForm({ ...form, permuta_modelo: e.target.value })} placeholder="Ej: 208" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Año</Label>
                    <Input type="number" value={form.permuta_anio} onChange={(e) => setForm({ ...form, permuta_anio: e.target.value })} placeholder="Ej: 2018" />
                  </div>
                  <div>
                    <Label className="text-[11px]">Patente *</Label>
                    <Input value={form.permuta_patente} onChange={(e) => setForm({ ...form, permuta_patente: e.target.value })} placeholder="AB123CD" />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Valor de toma *</Label>
                    <MoneyInput value={form.permuta_valor} onChange={(val) => setForm({ ...form, permuta_valor: val })} />
                    {!verGanancias && <p className="text-[10px] text-muted-foreground mt-1">🔒 Una vez guardada la venta, este valor solo lo ve el dueño.</p>}
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">Detalle (opcional)</Label>
                    <Input value={form.permuta_detalle} onChange={(e) => setForm({ ...form, permuta_detalle: e.target.value })} placeholder="Observaciones del vehículo" />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">El vehículo ingresará automáticamente al stock en estado "Reacondicionamiento" con este valor como costo.</p>
              </div>
            )}

            {/* Forma de pago */}
            <div>
              <Label className="mb-1.5 block">Forma de pago *</Label>
              <Select value={form.forma_pago} onValueChange={(val) => setForm({ ...form, forma_pago: val })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="contado">Contado (uno o varios medios)</SelectItem>
                  <SelectItem value="cuotas">Financiamiento en cuotas</SelectItem>
                  <SelectItem value="mixto">Mixto (efectivo + transferencia + cuotas)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {form.forma_pago === 'contado' && (
              <div>
                <Label>Cómo paga {permutaNum > 0 ? `(${formatCurrency(Math.max(0, totalVenta - permutaNum))}: el total menos la permuta)` : ''}</Label>
                <MedioPago total={Math.max(0, totalVenta - permutaNum)} value={pagoContado} onChange={setPagoContado} sinCuentaCorriente />
              </div>
            )}

            {(form.forma_pago === 'cuotas' || form.forma_pago === 'mixto') && (
              <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{form.forma_pago === 'mixto' ? 'Cuotas (saldo a financiar)' : 'Plan de financiación'}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px]">Cantidad de cuotas</Label>
                    <Input
                      type="number"
                      value={form.cantidad_cuotas}
                      onChange={(e) => setForm({ ...form, cantidad_cuotas: e.target.value })}
                      onFocus={scrollTotalIntoView}
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">Día de vencimiento</Label>
                    <Input
                      type="number"
                      value={form.vencimiento_dia}
                      onChange={(e) => setForm({ ...form, vencimiento_dia: e.target.value })}
                      onFocus={scrollTotalIntoView}
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-[11px]">Monto de cada cuota</Label>
                  <MoneyInput
                    value={form.monto_cuota}
                    onChange={(val) => setForm({ ...form, monto_cuota: val })}
                    className="input-lg font-semibold pl-9"
                    onFocus={scrollTotalIntoView}
                  />
                </div>
              </div>
            )}

            {form.forma_pago === 'mixto' && (
              <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Pago en efectivo y/o transferencia</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px]">Efectivo / Dólares</Label>
                    <MoneyInput value={form.mixto_efectivo} onChange={(val) => setForm({ ...form, mixto_efectivo: val })} />
                  </div>
                  <div>
                    <Label className="text-[11px]">Transferencia</Label>
                    <MoneyInput value={form.mixto_transferencia} onChange={(val) => setForm({ ...form, mixto_transferencia: val })} />
                  </div>
                </div>
              </div>
            )}

            <div id="total-venta-card" className="p-3 rounded-xl bg-primary/5 border border-primary/20">
              {form.condicion_venta === 'facturada' && (
                <div className="space-y-1 mb-2 pb-2 border-b border-primary/20">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Subtotal neto</span>
                    <span className="font-medium text-foreground">{formatCurrency(ivaCalc.neto)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">IVA (21%)</span>
                    <span className="font-medium text-foreground">{formatCurrency(ivaCalc.iva)}</span>
                  </div>
                </div>
              )}
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Precio base de la unidad</span>
                <span className="font-semibold text-foreground">{formatCurrency(totalVenta)}</span>
              </div>
              {form.forma_pago === 'contado' ? (
                <>
                  {form.permuta && permutaNum > 0 && (
                    <div className="flex justify-between text-xs mt-1">
                      <span className="text-muted-foreground">Toma de usado</span>
                      <span className="font-medium text-amber-400">- {formatCurrency(permutaNum)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs mt-1 pt-1 border-t border-primary/20">
                    <span className="text-muted-foreground">Pagado al cierre</span>
                    <span className="font-semibold text-emerald-400">{formatCurrency(totalVenta)}</span>
                  </div>
                </>
              ) : (
                <>
                  {entregaInicialNum > 0 && (
                    <div className="mt-2 space-y-1">
                      <p className="text-[11px] text-muted-foreground uppercase">Entrega inicial</p>
                      {form.permuta && permutaNum > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Toma de usado</span>
                          <span className="font-medium text-amber-400">{formatCurrency(permutaNum)}</span>
                        </div>
                      )}
                      {efectivoNum > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Efectivo / Dólares</span>
                          <span className="font-medium text-emerald-400">{formatCurrency(efectivoNum)}</span>
                        </div>
                      )}
                      {transferenciaNum > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Transferencia</span>
                          <span className="font-medium text-emerald-400">{formatCurrency(transferenciaNum)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-xs pt-1 border-t border-primary/20">
                        <span className="text-muted-foreground">Total entregado</span>
                        <span className="font-semibold text-emerald-400">{formatCurrency(entregaInicialNum)}</span>
                      </div>
                    </div>
                  )}
                  {financiado > 0 && (
                    <div className="flex justify-between text-xs mt-2">
                      <span className="text-muted-foreground">Monto financiado ({cantCuotas} cuotas)</span>
                      <span className="font-medium text-sky-400">{formatCurrency(financiado)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs mt-2 pt-1 border-t border-primary/20">
                    <span className="text-muted-foreground">Total de la operación</span>
                    <span className="font-semibold text-foreground">{formatCurrency(totalOperacionNum)}</span>
                  </div>
                  {interesNum > 0 && (
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Interés por financiación</span>
                      <span className="font-medium text-amber-400">+ {formatCurrency(interesNum)}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          <DialogFooter className="pt-4">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Guardando...' : 'Registrar venta'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <VentaDetalleDialog
        open={!!detalle}
        onOpenChange={(o) => !o && setDetalle(null)}
        detalle={detalle}
        verGanancias={verGanancias}
        onGenerarRecibo={generarReciboVenta}
      />

      <ReciboDialog open={reciboOpen} onOpenChange={setReciboOpen} recibo={recibo} />

      {/* FAB móvil — siempre visible para todos los roles */}
      <button
        onClick={openNew}
        className="sm:hidden fixed bottom-20 right-4 z-40 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/40 flex items-center justify-center active:scale-95 transition-transform"
        aria-label="Nueva venta"
      >
        <Plus className="h-6 w-6" />
      </button>
    </div>
  );
}