import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Camera, X, ImagePlus } from 'lucide-react';

// Lector de códigos de barras con la cámara. Funciona en Android y en iPhone:
// 1) detector nativo del navegador (Chrome en Android)
// 2) zxing-wasm (motor profesional, carga desde internet la primera vez)
// Lee la franja del recuadro varias veces por segundo. Si el video no enfoca,
// "Sacar foto" usa la cámara del teléfono, que enfoca mejor.
const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];
let detectorGlobal = null;

async function prepararDetector() {
  if (detectorGlobal) return detectorGlobal;
  try {
    if ('BarcodeDetector' in window) {
      const sop = await window.BarcodeDetector.getSupportedFormats();
      if (sop.includes('ean_13')) { detectorGlobal = new window.BarcodeDetector({ formats: FORMATOS.filter((f) => sop.includes(f)) }); return detectorGlobal; }
    }
  } catch { /* sigue */ }
  // versiones fijas: nadie puede cambiar el código que se carga
  for (const url of ['https://cdn.jsdelivr.net/npm/barcode-detector@3.2.0/pure/+esm', 'https://cdn.jsdelivr.net/npm/barcode-detector@3.1.2/pure/+esm',
                     'https://fastly.jsdelivr.net/npm/barcode-detector@2/dist/es/pure.min.js']) {
    try {
      const m = await import(/* @vite-ignore */ url);
      detectorGlobal = new m.BarcodeDetector({ formats: FORMATOS });
      return detectorGlobal;
    } catch { /* prueba el siguiente */ }
  }
  return null;
}

export const camaraSoportada = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

// Lee un código de una imagen (foto). Devuelve el texto o ''.
export async function leerCodigoDeImagen(archivo) {
  const det = await prepararDetector();
  if (!det || !archivo) return '';
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas'); cv.width = img.width * k; cv.height = img.height * k;
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    const res = await det.detect(ctx.getImageData(0, 0, cv.width, cv.height));
    return (res?.[0]?.rawValue || '').trim();
  } catch { return ''; } finally { URL.revokeObjectURL(url); }
}

// embebido: la cámara queda dentro de la pantalla (autocobro), se prende sola y la lista sigue a la vista
// continuo (caja): la cámara queda en un recuadro arriba y el ticket sigue a la vista abajo
// pausado: no lee mientras hay una ventana abierta (ej. alta de un producto nuevo)
export default function EscanerCamara({ onCodigo, continuo = false, texto = 'Escanear código con la cámara', aviso = null, embebido = false, onVideo = null, pausado = false }) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState('');
  const [estado, setEstado] = useState('');
  const video = useRef(null);
  const stream = useRef(null);
  const timer = useRef(null);
  const ultimo = useRef({ c: '', t: 0 });
  const foto = useRef(null);
  const pausa = useRef(pausado);
  pausa.current = pausado;

  const cerrar = () => {
    onVideo?.(null);
    clearInterval(timer.current); timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setAbierto(false);
  };
  useEffect(() => { if (embebido && camaraSoportada()) abrir(); return () => cerrar(); }, []);

  const entregar = (valor) => {
    const c = String(valor || '').trim();
    if (!c) return;
    // El mismo código vuelve a contar recién cuando se saca de la cámara (1,2 s sin verlo):
    // así un producto que queda frente a la cámara no se suma varias veces
    if (c === ultimo.current.c && Date.now() - ultimo.current.t < (embebido ? 1200 : 1500)) { if (embebido) ultimo.current.t = Date.now(); return; }
    ultimo.current = { c, t: Date.now() };
    if (navigator.vibrate) navigator.vibrate(80);
    if (!continuo) cerrar(); else setEstado(embebido ? 'Pasá el próximo producto' : 'Leído ' + c + ' · pasá el próximo');
    onCodigo(c);
  };

  const abrir = async () => {
    setError(''); setEstado('Preparando lector…'); setAbierto(true);
    const det = await prepararDetector();
    if (!det) { setError('No se pudo cargar el lector. Revisá internet.'); setAbierto(false); return; }
    await new Promise((r) => setTimeout(r, 50)); // espera a que se dibuje el visor
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      const v = video.current;
      v.srcObject = stream.current; await v.play().catch(() => {});
      onVideo?.(v);
      try { await stream.current.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* */ }
    } catch {
      setError('No se pudo abrir la cámara. Revisá el permiso de cámara del navegador.'); cerrar(); return;
    }
    setEstado(embebido ? 'Mostrá el código de barras a la cámara' : 'Poné el código dentro del recuadro, a unos 15 cm');
    const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
    let ocupado = false; let giro = 0;
    timer.current = setInterval(async () => {
      const v = video.current;
      if (ocupado || pausa.current || !v || v.readyState < 2 || !v.videoWidth) return;
      ocupado = true;
      try {
        const W = v.videoWidth; const H = v.videoHeight;
        const fh = giro++ % 2 ? 0.55 : 0.35;
        const sx = W * 0.05; const sw = W * 0.9; const sh = H * fh; const sy = (H - sh) / 2;
        const k = Math.min(1, 1280 / sw);
        cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
        ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
        const res = await det.detect(ctx.getImageData(0, 0, cv.width, cv.height));
        if (res?.length && res[0].rawValue) entregar(res[0].rawValue);
      } catch { /* sigue intentando */ }
      ocupado = false;
    }, 150);
  };

  const porFoto = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setEstado('Leyendo foto…');
    const c = await leerCodigoDeImagen(f);
    if (c) entregar(c); else setError('No encontré un código en la foto. Probá más cerca y derecho.');
  };

  if (embebido) {
    return (
      <div className="relative w-full h-44 sm:h-56 rounded-2xl overflow-hidden bg-black border border-border">
        <video ref={video} playsInline muted autoPlay className="w-full h-full object-cover" />
        <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-20 border-2 border-emerald-400 rounded-xl pointer-events-none" />
        <p className="absolute top-2 inset-x-2 text-center text-white text-sm font-medium drop-shadow">{error || estado}</p>
        {!abierto && !error && camaraSoportada() && <button type="button" onClick={abrir} className="absolute inset-0 flex items-center justify-center gap-2 text-white"><Camera className="h-6 w-6" /> Prender la cámara</button>}
        {error && <button type="button" onClick={abrir} className="absolute bottom-2 left-1/2 -translate-x-1/2 text-xs underline text-white">Reintentar</button>}
      </div>
    );
  }

  if (continuo && abierto) {
    return (
      <div className="sticky top-16 z-30 w-full h-40 sm:h-52 rounded-2xl overflow-hidden bg-black border border-border shadow-lg">
        <video ref={video} playsInline muted autoPlay className="w-full h-full object-cover" />
        <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-16 border-2 border-emerald-400 rounded-xl pointer-events-none" />
        <p className="absolute top-2 left-3 right-14 text-white text-xs font-medium drop-shadow">{error || (pausado ? 'En pausa' : estado)}</p>
        <button type="button" onClick={cerrar} aria-label="Cerrar cámara" className="absolute top-2 right-2 h-10 w-10 rounded-full bg-white/90 flex items-center justify-center">
          <X className="h-5 w-5 text-black" />
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="flex gap-2">
        {camaraSoportada() && (
          <Button type="button" variant="outline" onClick={abrir} className="gap-2 flex-1 min-w-0">
            <Camera className="h-4 w-4 shrink-0" /> <span className="truncate">{texto}</span>
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => foto.current?.click()} className="gap-2 shrink-0" title="Sacar foto al código">
          <ImagePlus className="h-4 w-4" /> Foto
        </Button>
        <input ref={foto} type="file" accept="image/*" capture="environment" hidden onChange={porFoto} />
      </div>
      {error && <p className="text-xs text-rose-400 mt-1">{error}</p>}
      {abierto && !continuo && (
        <div className="fixed inset-0 z-[100] bg-black flex flex-col">
          <video ref={video} playsInline muted autoPlay className="flex-1 object-cover" />
          <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-32 border-2 border-emerald-400 rounded-xl pointer-events-none" />
          <p className="absolute top-6 inset-x-4 text-center text-white text-sm drop-shadow">{estado}</p>
          {aviso && <div className={`absolute top-16 inset-x-4 rounded-2xl px-4 py-3 text-center text-lg font-semibold shadow-lg ${aviso.tipo === 'error' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'}`}>{aviso.texto}</div>}
          <button type="button" onClick={cerrar} className="absolute bottom-8 left-1/2 -translate-x-1/2 h-14 w-14 rounded-full bg-white/90 flex items-center justify-center">
            <X className="h-6 w-6 text-black" />
          </button>
        </div>
      )}
    </>
  );
}
