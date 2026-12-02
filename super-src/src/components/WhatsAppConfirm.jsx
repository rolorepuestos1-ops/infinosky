import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { MessageCircle, Send } from 'lucide-react';
import { buildPagoMessage, waLink } from '@/lib/whatsapp';

export default function WhatsAppConfirm({ pago }) {
  const [ownerPhone, setOwnerPhone] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const configs = await base44.entities.Config.list('-created_date', 5);
        if (configs[0]) setOwnerPhone(configs[0].owner_telefono || '');
      } catch (e) { /* sin config aún */ }
    })();
  }, []);

  const message = buildPagoMessage({
    cliente_nombre: pago.cliente_nombre,
    cuota_numero: pago.cuota_numero,
    periodo: pago.periodo,
    monto: pago.monto,
    medio_pago: pago.medio_pago,
    fecha: pago.fecha_pago,
  });

  const clientLink = pago.cliente_telefono ? waLink(pago.cliente_telefono, message) : null;

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Enviar confirmación por WhatsApp</p>
      {clientLink ? (
        <a
          href={clientLink}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-medium hover:bg-emerald-600 transition-colors"
        >
          <MessageCircle className="h-4 w-4" /> Enviar al cliente
        </a>
      ) : (
        <p className="text-xs text-muted-foreground/70 py-1">El cliente no tiene teléfono cargado.</p>
      )}
      {ownerPhone ? (
        <a
          href={waLink(ownerPhone, message)}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
        >
          <Send className="h-4 w-4" /> Enviar al dueño
        </a>
      ) : (
        <p className="text-xs text-muted-foreground/70 py-1">Configurá el teléfono del dueño en Configuración.</p>
      )}
    </div>
  );
}