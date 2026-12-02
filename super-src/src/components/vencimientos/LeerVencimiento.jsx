import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Camera, Loader2, CheckCircle2, CalendarDays, RotateCcw } from 'lucide-react';

// Foto de la fecha impresa en el envase → la IA la lee → el empleado la confirma (o la corrige).
// Nunca se guarda una fecha que nadie vio.
const fechaLarga = (f) => {
  if (!f) return '';
  const d = new Date(f + 'T12:00:00');
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
};
const diasHasta = (f) => Math.round((new Date(f + 'T12:00:00') - new Date(new Date().toISOString().slice(0, 10) + 'T12:00:00')) / 864e5);

// Achica la foto (las del iPhone pesan 3-5 MB) antes de mandarla
export async function achicar(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

export default function LeerVencimiento({ open, producto, valor, onListo, onClose }) {
  const [etapa, setEtapa] = useState('foto'); // foto | leyendo | confirmar | corregir
  const [fecha, setFecha] = useState(''); const [texto, setTexto] = useState(''); const [error, setError] = useState('');
  const archivo = useRef(null);

  useEffect(() => {
    if (!open) return;
    setError(''); setTexto('');
    if (valor) { setFecha(valor); setEtapa('confirmar'); } else { setFecha(''); setEtapa('foto'); }
  }, [open]);

  const leer = async (file) => {
    if (!file) return;
    setError(''); setEtapa('leyendo');
    try {
      const imagen = await achicar(file);
      const r = (await base44.functions.invoke('vencLeerFoto', { imagen })).data;
      setTexto(r.texto || '');
      if (r.fecha) { setFecha(r.fecha); setEtapa('confirmar'); }
      else { setError(r.texto ? `No encontré la fecha de vencimiento (leí: "${r.texto}"). Sacala más cerca o escribila.` : 'No encontré la fecha. Sacala más cerca y con luz, o escribila.'); setEtapa('corregir'); }
    } catch (e) { setError(e.message || 'No se pudo leer la foto'); setEtapa('corregir'); }
    finally { if (archivo.current) archivo.current.value = ''; }
  };
  const dias = fecha ? diasHasta(fecha) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><CalendarDays className="h-5 w-5" /> Vencimiento</DialogTitle></DialogHeader>
        {producto && <p className="text-sm text-muted-foreground -mt-2 line-clamp-2">{producto}</p>}
        <input ref={archivo} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => leer(e.target.files?.[0])} />

        {etapa === 'foto' && (
          <div className="space-y-3">
            <button type="button" onClick={() => archivo.current?.click()} className="w-full rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 py-8 flex flex-col items-center gap-2">
              <Camera className="h-10 w-10 text-primary" />
              <span className="font-semibold">Sacar foto de la fecha</span>
              <span className="text-xs text-muted-foreground">Bien cerca, que se lea el número</span>
            </button>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setEtapa('corregir')}>Escribirla</Button>
              <Button variant="ghost" className="flex-1" onClick={() => onListo('')}>Sin vencimiento</Button>
            </div>
          </div>
        )}

        {etapa === 'leyendo' && <div className="py-10 flex flex-col items-center gap-3 text-muted-foreground"><Loader2 className="h-8 w-8 animate-spin" /> Leyendo la fecha…</div>}

        {etapa === 'confirmar' && fecha && (
          <div className="space-y-3 text-center">
            <p className="text-3xl font-bold">{fechaLarga(fecha)}</p>
            <p className={`text-sm font-medium ${dias < 0 ? 'text-rose-500' : dias <= 7 ? 'text-amber-500' : 'text-muted-foreground'}`}>
              {dias < 0 ? `¡Ya venció hace ${-dias} día${dias === -1 ? '' : 's'}!` : dias === 0 ? 'Vence hoy' : `Vence en ${dias} día${dias === 1 ? '' : 's'}`}
            </p>
            {texto && <p className="text-xs text-muted-foreground">En el envase dice: "{texto}"</p>}
            <Button className="w-full h-12 text-lg gap-2 bg-emerald-600 hover:bg-emerald-500" onClick={() => onListo(fecha)}><CheckCircle2 className="h-5 w-5" /> Está bien</Button>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setEtapa('corregir')}>Corregir</Button>
              <Button variant="outline" className="flex-1 gap-1" onClick={() => archivo.current?.click()}><RotateCcw className="h-4 w-4" /> Otra foto</Button>
            </div>
          </div>
        )}

        {etapa === 'corregir' && (
          <div className="space-y-3">
            {error && <p className="text-sm text-amber-600">{error}</p>}
            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-12 text-lg" />
            <Button className="w-full h-11" disabled={!fecha} onClick={() => onListo(fecha)}>Guardar fecha</Button>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1 gap-1" onClick={() => archivo.current?.click()}><Camera className="h-4 w-4" /> Sacar foto</Button>
              <Button variant="ghost" className="flex-1" onClick={() => onListo('')}>Sin vencimiento</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
