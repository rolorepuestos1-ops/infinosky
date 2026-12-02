import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Input } from '@/components/ui/input';
import { Search, Loader2, ScanLine } from 'lucide-react';
import { formatCurrency } from '@/lib/format';

// Buscador de repuestos por código, código de barras o descripción.
// Funciona con lector de códigos (pistola USB/Bluetooth): el lector "escribe" el
// código y aprieta Enter; si coincide exacto, se elige solo.
// onSelect(repuesto)  ·  onNoEncontrado(codigo) cuando un código exacto no existe
export default function BuscadorRepuesto({ onSelect, onNoEncontrado, placeholder = 'Código, código de barras o nombre…', autoFocus = false }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState({ exacto: null, resultados: [] });
  const [buscando, setBuscando] = useState(false);
  const timer = useRef(null);
  const inputRef = useRef(null);

  const buscar = async (texto) => {
    if (!texto.trim()) { setRes({ exacto: null, resultados: [] }); return null; }
    setBuscando(true);
    try {
      const r = await base44.functions.invoke('stockBuscar', { q: texto });
      setRes(r.data);
      return r.data;
    } catch { return null; } finally { setBuscando(false); }
  };

  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => buscar(q), 300);
    return () => clearTimeout(timer.current);
  }, [q]);

  const elegir = (r) => { onSelect(r); setQ(''); setRes({ exacto: null, resultados: [] }); inputRef.current?.focus(); };

  const onKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const texto = q.trim();
    if (!texto) return;
    clearTimeout(timer.current);
    const r = await buscar(texto);
    if (r?.exacto) elegir(r.exacto);
    else if (r && !r.resultados.length && /^[A-Za-z0-9\-\s.]{4,}$/.test(texto) && onNoEncontrado) { onNoEncontrado(texto); setQ(''); }
    else if (r?.resultados.length === 1) elegir(r.resultados[0]);
  };

  const lista = res.exacto ? [res.exacto] : res.resultados;

  return (
    <div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
        <Input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoFocus={autoFocus}
          className="pl-9 pr-9"
          inputMode="search"
          autoComplete="off"
        />
        {buscando
          ? <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
          : <ScanLine className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/50" />}
      </div>
      {q.trim() && lista.length > 0 && (
        <div className="mt-1 rounded-xl border border-border bg-card divide-y divide-border/60 max-h-56 overflow-y-auto">
          {lista.map((r) => (
            <button key={r.id} type="button" onClick={() => elegir(r)} className="w-full text-left px-3 py-2 hover:bg-muted/60">
              <p className="text-sm font-medium text-foreground truncate">{r.nombre}</p>
              <p className="text-[11px] text-muted-foreground">
                {r.codigo || 's/código'}{r.marca ? ` · ${r.marca}` : ''} · Stock {r.cantidad} · {formatCurrency(r.precio_venta)}
              </p>
            </button>
          ))}
        </div>
      )}
      {q.trim() && !buscando && lista.length === 0 && (
        <p className="text-[11px] text-muted-foreground mt-1">Sin resultados. Probá con otra palabra o el código.</p>
      )}
    </div>
  );
}
