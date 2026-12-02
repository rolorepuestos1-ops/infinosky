// Reconocimiento facial en el navegador (sin instalar nada): face-api con TensorFlow.
// Saca de la imagen una "firma" de 128 números; la comparación con los clientes se hace en el servidor.
// Contra fotos y videos: pide parpadear (se mide la apertura de los ojos con 68 puntos de la cara).

const VERSION = '1.7.15';
const LIBS = [`https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${VERSION}/dist/face-api.esm.js`, `https://fastly.jsdelivr.net/npm/@vladmandic/face-api@${VERSION}/dist/face-api.esm.js`];
const MODELOS = [`https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${VERSION}/model/`, `https://fastly.jsdelivr.net/npm/@vladmandic/face-api@${VERSION}/model/`];

let cargando = null;
export function cargarCaras() {
  if (cargando) return cargando;
  cargando = (async () => {
    let fa = null;
    for (const u of LIBS) { try { const m = await import(/* @vite-ignore */ u); fa = m.default?.nets ? m.default : m; break; } catch { /* siguiente */ } }
    if (!fa) throw new Error('No se pudo cargar el reconocimiento facial. Revisá internet.');
    // Motor de cálculo: WebGL (rápido); si el equipo no lo soporta, el procesador
    try { if (fa.tf) { await fa.tf.setBackend('webgl'); await fa.tf.ready(); } }
    catch { try { await fa.tf.setBackend('cpu'); await fa.tf.ready(); } catch { /* queda el que haya */ } }
    let ok = false;
    for (const base of MODELOS) {
      try {
        await Promise.all([fa.nets.tinyFaceDetector.loadFromUri(base), fa.nets.faceLandmark68Net.loadFromUri(base), fa.nets.faceRecognitionNet.loadFromUri(base)]);
        ok = true; break;
      } catch { /* siguiente */ }
    }
    if (!ok) throw new Error('No se pudieron bajar los modelos de reconocimiento facial.');
    return fa;
  })();
  cargando.catch(() => { cargando = null; });
  return cargando;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Apertura del ojo (EAR): baja mucho cuando el ojo está cerrado
function apertura(ojo) {
  if (!ojo || ojo.length < 6) return 1;
  return (dist(ojo[1], ojo[5]) + dist(ojo[2], ojo[4])) / (2 * dist(ojo[0], ojo[3]) || 1);
}

// En iPhone leer directo del video falla: se copia el cuadro a un lienzo y se analiza el lienzo
let lienzo = null;
function cuadro(video) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const esc = Math.min(1, 640 / vw);
  if (!lienzo) lienzo = document.createElement('canvas');
  lienzo.width = Math.round(vw * esc); lienzo.height = Math.round(vh * esc);
  lienzo.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, lienzo.width, lienzo.height);
  return lienzo;
}

// Analiza un cuadro del video. Devuelve { caras, descriptor, ojos, ancho } (descriptor solo si hay exactamente una cara)
export async function analizar(fa, video) {
  const img = cuadro(video);
  if (!img) return { caras: 0, sinImagen: true };
  const r = await fa.detectAllFaces(img, new fa.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 })).withFaceLandmarks().withFaceDescriptors();
  if (!r || r.length !== 1) return { caras: r ? r.length : 0 };
  const c = r[0];
  const ojos = (apertura(c.landmarks.getLeftEye()) + apertura(c.landmarks.getRightEye())) / 2;
  return { caras: 1, descriptor: Array.from(c.descriptor), ojos, ancho: c.detection.box.width / img.width };
}

export function promedio(vs) {
  const o = new Array(128).fill(0);
  vs.forEach((v) => v.forEach((x, i) => { o[i] += x / vs.length; }));
  return o;
}

export async function abrirCamara(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este equipo no permite usar la cámara desde el navegador (tiene que ser https).');
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = s; video.muted = true; video.playsInline = true;
  await video.play().catch(() => {});
  return s;
}
export function cerrarCamara(s) { s?.getTracks?.().forEach((t) => t.stop()); }
