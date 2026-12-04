import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/format';
import { waLink } from '@/lib/whatsapp';
import { MessageCircle, Download, Printer } from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { marca } from '@/lib/rubro';

export default function ReciboDialog({ open, onOpenChange, recibo }) {
  const ref = useRef(null);
  // El recibo sale con el nombre y la dirección del súper (Configuración)
  const [cfg, setCfg] = useState(null);
  useEffect(() => { if (open) base44.entities.Config.list('-created_date', 1).then((r) => setCfg(r?.[0] || null)).catch(() => {}); }, [open]);
  const comercio = cfg?.empresa_nombre || marca();

  const message = recibo
    ? [
        `*${comercio}*`,
        `*${recibo.tipo}*`,
        '',
        `N°: ${recibo.numero}`,
        `Fecha: ${formatDate(recibo.fecha)}`,
        `Cliente: ${recibo.cliente}`,
        '',
        ...recibo.detalle.map((d) => `${d.label}: ${d.value}`),
        '',
        `Monto abonado: ${formatCurrency(recibo.monto)}`,
        recibo.saldoRestante != null && recibo.saldoRestante > 0
          ? `Saldo restante: ${formatCurrency(recibo.saldoRestante)}`
          : '',
        '',
        'Gracias por su pago.',
      ].filter(Boolean).join('\n')
    : '';

  const waUrl = recibo?.cliente_telefono ? waLink(recibo.cliente_telefono, message) : null;

  const descargarPDF = async () => {
    const el = ref.current;
    if (!el) return;
    try {
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff' });
      const img = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW = pageW - 20;
      const imgH = (canvas.height * imgW) / canvas.width;
      const y = Math.max(10, (pageH - imgH) / 2);
      pdf.addImage(img, 'PNG', 10, y, imgW, Math.min(imgH, pageH - 20));
      pdf.save(`${recibo.numero}.pdf`);
    } catch (e) {
      alert('No se pudo generar el PDF: ' + e.message);
    }
  };

  const imprimir = () => {
    const el = ref.current;
    if (!el) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(
      `<html><head><title>${recibo.numero}</title></head><body style="margin:0;padding:24px;font-family:ui-sans-serif,system-ui,sans-serif">${el.outerHTML}</body></html>`
    );
    w.document.close();
    w.focus();
    w.print();
  };

  if (!recibo) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{recibo.tipo}</DialogTitle>
        </DialogHeader>

        <div
          ref={ref}
          className="bg-white text-slate-900 rounded-xl p-5 border border-slate-200"
        >
          <div className="text-center mb-4">
            <p className="text-lg font-bold">{comercio}</p>
            {cfg?.direccion && <p className="text-xs text-slate-500">{cfg.direccion}</p>}
            <p className="text-sm font-semibold mt-2 uppercase tracking-wide">{recibo.tipo}</p>
          </div>

          <div className="border-t border-b border-slate-200 py-3 space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">N° de comprobante</span>
              <span className="font-medium">{recibo.numero}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Fecha</span>
              <span className="font-medium">{formatDate(recibo.fecha)}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Cliente</span>
              <span className="font-medium text-right">{recibo.cliente}</span>
            </div>
          </div>

          <div className="py-3 space-y-1.5 text-sm">
            {recibo.detalle.map((d, i) => (
              <div key={i} className="flex justify-between gap-3">
                <span className="text-slate-500">{d.label}</span>
                <span className="font-medium text-right">{d.value}</span>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="flex justify-between text-base">
              <span className="font-semibold">Total abonado</span>
              <span className="font-bold">{formatCurrency(recibo.monto)}</span>
            </div>
            {recibo.saldoRestante != null && recibo.saldoRestante > 0 && (
              <div className="flex justify-between text-sm mt-1">
                <span className="text-slate-500">Saldo restante</span>
                <span className="font-medium">{formatCurrency(recibo.saldoRestante)}</span>
              </div>
            )}
          </div>

          {recibo.facturada ? (
            <p className="text-[11px] text-slate-400 text-center mt-4">
              Comprobante fiscal — {recibo.tipo}
            </p>
          ) : (
            <p className="text-[11px] text-slate-400 text-center mt-4">
              Este comprobante no es válido como factura fiscal.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {waUrl ? (
            <a href={waUrl} target="_blank" rel="noreferrer">
              <Button className="w-full gap-2 bg-emerald-500 hover:bg-emerald-600 text-white">
                <MessageCircle className="h-4 w-4" /> Enviar por WhatsApp
              </Button>
            </a>
          ) : (
            <Button disabled className="w-full gap-2">
              <MessageCircle className="h-4 w-4" /> Sin teléfono del cliente
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={descargarPDF} className="gap-2">
              <Download className="h-4 w-4" /> PDF
            </Button>
            <Button variant="outline" onClick={imprimir} className="gap-2">
              <Printer className="h-4 w-4" /> Imprimir
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}