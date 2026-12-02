import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import StatCard from '@/components/StatCard';
import QuickLink from '@/components/home/QuickLink';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Package, NotebookPen, ShoppingCart, ArrowRight, Users, ReceiptText, Calculator, TrendingDown } from 'lucide-react';

// Panel de la casa de repuestos: cómo viene el mes, la caja de hoy, lo que te deben y las últimas ventas
export default function RepuestosPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const hoy = todayISO();
        const mes = hoy.slice(0, 7);
        const [repuestos, ventasMes, movsMes, cuentas] = await Promise.all([
          base44.entities.Repuesto.filter({ stock_minimo: { $gt: 0 } }, '-created_date', 10000),
          base44.functions.invoke('stockVentasLista', { desde: `${mes}-01`, hasta: hoy }).then((r) => r.data).catch(() => null),
          base44.entities.Movimiento.filter({ fecha: { $gte: `${mes}-01`, $lte: `${mes}-31` } }, '-fecha', 10000),
          base44.entities.CuentaCorriente.list('-created_date', 5000),
        ]);
        const deRep = movsMes.filter((m) => (m.negocio || 'agencia') === 'repuestos');
        const suma = (l) => l.reduce((s, m) => s + Number(m.monto || 0), 0);
        const hoyMovs = deRep.filter((m) => m.fecha === hoy);
        setData({
          ventasMes: ventasMes?.total || 0, ventasCant: ventasMes?.cantidad || 0, gananciaMes: ventasMes?.ganancia,
          stockUnidades: repuestos.reduce((s, r) => s + Number(r.cantidad || 0), 0),
          criticos: repuestos.filter((r) => Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0)).length,
          fiadoTotal: cuentas.reduce((s, c) => s + Math.max(0, Number(c.saldo || 0)), 0),
          deudores: cuentas.filter((c) => Number(c.saldo || 0) > 0).length,
          gastosMes: suma(deRep.filter((m) => m.tipo === 'egreso')),
          cajaHoyIng: suma(hoyMovs.filter((m) => m.tipo === 'ingreso')), cajaHoyEgr: suma(hoyMovs.filter((m) => m.tipo === 'egreso')),
          ultimas: (ventasMes?.ventas || []).slice(0, 6),
        });
      } catch (e) { console.error(e); setData(null); }
      finally { setLoading(false); }
    })();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div>
      {data && isAdmin && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <StatCard label="Ventas del mes" value={formatCurrency(data.ventasMes)} tone="positive" hint={`${data.ventasCant} ventas${data.gananciaMes != null ? ` · ganancia ${formatCurrency(data.gananciaMes)}` : ''}`} />
          <StatCard label="Caja de hoy" value={formatCurrency(data.cajaHoyIng - data.cajaHoyEgr)} hint={`Entró ${formatCurrency(data.cajaHoyIng)} · salió ${formatCurrency(data.cajaHoyEgr)}`} />
          <StatCard label="Te deben (fiados)" value={formatCurrency(data.fiadoTotal)} tone="negative" hint={`${data.deudores} ${data.deudores === 1 ? "cliente" : "clientes"}`} />
          <StatCard label="Gastos del mes" value={formatCurrency(data.gastosMes)} tone="negative" hint={`Stock: ${data.stockUnidades} u. · ${data.criticos} bajo el mínimo`} />
        </div>
      )}

      {data && data.ultimas.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 mb-6">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-amber-400" /> Últimas ventas</p>
            <Link to="/ventas-repuestos" className="text-xs text-sky-400 flex items-center gap-1">Ver todas <ArrowRight className="h-3 w-3" /></Link>
          </div>
          <div className="space-y-1">
            {data.ultimas.map((v) => (
              <div key={v.id} className="flex justify-between gap-2 text-xs border-b border-border/40 py-1.5 min-w-0">
                <div className="min-w-0">
                  <p className="font-medium break-words">{v.cliente}</p>
                  <p className="text-[11px] text-muted-foreground break-words">{formatDate(v.fecha)} · {v.items.map((i) => i.nombre).join(', ').slice(0, 90)}</p>
                </div>
                <span className="font-semibold shrink-0">{formatCurrency(v.total)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        <QuickLink to="/repuestos" icon={Package} label="Repuestos" />
        <QuickLink to="/ventas-repuestos" icon={ShoppingCart} label="Ventas" />
        <QuickLink to="/cuentas-corrientes" icon={NotebookPen} label="Cuentas Corrientes" />
        <QuickLink to="/caja" icon={Calculator} label="Cierre de caja" />
        <QuickLink to="/gastos" icon={TrendingDown} label="Gastos" />
        <QuickLink to="/clientes" icon={Users} label="Clientes" />
        <QuickLink to="/comprobantes?scan=1" icon={ReceiptText} label="Escanear boleta" />
      </div>
    </div>
  );
}
