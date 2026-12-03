import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { CreditCard, Loader2, CheckCircle2 } from 'lucide-react';

// Cobro con tarjeta en el autocobro: se elige el posnet Point de Mercado Pago que está en la cabina.
// El sistema le manda el total al posnet y el cliente paga ahí (chip, contactless o banda).
export default function PosnetPointCard() {
  const [mp, setMp] = useState(null);
  const [term, setTerm] = useState(null); // { terminales, elegida }
  const [trabajando, setTrabajando] = useState(false);
  const [msg, setMsg] = useState('');

  const cargar = async () => {
    try { const e = (await base44.functions.invoke('mpEstado', {})).data; setMp(e); } catch { setMp({ configurado: false }); }
  };
  useEffect(() => { cargar(); }, []);

  const buscar = async () => {
    setTrabajando(true); setMsg('');
    try { setTerm((await base44.functions.invoke('mpPointTerminales', {})).data); } catch (e) { setMsg('❌ ' + e.message); }
    setTrabajando(false);
  };
  const elegir = async (id) => {
    setTrabajando(true); setMsg('');
    try {
      const r = (await base44.functions.invoke('mpPointElegir', { terminal_id: id })).data;
      setMsg(id ? `✅ Listo. ${r.aviso || ''}` : 'Se quitó el cobro con tarjeta del autocobro.');
      cargar();
      try { setTerm((await base44.functions.invoke('mpPointTerminales', {})).data); } catch { setTerm((t) => (t ? { ...t, elegida: id } : t)); }
    } catch (e) { setMsg('❌ ' + e.message); }
    setTrabajando(false);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><CreditCard className="h-4 w-4 text-primary" /> Autocobro: cobro con tarjeta (posnet Point)</h3>
      <p className="text-sm text-muted-foreground mb-3">Con un posnet Point de Mercado Pago en la cabina, el cliente puede pagar con débito, crédito o contactless. El sistema le manda el total al posnet solo.</p>
      {!mp ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : !mp.configurado ? (
        <p className="text-sm text-amber-400">Primero configurá el cobro con QR en la pantalla de Autocobro (usa la misma cuenta de Mercado Pago).</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{mp.point ? <span className="text-emerald-400 flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Activo: el autocobro ofrece «Pagar con tarjeta».</span> : 'Todavía no hay un posnet elegido.'}</p>
          <ol className="text-xs text-muted-foreground list-decimal pl-4 space-y-0.5">
            <li>Vinculá el Point a tu cuenta de Mercado Pago (desde el mismo posnet).</li>
            <li>En tu aplicación de Mercado Pago Developers agregá el producto «Point».</li>
            <li>Tocá «Buscar mis posnet» y elegí el de la cabina.</li>
          </ol>
          <Button variant="outline" onClick={buscar} disabled={trabajando} className="w-full">{trabajando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buscar mis posnet'}</Button>
          {term && (term.terminales.length === 0 ? <p className="text-sm text-muted-foreground">No apareció ningún posnet en esta cuenta.</p> : (
            <div className="space-y-2">
              {term.terminales.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                  <span className="text-xs break-all min-w-0">{t.id}<br /><span className="text-muted-foreground">{t.modo === 'PDV' ? 'Modo integrado' : 'Modo normal'}</span></span>
                  {term.elegida === t.id
                    ? <Button size="sm" variant="ghost" onClick={() => elegir('')} disabled={trabajando}>Quitar</Button>
                    : <Button size="sm" onClick={() => elegir(t.id)} disabled={trabajando}>Usar este</Button>}
                </div>
              ))}
            </div>
          ))}
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
