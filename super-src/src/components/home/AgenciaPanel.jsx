import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import StatCard from '@/components/StatCard';
import QuickLink from '@/components/home/QuickLink';
import { formatCurrency, formatDate } from '@/lib/format';
import { Car, Wallet, TrendingUp, ArrowRight, Users, ReceiptText, PlusCircle, Mic } from 'lucide-react';
import { getEliminadosIds } from '@/lib/eliminados';

export default function AgenciaPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const [vehiculos, ventas, cuotas, comprobantes, salidas, clientes, elimVentas] = await Promise.all([
          base44.entities.Vehiculo.list('-created_date', 20000),
          base44.entities.Venta.list('-created_date', 20000),
          base44.entities.Cuota.list('-created_date', 50000),
          base44.entities.Comprobante.list('-created_date', 20000),
          base44.entities.SalidaRepuesto.filter({ tipo: 'uso_interno' }, '-created_date', 20000),
          base44.entities.Cliente.list('-created_date', 20000),
          getEliminadosIds('venta'),
        ]);

        // Ventas activas = no eliminadas (papelera). Solo sus cuotas cuentan.
        const ventasActivasIds = new Set(
          ventas.filter((v) => !elimVentas.has(v.id)).map((v) => v.id)
        );
        const cuotasActivas = cuotas.filter((c) => ventasActivasIds.has(c.venta_id));

        const reacond = {};
        comprobantes.forEach((c) => {
          if (c.vehiculo_id && c.tipo_movimiento === 'egreso') {
            reacond[c.vehiculo_id] = (reacond[c.vehiculo_id] || 0) + Number(c.monto_total || 0);
          }
        });
        salidas.forEach((s) => {
          if (s.vehiculo_id && s.tipo === 'uso_interno') {
            reacond[s.vehiculo_id] = (reacond[s.vehiculo_id] || 0) + Number(s.monto_total || 0);
          }
        });

        // Ganancia de los autos vendidos este mes
        const ventaAutos = ventas
          .filter((v) => !elimVentas.has(v.id) && String(v.fecha || '').slice(0, 7) === ym)
          .reduce((s, v) => {
            const veh = vehiculos.find((x) => x.id === v.vehiculo_id);
            const costo = veh ? Number(veh.precio_compra || 0) : 0;
            // Ganancia neta = precio de venta − costo de compra − lo gastado en reacondicionarlo
            return s + (Number(v.precio_venta || 0) - costo - (reacond[v.vehiculo_id] || 0));
          }, 0);
        const stockVehiculos = vehiculos.filter((v) => v.estado === 'en_stock').length;
        const ventaPorId = Object.fromEntries(ventas.map((v) => [v.id, v]));
        const cuotasVenc = cuotasActivas.filter((c) => c.estado === 'pendiente' && c.periodo && c.periodo < ym)
          .sort((a, b) => String(a.periodo).localeCompare(String(b.periodo)))
          .map((c) => ({ ...c, cliente: ventaPorId[c.venta_id]?.cliente_nombre || '' }));
        const cobrosMes = cuotasActivas
          .filter((c) => c.estado === 'pagada' && c.fecha_pago && c.fecha_pago.slice(0, 7) === ym)
          .reduce((s, c) => s + Number(c.monto || 0), 0);
        // Pendiente total por cobrar: solo cuotas de ventas activas.
        // Si no hay ventas activas, fuerza $0.
        const pendienteCobro = ventasActivasIds.size === 0
          ? 0
          : cuotasActivas
            .filter((c) => c.estado === 'pendiente')
            .reduce((s, c) => s + Number(c.monto || 0), 0);

        setData({
          ventaAutos, stockVehiculos,
          cuotasVenc: cuotasVenc.slice(0, 5), cuotasVencCount: cuotasVenc.length,
          cobrosMes, pendienteCobro, ventas: ventas.filter((v) => !elimVentas.has(v.id)).slice(0, 5), clientes: clientes.length,
        });
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, []);

  if (loading || !data) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <Link to="/ventas?nueva=1" className="col-span-2 lg:col-span-1">
          <div className="h-full rounded-2xl border border-primary/40 bg-primary text-primary-foreground p-4 flex flex-col items-center justify-center gap-1 hover:bg-primary/90 transition-colors shadow-lg">
            <PlusCircle className="h-7 w-7 mb-1" />
            <p className="text-base font-bold leading-tight text-center">NUEVA VENTA</p>
            <p className="text-[11px] text-primary-foreground/80 text-center">Registrar venta de auto</p>
          </div>
        </Link>
        {isAdmin && <StatCard label="Ganancia del mes" value={formatCurrency(data.ventaAutos)} tone="positive" hint="Autos vendidos: venta − compra − reacondicionamiento" />}
        {isAdmin && <StatCard label="Cuotas por cobrar" value={formatCurrency(data.pendienteCobro)} tone="negative" hint={`${data.cuotasVencCount} vencidas · cobrado este mes ${formatCurrency(data.cobrosMes)}`} />}
        {isAdmin && <StatCard label="Stock de vehículos" value={data.stockVehiculos} hint="Autos en venta" />}
      </div>

      {isAdmin && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold">Cuotas vencidas</p>
            <Link to="/cuotas" className="text-xs text-sky-400 flex items-center gap-1">Ir a cuotas <ArrowRight className="h-3 w-3" /></Link>
          </div>
          {data.cuotasVenc.length === 0 ? <p className="text-xs text-muted-foreground">No hay cuotas vencidas. 👍</p> : data.cuotasVenc.map((c) => (
            <div key={c.id} className="flex justify-between gap-2 text-xs border-b border-border/40 py-1.5">
              <span className="min-w-0 break-words">{c.cliente || 'Cliente'} · cuota {c.numero} · {c.periodo}</span>
              <span className="font-semibold text-rose-400 shrink-0">{formatCurrency(c.monto)}</span>
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold">Últimas ventas</p>
            <Link to="/ventas" className="text-xs text-sky-400 flex items-center gap-1">Ver todas <ArrowRight className="h-3 w-3" /></Link>
          </div>
          {data.ventas.length === 0 ? <p className="text-xs text-muted-foreground">Todavía no hay ventas.</p> : data.ventas.map((v) => (
            <div key={v.id} className="flex justify-between gap-2 text-xs border-b border-border/40 py-1.5">
              <span className="min-w-0 break-words">{formatDate(v.fecha)} · {v.cliente_nombre} · {v.vehiculo_descripcion}</span>
              <span className="font-semibold shrink-0">{formatCurrency(v.precio_venta)}</span>
            </div>
          ))}
        </div>
      </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        <QuickLink to="/comprobantes?scan=1" icon={ReceiptText} label="Subir Boletas" />
        <QuickLink to="/clientes" icon={Users} label="Clientes" />
        <QuickLink to="/cuotas" icon={Wallet} label="Cobrar cuotas" />
        <QuickLink to="/gastos?voz=1" icon={Mic} label="Gasto por voz" />
      </div>
    </div>
  );
}