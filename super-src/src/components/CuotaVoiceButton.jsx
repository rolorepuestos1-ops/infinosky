import { useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { Button } from '@/components/ui/button';
import { Mic, Square, Loader2 } from 'lucide-react';

// Botón de carga de cuota por voz: graba audio, lo transcribe y extrae
// cliente/venta, monto y período con IA, llamando a onResult(data) para
// rellenar el formulario de Nueva cuota.
export default function CuotaVoiceButton({ onResult }) {
  const [state, setState] = useState('idle'); // idle | recording | processing | error
  const [error, setError] = useState('');
  const [secs, setSecs] = useState(0);
  const mediaRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const streamRef = useRef(null);

  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const start = async () => {
    setError('');
    try {
      const stream = null;
      streamRef.current = stream;
      const mr = new Dictado();
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      mr.onstop = process;
      mr.start();
      mediaRef.current = mr;
      setState('recording');
      setSecs(0);
      timerRef.current = setInterval(() => setSecs((s) => s + 1), 1000);
    } catch (e) {
      setError('No se pudo acceder al micrófono: ' + (e?.message || e));
      setState('error');
    }
  };

  const stop = () => {
    if (mediaRef.current && mediaRef.current.state !== 'inactive') mediaRef.current.stop();
    if (timerRef.current) clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
  };

  const process = async () => {
    setState('processing');
    try {
      const dictado = (mediaRef.current?.texto || '').trim();
      if (!dictado) throw new Error(mediaRef.current?.error || 'No se escuchó nada. Tocá el micrófono y hablá de nuevo.');
      const res = await base44.functions.invoke('escanearCuotaVoz', { texto: dictado });
      const data = res.data?.data || {};
      onResult(data);
      setState('idle');
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || 'Error al procesar el audio');
      setState('error');
    }
  };

  if (state === 'recording') {
    return (
      <Button type="button" variant="destructive" onClick={stop} className="w-full gap-2">
        <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
        Detener · {fmt(secs)}
      </Button>
    );
  }
  if (state === 'processing') {
    return (
      <Button type="button" disabled className="w-full gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Procesando voz...
      </Button>
    );
  }
  return (
    <div>
      <Button type="button" variant="secondary" onClick={start} className="w-full gap-2">
        <Mic className="h-4 w-4 text-primary" /> Cargar por voz
      </Button>
      {error && <p className="text-xs text-rose-400 mt-1.5">{error}</p>}
      <p className="text-[11px] text-muted-foreground/70 mt-1">
        Tocá y dictá: cliente, monto y período. Ej: "Cuota para Juan Pérez de 150000 pesos, período 2026-10".
      </p>
    </div>
  );
}
