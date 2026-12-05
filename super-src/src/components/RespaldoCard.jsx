import { useAuth } from '@/lib/AuthContext';
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { DatabaseBackup, Download, Loader2 } from 'lucide-react';

// Copias de seguridad: se hacen solas todos los días; el dueño las descarga para tener una en su computadora
export default function RespaldoCard() {
  const rubroCard = useAuth().user?.rubro;
  const [copias, setCopias] = useState(null);
  const [haciendo, setHaciendo] = useState(false);
  const [bajando, setBajando] = useState('');
  const cargar = () => base44.functions.invoke('respaldoLista', {}).then((r) => setCopias(r.data.copias || [])).catch(() => setCopias([]));
  useEffect(() => { cargar(); }, []);

  const hacer = async () => {
    setHaciendo(true);
    try { const r = await base44.functions.invoke('respaldoHacer', {}); setCopias(r.data.copias || []); alert(`Copia lista: ${r.data.registros.toLocaleString('es-AR')} registros guardados.`); }
    catch (e) { alert(e.message); } finally { setHaciendo(false); }
  };
  const descargar = async (c) => {
    setBajando(c.archivo);
    try {
      const res = await fetch(`/api/index.php?accion=respaldo_descargar&f=${encodeURIComponent(c.archivo)}`, { credentials: 'same-origin', headers: { 'X-NF-App': '1' } });
      if (!res.ok) { const d = await res.json().catch(() => null); throw new Error(d?.error || 'No se pudo descargar'); }
      const blob = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = c.archivo; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (e) { alert(e.message); } finally { setBajando(''); }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><DatabaseBackup className="h-4 w-4 text-primary" /> Copias de seguridad</h3>
      <p className="text-xs text-muted-foreground mb-3">
        Todos los días se hace sola una copia de toda la información {rubroCard === 'campo' ? '(campos, lotes, hacienda, lluvias, galpón, plata…)' : rubroCard === 'compras' ? '(pedidos, compras, lugares, usuarios…)' : '(productos, clientes, ventas, caja, fiados…)'} y se guardan las últimas 14.
        Una vez por semana descargá la última y guardala en tu computadora o en Google Drive: así está a salvo pase lo que pase con el hosting.
      </p>
      {copias === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <div className="space-y-1.5 mb-3">
          {copias.length === 0 && <p className="text-xs text-muted-foreground">Todavía no hay copias: la primera se hace hoy sola, o tocá "Hacer una copia ahora".</p>}
          {copias.slice(0, 7).map((c) => (
            <div key={c.archivo} className="flex items-center justify-between gap-2 text-xs border-b border-border/50 py-1.5">
              <span>{new Date(c.fecha.replace(' ', 'T')).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })} · {c.mb} MB</span>
              <Button size="sm" variant="outline" className="h-7 gap-1" disabled={!!bajando} onClick={() => descargar(c)}>
                {bajando === c.archivo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Descargar
              </Button>
            </div>
          ))}
        </div>
      )}
      <Button variant="secondary" onClick={hacer} disabled={haciendo} className="w-full gap-2">
        {haciendo ? <><Loader2 className="h-4 w-4 animate-spin" /> Haciendo la copia…</> : 'Hacer una copia ahora'}
      </Button>
    </div>
  );
}
