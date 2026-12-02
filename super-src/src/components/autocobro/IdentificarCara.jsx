import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Loader2, ScanFace, UserX, Delete } from 'lucide-react';
import { cargarCaras, analizar, promedio, abrirCamara, cerrarCamara } from '@/lib/caras';

// Pantalla de bloqueo del autocobro: el cliente mira la cámara, parpadea y, si está habilitado, entra.


export default function IdentificarCara({ onListo }) {
  const video = useRef(null);
  const [fase, setFase] = useState('cargando'); // cargando | mirando | verificando | dudoso | no | error
  const [msg, setMsg] = useState('Preparando la cámara…');
  const [dni3, setDni3] = useState('');
  const ultimo = useRef(null);
  const faseRef = useRef('cargando');
  const cambiar = (f, m) => { faseRef.current = f; setFase(f); if (m !== undefined) setMsg(m); };

  useEffect(() => {
    let vivo = true; let stream = null; let fa = null; let t = null;
    let muestras = []; let estadoOjo = 'abierto'; let cerroEn = 0; let parpadeo = false; let base = 0;
    const reiniciar = () => { muestras = []; estadoOjo = 'abierto'; parpadeo = false; base = 0; };

    const ciclo = async () => {
      if (!vivo) return;
      if (faseRef.current === 'mirando' && video.current?.readyState >= 2) {
        try {
          const r = await analizar(fa, video.current);
          if (r.caras === 0) { reiniciar(); setMsg('Mirá a la cámara'); }
          else if (r.caras > 1) { reiniciar(); setMsg('De a una persona por vez'); }
          else if (r.ancho < 0.12) { setMsg('Acercate un poco más'); }
          else {
            // apertura normal de los ojos de esta persona (se ajusta sola) y parpadeo = cae a menos del 70 %
            base = base ? Math.max(r.ojos, base * 0.97) : r.ojos;
            if (r.ojos > base * 0.85) {
              muestras.push(r.descriptor); if (muestras.length > 6) muestras.shift();
              if (estadoOjo === 'cerrado' && Date.now() - cerroEn < 2500) parpadeo = true;
              estadoOjo = 'abierto';
            } else if (r.ojos < base * 0.7 && estadoOjo === 'abierto') { estadoOjo = 'cerrado'; cerroEn = Date.now(); }
            setMsg(parpadeo ? 'Un segundo…' : 'Ahora parpadeá');
            if (parpadeo && muestras.length >= 3) {
              const desc = promedio(muestras.slice(-4));
              ultimo.current = desc; reiniciar();
              await verificar(desc, '');
            }
          }
        } catch { /* cuadro perdido: sigue */ }
      }
      t = setTimeout(ciclo, 180);
    };

    (async () => {
      try {
        fa = await cargarCaras();
        if (!vivo) return;
        stream = await abrirCamara(video.current);
        cambiar('mirando', 'Mirá a la cámara');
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
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-5">
      <div className="relative w-72 h-72 sm:w-96 sm:h-96 rounded-full overflow-hidden border-4 border-primary/60 bg-black">
        <video ref={video} className="w-full h-full object-cover -scale-x-100" muted playsInline />
        {(fase === 'cargando' || fase === 'verificando') && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Loader2 className="h-12 w-12 animate-spin text-white" /></div>}
      </div>
      {fase === 'no' ? (
        <div className="space-y-2"><UserX className="h-12 w-12 mx-auto text-rose-400" /><p className="text-2xl font-bold">{msg}</p><p className="text-muted-foreground">Acercate a la caja y te damos de alta en un minuto.</p></div>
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
          <p className="text-3xl font-bold flex items-center justify-center gap-2"><ScanFace className="h-8 w-8 text-primary" /> {msg}</p>
          <p className="text-muted-foreground">{fase === 'error' ? 'Avisale al personal.' : 'Solo clientes habilitados. No se guarda ninguna foto.'}</p>
          {fase === 'error' && <Button className="mt-3" onClick={() => window.location.reload()}>Reintentar</Button>}
        </div>
      )}
    </div>
  );
}
