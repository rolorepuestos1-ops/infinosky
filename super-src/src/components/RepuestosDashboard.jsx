import { formatCurrency, todayISO } from '@/lib/format';
import { TrendingUp, AlertTriangle, NotebookPen } from 'lucide-react';

export default function RepuestosDashboard({ repuestos, salidas, cuentas }) {
  const hoy = todayISO();
  const ventasHoy = (salidas || [])
    .filter((s) => s.tipo === 'venta_mostrador' && s.fecha === hoy)
    .reduce((sum, s) => sum + Number(s.monto_total || 0), 0);
  const criticos = (repuestos || []).filter((r) => Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0));
  const fiadoTotal = (cuentas || []).reduce((sum, c) => sum + Number(c.saldo || 0), 0);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
        <div className="flex items-center gap-2 text-emerald-400">
          <TrendingUp className="h-4 w-4" />
          <span className="text-xs font-medium uppercase">Ventas de hoy</span>
        </div>
        <p className="text-2xl font-bold text-emerald-300 mt-1">{formatCurrency(ventasHoy)}</p>
        <p className="text-xs text-emerald-400 mt-0.5">Mostrador · {hoy}</p>
      </div>
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
        <div className="flex items-center gap-2 text-rose-400">
          <AlertTriangle className="h-4 w-4" />
          <span className="text-xs font-medium uppercase">Stock crítico</span>
        </div>
        <p className="text-2xl font-bold text-rose-300 mt-1">{criticos.length}</p>
        <p className="text-xs text-rose-400 mt-0.5">artículos bajo el mínimo</p>
      </div>
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
        <div className="flex items-center gap-2 text-amber-400">
          <NotebookPen className="h-4 w-4" />
          <span className="text-xs font-medium uppercase">Fiados</span>
        </div>
        <p className="text-2xl font-bold text-amber-300 mt-1">{formatCurrency(fiadoTotal)}</p>
        <p className="text-xs text-amber-400 mt-0.5">{(cuentas || []).length} cuentas corrientes</p>
      </div>
    </div>
  );
}