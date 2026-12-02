import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { formatCurrency, monthLabel, vencimientoCuota, formatVencimiento } from '@/lib/format';
import { waLink, buildRecordatorioCuotaVenceHoy } from '@/lib/whatsapp';
import { getEliminadosIds } from '@/lib/eliminados';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { AlertTriangle, MessageCircle } from 'lucide-react';

// Calcula días respecto al vencimiento: negativo = vencida (atraso), positivo = por vencer
function diasVencimiento(cuota, venta) {
  if (!cuota.periodo) return null;
  const vencDate = vencimientoCuota(cuota.periodo, venta?.vencimiento_dia);
  if (!vencDate) return null;
  return Math.ceil((vencDate.getTime() - Date.now()) / 86400000);
}

export default function AlertaCuotas() {
  const [alertas, setAlertas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [cuotas, ventas, elimVentas] = await Promise.all([
          base44.entities.Cuota.list('-created_date', 20000),
          base44.entities.Venta.list('-created_date', 20000),
          getEliminadosIds('venta'),
        ]);
        const ventaMap = Object.fromEntries(ventas.map((v) => [v.id, v]));
        const nowYM = (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        })();

        const items = cuotas
          .filter((c) => c.estado === 'pendiente' && !elimVentas.has(c.venta_id))
          .map((c) => {
            const v = ventaMap[c.venta_id];
            const dias = diasVencimiento(c, v);
            const vencida = c.periodo && c.periodo < nowYM;
            const porVencer = dias !== null && dias >= 0 && dias <= 5;
            return { cuota: c, venta: v, dias, vencida, porVencer };
          })
          .filter((it) => it.vencida || it.porVencer)
          .sort((a, b) => (a.dias ?? 999) - (b.dias ?? 999));

        setAlertas(items);
        if (items.length > 0) setOpen(true);
      } catch (e) {
        console.error('Error cargando alertas de cuotas', e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const enviarRecordatorio = async (item) => {
    const { cuota, venta } = item;
    let telefono = '';
    try {
      if (venta?.cliente_id) {
        const cli = await base44.entities.Cliente.get(venta.cliente_id);
        telefono = cli?.telefono || '';
      }
    } catch (e) {}
    if (!telefono) { alert('El cliente no tiene teléfono de WhatsApp cargado'); return; }
    const fechaVenc = formatVencimiento(cuota.periodo, venta?.vencimiento_dia);
    const msg = buildRecordatorioCuotaVenceHoy({
      cliente_nombre: venta?.cliente_nombre || '',
      cuota_numero: cuota.numero,
      monto: cuota.monto,
      fecha_vencimiento: fechaVenc,
      vehiculo: venta?.vehiculo_descripcion || '',
    });
    window.open(waLink(telefono, msg), '_blank');
  };

  if (loading || alertas.length === 0) return null;

  const vencidas = alertas.filter((a) => a.vencida).length;
  const porVencer = alertas.filter((a) => a.porVencer).length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-400">
            <AlertTriangle className="h-5 w-5" />
            Alertas de cuotas
          </DialogTitle>
        </DialogHeader>

        <div className="py-1 space-y-3 max-h-[60vh] overflow-y-auto">
          <p className="text-xs text-muted-foreground">
            Tenés <span className="font-semibold text-rose-400">{vencidas} vencida{vencidas !== 1 ? 's' : ''}</span>
            {' y '}<span className="font-semibold text-amber-400">{porVencer} por vencer</span> en los próximos 5 días.
          </p>

          {alertas.map((item) => {
            const { cuota, venta, dias, vencida } = item;
            const textoDias = vencida
              ? `${Math.abs(dias)} día${Math.abs(dias) !== 1 ? 's' : ''} de atraso`
              : dias === 0
                ? 'Vence hoy'
                : `Vence en ${dias} día${dias !== 1 ? 's' : ''}`;
            return (
              <div
                key={cuota.id}
                className={`rounded-xl border p-3 ${
                  vencida ? 'border-rose-500/40 bg-rose-500/5' : 'border-amber-500/40 bg-amber-500/5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {venta?.cliente_nombre || '—'}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {venta?.vehiculo_descripcion || '—'}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Cuota #{cuota.numero} · {monthLabel(cuota.periodo)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-foreground">{formatCurrency(cuota.monto)}</p>
                    <span className={`text-[11px] font-medium ${vencida ? 'text-rose-400' : 'text-amber-400'}`}>
                      {textoDias}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => enviarRecordatorio(item)}
                  className="w-full mt-2.5 h-8 text-xs gap-1.5 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/10"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Enviar recordatorio por WhatsApp
                </Button>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button onClick={() => setOpen(false)} className="w-full gap-2">
            Entendido / Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}