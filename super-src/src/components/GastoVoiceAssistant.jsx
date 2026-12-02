import { useState, useRef, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { Mic, MicOff, X, Loader2, CheckCircle2, Car, Building2, Check, Keyboard } from 'lucide-react';
import { formatCurrency, todayISO } from '@/lib/format';
import { Button } from '@/components/ui/button';

// Detecta soporte de micrófono / MediaRecorder
const vozSoportada = dictadoSoportado();

// Asistente de voz para carga inteligente de gastos.
// Detecta vehículo/cliente mencionado (costo directo) o gasto general de agencia.
// Confirmación en 1 toque.
export default function GastoVoiceAssistant({ autoOpen = false, onSaved, negocio = 'agencia', sinBoton = false, abrir = 0 }) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null); // { data, transcript }
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [saved, setSaved] = useState(false);
  const [modoTexto, setModoTexto] = useState(!vozSoportada); // fallback automático si no hay mic
  const [texto, setTexto] = useState('');
  const mediaRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    if (autoOpen) { setOpen(true); }
  }, [autoOpen]);
  useEffect(() => { if (abrir) { setOpen(true); setResult(null); setSaved(false); setError(''); setTexto(''); } }, [abrir]);

  const startRecording = async () => {
    setError(''); setResult(null); setSaved(false);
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
      setError('No se pudo acceder al micrófono. Podés escribir el gasto abajo.');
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
      const res = await base44.functions.invoke('escanearGastoVoz', { texto: dictado, negocio });
      const data = res.data?.data || res.data || {};
      if (!data || (!data.monto && !data.concepto)) {
        setError('No se pudieron detectar datos del gasto. Probá nuevamente.');
        return;
      }
      setResult({ data, transcript: res.data?.transcript || '' });
    } catch (e) {
      setError('Error: ' + (e?.message || e));
    } finally {
      setProcessing(false);
    }
  };

  // Procesar texto escrito en lenguaje natural (fallback sin micrófono)
  const procesarTexto = async () => {
    if (!texto.trim()) { setError('Escribí el gasto en lenguaje natural.'); return; }
    setError(''); setProcessing(true);
    try {
      const res = await base44.functions.invoke('escanearGastoVoz', { texto, negocio });
      const data = res.data?.data || res.data || {};
      if (!data || (!data.monto && !data.concepto)) {
        setError('No se pudieron detectar datos del gasto. Probá con más detalle.');
        return;
      }
      setResult({ data, transcript: texto.trim() });
    } catch (e) {
      setError('Error: ' + (e?.message || e));
    } finally {
      setProcessing(false);
    }
  };

  const reset = () => { setResult(null); setError(''); setSeconds(0); setSaved(false); setTexto(''); };

  const close = () => {
    if (recording) stopRecording();
    setOpen(false);
    reset();
  };

  const confirm = async () => {
    const d = result?.data;
    if (!d) return;
    setSaving(true);
    try {
      const monto = Number(d.monto) || 0;
      const concepto = d.concepto || (d.es_costo_directo ? `Gasto para ${d.vehiculo_descripcion || d.cliente_nombre}` : 'Gasto general');
      const fecha = todayISO();
      const baseMov = {
        tipo: 'egreso',
        concepto,
        monto,
        fecha,
        categoria: d.categoria || 'otros',
        medio_pago: d.medio_pago || 'efectivo',
        negocio, // siempre la unidad de negocio activa
        ...(d.categoria === 'comisionista' ? { comisionista: d.comisionista || '' } : {}),
      };

      if (d.es_costo_directo && d.vehiculo_id) {
        // Costo directo del vehículo: crear Comprobante (suma a la ficha del auto) + Movimiento (gastos unificados)
        const comp = await base44.entities.Comprobante.create({
          tipo: 'otro',
          tipo_movimiento: 'egreso',
          proveedor: d.cliente_nombre || 'Gasto de reacondicionamiento',
          monto_total: monto,
          fecha,
          categoria: d.categoria || 'otros',
          vehiculo_id: d.vehiculo_id,
          descripcion: concepto,
          negocio: 'agencia',
        });
        await base44.entities.Movimiento.create({ ...baseMov, comprobante_id: comp.id });
      } else {
        // Gasto general de agencia
        await base44.entities.Movimiento.create(baseMov);
      }

      setSaved(true);
      if (onSaved) onSaved();
    } catch (e) {
      setError('No se pudo guardar: ' + (e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => () => {
    if (mediaRef.current) mediaRef.current.getTracks().forEach((t) => t.stop());
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const destinoLabel = (d) => {
    if (d?.es_costo_directo && d.vehiculo_id) return d.vehiculo_descripcion || 'Vehículo';
    if (d?.es_costo_directo && d.cliente_id) return d.cliente_nombre || 'Cliente';
    return negocio === 'repuestos' ? 'Casa de Repuestos' : 'Gasto general de agencia';
  };

  return (
    <>
      {!sinBoton && <button
        onClick={() => setOpen(true)}
        className="fixed bottom-20 lg:bottom-6 right-4 z-40 h-14 w-14 rounded-full bg-amber-500 text-white shadow-lg shadow-amber-500/30 flex items-center justify-center hover:bg-amber-500/90 transition-colors"
        title="Cargar gasto por voz"
      >
        <Mic className="h-6 w-6" />
      </button>}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60" onClick={close}>
          <div className="relative w-full max-w-md rounded-2xl bg-card border border-border p-6" onClick={(e) => e.stopPropagation()}>
            <button onClick={close} className="absolute top-3 right-3 p-1.5 rounded-lg text-muted-foreground hover:bg-muted">
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-bold text-foreground mb-1">Cargar gasto por voz</h3>
            <p className="text-xs text-muted-foreground mb-5">Ej: "Yerba y azúcar 6.500", "Le pagué al comisionista Raúl 12 mil", "Gestoría 45 mil para el Fiat Uno"</p>

            {!result && !processing && !saved && !modoTexto && (
              <div className="flex flex-col items-center gap-4 py-6">
                <button
                  onClick={recording ? stopRecording : startRecording}
                  className={`h-24 w-24 rounded-full flex items-center justify-center transition-all ${recording ? 'bg-rose-500 text-white animate-pulse' : 'bg-amber-500 text-white hover:bg-amber-500/90'}`}
                >
                  {recording ? <MicOff className="h-10 w-10" /> : <Mic className="h-10 w-10" />}
                </button>
                <p className="text-sm font-medium text-foreground">
                  {recording ? `Grabando... ${seconds}s (tocá para detener)` : 'Tocá para hablar'}
                </p>
                {error && <p className="text-xs text-rose-400 text-center max-w-xs">{error}</p>}
                <button onClick={() => setModoTexto(true)} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1.5 mt-1">
                  <Keyboard className="h-3.5 w-3.5" /> Escribir el gasto en su lugar
                </button>
              </div>
            )}

            {!result && !processing && !saved && modoTexto && (
              <div className="py-2 flex flex-col gap-3">
                <p className="text-xs text-muted-foreground">Escribí el gasto en lenguaje natural. La IA detectará monto, concepto y vehículo/cliente si lo mencionás.</p>
                <textarea
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  placeholder="Ej: Comisionista Raúl 12000 · Yerba y azúcar 6500"
                  rows={3}
                  className="w-full rounded-xl border border-border bg-transparent px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
                />
                {error && <p className="text-xs text-rose-400">{error}</p>}
                <Button onClick={procesarTexto} className="w-full gap-2 bg-amber-500 hover:bg-amber-500/90 text-white">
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
                <Loader2 className="h-10 w-10 text-amber-500 animate-spin" />
                <p className="text-sm text-muted-foreground">Detectando gasto y destino...</p>
              </div>
            )}

            {result && !saved && (
              <div className="py-2">
                <p className="text-xs text-muted-foreground/70 mb-3 italic">"{result.transcript}"</p>
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 mb-4 space-y-2">
                  <div className="flex items-center gap-2 pb-2 border-b border-amber-500/20">
                    {result.data.es_costo_directo ? (
                      <div className="flex items-center gap-2">
                        <Car className="h-4 w-4 text-amber-400" />
                        <span className="text-xs font-semibold text-amber-400">COSTO DIRECTO DEL VEHÍCULO</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-sky-400" />
                        <span className="text-xs font-semibold text-sky-400">{negocio === 'repuestos' ? 'GASTO DE LA CASA DE REPUESTOS' : 'GASTO GENERAL DE LA AGENCIA'}</span>
                      </div>
                    )}
                  </div>
                  <Row label="Monto" value={formatCurrency(Number(result.data.monto) || 0)} strong />
                  <Row label="Concepto" value={result.data.concepto || '—'} />
                  <Row label="Destino" value={destinoLabel(result.data)} />
                  <Row label="Categoría" value={({ gastos_varios: 'Gastos varios', comisionista: 'Comisionista' })[result.data.categoria] || result.data.categoria || 'otros'} />
                  {result.data.categoria === 'comisionista' && <Row label="Comisionista" value={result.data.comisionista || '(sin nombre)'} />}
                  <Row label="Medio" value={(result.data.medio_pago || 'efectivo')} />
                </div>
                {error && <p className="text-xs text-rose-400 mb-2">{error}</p>}
                <button
                  onClick={confirm}
                  disabled={saving}
                  className="w-full py-3 rounded-xl bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-500/90 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-5 w-5" />}
                  {saving ? 'Guardando...' : 'Confirmar y guardar'}
                </button>
                <button onClick={reset} className="w-full mt-3 py-2.5 rounded-xl border border-border text-sm font-medium text-muted-foreground hover:bg-muted">
                  Volver a grabar
                </button>
              </div>
            )}

            {saved && (
              <div className="py-6 flex flex-col items-center gap-3">
                <CheckCircle2 className="h-12 w-12 text-emerald-400" />
                <p className="font-semibold text-emerald-400">Gasto guardado correctamente</p>
                <button onClick={reset} className="w-full mt-2 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium">
                  Cargar otro gasto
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
    <div className="flex justify-between text-sm gap-2">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className={`text-right capitalize ${strong ? 'font-bold text-foreground' : 'font-medium text-foreground'}`}>{value}</span>
    </div>
  );
}
