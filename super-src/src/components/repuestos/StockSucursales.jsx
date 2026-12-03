import { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useSucursales } from '@/components/SelectorSucursal';
import { Store, ArrowRightLeft, Loader2 } from 'lucide-react';

// Varias sucursales: stock de cada local y pase de mercadería de uno a otro (solo el dueño)
export default function StockSucursales({ rep, esAdmin, onListo }) {
  const d = useSucursales();
  const [abrir, setAbrir] = useState(false);
  const [f, setF] = useState({ desde: '', hacia: '', cantidad: '' });
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  if (!d?.activo) return null;
  const principal = d.sucursales[0]?.id;
  const st = rep.stock_suc || { [principal]: Number(rep.cantidad_total ?? rep.cantidad) || 0 };
  const fmt = (n) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });
  const pasar = async () => {
    setTrabajando(true); setError('');
    try { await base44.functions.invoke('sucTraspaso', { repuesto_id: rep.id, ...f }); setAbrir(false); onListo?.(); }
    catch (e) { setError(e.message); }
    setTrabajando(false);
  };
  return (
    <>
      <div className="flex items-start justify-between gap-2 text-[11px]">
        <span className="text-muted-foreground"><Store className="h-3 w-3 inline mr-1" />{d.sucursales.map((s) => `${s.nombre} ${fmt(st[s.id])}`).join(' · ')}</span>
        {esAdmin && <button onClick={() => { setF({ desde: principal, hacia: d.sucursales[1]?.id || '', cantidad: '' }); setAbrir(true); }} className="text-sky-400 underline shrink-0">Pasar</button>}
      </div>
      {abrir && (
        <Dialog open onOpenChange={setAbrir}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle className="flex items-center gap-2"><ArrowRightLeft className="h-5 w-5" /> Pasar mercadería</DialogTitle></DialogHeader>
            <p className="text-sm break-words">{rep.nombre}</p>
            <div className="grid grid-cols-2 gap-2">
              {['desde', 'hacia'].map((k) => (
                <label key={k} className="text-xs text-muted-foreground">{k === 'desde' ? 'De' : 'A'}
                  <select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="w-full mt-0.5 h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground">
                    {d.sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre} ({fmt(st[s.id])})</option>)}
                  </select>
                </label>
              ))}
            </div>
            <Input value={f.cantidad} onChange={(e) => setF({ ...f, cantidad: e.target.value })} placeholder="Cantidad" inputMode="decimal" />
            {error && <p className="text-sm text-rose-400">{error}</p>}
            <Button onClick={pasar} disabled={trabajando || !f.cantidad}>{trabajando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Pasar'}</Button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
