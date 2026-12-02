import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Input } from '@/components/ui/input';
import { Loader2, Search } from 'lucide-react';
import { formatCurrency } from '@/lib/format';

// Buscador del catálogo (stock y listas de proveedores): al tocar un artículo lo devuelve con su precio de venta
export default function BuscarCatalogo({ onElegir, placeholder = 'Buscar repuesto en el catálogo (código o nombre)', autoFocus = false }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await base44.functions.invoke('stockBuscar', { q, limite: 12 });
        setRes(r.data.exacto ? [r.data.exacto] : r.data.resultados || []);
      } catch { setRes([]); } finally { setBuscando(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const elegir = (r) => { onElegir?.(r); setQ(''); setRes([]); };

  return (
    <div className="space-y-1 min-w-0">
      <div className="relative">
        <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="pl-8 h-9 text-xs" autoFocus={autoFocus} />
        {buscando && <Loader2 className="h-4 w-4 animate-spin absolute right-2.5 top-2.5 text-muted-foreground" />}
      </div>
      {res.length > 0 && (
        <div className="rounded-lg border border-border max-h-56 overflow-y-auto divide-y divide-border/60">
          {res.map((r) => (
            <button key={r.id} type="button" onClick={() => elegir(r)} className="w-full text-left px-2 py-1.5 hover:bg-muted/50 min-w-0">
              <div className="flex justify-between gap-2 min-w-0">
                <span className="text-xs font-semibold break-words min-w-0">{[r.codigo, r.marca].filter(Boolean).join(' · ')}</span>
                <span className="text-xs font-bold shrink-0">{formatCurrency(r.precio_venta)}</span>
              </div>
              <p className="text-[11px] text-muted-foreground break-words">{r.nombre}</p>
            </button>
          ))}
        </div>
      )}
      {q.trim().length >= 2 && !buscando && res.length === 0 && <p className="text-[11px] text-muted-foreground">No está en el catálogo: escribilo a mano abajo.</p>}
    </div>
  );
}
