import { marca } from '@/lib/rubro';
export const buildPagoMessage = (data) => {
  return [
    '✅ *Pago de cuota confirmado*',
    '',
    `Cliente: ${data.cliente_nombre}`,
    `Cuota #${data.cuota_numero} — ${data.periodo}`,
    `Monto: ${data.monto}`,
    `Medio de pago: ${data.medio_pago}`,
    `Fecha: ${data.fecha}`,
    '',
    'Gracias por su pago.',
  ].join('\n');
};

export const waLink = (phone, message) => {
  const clean = (phone || '').replace(/[^0-9]/g, '');
  return `https://wa.me/${clean}?text=${encodeURIComponent(message)}`;
};

export const buildRecordatorioCuotaVenceHoy = ({ cliente_nombre, cuota_numero, monto, fecha_vencimiento, vehiculo }) => {
  const montoFmt = Number(monto || 0).toLocaleString('es-AR');
  return [
    `¡Hola ${cliente_nombre || ''}! ¿Cómo estás? 🙂 Te escribimos de ${marca()}.`,
    '',
    'Pasamos a recordarte el vencimiento de tu cuota:',
    `• Cuota N°: ${cuota_numero}`,
    `• Fecha límite de pago: ${fecha_vencimiento || '—'}`,
    `• Monto: $${montoFmt}`,
    `• Vehículo: ${vehiculo || '—'}`,
    '',
    'Comunicate con nosotros para coordinar el pago o enviarnos el comprobante. ¡Muchas gracias!',
  ].join('\n');
};

export const buildRecordatorioMessage = (data) => {
  const lineas = [
    `🔔 *Recordatorio de pago*`,
    '',
    `Hola ${data.cliente_nombre}, te recordamos que tenés cuotas pendientes de tu plan:`,
    '',
    ...data.pendientes.map((c) => `• Cuota #${c.numero} — ${c.periodo}: ${c.monto}`),
    '',
    `Total pendiente: ${data.total}`,
    '',
    'Comunicate con nosotros para coordinar el pago. ¡Gracias!',
  ];
  return lineas.join('\n');
};
// Link de WhatsApp con el mensaje listo (números de Argentina: agrega 549 y saca el 0 y el 15)
export function linkWhatsApp(tel, texto) {
  let n = String(tel || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = n.slice(1);
  if (n && !n.startsWith('54')) {
    // 0341 15 555-1234 → 341 555 1234
    n = n.replace(/^(\d{2,4})15(\d{6,8})$/, '$1$2');
    n = '549' + n;
  }
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : `https://wa.me/?text=${encodeURIComponent(texto)}`;
}
