import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Loader2, ScanFace, UserX, Delete } from 'lucide-react';
import { cargarCaras, analizar, promedio, abrirCamara, cerrarCamara } from '@/lib/caras';

// Pantalla de bloqueo del autocobro: el cliente se para frente a la cámara y, si está habilitado, entra solo.


export default function IdentificarCara({ onListo, prueba = false }) {
  const video = useRef(null);
  const [fase, setFase] = useState('cargando'); // cargando | mirando | verificando | dudoso | no | error
  const [msg, setMsg] = useState('Preparando la cámara…');
  const [dni3, setDni3] = useState('');
  const ultimo = useRef(null);
  const faseRef = useRef('cargando');
  const cambiar = (f, m) => { faseRef.current = f; setFase(f); if (m !== undefined) setMsg(m); };
  // Diagnóstico (se ve en modo prueba): cuántos cuadros se analizaron, cuántos con cara y el último error
  const [diag, setDiag] = useState({ cuadros: 0, conCara: 0, error: '', motor: '', video: '' });
  const diagRef = useRef({ cuadros: 0, conCara: 0, error: '', motor: '', video: '' });
  const anotar = (c) => { diagRef.current = { ...diagRef.current, ...c }; };
  // Si el teléfono no deja reproducir la cámara sola (ej. ahorro de batería), se arranca con un toque
  const arrancarVideo = () => { const v = video.current; if (v && v.paused) v.play().then(() => { if (faseRef.current === 'tocar') cambiar('mirando', 'Mirá a la cámara'); }).catch(() => {}); };

  useEffect(() => {
    let vivo = true; let stream = null; let fa = null; let t = null;
    // Automático: con la cara quieta frente a la cámara unos instantes (4 cuadros buenos), identifica solo
    let muestras = [];
    const reiniciar = () => { muestras = []; };

    const ciclo = async () => {
      if (!vivo) return;
      const v = video.current;
      if (faseRef.current === 'mirando' && v && v.paused) cambiar('tocar', 'Tocá la pantalla para empezar');
      if (faseRef.current === 'mirando' && v?.readyState >= 2) {
        try {
          const r = await analizar(fa, v);
          anotar({ cuadros: diagRef.current.cuadros + 1, conCara: diagRef.current.conCara + (r.caras === 1 ? 1 : 0), video: `${v.videoWidth}×${v.videoHeight}`, error: r.sinImagen ? 'el video no trae imagen' : diagRef.current.error });
          if (r.caras === 0) { reiniciar(); setMsg('Mirá a la cámara'); }
          else if (r.caras > 1) { reiniciar(); setMsg('De a una persona por vez'); }
          else if (r.ancho < 0.12) { reiniciar(); setMsg('Acercate un poco más'); }
          else {
            muestras.push(r.descriptor);
            setMsg('Identificando…');
            if (muestras.length >= 4) {
              const desc = promedio(muestras.slice(-4));
              ultimo.current = desc; reiniciar();
              await verificar(desc, '');
            }
          }
        } catch (e) { anotar({ error: String(e?.message || e).slice(0, 120) }); }
      }
      if (prueba) setDiag({ ...diagRef.current });
      t = setTimeout(ciclo, 150);
    };

    (async () => {
      try {
        fa = await cargarCaras();
        if (!vivo) return;
        anotar({ motor: fa.tf?.getBackend?.() || '' });
        stream = await abrirCamara(video.current);
        if (video.current?.paused) cambiar('tocar', 'Tocá la pantalla para empezar');
        else cambiar('mirando', 'Mirá a la cámara');
        ciclo();
      } catch (e) { cambiar('error', e.message || 'No se pudo usar la cámara'); }
    })();
    return () => { vivo = false; clearTimeout(t); cerrarCamara(stream); };
  }, []);

  const verificar = async (desc, d3) => {
    cambiar('verificando', 'Verificando…');
    try {
      const r = (await base44.functions.invoke('caraIdentificar', { descriptor: desc, dni3: d3 })).data;
      if (r.resultado === 'ok') { onListo({ pase: r.pase, nombre: r.nombre }); return; }
      if (r.resultado === 'dudoso') { setDni3(''); cambiar('dudoso', 'Para confirmar, escribí los últimos 3 números de tu DNI'); return; }
      cambiar('no', 'No estás habilitado para usar el autocobro.');
      setTimeout(() => cambiar('mirando', 'Mirá a la cámara'), 5000);
    } catch (e) {
      cambiar('no', e.message || 'Sin conexión');
      setTimeout(() => cambiar('mirando', 'Mirá a la cámara'), 4000);
    }
  };

  const tecla = (n) => {
    const v = (dni3 + n).slice(0, 3); setDni3(v);
    if (v.length === 3) verificar(ultimo.current, v);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-5" onClick={arrancarVideo}>
      {/* La cámara trabaja tapada: el video ocupa la pantalla (así el teléfono lo procesa) pero queda debajo de un fondo opaco.
          En modo prueba se ve chiquito para poder comprobar que la cámara anda. */}
      {prueba
        ? <video ref={video} className="w-40 h-32 rounded-xl object-cover -scale-x-100 border border-border" muted playsInline autoPlay />
        : (<>
          <video ref={video} className="fixed inset-0 w-full h-full object-cover pointer-events-none" muted playsInline autoPlay aria-hidden="true" />
          <div className="fixed inset-0 bg-background pointer-events-none" aria-hidden="true" />
        </>)}
      <div className="relative z-10 flex flex-col items-center gap-5">
      <div className={`h-40 w-40 rounded-full flex items-center justify-center ${fase === 'no' ? 'bg-rose-500/15' : 'bg-primary/15'}`}>
        {fase === 'cargando' || fase === 'verificando' ? <Loader2 className="h-16 w-16 animate-spin text-primary" />
          : fase === 'no' ? <UserX className="h-20 w-20 text-rose-400" /> : <ScanFace className="h-20 w-20 text-primary" />}
      </div>
      {fase === 'no' ? (
        <div className="space-y-2"><p className="text-2xl font-bold">{msg}</p><p className="text-muted-foreground">Acercate a la caja y te damos de alta en un minuto.</p></div>
      ) : fase === 'dudoso' ? (
        <div className="space-y-3">
          <p className="text-xl font-semibold">{msg}</p>
          <p className="text-4xl font-bold tracking-[0.5em]">{dni3.padEnd(3, '·')}</p>
          <div className="grid grid-cols-3 gap-2 w-64 mx-auto">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <Button key={n} variant="outline" className="h-14 text-2xl" onClick={() => tecla(String(n))}>{n}</Button>)}
            <Button variant="outline" className="h-14" onClick={() => { setDni3(''); cambiar('mirando', 'Mirá a la cámara'); }}>Volver</Button>
            <Button variant="outline" className="h-14 text-2xl" onClick={() => tecla('0')}>0</Button>
            <Button variant="outline" className="h-14" onClick={() => setDni3(dni3.slice(0, -1))}><Delete className="h-5 w-5" /></Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-3xl font-bold">{fase === 'mirando' && msg === 'Mirá a la cámara' ? 'Acercate a la pantalla' : msg}</p>
          <p className="text-muted-foreground">{fase === 'error' ? 'Avisale al personal.' : 'Te reconocemos y se abre solo. No se guarda ninguna foto.'}</p>
          {fase === 'error' && <Button className="mt-3" onClick={() => window.location.reload()}>Reintentar</Button>}
        </div>
      )}
      {prueba && (
        <p className="text-xs text-muted-foreground font-mono">
          prueba · cámara {diag.video || '—'} · motor {diag.motor || '—'} · cuadros {diag.cuadros} · con cara {diag.conCara}{diag.error ? ` · error: ${diag.error}` : ''}
        </p>
      )}
      </div>
    </div>
  );
}
