import { base44 } from '@/api/base44Client';

// Instalar la app en el celular y avisos (notificaciones) que llegan aunque esté cerrada
const fn = async (nombre, p = {}) => (await base44.functions.invoke(nombre, p)).data;

export const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const esAndroid = () => /Android/i.test(navigator.userAgent);
export const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
export const puedeInstalarDirecto = () => !!window.__instalar;
export async function instalar() {
  const e = window.__instalar; if (!e) return false;
  e.prompt();
  const r = await e.userChoice.catch(() => ({}));
  window.__instalar = null; window.dispatchEvent(new Event('instalable'));
  return r?.outcome === 'accepted';
}
export const soportaAvisos = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const aBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (ch) => ch.charCodeAt(0)); };
const nombreEquipo = () => (esIOS() ? 'iPhone' : esAndroid() ? 'Android' : 'Computadora') + ' · ' + new Date().toLocaleDateString('es-AR');

async function registro() {
  const r = await navigator.serviceWorker.getRegistration();
  if (!r) throw new Error('Abrí el sistema desde su dirección (con internet) y probá de nuevo.');
  return navigator.serviceWorker.ready;
}
export async function suscripcionActual() {
  if (!soportaAvisos()) return null;
  try { const r = await navigator.serviceWorker.getRegistration(); return r ? await r.pushManager.getSubscription() : null; } catch { return null; }
}
export async function estadoAvisos() {
  const est = await fn('pushEstado');
  const sub = await suscripcionActual();
  const yo = sub ? est.dispositivos.find((x) => x.endpoint === sub.endpoint) : null;
  return { ...est, endpoint: yo ? sub.endpoint : '', prefs: yo?.prefs || null, permiso: 'Notification' in window ? Notification.permission : 'no' };
}
export async function activarAvisos() {
  if (!soportaAvisos()) throw new Error(esIOS() ? 'En iPhone primero instalá la app en la pantalla de inicio y abrila desde el ícono.' : 'Este navegador no permite avisos.');
  const per = await Notification.requestPermission();
  if (per !== 'granted') throw new Error('No diste permiso. Para activarlos andá a los ajustes del teléfono → Notificaciones y permitilas para esta app.');
  const est = await fn('pushEstado');
  const reg = await registro();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(est.clave) });
  const r = await fn('pushSuscribir', { sub: sub.toJSON(), dispositivo: nombreEquipo() });
  return { endpoint: sub.endpoint, prefs: r.prefs };
}
export async function desactivarAvisos() {
  const sub = await suscripcionActual();
  if (sub) { await fn('pushQuitar', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
}
export const cambiarPrefs = (endpoint, prefs) => fn('pushPrefs', { endpoint, prefs });
export const probarAviso = (endpoint) => fn('pushProbar', { endpoint });

// Campanita: avisos guardados de cada usuario
export const listaAvisos = () => fn('pushAvisos');
export const marcarVistos = () => fn('pushVistos');
export function numeroEnIcono(n) {
  try { if ('setAppBadge' in navigator) { if (n > 0) navigator.setAppBadge(n).catch(() => {}); else navigator.clearAppBadge?.().catch(() => {}); } } catch { /* sin número en el ícono */ }
}
// Navegador dentro de WhatsApp, Instagram o Facebook (ahí no se puede instalar)
export const navegadorInterno = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(navigator.userAgent);
