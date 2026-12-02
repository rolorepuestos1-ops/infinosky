import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

// Cámara de control del autocobro (opcional). Mira desde arriba la zona donde se escanea y embolsa.
// - capturar(): foto JPEG del momento del pago
// - aviso: si ve movimiento en la zona y el lector no leyó ningún código, llama a onSinEscanear()
// No se muestra en pantalla. Si la cámara de códigos ya está prendida, usa esa misma imagen (videoExterno).
export const CAM_SEG = 'autocobro_cam_seg';

const SeguridadCamara = forwardRef(function SeguridadCamara({ activa, aviso, videoExterno, ultimoEscaneo, onSinEscanear }, ref) {
  const propio = useRef(null);
  const stream = useRef(null);
  const fuente = () => videoExterno || propio.current;

  useImperativeHandle(ref, () => ({
    capturar() {
      const v = fuente();
      if (!v || !v.videoWidth) return '';
      const k = Math.min(1, 1024 / v.videoWidth);
      const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    },
  }));

  // Abre su propia cámara solo si no hay una externa
  useEffect(() => {
    if (!activa || videoExterno) return undefined;
    let vivo = true;
    (async () => {
      try {
        let id = ''; try { id = localStorage.getItem(CAM_SEG) || ''; } catch { /* */ }
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: id ? { deviceId: { exact: id }, width: { ideal: 1280 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } })
          .catch(() => navigator.mediaDevices.getUserMedia({ audio: false, video: true }));
        if (!vivo) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (propio.current) { propio.current.srcObject = s; propio.current.play().catch(() => {}); }
      } catch { /* sin cámara de control: el autocobro sigue funcionando */ }
    })();
    return () => { vivo = false; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, [activa, !!videoExterno]);

  // Detección de movimiento sin escaneo
  useEffect(() => {
    if (!activa || !aviso) return undefined;
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    let previo = null; let enMov = 0; let quieto = 0; let inicio = 0; let ultimoAviso = 0; const arranque = Date.now();
    const pendientes = [];
    const t = setInterval(() => {
      const v = fuente();
      if (!v || v.readyState < 2) return;
      ctx.drawImage(v, 0, 0, 64, 48);
      const px = ctx.getImageData(0, 0, 64, 48).data;
      const gris = new Uint8Array(64 * 48);
      for (let i = 0; i < gris.length; i++) gris[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
      if (previo) {
        let cambios = 0;
        for (let i = 0; i < gris.length; i++) if (Math.abs(gris[i] - previo[i]) > 22) cambios++;
        const hayMov = cambios / gris.length > 0.06;
        if (hayMov) { if (!enMov) inicio = Date.now(); enMov++; quieto = 0; }
        else if (enMov) {
          quieto++;
          if (quieto >= 4) { // terminó el movimiento
            if (enMov >= 3) pendientes.push({ inicio, fin: Date.now() });
            enMov = 0; quieto = 0;
          }
        }
      }
      previo = gris;
      // 2,5 s después de cada movimiento: ¿se leyó algún código mientras tanto?
      const ahora = Date.now();
      while (pendientes.length && ahora - pendientes[0].fin > 2500) {
        const m = pendientes.shift();
        const leyo = (ultimoEscaneo.current || 0) >= m.inicio - 1500;
        if (!leyo && ahora - ultimoAviso > 10000 && ahora - arranque > 5000) { ultimoAviso = ahora; onSinEscanear?.(); }
      }
    }, 200);
    return () => clearInterval(t);
  }, [activa, aviso, videoExterno]);

  if (!activa || videoExterno) return null;
  return <video ref={propio} className="fixed bottom-0 left-0 w-16 h-12 opacity-[0.01] pointer-events-none" muted playsInline autoPlay aria-hidden="true" />;
});

export default SeguridadCamara;
