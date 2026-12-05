import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuth } from '@/lib/AuthContext';
import { c } from '@/lib/campo';
import { esIOS, instalada, puedeInstalarDirecto, instalar, soportaAvisos, estadoAvisos, activarAvisos, desactivarAvisos, cambiarPrefs, probarAviso } from '@/lib/avisos';
import { Smartphone, Bell, BellOff, Share, PlusSquare, Loader2, X, Copy, Check } from 'lucide-react';

const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

// Cómo se instala en iPhone (Apple no deja instalar con un botón)
export function PasosIphone({ open, onClose }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Instalar en el iPhone</DialogTitle></DialogHeader>
        <ol className="space-y-3 text-sm">
          <li className="flex gap-3"><span className="font-bold text-primary">1</span><span>Abajo, en Safari, tocá el botón <b>Compartir</b> <Share className="inline h-4 w-4 -mt-1" /> (el cuadrado con la flecha para arriba).</span></li>
          <li className="flex gap-3"><span className="font-bold text-primary">2</span><span>Bajá y tocá <b>"Agregar a pantalla de inicio"</b> <PlusSquare className="inline h-4 w-4 -mt-1" />.</span></li>
          <li className="flex gap-3"><span className="font-bold text-primary">3</span><span>Arriba a la derecha tocá <b>"Agregar"</b>.</span></li>
          <li className="flex gap-3"><span className="font-bold text-primary">4</span><span>Abrí la app desde el <b>ícono nuevo</b> y activá los avisos.</span></li>
        </ol>
        <p className="text-xs text-muted-foreground">Si estás en otro navegador (Chrome, el de Instagram o WhatsApp), primero abrí esta página en <b>Safari</b>.</p>
        <Button onClick={onClose}>Entendido</Button>
      </DialogContent>
    </Dialog>
  );
}

// Tarjeta del inicio: instalar la app y activar los avisos (se puede cerrar)
export function InstalarYAvisos() {
  const { user } = useAuth();
  const [, refrescar] = useState(0);
  const [pasos, setPasos] = useState(false);
  const [trab, setTrab] = useState(false);
  const [msg, setMsg] = useState('');
  const [activos, setActivos] = useState(null);
  const [oculto, setOculto] = useState(() => Number(leer('avisos_oculto') || 0) > Date.now());
  useEffect(() => {
    const f = () => refrescar((n) => n + 1);
    window.addEventListener('instalable', f);
    if (soportaAvisos()) estadoAvisos().then((e) => setActivos(!!e.endpoint)).catch(() => setActivos(false)); else setActivos(false);
    return () => window.removeEventListener('instalable', f);
  }, []);
  if (oculto || activos === null || !user) return null;
  const inst = instalada();
  const ios = esIOS();
  const faltaInstalar = !inst && (ios || puedeInstalarDirecto());
  const faltaAvisos = !activos && soportaAvisos() && (inst || !ios);
  if (!faltaInstalar && !faltaAvisos) return null;
  const cerrar = () => { guardar('avisos_oculto', String(Date.now() + 7 * 86400000)); setOculto(true); };
  const onInstalar = async () => { if (ios) setPasos(true); else await instalar(); };
  const onAvisos = async () => { setTrab(true); setMsg(''); try { await activarAvisos(); setActivos(true); setMsg('✅ Avisos activados en este teléfono.'); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false); };
  return (
    <div className="rounded-2xl border border-primary/40 bg-primary/5 p-3 space-y-2">
      <div className="flex items-start gap-2">
        <Smartphone className="h-5 w-5 text-primary shrink-0 mt-0.5" />
        <div className="flex-1 text-sm">
          <p className="font-semibold">{faltaInstalar ? 'Tené la app en tu celular' : 'Activá los avisos'}</p>
          <p className="text-muted-foreground text-xs">{faltaInstalar ? (ios ? 'Queda con su ícono en la pantalla y así te pueden llegar los avisos.' : 'Con un toque queda con su ícono en la pantalla de inicio.') : 'Te llega al celular lo que anotan, las tareas y los vencimientos, aunque no abras la app.'}</p>
        </div>
        <button onClick={cerrar} className="p-1 text-muted-foreground" title="Ahora no"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {faltaInstalar && <Button size="sm" onClick={onInstalar}><Smartphone className="h-4 w-4" /> Instalar en el celular</Button>}
        {faltaAvisos && <Button size="sm" variant={faltaInstalar ? 'outline' : 'default'} onClick={onAvisos} disabled={trab}>{trab ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Activar avisos</Button>}
      </div>
      {msg && <p className="text-xs">{msg}</p>}
      <PasosIphone open={pasos} onClose={() => setPasos(false)} />
    </div>
  );
}

// Configuración: avisos de este teléfono, qué avisar y la tarea programada de cada mañana
export function AvisosCard() {
  const { user } = useAuth();
  const [e, setE] = useState(null);
  const [trab, setTrab] = useState(false);
  const [msg, setMsg] = useState('');
  const [pasos, setPasos] = useState(false);
  const [cron, setCron] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const cargar = () => estadoAvisos().then(setE).catch((x) => setMsg('❌ ' + x.message));
  useEffect(() => { cargar(); if (user?.role === 'admin') c('campoAvisosConfig').then(setCron).catch(() => {}); }, []);
  const hacer = async (f, ok) => { setTrab(true); setMsg(''); try { await f(); if (ok) setMsg(ok); await cargar(); } catch (x) { setMsg('❌ ' + x.message); } setTrab(false); };
  const ios = esIOS(); const inst = instalada();
  const comando = cron ? `wget -q -O /dev/null "${cron.url}"` : '';
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-3">
      <h3 className="font-semibold flex items-center gap-2"><Bell className="h-4 w-4 text-primary" /> Avisos al celular</h3>
      {!inst && (
        <div className="rounded-lg bg-muted/40 p-3 text-sm space-y-2">
          <p>{ios ? 'En iPhone los avisos funcionan solo con la app instalada en la pantalla de inicio.' : 'Instalá la app en el celular para tenerla a un toque.'}</p>
          {(ios || puedeInstalarDirecto()) && <Button size="sm" variant="outline" onClick={() => (ios ? setPasos(true) : instalar())}><Smartphone className="h-4 w-4" /> Instalar en el celular</Button>}
        </div>
      )}
      {!e ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : !soportaAvisos() ? (
        <p className="text-sm text-muted-foreground">{ios ? 'Abrí la app desde el ícono de la pantalla de inicio para activar los avisos.' : 'Este navegador no permite avisos. Probá con Chrome.'}</p>
      ) : e.endpoint ? (
        <>
          <p className="text-sm text-emerald-400">✅ Este teléfono recibe avisos.</p>
          <div className="space-y-2">
            {Object.entries(e.prefs_disponibles).map(([k, txt]) => (
              <label key={k} className="flex items-center justify-between gap-3 text-sm"><span>{txt}</span><Switch checked={!!e.prefs?.[k]} onCheckedChange={(v) => hacer(() => cambiarPrefs(e.endpoint, { [k]: v }))} disabled={trab} /></label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={trab} onClick={() => hacer(() => probarAviso(e.endpoint), 'Mandé un aviso de prueba: tendría que llegarte en unos segundos.')}>Probar aviso</Button>
            <Button size="sm" variant="ghost" disabled={trab} onClick={() => hacer(desactivarAvisos, 'Avisos desactivados en este teléfono.')}><BellOff className="h-4 w-4" /> Desactivar</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Te llega al celular lo que anotan los demás, las tareas y los vencimientos, aunque no abras la app. Cada teléfono se activa por separado.</p>
          <Button size="sm" disabled={trab} onClick={() => hacer(activarAvisos, '✅ Avisos activados en este teléfono.')}>{trab ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Activar avisos en este teléfono</Button>
        </>
      )}
      {msg && <p className="text-sm">{msg}</p>}
      {cron && (
        <details className="rounded-lg border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Avisos automáticos de cada mañana{cron.ultimo ? ` · último: ${cron.ultimo.split('-').reverse().join('/')}` : ''}</summary>
          <div className="mt-2 space-y-2 text-xs text-muted-foreground">
            <p>Para que los vencimientos lleguen solos aunque nadie abra la app, se programa una vez en Hostinger: <b>Avanzado → Cron Jobs</b> → tipo <b>Personalizado</b>, todos los días a las 7, con este comando:</p>
            <div className="flex gap-2 items-start"><code className="flex-1 break-all rounded bg-muted/50 p-2 text-[11px] text-foreground">{comando}</code>
              <Button size="icon" variant="outline" className="shrink-0" onClick={async () => { try { await navigator.clipboard.writeText(comando); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* sin portapapeles */ } }}>{copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</Button></div>
            <p>Si no se programa, los avisos del día salen igual la primera vez que alguien abre la app después de las 7.</p>
          </div>
        </details>
      )}
      <PasosIphone open={pasos} onClose={() => setPasos(false)} />
    </div>
  );
}
