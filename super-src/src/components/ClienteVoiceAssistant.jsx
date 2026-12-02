import { useState, useRef, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { Mic, MicOff, X, Loader2, CheckCircle2, Check, Keyboard, User } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Detecta soporte de micrófono / MediaRecorder
const vozSoportada = dictadoSoportado();

// Asistente de voz para carga inteligente de clientes.
// Extrae nombre/apellido, DNI/CUIT, teléfono, dirección, email y observaciones.
// onConfirm(data) recibe los datos pre-poblados para llenar el formulario.
export default function ClienteVoiceAssistant({ open, onClose, onConfirm }) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState(null); // { data, transcript }
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [modoTexto, setModoTexto] = useState(!vozSoportada);
  const [texto, setTexto] = useState('');
  const mediaRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  const startRecording = async () => {
    setError(''); setResult(null);
    try {
      const stream = null;
      mediaRef.current = stream;
      const recorder = new Dictado();
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = handleStop;
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (e) {
      setError('No se pudo acceder al micrófono. Podés escribir los datos abajo.');
      setModoTexto(true);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    if (mediaRef.current) { mediaRef.current.getTracks().forEach((t) => t.stop()); mediaRef.current = null; }
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setRecording(false);
  };

  const handleStop = async () => {
    const dictado = (recorderRef.current?.texto || '').trim();
    if (!dictado) { setError(recorderRef.current?.error || 'No se escuchó nada. Tocá el micrófono y hablá de nuevo.'); return; }
    setProcessing(true);
    try {
      const res = await base44.functions.invoke('escanearClienteVoz', { texto: dictado });
      const data = res.data?.data || {};
      if (!data || (!data.nombre && !data.dni_cuit)) {
        setError('No se pudieron detectar datos del cliente. Probá nuevamente.');
        return;
      }
      setResult({ data, transcript: res.data?.transcript || '' });
    } catch (e) {
      setError('Error: ' + (e?.message || e));
    } finally {
      setProcessing(false);
    }
  };

  const procesarTexto = async () => {
    if (!texto.trim()) { setError('Escribí los datos del cliente en lenguaje natural.'); return; }
    setError(''); setProcessing(true);
    try {
      const res = await base44.functions.invoke('escanearClienteVoz', { texto });
      const data = res.data?.data || {};
      if (!data || (!data.nombre && !data.dni_cuit)) {
        setError('No se pudieron detectar datos del cliente. Probá con más detalle.');
        return;
      }
      setResult({ data, transcript: texto.trim() });
    } catch (e) {
      setError('Error: ' + (e?.message || e));
    } finally {
      setProcessing(false);
    }
  };

  const reset = () => { setResult(null); setError(''); setSeconds(0); setTexto(''); };

  const close = () => {
    if (recording) stopRecording();
    onClose();
    reset();
  };

  const confirm = () => {
    if (!result?.data) return;
    onConfirm(result.data);
    close();
  };

  useEffect(() => () => {
    if (mediaRef.current) mediaRef.current.getTracks().forEach((t) => t.stop());
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60" onClick={close}>
      <div className="relative w-full max-w-md rounded-2xl bg-card border border-border p-6" onClick={(e) => e.stopPropagation()}>
        <button onClick={close} className="absolute top-3 right-3 p-1.5 rounded-lg text-muted-foreground hover:bg-muted">
          <X className="h-5 w-5" />
        </button>
        <h3 className="font-bold text-foreground mb-1 flex items-center gap-2">
          <User className="h-5 w-5 text-primary" /> Cargar cliente por voz
        </h3>
        <p className="text-xs text-muted-foreground mb-5">Ej: "Nuevo cliente Carlos Gómez, CUIT 20-30123456-8, celular 11 4567 8900, dirección Calle Italia 450"</p>

        {!result && !processing && !modoTexto && (
          <div className="flex flex-col items-center gap-4 py-6">
            <button
              onClick={recording ? stopRecording : startRecording}
              className={`h-24 w-24 rounded-full flex items-center justify-center transition-all ${recording ? 'bg-rose-500 text-white animate-pulse' : 'bg-primary text-white hover:bg-primary/90'}`}
            >
              {recording ? <MicOff className="h-10 w-10" /> : <Mic className="h-10 w-10" />}
            </button>
            <p className="text-sm font-medium text-foreground">
              {recording ? `Grabando... ${seconds}s (tocá para detener)` : 'Tocá para hablar'}
            </p>
            {error && <p className="text-xs text-rose-400 text-center max-w-xs">{error}</p>}
            <button onClick={() => setModoTexto(true)} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1.5 mt-1">
              <Keyboard className="h-3.5 w-3.5" /> Escribir los datos en su lugar
            </button>
          </div>
        )}

        {!result && !processing && modoTexto && (
          <div className="py-2 flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">Escribí los datos del cliente en lenguaje natural. La IA los clasificará en los campos del formulario.</p>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Ej: Nuevo cliente Carlos Gómez, CUIT 20-30123456-8, celular 11 4567 8900, dirección Calle Italia 450"
              rows={3}
              className="w-full rounded-xl border border-border bg-transparent px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
            />
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <Button onClick={procesarTexto} className="w-full gap-2">
              <Keyboard className="h-4 w-4" /> Analizar texto
            </Button>
            {vozSoportada && (
              <button onClick={() => { setModoTexto(false); setError(''); }} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1.5 justify-center">
                <Mic className="h-3.5 w-3.5" /> Usar micrófono
              </button>
            )}
          </div>
        )}

        {processing && (
          <div className="flex flex-col items-center gap-3 py-10">
            <Loader2 className="h-10 w-10 text-primary animate-spin" />
            <p className="text-sm text-muted-foreground">Detectando datos del cliente...</p>
          </div>
        )}

        {result && (
          <div className="py-2">
            <p className="text-xs text-muted-foreground/70 mb-3 italic">"{result.transcript}"</p>
            <div className="rounded-xl bg-primary/10 border border-primary/30 p-4 mb-4 space-y-2">
              <Row label="Nombre" value={result.data.nombre || '—'} />
              <Row label="Apellido" value={result.data.apellido || '—'} />
              <Row label="DNI / CUIT" value={result.data.dni_cuit || '—'} />
              <Row label="Teléfono" value={result.data.telefono || '—'} />
              <Row label="Dirección" value={result.data.direccion || '—'} />
              {result.data.email && <Row label="Email" value={result.data.email} />}
              {result.data.observaciones && <Row label="Observaciones" value={result.data.observaciones} />}
            </div>
            {error && <p className="text-xs text-rose-400 mb-2">{error}</p>}
            <p className="text-xs text-muted-foreground/70 mb-3">Revisá los datos antes de continuar. Podrás ajustarlos en el formulario.</p>
            <button
              onClick={confirm}
              className="w-full py-3 rounded-xl bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/90"
            >
              <Check className="h-5 w-5" /> Llenar formulario
            </button>
            <button onClick={reset} className="w-full mt-3 py-2.5 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted">
              Volver a grabar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between text-sm gap-2">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className="text-right font-medium text-foreground break-words">{value}</span>
    </div>
  );
}
