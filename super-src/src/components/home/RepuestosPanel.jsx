import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import StatCard from '@/components/StatCard';
import QuickLink from '@/components/home/QuickLink';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Package, NotebookPen, ShoppingCart, ArrowRight, Users, ReceiptText, Calculator, TrendingDown, ScanLine, CalendarClock, AlertTriangle } from 'lucide-react';

// Panel del supermercado: cómo viene el mes, la caja de hoy, lo que te deben, lo que hay que revisar y las últimas ventas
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
          ultimas: (ventasMes?.ventas || []).filter((v) => !v.anulada).slice(0, 6),
          // Para revisar: lo que vence según los días de aviso, stock bajo el mínimo y vendidos sin stock cargado (quedaron en negativo)
          // los días de aviso dependen de la categoría (Vencimientos → Días de aviso)
          vencen: await base44.functions.invoke('vencLista', {}).then((r) => r.data.lotes || []).catch(() => []),
          bajos: repuestos.filter((r) => Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) >= 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0)),
          negativos: repuestos.filter((r) => Number(r.cantidad || 0) < 0),
          // Proveedores (solo el dueño): aumentos de la semana y compras sin precio
          compras: isAdmin ? await base44.functions.invoke('compraResumen', {}).then((r) => r.data).catch(() => null) : null,
          // Control diario de stock: lo que falta contar hoy y (para el dueño) lo que faltó esta semana
          conteo: await base44.functions.invoke('conteoHoy', {}).then((r) => r.data).catch(() => null),
          pedidos: await base44.functions.invoke('tiendaPedidos', {}).then((r) => r.data).catch(() => null),
          precioDistinto: isAdmin ? await base44.functions.invoke('offlineRevisar', {}).then((r) => r.data.ventas || []).catch(() => []) : [],
          faltante: isAdmin ? await base44.functions.invoke('conteoResumen', { dias: 7 }).then((r) => r.data).catch(() => null) : null,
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
          <StatCard label="Gastos del mes" value={formatCurrency(data.gastosMes)} tone="negative" />
        </div>
      )}

      {data && (data.vencen.length > 0 || data.bajos.length > 0 || data.negativos.length > 0 || data.compras?.aumentos_semana > 0 || data.compras?.compras_sin_precio > 0 || (data.conteo && data.conteo.hechos < data.conteo.total) || data.pedidos?.nuevos > 0 || data.precioDistinto?.length > 0 || data.faltante?.faltante > 0) && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 mb-6 space-y-3">
          <p className="text-sm font-semibold flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-400" /> Para revisar</p>
          {data.vencen.length > 0 && (
            <Link to="/vencimientos" className="block rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <p className="text-xs font-semibold text-rose-400 flex items-center gap-1.5 mb-1"><CalendarClock className="h-3.5 w-3.5" />
                {(() => { const v = data.vencen.filter((l) => l.dias <= 0).length; const p = data.vencen.length - v; return [v && `${v} para retirar hoy`, p && `${p} por vencer`].filter(Boolean).join(' · '); })()}
                <ArrowRight className="h-3.5 w-3.5 ml-auto" />
              </p>
              {data.vencen.slice(0, 6).map((l) => (
                <div key={l.repuesto_id + l.fecha} className="flex justify-between gap-2 text-xs border-b border-border/40 py-1 min-w-0 last:border-0">
                  <span className="break-words min-w-0">{l.nombre} <span className="text-muted-foreground">· quedan ~{Number(l.cantidad).toLocaleString('es-AR')}</span></span>
                  <span className={`shrink-0 font-semibold ${l.dias < 0 ? 'text-rose-400' : 'text-amber-400'}`}>{l.dias < 0 ? 'Vencido ' : ''}{formatDate(l.fecha)}</span>
                </div>
              ))}
            </Link>
          )}
          {data.bajos.length > 0 && (
            <Link to="/productos?ver=bajos" className="flex justify-between items-center text-xs rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <span><b>{data.bajos.length}</b> {data.bajos.length === 1 ? 'producto quedó' : 'productos quedaron'} con poco stock: hay que reponer</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.precioDistinto?.length > 0 && (
            <div className="text-xs rounded-lg border border-amber-500/50 px-3 py-2 space-y-0.5">
              <p><b>{data.precioDistinto.length}</b> {data.precioDistinto.length === 1 ? 'producto se cobró' : 'productos se cobraron'} sin internet con otro precio (revisalo con la cajera):</p>
              {data.precioDistinto.slice(0, 3).map((x, i) => <p key={i} className="text-muted-foreground">{x.producto}: cobrado {formatCurrency(x.cobrado)} · sistema {formatCurrency(x.sistema)} · {x.por}</p>)}
            </div>
          )}
          {data.pedidos?.nuevos > 0 && (
            <Link to="/pedidos" className="flex justify-between items-center text-xs rounded-lg border border-sky-500/50 px-3 py-2 hover:bg-muted/50">
              <span><b>{data.pedidos.nuevos}</b> {data.pedidos.nuevos === 1 ? 'pedido online nuevo' : 'pedidos online nuevos'} para preparar</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.conteo && data.conteo.hechos < data.conteo.total && (
            <Link to="/control-stock" className="flex justify-between items-center text-xs rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <span>Control de stock de hoy: faltan contar <b>{data.conteo.total - data.conteo.hechos}</b> {data.conteo.total - data.conteo.hechos === 1 ? 'producto' : 'productos'}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.faltante?.faltante > 0 && (
            <Link to="/control-stock" className="flex justify-between items-center text-xs rounded-lg border border-rose-500/40 px-3 py-2 hover:bg-muted/50">
              <span>En los últimos 7 días faltó mercadería por <b className="text-rose-400">{formatCurrency(data.faltante.faltante)}</b>{data.faltante.productos?.[0] ? ` (más que nada ${data.faltante.productos[0].nombre})` : ''}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.compras?.aumentos_semana > 0 && (
            <Link to="/proveedores?ver=aumentos" className="flex justify-between items-center text-xs rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <span><b>{data.compras.aumentos_semana}</b> {data.compras.aumentos_semana === 1 ? 'producto te lo cobraron' : 'productos te los cobraron'} más caro esta semana: revisá el precio de venta</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.compras?.compras_sin_precio > 0 && (
            <Link to="/proveedores?ver=compras" className="flex justify-between items-center text-xs rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <span><b>{data.compras.compras_sin_precio}</b> {data.compras.compras_sin_precio === 1 ? 'compra quedó' : 'compras quedaron'} sin precio de compra: completalas</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
          {data.negativos.length > 0 && (
            <Link to="/productos?ver=negativos" className="flex justify-between items-center text-xs rounded-lg border border-border px-3 py-2 hover:bg-muted/50">
              <span><b>{data.negativos.length}</b> {data.negativos.length === 1 ? 'producto se vendió' : 'productos se vendieron'} sin tener el stock cargado: cargá el ingreso o contalos</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          )}
        </div>
      )}

      {data && data.ultimas.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 mb-6">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-amber-400" /> Últimas ventas</p>
            <Link to="/ventas" className="text-xs text-sky-400 flex items-center gap-1">Ver todas <ArrowRight className="h-3 w-3" /></Link>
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
        <QuickLink to="/caja-rapida" icon={ScanLine} label="Caja" />
        <QuickLink to="/productos" icon={Package} label="Productos y stock" />
        <QuickLink to="/ventas" icon={ShoppingCart} label="Ventas" />
        <QuickLink to="/cuentas-corrientes" icon={NotebookPen} label="Fiado" />
        <QuickLink to="/caja" icon={Calculator} label="Cierre de caja" />
        <QuickLink to="/gastos" icon={TrendingDown} label="Gastos" />
        {isAdmin && <QuickLink to="/comprobantes?scan=1" icon={ReceiptText} label="Escanear factura" />}
      </div>
    </div>
  );
}
