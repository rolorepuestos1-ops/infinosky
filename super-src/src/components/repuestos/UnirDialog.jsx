import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Search } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { listaProveedores } from '@/components/repuestos/PreciosProveedor';

// Unir a mano dos artículos que son el mismo repuesto escrito distinto por cada proveedor
export default function UnirDialog({ repuesto, onClose, onUnido }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!repuesto) return;
    // Para empezar, busca el mismo número sin letras de prefijo ni sufijo (ej: "VKMA 01000 A" → "01000")
    const num = (String(repuesto.codigo || '').match(/\d[\d.\-/ ]*\d|\d/) || [''])[0].trim();
    setQ(num || repuesto.nombre?.split(' ').slice(0, 3).join(' ') || '');
    setError('');
  }, [repuesto]);

  useEffect(() => {
    if (!repuesto || q.trim().length < 2) { setRes([]); return; }
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await base44.functions.invoke('stockBuscar', { q, limite: 40 });
        const l = r.data.exacto ? [r.data.exacto] : r.data.resultados;
        setRes(l.filter((x) => x.id !== repuesto.id));
      } catch (e) { setRes([]); } finally { setBuscando(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q, repuesto]);

  const unir = async (otro) => {
    if (!window.confirm(`¿Unir estos dos como el MISMO repuesto?\n\n1) ${repuesto.codigo} · ${repuesto.marca}\n2) ${otro.codigo} · ${otro.marca}\n\nQueda un solo artículo con el precio de cada proveedor.`)) return;
    setTrabajando(true); setError('');
    try {
      await base44.functions.invoke('stockUnir', { id: repuesto.id, con: otro.id });
      onUnido?.(); onClose();
    } catch (e) { setError(e.message); } finally { setTrabajando(false); }
  };

  return (
    <Dialog open={!!repuesto} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader><DialogTitle>Unir con el mismo repuesto de otro proveedor</DialogTitle></DialogHeader>
        {repuesto && (
          <div className="space-y-3">
            <div className="rounded-lg bg-muted/40 p-2 text-xs">
              <p className="font-semibold">{repuesto.codigo} · {repuesto.marca}</p>
              <p className="text-muted-foreground break-words">{repuesto.nombre}</p>
              <p className="text-muted-foreground">{listaProveedores(repuesto).map((x) => `${x.proveedor} ${formatCurrency(x.costo)}`).join(' · ')}</p>
            </div>
            <p className="text-xs text-muted-foreground">Buscá cómo lo escribe el otro proveedor (código o descripción) y tocá <b>"Es el mismo"</b>.</p>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" placeholder="Código o descripción" />
            </div>
            {buscando && <p className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Buscando…</p>}
            <div className="space-y-2">
              {res.map((x) => (
                <div key={x.id} className="rounded-lg border border-border p-2 flex items-center gap-2 min-w-0">
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-semibold">{x.codigo} · {x.marca}</p>
                    <p className="text-muted-foreground break-words">{x.nombre}</p>
                    <p className="text-muted-foreground">{listaProveedores(x).map((e) => `${e.proveedor} ${formatCurrency(e.costo)}`).join(' · ')}</p>
                  </div>
                  <Button size="sm" disabled={trabajando} onClick={() => unir(x)}>Es el mismo</Button>
                </div>
              ))}
              {!buscando && q.trim().length >= 2 && res.length === 0 && <p className="text-xs text-muted-foreground">No encontré otro artículo con eso.</p>}
            </div>
            {error && <div className="rounded-lg bg-destructive/10 text-destructive text-sm p-3">{error}</div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
