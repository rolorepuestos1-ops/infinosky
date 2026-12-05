import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { esIOS, esAndroid, instalada, puedeInstalarDirecto, instalar, soportaAvisos, suscripcionActual, activarAvisos, listaAvisos, marcarVistos, numeroEnIcono, navegadorInterno } from '@/lib/avisos';
import { PasosIphone } from '@/components/AvisosCelular';
import { Bell, Download, Loader2, X } from 'lucide-react';

// Botón "Instalar" al lado del logo: aparece solo si todavía no está instalada
export function BotonInstalar({ className = '' }) {
  const [, refrescar] = useState(0);
  const [pasos, setPasos] = useState(false);
  const [interno, setInterno] = useState(false);
  useEffect(() => { const f = () => refrescar((n) => n + 1); window.addEventListener('instalable', f); return () => window.removeEventListener('instalable', f); }, []);
  if (instalada()) return null;
  const ios = esIOS(); const dentro = navegadorInterno();
  const directo = puedeInstalarDirecto();
  if (!ios && !directo && !(esAndroid() && dentro)) return null; // computadora o navegador que no instala: no molesta
  const tocar = async () => { if (dentro) setInterno(true); else if (directo) await instalar(); else setPasos(true); };
  return (
    <>
      <button onClick={tocar} className={`inline-flex items-center gap-1 rounded-full bg-primary text-primary-foreground px-3 h-8 text-xs font-semibold shrink-0 ${className}`} title="Instalar la app en el celular">
        <Download className="h-3.5 w-3.5" /> Instalar
      </button>
      <PasosIphone open={pasos} onClose={() => setPasos(false)} />
      <Dialog open={interno} onOpenChange={setInterno}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Abrila en el navegador</DialogTitle></DialogHeader>
          <p className="text-sm">Desde WhatsApp o Instagram no se puede instalar. Tocá los <b>tres puntitos</b> (o el botón de compartir) y elegí <b>{ios ? '"Abrir en Safari"' : '"Abrir en Chrome"'}</b>. Ahí te aparece el botón <b>Instalar</b>.</p>
          <Button onClick={() => setInterno(false)}>Entendido</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Campanita: número rojo que titila si hay avisos sin ver; al tocarla, la lista
export function Campana() {
  const nav = useNavigate();
  const [d, setD] = useState({ avisos: [], no_vistos: 0 });
  const [abierta, setAbierta] = useState(false);
  const [subs, setSubs] = useState(true);
  const [trab, setTrab] = useState(false);
  const [msg, setMsg] = useState('');
  const vivo = useRef(true);
  const cargar = async () => { try { const r = await listaAvisos(); if (vivo.current) { setD(r); numeroEnIcono(r.no_vistos); } } catch { /* sin señal: queda lo último */ } };
  useEffect(() => {
    vivo.current = true; cargar();
    const t = setInterval(cargar, 45000);
    const f = () => { if (document.visibilityState === 'visible') cargar(); };
    document.addEventListener('visibilitychange', f);
    navigator.serviceWorker?.addEventListener?.('message', cargar);
    return () => { vivo.current = false; clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, []);
  const abrir = async () => {
    setAbierta(true); setMsg('');
    setSubs(!soportaAvisos() || !!(await suscripcionActual()));
    if (d.no_vistos > 0) { try { await marcarVistos(); numeroEnIcono(0); setD((v) => ({ ...v, no_vistos: 0 })); } catch { /* */ } }
  };
  const ir = (a) => { setAbierta(false); if (a.url) nav(a.url); };
  const activar = async () => { setTrab(true); setMsg(''); try { await activarAvisos(); setSubs(true); setMsg('✅ Listo: también te llegan al celular.'); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false); };
  const hace = (f) => { const m = Math.round((Date.now() - new Date(f).getTime()) / 60000); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : new Date(f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }); };
  const n = d.no_vistos;
  return (
    <>
      <button onClick={abrir} className="relative p-2 rounded-lg hover:bg-muted shrink-0" title="Avisos" aria-label={n ? `${n} avisos sin ver` : 'Avisos'}>
        <Bell className="h-5 w-5 text-foreground" />
        {n > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 px-1">
            <span className="absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75 animate-ping" />
            <span className="relative inline-flex h-5 min-w-5 px-1 items-center justify-center rounded-full bg-rose-600 text-[11px] font-bold text-white">{n > 99 ? '99+' : n}</span>
          </span>
        )}
      </button>
      {abierta && (
        <div className="fixed inset-0 z-[60]" onClick={() => setAbierta(false)}>
          <div className="absolute right-2 top-16 lg:top-4 lg:left-64 lg:right-auto w-[calc(100vw-1rem)] max-w-sm max-h-[75vh] overflow-y-auto rounded-2xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-3 py-2 border-b border-border sticky top-0 bg-card"><p className="font-semibold flex items-center gap-2"><Bell className="h-4 w-4" /> Avisos</p><button onClick={() => setAbierta(false)} className="p-1"><X className="h-4 w-4" /></button></div>
            {!subs && (
              <div className="px-3 py-2 border-b border-border bg-primary/5 text-sm space-y-1">
                <p>Recibilos también en el celular, aunque la app esté cerrada.</p>
                <Button size="sm" onClick={activar} disabled={trab}>{trab ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Recibir en el celular</Button>
              </div>
            )}
            {soportaAvisos() === false && esIOS() && !instalada() && <p className="px-3 py-2 border-b border-border text-xs text-muted-foreground">En iPhone, para que te lleguen al celular, instalá la app con el botón "Instalar" de arriba.</p>}
            {msg && <p className="px-3 py-2 text-sm border-b border-border">{msg}</p>}
            <div className="divide-y divide-border">
              {d.avisos.map((a) => (
                <button key={a.id} onClick={() => ir(a)} className={`w-full text-left px-3 py-2.5 hover:bg-muted/50 ${a.visto ? '' : 'bg-rose-500/5'}`}>
                  <p className="text-sm font-medium flex items-start gap-2">{!a.visto && <span className="mt-1.5 h-2 w-2 rounded-full bg-rose-500 shrink-0" />}<span className="flex-1">{a.titulo}</span></p>
                  {a.cuerpo && <p className="text-xs text-muted-foreground">{a.cuerpo}</p>}
                  <p className="text-[11px] text-muted-foreground/70">{hace(a.creado)}</p>
                </button>
              ))}
              {!d.avisos.length && <p className="px-3 py-4 text-sm text-muted-foreground">Todavía no hay avisos.</p>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
