import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Images } from 'lucide-react';

// Busca la foto de todos los productos con código de barras que todavía no tienen (para el catálogo).
// Sirve también para medir cuántos productos del súper tienen foto en las bases.
export default function FotosDialog({ open, onClose, onTermino }) {
  const [estado, setEstado] = useState(null); // { revisados, encontradas, total }
  const [corriendo, setCorriendo] = useState(false);
  const [error, setError] = useState('');
  const [goupc, setGoupc] = useState(false); const [clave, setClave] = useState('');
  const parar = useRef(false);
  useEffect(() => {
    if (!open) return;
    setEstado(null); setError(''); setClave('');
    base44.functions.invoke('fotoConfig', {}).then((r) => setGoupc(r.data.goupc)).catch(() => {});
  }, [open]);

  const empezar = async () => {
    setError(''); setCorriendo(true); parar.current = false;
    let acum = { revisados: 0, encontradas: 0, total: null };
    try {
      for (;;) {
        const r = (await base44.functions.invoke('fotoCompletar', {})).data;
        acum = { revisados: acum.revisados + r.revisados, encontradas: acum.encontradas + r.encontradas, total: acum.total ?? r.pendientes };
        setEstado({ ...acum });
        if (!r.quedan || !r.revisados || parar.current) break;
      }
      onTermino?.();
    } catch (e) { setError(e.message); } finally { setCorriendo(false); }
  };
  const guardarClave = async () => {
    try { const r = await base44.functions.invoke('fotoConfig', { goupc_clave: clave }); setGoupc(r.data.goupc); setClave(''); } catch (e) { setError(e.message); }
  };
  const pct = estado?.revisados ? Math.round(estado.encontradas / estado.revisados * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !corriendo && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Images className="h-5 w-5" /> Fotos de los productos</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Busca sola la foto de cada producto con código de barras que no tiene. Primero en las bases libres (Open Food Facts){goupc ? ' y después en Go-UPC' : ''}. Lo que no aparezca se le saca foto con el celular desde Cargar o Editar.</p>
        {estado && (
          <div className="rounded-xl bg-muted/50 p-3 text-sm space-y-1">
            <p>Revisados <b>{estado.revisados}</b>{estado.total != null ? ` de ${estado.total}` : ''}</p>
            <p>Con foto encontrada: <b>{estado.encontradas}</b> ({pct}%)</p>
            {estado.total != null && <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary" style={{ width: `${Math.min(100, estado.revisados / Math.max(1, estado.total) * 100)}%` }} /></div>}
          </div>
        )}
        {error && <p className="text-sm text-rose-500">{error}</p>}
        {corriendo
          ? <Button variant="outline" onClick={() => { parar.current = true; }} className="gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Buscando… (tocá para frenar)</Button>
          : <Button onClick={empezar}>{estado ? 'Seguir buscando' : 'Buscar fotos'}</Button>}
        <div className="border-t border-border pt-3 space-y-2">
          <p className="text-xs text-muted-foreground">Go-UPC (base paga, opcional): {goupc ? 'clave cargada ✓' : 'sin clave'}. Con la clave de prueba se mide cuántos productos encuentra antes de pagar.</p>
          <div className="flex gap-2"><Input value={clave} onChange={(e) => setClave(e.target.value)} placeholder="Clave de Go-UPC" /><Button variant="outline" onClick={guardarClave} disabled={!clave.trim()}>Guardar</Button></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
