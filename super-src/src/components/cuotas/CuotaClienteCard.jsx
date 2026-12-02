import { useState } from 'react';
import { formatCurrency, formatDate, monthLabel } from '@/lib/format';
import { Button } from '@/components/ui/button';
import {
  CheckCircle2, MessageCircle, FileText, Pencil, Trash2, ChevronDown, Car,
} from 'lucide-react';

export default function CuotaClienteCard({ grupo, onCobrar, onWhatsApp, onRecibo, onCorregir, onEliminar, onAnular }) {
  const [expandido, setExpandido] = useState(false);
  const { venta, saldoPendiente, cantidadPendiente, totalCuotas, cuotasVisibles } = grupo;

  return (
    <div className={`rounded-xl border bg-card overflow-hidden ${cantidadPendiente > 0 ? 'border-border' : 'border-emerald-500/25'}`}>
      <button
        type="button"
        onClick={() => setExpandido((v) => !v)}
        className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-muted/30 transition-colors"
      >
        <div className="h-9 w-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
          <Car className="h-4 w-4 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground truncate">
            {venta?.cliente_nombre || 'Cliente sin nombre'}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {venta?.vehiculo_descripcion || '—'}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-bold text-foreground tabular-nums">{formatCurrency(saldoPendiente)}</p>
          <p className="text-[11px] text-muted-foreground">
            {cantidadPendiente > 0
              ? `${cantidadPendiente} cuota${cantidadPendiente === 1 ? '' : 's'} pendiente${cantidadPendiente === 1 ? '' : 's'}`
              : 'Sin cuotas pendientes'}
          </p>
        </div>
        <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${expandido ? 'rotate-180' : ''}`} />
      </button>

      {expandido && (
        <div className="border-t border-border divide-y divide-border/60">
          {cuotasVisibles.length === 0 ? (
            <p className="text-sm text-muted-foreground/70 text-center py-4">Sin cuotas para mostrar</p>
          ) : (
            cuotasVisibles.map((c) => (
              <div key={c.id} className={`flex items-center justify-between gap-3 p-3 ${c.vencida ? 'bg-rose-500/5' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-foreground">Cuota #{c.numero}</p>
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${c.estado === 'pagada' ? 'bg-emerald-500/15 text-emerald-400' : c.vencida ? 'bg-rose-500/15 text-rose-400' : 'bg-amber-500/15 text-amber-400'}`}>
                      {c.estado === 'pagada' ? 'Pagada' : c.vencida ? 'Vencida' : 'Pendiente'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{monthLabel(c.periodo)}</p>
                  {c.estado === 'pagada' && <p className="text-[11px] text-emerald-400 mt-0.5">{formatDate(c.fecha_pago)} · {c.medio_pago}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold text-foreground">{formatCurrency(c.monto)}</p>
                  {c.estado === 'pendiente' && (
                    <div className="flex gap-1 mt-1 justify-end">
                      <Button size="sm" onClick={() => onCobrar(c)} className="h-7 text-xs gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Cobrar
                      </Button>
                      <Button size="sm" variant="outline" disabled={!c.waHabilitado} onClick={() => onWhatsApp(c)} className="h-7 text-xs gap-1 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/10 disabled:opacity-40 disabled:text-muted-foreground disabled:border-border disabled:hover:bg-transparent disabled:cursor-not-allowed">
                        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                      </Button>
                    </div>
                  )}
                  {c.estado === 'pagada' && (
                    <div className="flex gap-1 mt-1 justify-end">
                      <Button size="sm" variant="outline" onClick={() => onRecibo(c)} className="h-7 text-xs gap-1">
                        <FileText className="h-3.5 w-3.5" /> Recibo
                      </Button>
                      {onAnular && <Button size="sm" variant="ghost" onClick={() => onAnular(c)} className="h-7 text-xs text-muted-foreground" title="El cobro se cargó por error">Anular cobro</Button>}
                    </div>
                  )}
                  <div className="flex gap-1 mt-1 justify-end">
                    <button onClick={() => onCorregir(c)} className="flex items-center justify-center gap-1 h-7 px-2 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                      <Pencil className="h-3 w-3" /> Corregir
                    </button>
                    <button onClick={() => onEliminar(c)} className="flex items-center justify-center gap-1 h-7 px-2 rounded-lg text-rose-400 hover:bg-rose-500/10 text-xs font-medium">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}