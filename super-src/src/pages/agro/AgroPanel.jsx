import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { a, useAgro, cant, fecha, diasHasta, num } from '@/lib/agro';
import { FileOutput, PackagePlus, Search, AlertTriangle, Loader2, Package, Recycle, CalendarClock, FlaskConical } from 'lucide-react';

// Panel del depósito: lo que hay que mirar hoy
export default function AgroPanel() {
  const { user } = useAuth();
  const { d, error, cargar } = useAgro();
  const [cargando, setCargando] = useState(false);
  const [msg, setMsg] = useState('');
  if (error) return <p className="text-rose-400 text-sm">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const R = d.resumen;
  const prod = Object.fromEntries(d.productos.map((p) => [p.id, p]));
  const demo = async () => {
    setCargando(true); setMsg('');
    try { await a('agroDemo', { accion: 'cargar' }); await cargar(); } catch (e) { setMsg('❌ ' + e.message); }
    setCargando(false);
  };

  return (
    <div className="space-y-5 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Depósito de agroquímicos</h1>
        <p className="text-sm text-muted-foreground">{d.conf.empresa.razon_social || 'Stock por lote y vencimiento, remitos de salida y envases'}</p>
      </div>

      {d.productos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-3">
          <FlaskConical className="h-8 w-8 mx-auto text-primary" />
          <p className="text-muted-foreground">Todavía no hay productos. {user?.role === 'admin' ? 'Cargá los tuyos en Productos, o mirá cómo funciona con datos de ejemplo.' : 'Pedile al encargado que cargue los productos.'}</p>
          {user?.role === 'admin' && <Button onClick={demo} disabled={cargando}>{cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cargar datos de ejemplo'}</Button>}
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <Link to="/agro/remito" className="rounded-2xl bg-primary text-primary-foreground p-4 flex flex-col gap-1"><FileOutput className="h-6 w-6" /><b>Nuevo remito</b><span className="text-xs opacity-80">Salida del depósito</span></Link>
        <Link to="/agro/ingreso" className="rounded-2xl border border-border bg-card p-4 flex flex-col gap-1"><PackagePlus className="h-6 w-6 text-emerald-400" /><b>Ingreso</b><span className="text-xs text-muted-foreground">Mercadería de proveedor</span></Link>
        <Link to="/agro/trazabilidad" className="rounded-2xl border border-border bg-card p-4 flex flex-col gap-1 col-span-2 sm:col-span-1"><Search className="h-6 w-6 text-sky-400" /><b>Buscar un lote</b><span className="text-xs text-muted-foreground">A quién se entregó</span></Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {[[Package, 'Productos activos', d.productos.filter((p) => !p.inactivo).length], [FileOutput, 'Remitos este mes', R.remitos_mes], [FlaskConical, 'Salió este mes (L/kg)', num(R.cantidad_mes, 0)], [Recycle, 'Envases sin devolver', R.envases_pendientes]].map(([I, l, v]) => (
          <div key={l} className="rounded-xl border border-border bg-card p-3"><I className="h-4 w-4 text-muted-foreground mb-1" /><p className="text-xl font-bold">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
        ))}
      </div>

      {R.vencidos.length > 0 && (
        <Alerta icono={AlertTriangle} color="rose" titulo={`${R.vencidos.length} ${R.vencidos.length === 1 ? 'lote vencido' : 'lotes vencidos'} con stock (no pueden salir)`}>
          {R.vencidos.map((l) => <li key={l.id}><b>{l.producto}</b> · lote {l.lote} · venció {fecha(l.vencimiento)} · {cant(l.cantidad, prod[l.producto_id]?.unidad)} · {l.deposito}</li>)}
        </Alerta>
      )}
      {R.por_vencer.length > 0 && (
        <Alerta icono={CalendarClock} color="amber" titulo={`Vencen en los próximos ${d.conf.dias_vto} días`}>
          {R.por_vencer.map((l) => <li key={l.id}><b>{l.producto}</b> · lote {l.lote} · {fecha(l.vencimiento)} ({diasHasta(l.vencimiento)} días) · {cant(l.cantidad, prod[l.producto_id]?.unidad)}</li>)}
        </Alerta>
      )}
      {R.stock_bajo.length > 0 && (
        <Alerta icono={Package} color="sky" titulo="Stock por debajo del mínimo">
          {R.stock_bajo.map((s) => <li key={s.id}><b>{s.nombre}</b> · hay {cant(s.stock, s.unidad)} (mínimo {cant(s.minimo, s.unidad)})</li>)}
        </Alerta>
      )}
      {d.productos.length > 0 && !R.vencidos.length && !R.por_vencer.length && !R.stock_bajo.length && <p className="text-sm text-emerald-400">Todo en orden: sin vencidos, sin lotes por vencer y sin faltantes.</p>}
    </div>
  );
}

function Alerta({ icono: I, color, titulo, children }) {
  const c = { rose: 'border-rose-500/50 bg-rose-500/10 text-rose-300', amber: 'border-amber-500/50 bg-amber-500/10 text-amber-300', sky: 'border-sky-500/50 bg-sky-500/10 text-sky-300' }[color];
  return (
    <div className={`rounded-2xl border p-4 ${c}`}>
      <p className="font-semibold flex items-center gap-2 mb-2"><I className="h-4 w-4" /> {titulo}</p>
      <ul className="text-sm space-y-1 text-foreground">{children}</ul>
    </div>
  );
}
