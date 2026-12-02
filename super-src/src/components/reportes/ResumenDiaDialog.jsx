import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, MessageCircle, Copy, Mail } from 'lucide-react';
import { todayISO } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';

// Resumen del día para el dueño: ventas, ganancia, caja, gastos, encargues y presupuestos. Por WhatsApp o por correo.
export default function ResumenDiaDialog({ open, onOpenChange }) {
  const { user } = useAuth();
  const esDueno = user?.role === 'admin';
  const [fecha, setFecha] = useState(todayISO());
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [tel, setTel] = useState('');

  const cargar = async (extra = {}) => {
    setError('');
    try { const r = await base44.functions.invoke('reporteResumenDia', { fecha, ...extra }); setDatos(r.data); } catch (e) { setError(e.message); }
  };
  useEffect(() => { if (open) { setDatos(null); cargar(); } }, [open, fecha]);
  useEffect(() => { if (open) base44.entities.Config.list('-created_date', 1).then((r) => setTel(r?.[0]?.owner_telefono || '')).catch(() => {}); }, [open]);

  const negrita = (t) => t.split(/(\*[^*]+\*)/g).map((p, i) => (p.startsWith('*') && p.endsWith('*') ? <b key={i}>{p.slice(1, -1)}</b> : p));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>📊 Resumen del día</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="w-44" />
          {error && <p className="text-xs text-destructive">{error}</p>}
          {!datos ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
            <>
              <div className="rounded-xl border border-border bg-muted/30 p-3 text-sm whitespace-pre-wrap break-words leading-relaxed">
                {datos.texto.split('\n').map((l, i) => <div key={i}>{l ? negrita(l) : ' '}</div>)}
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={linkWhatsApp(tel, datos.texto)} target="_blank" rel="noreferrer"><Button className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"><MessageCircle className="h-4 w-4" /> Mandar por WhatsApp</Button></a>
                <Button variant="outline" className="gap-2" onClick={() => navigator.clipboard?.writeText(datos.texto).then(() => alert('Copiado'))}><Copy className="h-4 w-4" /> Copiar</Button>
              </div>
              {!tel && <p className="text-[11px] text-muted-foreground">Cargá tu teléfono en Configuración (dueño / WhatsApp) para que se abra directo tu chat.</p>}
              {esDueno && (
                <label className="flex items-start gap-2 text-xs rounded-xl border border-border p-3">
                  <input type="checkbox" checked={!!datos.correo_activo} onChange={(e) => cargar({ correo_activo: e.target.checked })} className="mt-0.5" />
                  <span><Mail className="h-3.5 w-3.5 inline mr-1" />Recibir este resumen por correo todas las noches (a partir de las 21 hs, en el correo con el que entrás a la app). Si no te llega, revisá la carpeta de spam la primera vez.</span>
                </label>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
