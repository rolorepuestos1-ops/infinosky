import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { g, minutosDesde, textoMin, pitido } from '@/lib/gastro';
import { ChefHat, Wine, Maximize, Loader2, Undo2, Volume2 } from 'lucide-react';

// Pantalla de cocina o de barra: las comandas en orden de llegada, con el tiempo que llevan
export default function Cocina() {
  const [sector, setSector] = useState(() => { try { return localStorage.getItem('nf_sector') || 'cocina'; } catch { return 'cocina'; } });
  const [datos, setDatos] = useState(null);
  const [ahora, setAhora] = useState(Date.now());
  const [error, setError] = useState('');
  const [sonido, setSonido] = useState(false);
  const vistas = useRef(null);

  const cargar = useCallback(async () => {
    try {
      const r = await g('gastroCocina', { sector });
      setDatos(r); setError('');
      const ids = new Set(r.comandas.filter((c) => c.estado !== 'listo').map((c) => c.cuenta_id + c.tanda));
      if (vistas.current && [...ids].some((x) => !vistas.current.has(x))) pitido(3);
      vistas.current = ids;
    } catch (e) { setError(e.message || 'Sin conexión'); }
  }, [sector]);
  useEffect(() => { vistas.current = null; setDatos(null); cargar(); const t = setInterval(cargar, 4000); return () => clearInterval(t); }, [cargar]);
  useEffect(() => { const t = setInterval(() => setAhora(Date.now()), 20000); return () => clearInterval(t); }, []);
  // que la pantalla no se apague
  useEffect(() => {
    let lock = null;
    const pedir = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* */ } };
    pedir(); const vis = () => { if (!document.hidden) pedir(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); try { lock?.release(); } catch { /* */ } };
  }, []);
  const cambiar = (s) => { setSector(s); try { localStorage.setItem('nf_sector', s); } catch { /* */ } };
  const marcar = async (c, accion) => {
    setDatos((d) => ({ ...d, comandas: d.comandas.map((x) => (x === c ? { ...x, estado: accion } : x)) }));
    try { await g('gastroTanda', { cuenta_id: c.cuenta_id, tanda: c.tanda, sector, accion }); } catch (e) { setError(e.message); }
    cargar();
  };
  const alerta = datos?.demora_alerta || 15;
  const pend = datos?.comandas.filter((c) => c.estado !== 'listo') || [];

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-border p-1">
          {[['cocina', 'Cocina', ChefHat], ['barra', 'Barra', Wine]].map(([k, l, I]) => (
            <button key={k} onClick={() => cambiar(k)} className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium ${sector === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}><I className="h-4 w-4" /> {l}</button>
          ))}
        </div>
        <span className="text-sm text-muted-foreground flex-1">{pend.length} {pend.length === 1 ? 'comanda' : 'comandas'} en curso</span>
        {!sonido && <Button size="sm" variant="outline" onClick={() => { pitido(1); setSonido(true); }}><Volume2 className="h-4 w-4" /> Activar sonido</Button>}
        <Button size="sm" variant="ghost" onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}><Maximize className="h-4 w-4" /></Button>
      </div>
      {error && <p className="text-sm text-rose-400">⚠️ {error}</p>}
      {!datos ? <Loader2 className="h-6 w-6 animate-spin mx-auto text-muted-foreground" /> : datos.comandas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-12 text-center text-muted-foreground text-lg">Sin pedidos por ahora</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {datos.comandas.map((c) => {
            const min = minutosDesde(c.enviado_at, ahora);
            const tarde = c.estado !== 'listo' && min >= alerta;
            const borde = c.estado === 'listo' ? 'border-emerald-600/50 opacity-60' : tarde ? 'border-rose-500' : c.estado === 'preparando' ? 'border-amber-500' : 'border-sky-500';
            return (
              <div key={c.cuenta_id + c.tanda} className={`rounded-2xl border-2 bg-card p-4 flex flex-col ${borde}`}>
                <div className="flex items-baseline justify-between mb-2">
                  <span className="text-2xl font-black">Mesa {c.mesa}</span>
                  <span className={`text-sm font-semibold ${tarde ? 'text-rose-400' : 'text-muted-foreground'}`}>{textoMin(min)}</span>
                </div>
                <p className="text-xs text-muted-foreground -mt-1 mb-2">{c.mozo}</p>
                <ul className="space-y-2 flex-1">
                  {c.items.map((i) => (
                    <li key={i.id} className="text-lg leading-tight">
                      <b className="mr-1.5">{i.cantidad}×</b>{i.nombre}
                      {i.variantes?.length > 0 && <span className="block text-sm text-sky-300">{i.variantes.join(' · ')}</span>}
                      {i.nota && <span className="block text-sm font-semibold text-amber-300">⚠ {i.nota}</span>}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  {c.estado === 'enviado' && <Button className="flex-1 h-12 bg-amber-600 hover:bg-amber-700" onClick={() => marcar(c, 'preparando')}>Empezar</Button>}
                  {c.estado !== 'listo' && <Button className="flex-1 h-12 bg-emerald-600 hover:bg-emerald-700" onClick={() => marcar(c, 'listo')}>Listo</Button>}
                  {c.estado === 'listo' && <Button variant="outline" className="flex-1" onClick={() => marcar(c, 'preparando')}><Undo2 className="h-4 w-4" /> Volver a preparar</Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
