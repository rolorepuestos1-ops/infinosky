import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Camera, X } from 'lucide-react';

// Lee códigos de barras con la cámara del celular (Chrome en Android).
// Si el navegador no lo permite (por ejemplo iPhone), el botón no aparece:
// ahí se usa la pistola lectora o se escribe el código.
export const camaraSoportada = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

export default function EscanerCamara({ onCodigo }) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState('');
  const video = useRef(null);
  const stream = useRef(null);
  const activo = useRef(false);

  const cerrar = () => {
    activo.current = false;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setAbierto(false);
  };

  useEffect(() => () => cerrar(), []);

  const abrir = async () => {
    setError('');
    try {
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf', 'qr_code'] });
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      setAbierto(true);
      activo.current = true;
      setTimeout(async () => {
        if (!video.current) return;
        video.current.srcObject = stream.current;
        await video.current.play().catch(() => {});
        const loop = async () => {
          if (!activo.current) return;
          try {
            const codes = await det.detect(video.current);
            if (codes.length && codes[0].rawValue) {
              if (navigator.vibrate) navigator.vibrate(80);
              const valor = codes[0].rawValue;
              cerrar();
              onCodigo(valor);
              return;
            }
          } catch { /* sigue intentando */ }
          setTimeout(loop, 250);
        };
        loop();
      }, 50);
    } catch (e) {
      setError('No se pudo abrir la cámara. Revisá el permiso de cámara del navegador.');
      cerrar();
    }
  };

  if (!camaraSoportada()) return null;

  return (
    <>
      <Button type="button" variant="outline" onClick={abrir} className="gap-2 w-full">
        <Camera className="h-4 w-4" /> Escanear código con la cámara
      </Button>
      {error && <p className="text-xs text-rose-400 mt-1">{error}</p>}
      {abierto && (
        <div className="fixed inset-0 z-[100] bg-black flex flex-col">
          <video ref={video} playsInline muted className="flex-1 object-cover" />
          <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-32 border-2 border-emerald-400 rounded-xl pointer-events-none" />
          <p className="absolute top-6 inset-x-0 text-center text-white text-sm">Apuntá al código de barras</p>
          <button type="button" onClick={cerrar} className="absolute bottom-8 left-1/2 -translate-x-1/2 h-14 w-14 rounded-full bg-white/90 flex items-center justify-center">
            <X className="h-6 w-6 text-black" />
          </button>
        </div>
      )}
    </>
  );
}
