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

// Analiza un cuadro del video. Devuelve { caras, descriptor, ojos, ancho } (descriptor solo si hay exactamente una cara)
export async function analizar(fa, video) {
  const r = await fa.detectAllFaces(video, new fa.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks().withFaceDescriptors();
  if (!r || r.length !== 1) return { caras: r ? r.length : 0 };
  const c = r[0];
  const ojos = (apertura(c.landmarks.getLeftEye()) + apertura(c.landmarks.getRightEye())) / 2;
  const vw = video.videoWidth || 640;
  return { caras: 1, descriptor: Array.from(c.descriptor), ojos, ancho: c.detection.box.width / vw };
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
