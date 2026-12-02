import { useState, useRef, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { Mic, MicOff, X, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatCurrency, monthLabel, formatDate } from '@/lib/format';
import WhatsAppConfirm from '@/components/WhatsAppConfirm';

export default function VoiceAssistant() {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const mediaRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  const startRecording = async () => {
    setError('');
    setResult(null);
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
      setError('No se pudo acceder al micrófono: ' + e.message);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (mediaRef.current) {
      mediaRef.current.getTracks().forEach((t) => t.stop());
      mediaRef.current = null;
    }
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setRecording(false);
  };

  const handleStop = async () => {
    const dictado = (recorderRef.current?.texto || '').trim();
    if (!dictado) { setError(recorderRef.current?.error || 'No se escuchó nada. Tocá el micrófono y hablá de nuevo.'); return; }
    setProcessing(true);
    try {
      const res = await base44.functions.invoke('asistenteVoz', { texto: dictado });
      const data = res.data;
      if (data && data.success) {
        setResult({ success: true, transcript: data.transcript, pago: data.pago });
      } else if (data && data.error) {
        setError(data.error);
        setResult({ success: false, transcript: data.transcript || '' });
      } else {
        setError('No se pudo procesar el audio.');
      }
    } catch (e) {
      setError('Error: ' + e.message);
    } finally {
      setProcessing(false);
    }
  };

  const reset = () => { setResult(null); setError(''); setSeconds(0); };

  const close = () => {
    if (recording) stopRecording();
    setOpen(false);
    reset();
  };

  useEffect(() => () => {
    if (mediaRef.current) mediaRef.current.getTracks().forEach((t) => t.stop());
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-20 lg:bottom-6 right-4 z-40 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 flex items-center justify-center hover:bg-primary/90 transition-colors"
        title="Asistente de voz"
      >
        <Mic className="h-6 w-6" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60" onClick={close}>
          <div className="relative w-full max-w-md rounded-2xl bg-card border border-border p-6" onClick={(e) => e.stopPropagation()}>
            <button onClick={close} className="absolute top-3 right-3 p-1.5 rounded-lg text-muted-foreground hover:bg-muted">
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-bold text-foreground mb-1">Asistente de voz</h3>
            <p className="text-xs text-muted-foreground mb-5">Ej: "Cobré la cuota de agosto de Juan Pérez en efectivo"</p>

            {!result && !processing && (
              <div className="flex flex-col items-center gap-4 py-6">
                <button
                  onClick={recording ? stopRecording : startRecording}
                  className={`h-24 w-24 rounded-full flex items-center justify-center transition-all ${recording ? 'bg-rose-500 text-white animate-pulse' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}
                >
                  {recording ? <MicOff className="h-10 w-10" /> : <Mic className="h-10 w-10" />}
                </button>
                <p className="text-sm font-medium text-foreground">
                  {recording ? `Grabando... ${seconds}s (tocá para detener)` : 'Tocá para hablar'}
                </p>
                {error && <p className="text-xs text-rose-400 text-center max-w-xs">{error}</p>}
              </div>
            )}

            {processing && (
              <div className="flex flex-col items-center gap-3 py-10">
                <Loader2 className="h-10 w-10 text-primary animate-spin" />
                <p className="text-sm text-muted-foreground">Procesando audio...</p>
              </div>
            )}

            {result && result.success && (
              <div className="py-2">
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                  <p className="font-semibold text-emerald-400">Pago registrado correctamente</p>
                </div>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 mb-4 space-y-1.5">
                  <Row label="Cliente" value={result.pago.cliente_nombre} />
                  <Row label="Cuota" value={`#${result.pago.cuota_numero} — ${monthLabel(result.pago.periodo)}`} />
                  <Row label="Monto" value={formatCurrency(result.pago.monto)} strong />
                  <Row label="Medio" value={result.pago.medio_pago} />
                  <Row label="Fecha" value={formatDate(result.pago.fecha_pago)} />
                </div>
                <p className="text-xs text-muted-foreground/70 mb-3 italic">"{result.transcript}"</p>
                <WhatsAppConfirm pago={result.pago} />
                <button onClick={reset} className="w-full mt-4 py-2.5 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted">
                  Registrar otro pago
                </button>
              </div>
            )}

            {result && !result.success && (
              <div className="py-4">
                <div className="flex items-center gap-2 mb-2">
                  <AlertCircle className="h-5 w-5 text-amber-400" />
                  <p className="font-semibold text-amber-400">No se pudo completar</p>
                </div>
                <p className="text-sm text-muted-foreground">{error}</p>
                {result.transcript && <p className="text-xs text-muted-foreground/70 mt-2 italic">"{result.transcript}"</p>}
                <button onClick={reset} className="w-full mt-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium">
                  Intentar nuevamente
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={`capitalize ${strong ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>{value}</span>
    </div>
  );
}
