// Saca cuadros (fotos) de un video del teléfono, sin subir el video entero.
// 1) recorre el video cada ~0,35 s y mide qué tan nítida está cada imagen (las movidas no sirven para leer)
// 2) en cada tramo de ~1,2 s se queda con la más nítida y la saca en alta resolución.
export async function sacarCuadros(file, { tramo = 1.2, maximo = 24, lado = 2560, onAvance } = {}) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); video.preload = 'auto';
  video.src = url;
  const ir = (t) => new Promise((ok) => {
    const listo = () => { video.removeEventListener('seeked', listo); ok(); };
    video.addEventListener('seeked', listo);
    video.currentTime = t;
    setTimeout(listo, 3000);
  });
  try {
    await new Promise((ok, mal) => {
      video.onloadedmetadata = () => ok();
      video.onerror = () => mal(new Error('No pude abrir el video. Probá grabarlo desde la cámara del teléfono.'));
      setTimeout(() => mal(new Error('El video tardó demasiado en abrir.')), 20000);
    });
    // en iPhone hace falta "tocar" el video para poder moverse por él
    try { await video.play(); video.pause(); } catch (e) { /* no pasa nada */ }
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 30;
    const largoTramo = Math.max(tramo, dur / maximo);
    const nTramos = Math.max(1, Math.min(maximo, Math.round(dur / largoTramo)));
    const chico = document.createElement('canvas'); chico.width = 320; chico.height = 180;
    const cc = chico.getContext('2d', { willReadFrequently: true });
    const nitidez = () => {
      cc.drawImage(video, 0, 0, 320, 180);
      const d = cc.getImageData(0, 0, 320, 180).data; let e = 0;
      for (let y = 1; y < 179; y += 2) for (let x = 1; x < 319; x += 2) {
        const i = (y * 320 + x) * 4; const g = d[i] + d[i + 1] + d[i + 2];
        e += Math.abs(g - (d[i + 4] + d[i + 5] + d[i + 6])) + Math.abs(g - (d[i + 1280] + d[i + 1281] + d[i + 1282]));
      }
      return e;
    };
    // 1) elegir el momento más nítido de cada tramo
    const elegidos = [];
    const total = nTramos * 3;
    for (let k = 0; k < nTramos; k++) {
      let mejor = null;
      for (let j = 0; j < 3; j++) {
        const t = Math.min(dur - 0.05, Math.max(0.05, (k + (j + 0.5) / 3) * (dur / nTramos)));
        await ir(t);
        const n = nitidez();
        if (!mejor || n > mejor.n) mejor = { t, n };
        onAvance?.(k * 3 + j + 1, total, 'Buscando las imágenes más nítidas');
      }
      elegidos.push(mejor.t);
    }
    // 2) sacarlas en alta resolución
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const cuadros = [];
    for (let i = 0; i < elegidos.length; i++) {
      await ir(elegidos[i]);
      const w = video.videoWidth || 1280; const h = video.videoHeight || 720;
      const k = Math.min(1, lado / Math.max(w, h));
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9));
      if (blob) cuadros.push(new File([blob], `cuadro${i + 1}.jpg`, { type: 'image/jpeg' }));
      onAvance?.(i + 1, elegidos.length, 'Preparando imágenes');
    }
    if (!cuadros.length) throw new Error('No pude sacar imágenes del video.');
    return cuadros;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Junta lo leído en cada tanda: el mismo código en tandas seguidas es la misma caja (se toma el mayor);
// en tandas separadas son cajas distintas (se suman).
export function juntarLecturas(tandas) {
  const clave = (it) => `${String(it.marca || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)}|${String(it.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
  const acc = new Map();
  tandas.forEach((items, t) => {
    items.forEach((it) => {
      const k = clave(it);
      const ya = acc.get(k);
      if (!ya) { acc.set(k, { ...it, ultima: t }); return; }
      if (t - ya.ultima <= 1) ya.cantidad = Math.max(ya.cantidad, it.cantidad);
      else ya.cantidad += it.cantidad;
      ya.ultima = t;
      if (!ya.descripcion && it.descripcion) ya.descripcion = it.descripcion;
    });
  });
  return [...acc.values()].map(({ ultima, ...it }) => it);
}
