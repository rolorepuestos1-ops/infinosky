import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ReciboDialog from '@/components/ReciboDialog';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { canSeeGanancias } from '@/lib/permissions';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { nombreMedio } from '@/components/MedioPago';
import { linkWhatsApp } from '@/lib/whatsapp';
import { FileText, Loader2, MessageCircle, Search, ShoppingCart, User, ScanLine, Ban } from 'lucide-react';
import { useComercio } from '@/lib/comercio';

const dia = (n) => { const d = new Date(todayISO() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const inicioMes = () => todayISO().slice(0, 8) + '01';
const RANGOS = [
  ['hoy', 'Hoy', () => [todayISO(), todayISO()]],
  ['ayer', 'Ayer', () => [dia(-1), dia(-1)]],
  ['7', 'Últimos 7 días', () => [dia(-6), todayISO()]],
  ['mes', 'Este mes', () => [inicioMes(), todayISO()]],
  ['30', 'Últimos 30 días', () => [dia(-29), todayISO()]],
];

// Ventas de la casa de repuestos: a quién se le vendió, qué, cuánto, cómo pagó y quién la hizo
// "35 - Costeleta" con 1.28 → "1,280 kg Costeleta"; "Yerba" con 3 → "3 × Yerba"
const lineaTxt = (i) => {
  const nom = String(i.nombre || '').replace(/^\d{1,6} - /, '');
  const c = Number(i.cantidad) || 0;
  if (!Number.isInteger(c)) return `${c.toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg ${nom}`;
  return c !== 1 ? `${c} × ${nom}` : nom;
};

export default function VentasRepuestos() {
  const comercio = useComercio();
  const { user } = useAuth();
  const verGanancias = canSeeGanancias(user);
  const [rango, setRango] = useState('hoy');
  const [desde, setDesde] = useState(todayISO());
  const [hasta, setHasta] = useState(todayISO());
  const [q, setQ] = useState('');
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [recibo, setRecibo] = useState(null);
  const isAdmin = user?.role === 'admin';
  // Anular: la mercadería vuelve al stock y la plata sale de la caja (queda registrado quién y por qué)
  const anular = async (v) => {
    const motivo = prompt(`Anular la venta de ${formatCurrency(v.total)} del ${formatDate(v.fecha)} ${v.hora || ''}.\n\nLos productos vuelven al stock y se registra la salida de la plata en la caja de hoy.\n\nMotivo:`, '');
    if (motivo === null) return;
    if (!motivo.trim()) { alert('Escribí el motivo'); return; }
    try {
      const r = (await base44.functions.invoke('stockVentaAnular', { venta_id: v.venta_id, motivo: motivo.trim() })).data;
      const nc = r?.nota_credito;
      if (nc?.cae) alert(`Venta anulada. Se hizo la Nota de Crédito ${nc.letra} ${String(nc.pv).padStart(5, '0')}-${String(nc.numero).padStart(8, '0')} (CAE ${nc.cae}).`);
      else if (nc?.pendiente) alert('Venta anulada. ARCA no respondió: la Nota de Crédito queda pendiente y se hace sola.');
      cargar();
    }
    catch (e) { alert(e.message); }
  };

  const cargar = async () => {
    setCargando(true); setError('');
    try { const r = await base44.functions.invoke('stockVentasLista', { desde, hasta, q }); setDatos(r.data); }
    catch (e) { setError(e.message); } finally { setCargando(false); }
  };
  useEffect(() => { const t = setTimeout(cargar, q ? 350 : 0); return () => clearTimeout(t); }, [desde, hasta, q]);

  const elegirRango = (k) => { const r = RANGOS.find((x) => x[0] === k); setRango(k); if (r) { const [a, b] = r[2](); setDesde(a); setHasta(b); } };
  const pagoTexto = (v) => (v.pagos || []).map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + ') || nombreMedio(v.medio_pago);

  const verRecibo = (v) => setRecibo({
    tipo: 'Comprobante de venta', numero: `REP-${String(v.id).replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase()}`, fecha: v.fecha,
    cliente: v.cliente, cliente_telefono: v.telefono || '', negocio: 'repuestos',
    detalle: [...v.items.map((i, k) => ({ label: k === 0 ? 'Artículos' : '', value: `${lineaTxt(i)} — ${formatCurrency(i.monto)}` })),
      ...(v.dni ? [{ label: 'DNI/CUIT', value: v.dni }] : []), { label: 'Forma de pago', value: pagoTexto(v) }],
    monto: v.total, saldoRestante: null,
  });
  const mensaje = (v) => [`Hola${v.cliente !== 'Consumidor final' ? ' ' + v.cliente.split(' ')[0] : ''}, te enviamos el detalle de tu compra en ${comercio} (${formatDate(v.fecha)}):`, '',
    ...v.items.map((i) => `• ${lineaTxt(i)}`), '', `*Total: ${formatCurrency(v.total)}*`, `Pago: ${pagoTexto(v)}`, '', '¡Gracias!'].join('\n');

  const medios = useMemo(() => Object.entries(datos?.por_medio || {}).filter(([, m]) => m > 0).sort((a, b) => b[1] - a[1]), [datos]);

  return (
    <div>
      <PageHeader title="Ventas" subtitle="Cada venta: qué se llevó, cuánto, cómo pagó y quién cobró"
        action={<Link to="/caja-rapida"><Button className="gap-2 bg-emerald-600 hover:bg-emerald-500 text-white"><ScanLine className="h-4 w-4" /> Ir a la caja</Button></Link>} />

      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {RANGOS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => elegirRango(k)} className={`px-3 py-1.5 rounded-full text-xs font-medium border ${rango === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{l}</button>
          ))}
          <button type="button" onClick={() => setRango('otro')} className={`px-3 py-1.5 rounded-full text-xs font-medium border ${rango === 'otro' ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>Elegir fechas</button>
        </div>
        {rango === 'otro' && (
          <div className="flex flex-wrap gap-2 items-center text-xs">
            <span className="text-muted-foreground">Desde</span><Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="w-40 h-9" />
            <span className="text-muted-foreground">hasta</span><Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="w-40 h-9" />
          </div>
        )}
        <div className="relative max-w-xl">
          <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente, teléfono, artículo o quién vendió" className="pl-8" />
        </div>

        {datos && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-border bg-card p-3"><p className="text-[11px] text-muted-foreground">Ventas</p><p className="text-xl font-bold">{datos.cantidad}</p></div>
            <div className="rounded-xl border border-border bg-card p-3"><p className="text-[11px] text-muted-foreground">Total vendido</p><p className="text-xl font-bold">{formatCurrency(datos.total)}</p></div>
            {verGanancias && datos.ganancia != null && <div className="rounded-xl border border-border bg-card p-3"><p className="text-[11px] text-muted-foreground">Ganancia (artículos con costo)</p><p className="text-xl font-bold text-emerald-400">{formatCurrency(datos.ganancia)}</p></div>}
            <div className="rounded-xl border border-border bg-card p-3 min-w-0"><p className="text-[11px] text-muted-foreground">Cómo pagaron</p>
              {medios.length ? medios.map(([m, v]) => <p key={m} className="text-xs flex justify-between gap-2"><span>{nombreMedio(m)}</span><b>{formatCurrency(v)}</b></p>) : <p className="text-xs text-muted-foreground">—</p>}
            </div>
          </div>
        )}

        {error && <p className="text-xs text-destructive">{error}</p>}
        {cargando && !datos && <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando ventas…</p>}
        {datos && datos.ventas.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-8 text-center">
            <ShoppingCart className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">{q ? 'No hay ventas que coincidan con la búsqueda.' : 'No hay ventas en estas fechas.'}</p>
          </div>
        )}

        <div className="space-y-2">
          {datos?.ventas.map((v) => (
            <div key={v.id} className={`rounded-xl border bg-card p-3 min-w-0 ${v.anulada ? 'border-rose-500/40 opacity-70' : 'border-border'}`}>
              {v.anulada && <p className="text-xs font-semibold text-rose-400 mb-1">ANULADA{v.anulada_motivo ? ` · ${v.anulada_motivo}` : ''} (no suma en los totales)</p>}
              <div className="flex flex-wrap justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-sm font-bold flex items-center gap-1.5 break-words"><User className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> {v.cliente}</p>
                  <p className="text-[11px] text-muted-foreground break-words">
                    {formatDate(v.fecha)} {v.hora && `· ${v.hora} h`}{v.telefono && ` · ${v.telefono}`}{v.dni && ` · DNI/CUIT ${v.dni}`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Vendió: {v.vendedor || '—'}{v.encargue ? ' · venía de un encargue' : ''}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-lg font-bold">{formatCurrency(v.total)}</p>
                  <p className="text-[11px] text-muted-foreground">{pagoTexto(v)}</p>
                  {verGanancias && v.ganancia != null && <p className="text-[11px] text-emerald-400">Ganancia {formatCurrency(v.ganancia)}{v.sin_costo ? ` (sin contar ${v.sin_costo} sin costo)` : ''}</p>}
                </div>
              </div>
              <div className="mt-2 border-t border-border/60 pt-2 space-y-0.5">
                {v.items.map((i, k) => (
                  <div key={k} className="flex justify-between gap-2 text-xs min-w-0">
                    <span className="break-words min-w-0">{lineaTxt(i)}</span>
                    <span className="shrink-0 text-muted-foreground">{formatCurrency(i.monto)}</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => verRecibo(v)}><FileText className="h-3.5 w-3.5" /> Comprobante</Button>
                {isAdmin && !v.anulada && v.venta_id && !(v.pagos || []).some((x) => x.medio === 'cuenta_corriente') && v.medio_pago !== 'cuenta_corriente' && <Button size="sm" variant="outline" className="h-8 gap-1 text-rose-400" onClick={() => anular(v)}><Ban className="h-3.5 w-3.5" /> Anular</Button>}
                {isAdmin && !v.anulada && ((v.pagos || []).some((x) => x.medio === 'cuenta_corriente') || v.medio_pago === 'cuenta_corriente') && <span className="text-[11px] text-muted-foreground">Fiada: para anularla, devolución en Fiado</span>}
                {v.telefono && <a href={linkWhatsApp(v.telefono, mensaje(v))} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8 gap-1"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</Button></a>}
              </div>
            </div>
          ))}
          {datos && datos.cantidad > datos.ventas.length && <p className="text-xs text-muted-foreground text-center">Se muestran las últimas {datos.ventas.length} de {datos.cantidad}. Achicá las fechas o buscá para ver otras.</p>}
        </div>
      </div>

      <ReciboDialog open={!!recibo} onOpenChange={(o) => !o && setRecibo(null)} recibo={recibo} />
    </div>
  );
}
