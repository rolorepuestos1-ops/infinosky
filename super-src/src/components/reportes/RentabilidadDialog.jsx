import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import { formatCurrency, todayISO, kilos } from '@/lib/format';
const ayerISO = () => { const x = new Date(); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

const margenColor = (m) => (m == null ? 'text-muted-foreground' : m >= 35 ? 'text-emerald-400' : m >= 20 ? 'text-amber-400' : 'text-rose-400');

function Tabla({ filas, limite = 25 }) {
  const [todos, setTodos] = useState(false);
  if (!filas?.length) return <p className="text-xs text-muted-foreground py-4 text-center">Sin ventas en el período.</p>;
  const ver = todos ? filas : filas.slice(0, limite);
  const max = Math.max(...filas.map((f) => f.venta), 1);
  return (
    <div className="space-y-1.5">
      {ver.map((f, i) => (
        <div key={i} className="rounded-lg border border-border p-2 min-w-0">
          <div className="flex justify-between gap-2 text-xs min-w-0">
            <span className="font-semibold break-words min-w-0">{i + 1}. {f.nombre}{f.marca ? <span className="text-muted-foreground font-normal"> · {f.marca}</span> : ''}</span>
            <span className="shrink-0 font-bold">{formatCurrency(f.venta)}</span>
          </div>
          <div className="h-1.5 rounded bg-muted my-1"><div className="h-1.5 rounded bg-sky-500" style={{ width: `${(f.venta / max) * 100}%` }} /></div>
          <div className="flex justify-between text-[11px] text-muted-foreground">
            <span>{f.kg ? `${kilos(f.unidades)} kg` : `${f.unidades.toLocaleString('es-AR', { maximumFractionDigits: 3 })} u.`}{f.stock != null ? ` · stock ${f.stock.toLocaleString('es-AR', { maximumFractionDigits: 3 })}` : ''}</span>
            <span>Ganancia {formatCurrency(f.ganancia)} · <b className={margenColor(f.margen)}>{f.margen == null ? 'sin costo' : `${f.margen}%`}</b></span>
          </div>
        </div>
      ))}
      {filas.length > limite && <button type="button" onClick={() => setTodos(!todos)} className="w-full rounded-lg border border-border py-2 text-xs">{todos ? 'Ver menos' : `Ver todos (${filas.length})`}</button>}
    </div>
  );
}

// Dónde se gana: margen por marca y rubro, lo más vendido y el stock parado
export default function RentabilidadDialog({ open, onOpenChange, onVerArticulo }) {
  const [dias, setDias] = useState(30);
  const [dia, setDia] = useState(''); // un día puntual (hoy, ayer o el que elija)
  const [muertoDias, setMuertoDias] = useState(90);
  const [tab, setTab] = useState('marcas');
  const [d, setD] = useState(null);
  const [estado, setEstado] = useState('');

  useEffect(() => {
    if (!open) return;
    setD(null); setEstado('Calculando…');
    base44.functions.invoke('reporteRentabilidad', dia ? { desde: dia, hasta: dia, muerto_dias: muertoDias } : { dias, muerto_dias: muertoDias }, { onEstado: (t) => t && setEstado(t) })
      .then((r) => setD(r.data)).catch((e) => setEstado(e.message));
  }, [open, dias, dia, muertoDias]);
  useEffect(() => { if (dia) setTab('articulos'); }, [dia]);

  const t = d?.total;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>💹 Dónde se gana</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {[['hoy', 'Hoy'], ['ayer', 'Ayer'], [7, '7 días'], [30, 'Último mes'], [90, '3 meses'], [365, 'Año']].map(([v, l]) => {
              const activo = v === 'hoy' ? dia === todayISO() : v === 'ayer' ? dia === ayerISO() : !dia && dias === v;
              return <button key={v} type="button" onClick={() => { if (v === 'hoy') setDia(todayISO()); else if (v === 'ayer') setDia(ayerISO()); else { setDia(''); setDias(v); } }}
                className={`rounded-lg py-1.5 text-xs ${activo ? 'bg-sky-600 text-white' : 'bg-muted text-muted-foreground'}`}>{l}</button>;
            })}
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">Un día puntual:
            <input type="date" value={dia} max={todayISO()} onChange={(e) => setDia(e.target.value)} className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground" />
            {dia && <span className="text-foreground font-medium">{dia.split('-').reverse().join('/')}</span>}
          </label>
          {!d ? <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {estado}</p> : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-border p-2.5"><p className="text-[10px] uppercase text-muted-foreground">Vendido</p><p className="text-base font-bold">{formatCurrency(t.venta)}</p><p className="text-[10px] text-muted-foreground">{t.ventas} ventas</p></div>
                <div className="rounded-xl border border-border p-2.5"><p className="text-[10px] uppercase text-muted-foreground">Ganancia</p><p className="text-base font-bold text-emerald-400">{formatCurrency(t.ganancia)}</p></div>
                <div className="rounded-xl border border-border p-2.5"><p className="text-[10px] uppercase text-muted-foreground">Margen</p><p className={`text-base font-bold ${margenColor(t.margen)}`}>{t.margen == null ? '—' : `${t.margen}%`}</p></div>
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-2.5"><p className="text-[10px] uppercase text-rose-300">Plata parada</p><p className="text-base font-bold text-rose-300">{formatCurrency(d.muerto_capital)}</p><p className="text-[10px] text-muted-foreground">de {formatCurrency(d.capital_stock)} en stock</p></div>
              </div>
              {t.venta > t.venta_con_costo + 1 && <p className="text-[11px] text-amber-400">Hay ventas de artículos sin costo cargado ({formatCurrency(t.venta - t.venta_con_costo)}): no entran en el cálculo de ganancia y margen.</p>}

              <div className="grid grid-cols-4 gap-1.5">
                {[['marcas', 'Por marca'], ['rubros', 'Por categoría'], ['articulos', 'Más vendidos'], ['muerto', `Parado (${d.muerto_cantidad})`]].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg py-2 text-[11px] font-semibold ${tab === k ? (k === 'muerto' ? 'bg-rose-600 text-white' : 'bg-primary text-primary-foreground') : 'bg-muted text-muted-foreground'}`}>{l}</button>
                ))}
              </div>

              {tab === 'marcas' && <Tabla filas={d.marcas} />}
              {tab === 'rubros' && <Tabla filas={d.rubros} />}
              {tab === 'articulos' && <>{d.articulos_cantidad > 0 && <p className="text-[11px] text-muted-foreground">{d.articulos_cantidad} {d.articulos_cantidad === 1 ? 'producto distinto vendido' : 'productos distintos vendidos'}, de mayor a menor plata.</p>}<Tabla filas={d.articulos} /></>}
              {tab === 'muerto' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">Sin movimiento hace más de</span>
                    {[60, 90, 180, 365].map((v) => (
                      <button key={v} type="button" onClick={() => setMuertoDias(v)} className={`rounded px-2 py-1 ${muertoDias === v ? 'bg-rose-600 text-white' : 'bg-muted'}`}>{v} días</button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">Artículos con stock que no se vendieron ni entraron en ese tiempo. Es plata inmovilizada: conviene hacer promoción, devolverlos o no volver a comprarlos.</p>
                  {d.muerto.length === 0 ? <p className="text-xs text-emerald-400 py-3 text-center">¡No hay stock parado! 👏</p> : d.muerto.map((m) => (
                    <button key={m.id} type="button" onClick={() => onVerArticulo?.(m)} className="w-full text-left rounded-lg border border-border p-2 hover:bg-muted/40 min-w-0">
                      <div className="flex justify-between gap-2 text-xs min-w-0">
                        <span className="font-semibold break-words min-w-0">{m.codigo} · {m.marca}</span>
                        <span className="shrink-0 font-bold text-rose-300">{formatCurrency(m.valor)}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground break-words">{m.nombre}</p>
                      <p className="text-[10px] text-muted-foreground">{m.cantidad} u. · venta {formatCurrency(m.precio_venta)} · {m.ultimo ? `último movimiento ${new Date(m.ultimo + 'T12:00').toLocaleDateString('es-AR')}` : 'nunca se vendió'}</p>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
