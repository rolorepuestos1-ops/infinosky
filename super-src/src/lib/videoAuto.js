// =====================================================================
//  Video del vehículo para mostrarlo al cliente.
//  Se arma en el mismo celular (no hace falta un servidor de video):
//  cada parte filmada se dibuja en un lienzo vertical 1080x1920 con
//  el logo, los datos y el nombre de la parte, y se graba en tiempo real.
// =====================================================================

const W = 1080;
const H = 1920;
const FPS = 30;
const INTRO = 2.5;
const FINAL = 5;
const AZUL = '#1d5ad6';
const OSCURO = '#141a24';
const FUENTE = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

// ---------- utilidades ----------
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const cuadro = () => new Promise((ok) => requestAnimationFrame(ok));

function cargarImagen(src) {
  return new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok(i.naturalWidth ? i : null);
    i.onerror = () => ok(null);
    i.src = src;
  });
}

export function formatoSoportado() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return '';
  const lista = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return lista.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
}

// Abre un video del teléfono para leerlo cuadro por cuadro.
// En iPhone (Safari/Chrome) el video tiene que estar en la página y haber arrancado una vez:
// si no, nunca termina de cargar ("tardó demasiado en abrir").
function abrirVideo(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.setAttribute('muted', '');
  v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  document.body.appendChild(v);
  const cerrar = () => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* nada */ } v.remove(); URL.revokeObjectURL(url); };
  const abierto = { v, url, cerrar };
  return new Promise((ok, mal) => {
    let listo = false;
    const fallar = (texto) => { if (listo) return; listo = true; clearTimeout(t); cerrar(); mal(new Error(texto)); };
    const t = setTimeout(() => fallar('El video tardó demasiado en abrir. Probá de nuevo; si sigue, filmalo con la cámara del teléfono (no desde WhatsApp).'), 60000);
    v.onerror = () => fallar('No pude abrir el video. Volvé a filmarlo con la cámara del teléfono.');
    v.onloadedmetadata = async () => {
      // arrancarlo un instante (sin sonido) para que cargue la imagen
      try { await v.play(); } catch { /* se intenta igual */ }
      try { v.pause(); } catch { /* nada */ }
      const conImagen = () => v.readyState >= 2;
      for (let i = 0; i < 100 && !conImagen(); i++) await espera(100);
      if (listo) return;
      listo = true;
      clearTimeout(t);
      ok(abierto);
    };
    v.src = url;
    v.load();
  });
}

// Duración de un video (para mostrarla en la lista)
export async function duracionVideo(file) {
  try {
    const a = await abrirVideo(file);
    const d = Number.isFinite(a.v.duration) ? a.v.duration : 0;
    a.cerrar();
    return d;
  } catch { return 0; }
}

function irA(v, t) {
  return new Promise((ok) => {
    if (Math.abs(v.currentTime - t) < 0.05) { ok(); return; }
    const listo = () => { v.removeEventListener('seeked', listo); ok(); };
    v.addEventListener('seeked', listo);
    v.currentTime = t;
    setTimeout(listo, 3000);
  });
}

function redondeado(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Achica la letra hasta que el texto entre en el ancho
function letraQueEntra(ctx, texto, peso, tam, ancho, min = 28) {
  let t = tam;
  ctx.font = `${peso} ${t}px ${FUENTE}`;
  while (t > min && ctx.measureText(texto).width > ancho) {
    t -= 2;
    ctx.font = `${peso} ${t}px ${FUENTE}`;
  }
  return t;
}

function partirLineas(ctx, texto, ancho, maxLineas) {
  const palabras = String(texto || '').split(/\s+/).filter(Boolean);
  const lineas = [];
  let actual = '';
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p;
    if (ctx.measureText(prueba).width <= ancho || !actual) actual = prueba;
    else { lineas.push(actual); actual = p; }
  }
  if (actual) lineas.push(actual);
  if (lineas.length > maxLineas) {
    const cortadas = lineas.slice(0, maxLineas);
    cortadas[maxLineas - 1] = cortadas[maxLineas - 1].replace(/\s*\S*$/, '') + '…';
    return cortadas;
  }
  return lineas;
}

export const precioTexto = (n) => (Number(n) > 0 ? `$ ${Number(n).toLocaleString('es-AR')}` : '');
export const kmTexto = (n) => (Number(n) > 0 ? `${Number(n).toLocaleString('es-AR')} km` : '');

export function datosDelVehiculo(v, { mostrarPrecio = true, comentario = '', whatsapp = '' } = {}) {
  const titulo = `${v.marca || ''} ${v.modelo || ''}`.trim();
  const sub = [v.anio, kmTexto(v.kilometros), v.color].filter(Boolean).join(' · ');
  return {
    titulo,
    sub,
    anio: v.anio ? String(v.anio) : '',
    km: kmTexto(v.kilometros),
    color: v.color || '',
    precio: mostrarPrecio ? precioTexto(v.precio_venta) : '',
    comentario: comentario.trim(),
    whatsapp,
  };
}

// WhatsApp para mostrar: 5492392412345 -> 2392 412345
export function whatsappVisible(n) {
  const d = String(n || '').replace(/\D/g, '');
  const local = d.startsWith('549') ? d.slice(3) : d;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4)}` : local;
}

// ---------- dibujo ----------
function crearPintor(ctx, logo, datos) {
  const fondo = document.createElement('canvas');
  fondo.width = 27; fondo.height = 48;
  const fctx = fondo.getContext('2d');

  const dibujarLogo = (x, y, ancho) => {
    if (!logo) return 0;
    const alto = ancho * (logo.naturalHeight / logo.naturalWidth);
    ctx.drawImage(logo, x, y, ancho, alto);
    return alto;
  };

  const tarjetaBlanca = (zoomLogo) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = AZUL;
    ctx.fillRect(0, 0, W, 18);
    ctx.fillRect(0, H - 18, W, 18);
    return zoomLogo;
  };

  const intro = (p) => {
    tarjetaBlanca();
    const ancho = 620 * (1 + 0.04 * p);
    const altoLogo = logo ? ancho * (logo.naturalHeight / logo.naturalWidth) : 0;
    dibujarLogo((W - ancho) / 2, 560 - altoLogo / 2, ancho);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = OSCURO;
    const encabezado = datos.titulo || 'Mirá este vehículo en video';
    letraQueEntra(ctx, encabezado, 800, datos.titulo ? 92 : 64, W - 140);
    ctx.fillText(encabezado, W / 2, 1040);
    if (datos.sub) {
      ctx.fillStyle = '#5b6474';
      letraQueEntra(ctx, datos.sub, 500, 54, W - 140);
      ctx.fillText(datos.sub, W / 2, 1130);
    }
    ctx.fillStyle = AZUL;
    ctx.fillRect(W / 2 - 90, 1190, 180, 10);
    const a = Math.max(0, 1 - p * 6); // aparece desde negro
    if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); }
  };

  const clip = (v, titulo, t, largo) => {
    const vw = v.videoWidth || 1280;
    const vh = v.videoHeight || 720;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const llena = Math.abs(vw / vh - W / H) < 0.03;
    if (!llena) {
      // fondo: la misma imagen muy ampliada (queda desenfocada) y oscurecida
      const k = Math.max(fondo.width / vw, fondo.height / vh);
      fctx.drawImage(v, (fondo.width - vw * k) / 2, (fondo.height - vh * k) / 2, vw * k, vh * k);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(fondo, 0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, 0, W, H);
    }
    // el video entero, sin recortar el vehículo
    const k = llena ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
    ctx.drawImage(v, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);

    // franja de arriba: logo + modelo
    const g = ctx.createLinearGradient(0, 0, 0, 330);
    g.addColorStop(0, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 330);
    let x = 44;
    if (logo) {
      ctx.fillStyle = '#fff';
      redondeado(ctx, 40, 56, 196, 140, 22);
      ctx.fill();
      const alto = 176 * (logo.naturalHeight / logo.naturalWidth);
      ctx.drawImage(logo, 50, 56 + (140 - alto) / 2, 176, alto);
      x = 266;
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 12;
    letraQueEntra(ctx, datos.titulo, 800, 56, W - x - 40);
    ctx.fillText(datos.titulo, x, 118);
    if (datos.sub) {
      letraQueEntra(ctx, datos.sub, 500, 40, W - x - 40);
      ctx.fillText(datos.sub, x, 176);
    }
    ctx.shadowBlur = 0;

    // cartel de la parte que se está viendo
    if (!titulo) {
      const f0 = Math.max(0, 1 - t / 0.25, 1 - (largo - t) / 0.25);
      if (f0 > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, f0)})`; ctx.fillRect(0, 0, W, H); }
      return;
    }
    const entrada = Math.min(1, t / 0.35);
    const texto = titulo.toUpperCase();
    const tam = letraQueEntra(ctx, texto, 800, 58, W - 200);
    const ancho = ctx.measureText(texto).width + 90;
    const alto = tam + 54;
    const y = H - 300 + (1 - entrada) * 60;
    ctx.globalAlpha = entrada;
    ctx.fillStyle = AZUL;
    redondeado(ctx, (W - ancho) / 2, y, ancho, alto, alto / 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(texto, W / 2, y + alto / 2 + tam * 0.36);
    ctx.globalAlpha = 1;

    // fundido corto entre partes
    const f = Math.max(0, 1 - t / 0.25, 1 - (largo - t) / 0.25);
    if (f > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(1, f)})`; ctx.fillRect(0, 0, W, H); }
  };

  const final = (p) => {
    tarjetaBlanca();
    const altoLogo = dibujarLogo((W - 440) / 2, 120, 440);
    let y = 120 + (altoLogo || 0) + 120;
    ctx.textAlign = 'center';
    ctx.fillStyle = OSCURO;
    letraQueEntra(ctx, datos.titulo, 800, 84, W - 120);
    ctx.fillText(datos.titulo, W / 2, y);
    y += 70;

    const filas = [['Año', datos.anio], ['Kilómetros', datos.km], ['Color', datos.color]].filter((f) => f[1]);
    for (const [et, val] of filas) {
      y += 88;
      ctx.fillStyle = '#eef2f8';
      redondeado(ctx, 90, y - 62, W - 180, 86, 20);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = '#5b6474';
      ctx.font = `500 42px ${FUENTE}`;
      ctx.fillText(et, 130, y - 5);
      ctx.textAlign = 'right';
      ctx.fillStyle = OSCURO;
      letraQueEntra(ctx, val, 700, 46, W - 600);
      ctx.fillText(val, W - 130, y - 5);
      y += 14;
    }

    y += 150;
    ctx.textAlign = 'center';
    if (datos.precio) {
      ctx.fillStyle = AZUL;
      letraQueEntra(ctx, datos.precio, 900, 120, W - 120);
      ctx.fillText(datos.precio, W / 2, y);
    } else {
      ctx.fillStyle = AZUL;
      ctx.font = `800 70px ${FUENTE}`;
      ctx.fillText(datos.titulo ? 'Consultá el precio' : 'Consultanos', W / 2, y);
    }

    if (datos.comentario) {
      y += 100;
      ctx.fillStyle = '#3b4352';
      ctx.font = `500 44px ${FUENTE}`;
      for (const l of partirLineas(ctx, datos.comentario, W - 180, 3)) { ctx.fillText(l, W / 2, y); y += 60; }
    }

    // contacto
    const yc = H - 330;
    if (datos.whatsapp) {
      const texto = `WhatsApp ${whatsappVisible(datos.whatsapp)}`;
      const tam = letraQueEntra(ctx, texto, 800, 56, W - 260);
      const ancho = ctx.measureText(texto).width + 110;
      ctx.fillStyle = '#1faa53';
      redondeado(ctx, (W - ancho) / 2, yc - tam - 30, ancho, tam + 60, (tam + 60) / 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(texto, W / 2, yc + 4);
    }
    ctx.fillStyle = '#5b6474';
    ctx.font = `600 44px ${FUENTE}`;
    ctx.fillText('@nf_automotores13', W / 2, H - 170);

    const a = Math.max(0, 1 - p * 8);
    if (a > 0) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.fillRect(0, 0, W, H); }
  };

  return { intro, clip, final };
}

/**
 * Arma el video final.
 * clips: [{ file, titulo, sonido }]   (en el orden en que se muestran)
 * datos: resultado de datosDelVehiculo()
 * lienzo: <canvas> opcional para ver cómo se arma en pantalla
 * Devuelve { blob, ext, tipo, portada }
 * IMPORTANTE: llamarla directo desde el toque del botón (el sonido necesita ese permiso).
 */
export async function armarVideo({ clips, datos, lienzo, onAvance, maxPorClip = 10, audio = null }) {
  const formato = formatoSoportado();
  if (!formato) throw new Error('Este navegador no puede armar videos. Usá Google Chrome actualizado (Android) o Safari (iPhone).');

  // El sonido se prepara antes de cualquier espera, mientras dura el permiso del toque
  // (si ya viene uno creado en el toque del botón, se usa ese)
  let actx = null;
  let destino = null;
  if (clips.some((c) => c.sonido)) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      actx = audio || new AC();
      destino = actx.createMediaStreamDestination();
      actx.resume?.();
    } catch { actx = null; destino = null; }
  } else if (audio) { try { audio.close(); } catch { /* nada */ } }

  const canvas = lienzo || document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const logo = (await cargarImagen('/fiesta/img/logo-nf.png')) || (await cargarImagen('/logo.jpeg'));
  const pintor = crearPintor(ctx, logo, datos);

  const abiertos = [];
  const archivos = new Map(); // un solo reproductor por archivo (varias partes pueden salir del mismo video)
  let lock = null;
  let oculto = false;
  const alOcultar = () => { if (document.hidden) oculto = true; };

  try {
    // 1) abrir todo antes de empezar, así no hay cortes en el medio
    for (const c of clips) {
      let a = archivos.get(c.file);
      if (!a) { a = await abrirVideo(c.file); a.sonido = false; a.conectado = false; archivos.set(c.file, a); }
      if (c.sonido) a.sonido = true;
      const v = a.v;
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 8;
      const ini = Math.max(0, c.ini ?? (dur > 3 ? 0.3 : 0)); // el arranque suele salir movido
      const fin = Math.min(dur - 0.05, c.fin ?? dur - 0.1);
      const util = Math.max(0.5, fin - ini);
      const max = c.max ?? maxPorClip;
      // si la parte es larga se acelera un poco (hasta el doble) para no cortar nada;
      // la del motor con sonido va a velocidad normal
      const vel = c.sonido ? 1 : Math.min(c.velMax ?? 2, Math.max(1, util / max));
      const largo = Math.min(util / vel, c.sonido ? max + 4 : max);
      abiertos.push({ ...c, a, v, ini, vel, largo });
    }
    if (actx && destino) {
      for (const a of archivos.values()) {
        if (!a.sonido) continue;
        try { actx.createMediaElementSource(a.v).connect(destino); a.conectado = true; } catch { /* queda sin sonido */ }
      }
    }
    const total = INTRO + abiertos.reduce((a, c) => a + c.largo, 0) + FINAL;

    // 2) grabar el lienzo
    const stream = canvas.captureStream(FPS);
    if (destino) destino.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    let rec;
    try { rec = new MediaRecorder(stream, { mimeType: formato, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 128_000 }); }
    catch { rec = new MediaRecorder(stream); }
    const partes = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) partes.push(e.data); };
    const termino = new Promise((ok) => { rec.onstop = ok; });

    try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
    document.addEventListener('visibilitychange', alOcultar);

    let hecho = 0;
    const avance = (t) => onAvance?.(Math.min(0.99, (hecho + t) / total));
    const animar = async (dur, dibujar) => {
      const inicio = performance.now();
      for (;;) {
        const t = (performance.now() - inicio) / 1000;
        if (t >= dur) break;
        dibujar(t);
        avance(t);
        await cuadro();
      }
    };

    pintor.intro(0);
    rec.start(1000);
    const grabando = performance.now();
    await animar(INTRO, (t) => pintor.intro(t / INTRO));
    hecho += INTRO;

    let portada = null;
    for (const c of abiertos) {
      const v = c.v;
      v.muted = !(c.sonido && c.a.conectado);
      await irA(v, c.ini);
      v.playbackRate = c.vel;
      try { await v.play(); }
      catch { v.muted = true; try { await v.play(); } catch { /* se dibuja quieto */ } }
      const inicio = performance.now();
      for (;;) {
        const t = (performance.now() - inicio) / 1000;
        if (t >= c.largo || v.ended) break;
        pintor.clip(v, c.titulo, t, c.largo);
        avance(t);
        if (!portada && t > 1) {
          const p = new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
          portada = p;
        }
        await cuadro();
      }
      v.pause();
      hecho += c.largo;
    }

    await animar(FINAL, (t) => pintor.final(t / FINAL));
    // último cuadro un instante más, para que no se corte de golpe
    pintor.final(1);
    await espera(300);
    rec.stop();
    await termino;
    const segundos = (performance.now() - grabando) / 1000;

    if (oculto) throw new Error('Mientras se armaba saliste de la pantalla y el video quedó cortado. Volvé a tocar "Armar video" y esperá sin cambiar de app.');
    if (!partes.length) throw new Error('No se pudo grabar el video. Probá de nuevo con Chrome actualizado.');
    const tipo = (rec.mimeType || formato).split(';')[0] || 'video/webm';
    let blob = new Blob(partes, { type: tipo });
    if (tipo.includes('mp4')) blob = new Blob([arreglarDuracionMp4(new Uint8Array(await blob.arrayBuffer()), segundos)], { type: tipo });
    onAvance?.(1);
    return { blob, tipo, ext: tipo.includes('mp4') ? 'mp4' : 'webm', portada: portada ? await portada : null };
  } finally {
    document.removeEventListener('visibilitychange', alOcultar);
    for (const a of archivos.values()) a.cerrar();
    try { await lock?.release(); } catch { /* nada */ }
    try { await actx?.close(); } catch { /* nada */ }
  }
}

// ---------- Un solo video: la IA mira cuadros y elige las partes ----------
export const PARTES = {
  frente: 'Frente',
  lateral: 'Lateral',
  atras: 'Parte trasera',
  interior: 'Interior',
  tablero: 'Tablero y kilómetros',
  baul: 'Baúl',
  motor: 'Motor',
  detalle: '',
};

// Saca cuadros chicos a lo largo de todo el video y los junta en "hojas" de 12 cuadros numerados
// (así la IA ve todo el video en pocas imágenes: más rápido, más barato y sube sin problemas)
export async function muestrearVideo(file, { max = 48, porHoja = 12, columnas = 4, lado = 320, onAvance } = {}) {
  const abierto = await abrirVideo(file);
  const { v } = abierto;
  try {
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!dur) throw new Error('No pude leer la duración del video. Probá filmarlo de nuevo con la cámara del teléfono.');
    const paso = Math.max(1, dur / max);
    const n = Math.max(1, Math.floor(dur / paso));
    const vw = v.videoWidth || 1280;
    const vh = v.videoHeight || 720;
    const k = lado / Math.max(vw, vh);
    const tw = Math.round(vw * k);
    const th = Math.round(vh * k);
    const filas = Math.ceil(porHoja / columnas);
    const hojas = [];
    let hoja = null;
    let hctx = null;
    const cerrarHoja = async () => {
      if (!hoja) return;
      const b = await new Promise((ok) => hoja.toBlob(ok, 'image/jpeg', 0.8));
      if (b) hojas.push(b);
      hoja = null;
    };
    for (let i = 0; i < n; i++) {
      if (i % porHoja === 0) {
        await cerrarHoja();
        hoja = document.createElement('canvas');
        hoja.width = tw * columnas;
        hoja.height = th * filas;
        hctx = hoja.getContext('2d');
        hctx.fillStyle = '#000';
        hctx.fillRect(0, 0, hoja.width, hoja.height);
      }
      const t = Math.min(dur - 0.05, (i + 0.5) * paso);
      await irA(v, t);
      const pos = i % porHoja;
      const x = (pos % columnas) * tw;
      const y = Math.floor(pos / columnas) * th;
      hctx.drawImage(v, x, y, tw, th);
      hctx.strokeStyle = '#000';
      hctx.lineWidth = 4;
      hctx.strokeRect(x, y, tw, th);
      // número del cuadro, bien visible
      const etiqueta = String(i + 1);
      hctx.font = `bold ${Math.round(lado / 9)}px ${FUENTE}`;
      const ancho = hctx.measureText(etiqueta).width + 16;
      hctx.fillStyle = '#ffd400';
      hctx.fillRect(x + 4, y + 4, ancho, Math.round(lado / 9) + 10);
      hctx.fillStyle = '#000';
      hctx.textAlign = 'left';
      hctx.textBaseline = 'top';
      hctx.fillText(etiqueta, x + 12, y + 9);
      onAvance?.((i + 1) / n);
    }
    await cerrarHoja();
    return { dur, paso, n, hojas };
  } finally {
    abierto.cerrar();
  }
}

// Con lo que vio la IA en cada cuadro arma los tramos: partes seguidas iguales se juntan,
// lo movido o lo que no muestra el vehículo se saca, y cada tramo lleva su cartel.
export function armarPartes(dur, paso, etiquetas) {
  let et = etiquetas.map((e) => (e && e.sirve !== false && e.parte in PARTES ? e.parte : 'x'));
  // un cuadro suelto distinto entre dos iguales es un error de lectura
  et = et.map((p, i) => (i > 0 && i < et.length - 1 && et[i - 1] === et[i + 1] && p !== et[i - 1] ? et[i - 1] : p));
  const tramos = [];
  et.forEach((p, i) => {
    const ini = Math.max(0, i * paso);
    const fin = Math.min(dur, (i + 1) * paso);
    const ult = tramos[tramos.length - 1];
    if (ult && ult.parte === p && Math.abs(ult.fin - ini) < 0.01) ult.fin = fin;
    else tramos.push({ parte: p, ini, fin });
  });
  const partes = tramos
    .filter((t) => t.parte !== 'x' && t.fin - t.ini >= Math.min(1.5, paso * 1.5))
    .map((t) => ({
      ini: t.ini + (t.ini < 0.5 ? 0.3 : 0),
      fin: t.fin,
      titulo: PARTES[t.parte],
      sonido: t.parte === 'motor',
      max: t.parte === 'detalle' ? 4 : 8,
    }));
  // el mismo cartel dos veces seguidas (con algo descartado en el medio) se muestra una sola vez
  let anterior = '';
  for (const p of partes) {
    const original = p.titulo;
    if (original && original === anterior) p.titulo = '';
    if (original) anterior = original;
  }
  return partes;
}

// Si no hay IA: el video entero, acelerado hasta 2,5x para que dure menos de un minuto
export function partesSinIA(dur) {
  return [{ ini: dur > 3 ? 0.3 : 0, fin: dur, titulo: '', max: 50, velMax: 2.5 }];
}

// ---------- MP4 del grabador: le falta la duración ----------
// El grabador del navegador arma un MP4 "en pedazos" sin la duración total: algunos
// reproductores muestran 0:02 o no dejan adelantar, y WhatsApp/Instagram a veces lo rechazan.
// Esto completa la duración en la cabecera (sin tocar la imagen ni el sonido).
export function arreglarDuracionMp4(bytes, segundos) {
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tipo = (o) => String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    const hijos = (ini, fin) => {
      const r = [];
      let o = ini;
      while (o + 8 <= fin) {
        let tam = dv.getUint32(o);
        if (tam === 1) tam = Number(dv.getBigUint64(o + 8));
        if (tam === 0) tam = fin - o;
        if (tam < 8 || o + tam > fin) break;
        r.push({ o, tam, t: tipo(o) });
        o += tam;
      }
      return r;
    };
    const set = (o, ver, valor) => { if (ver === 1) dv.setBigUint64(o, BigInt(Math.round(valor))); else dv.setUint32(o, Math.min(0xffffffff, Math.round(valor))); };
    const raiz = hijos(0, bytes.length);
    const moov = raiz.find((b) => b.t === 'moov');
    if (!moov) return bytes;
    const enMoov = hijos(moov.o + 8, moov.o + moov.tam);
    const mvhd = enMoov.find((b) => b.t === 'mvhd');
    if (!mvhd) return bytes;
    const vMv = bytes[mvhd.o + 8];
    const escala = dv.getUint32(mvhd.o + (vMv === 1 ? 28 : 20));
    const durMovie = segundos * escala;
    set(mvhd.o + (vMv === 1 ? 32 : 24), vMv, durMovie);
    for (const trak of enMoov.filter((b) => b.t === 'trak')) {
      for (const b of hijos(trak.o + 8, trak.o + trak.tam)) {
        if (b.t === 'tkhd') { const v = bytes[b.o + 8]; set(b.o + (v === 1 ? 36 : 28), v, durMovie); }
        if (b.t === 'mdia') {
          const mdhd = hijos(b.o + 8, b.o + b.tam).find((x) => x.t === 'mdhd');
          if (mdhd) {
            const v = bytes[mdhd.o + 8];
            const esc = dv.getUint32(mdhd.o + (v === 1 ? 28 : 20));
            set(mdhd.o + (v === 1 ? 32 : 24), v, segundos * esc);
          }
        }
      }
    }
    // "mehd" (duración total de los pedazos): solo se agrega si los pedazos no dependen de
    // posiciones absolutas en el archivo (agregarla corre todo unos bytes)
    const mvex = enMoov.find((b) => b.t === 'mvex');
    if (!mvex || hijos(mvex.o + 8, mvex.o + mvex.tam).some((b) => b.t === 'mehd')) return bytes;
    const moofs = raiz.filter((b) => b.t === 'moof');
    const relativo = moofs.length > 0 && moofs.every((m) => hijos(m.o + 8, m.o + m.tam).filter((b) => b.t === 'traf').every((traf) => {
      const tfhd = hijos(traf.o + 8, traf.o + traf.tam).find((x) => x.t === 'tfhd');
      if (!tfhd) return false;
      const flags = dv.getUint32(tfhd.o + 8) & 0xffffff;
      return (flags & 0x020000) !== 0 && (flags & 0x000001) === 0;
    }));
    if (!relativo || dv.getUint32(moov.o) === 1 || dv.getUint32(mvex.o) === 1 || moov.tam + 20 > 0xffffffff) return bytes;
    const mehd = new Uint8Array(20);
    const md = new DataView(mehd.buffer);
    md.setUint32(0, 20);
    mehd.set([0x6d, 0x65, 0x68, 0x64], 4); // 'mehd'
    md.setUint32(8, 0x01000000); // versión 1
    md.setBigUint64(12, BigInt(Math.round(durMovie)));
    const salida = new Uint8Array(bytes.length + 20);
    const finCabezaMvex = mvex.o + 8;
    salida.set(bytes.subarray(0, finCabezaMvex), 0);
    salida.set(mehd, finCabezaMvex);
    salida.set(bytes.subarray(finCabezaMvex), finCabezaMvex + 20);
    const sd = new DataView(salida.buffer);
    sd.setUint32(moov.o, dv.getUint32(moov.o) + 20);
    sd.setUint32(mvex.o, dv.getUint32(mvex.o) + 20);
    return salida;
  } catch {
    return bytes;
  }
}

// ---------- subir al hosting (en partes, así no lo frena el límite del hosting) ----------
export async function subirVideo(blob, { ext = 'mp4', anterior = '', onAvance } = {}) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const PARTE = 4 * 1024 * 1024;
  const total = blob.size;
  let desde = 0;
  let n = 0;
  let resultado = null;
  while (desde < total) {
    const hasta = Math.min(total, desde + PARTE);
    const fin = hasta >= total ? 1 : 0;
    const qs = new URLSearchParams({ accion: 'subir_video', id, n: String(n), desde: String(desde), fin: String(fin), ext, anterior: fin ? anterior : '' });
    let ultimoError = null;
    for (let intento = 0; intento < 4; intento++) {
      try {
        const res = await fetch(`/api/index.php?${qs}`, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'X-NF-App': '1', 'Content-Type': 'application/octet-stream' },
          body: blob.slice(desde, hasta),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          ultimoError = new Error(data?.error || 'No se pudo subir el video');
          if (res.status < 500) throw ultimoError; // error de datos o permisos: no tiene sentido reintentar
          await espera(1500 * (intento + 1));
          continue;
        }
        resultado = data;
        ultimoError = null;
        break;
      } catch (e) {
        if (e === ultimoError) throw e;
        ultimoError = new Error('Se cortó la conexión mientras subía el video. Revisá la señal y probá de nuevo.');
        await espera(1500 * (intento + 1));
      }
    }
    if (ultimoError) throw ultimoError;
    desde = hasta;
    n += 1;
    onAvance?.(desde / total);
  }
  if (!resultado?.file_url) throw new Error('No se pudo terminar de subir el video');
  return resultado.file_url;
}
