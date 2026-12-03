// Dibujar un QR (pago de Mercado Pago o QR fiscal de ARCA). La librería se baja una sola vez.
let libQR = null;
const conTiempo = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), ms))]);
export async function cargarLibQR() {
  if (libQR) return libQR;
  for (const url of ['https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm', 'https://fastly.jsdelivr.net/npm/qrcode@1.5.4/+esm', 'https://esm.sh/qrcode@1.5.4']) {
    try {
      const m = await conTiempo(import(/* @vite-ignore */ url), 7000);
      libQR = m.default || m;
      return libQR;
    } catch { /* prueba el siguiente */ }
  }
  return null;
}
export async function dibujarQR(texto, ancho = 520) {
  const QR = await cargarLibQR();
  if (!QR) return '';
  try { return await QR.toDataURL(texto, { width: ancho, margin: 1, errorCorrectionLevel: 'M' }); } catch { return ''; }
}
