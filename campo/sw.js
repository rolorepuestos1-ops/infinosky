// Infinosky Super — para que la caja abra aunque se corte internet.
// · Las pantallas (index.html) van primero a internet; si no hay, se usa la última copia.
// · El código de la app (/assets/, con nombre único por versión) se guarda al usarse.
// · Nada de /api ni de /uploads pasa por acá: los datos siempre van al servidor.
const CACHE = 'infinosky-app-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const conTiempo = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), ms))]);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
  if (url.pathname.startsWith('/tecnico')) return; // el panel del técnico no es parte de la caja

  // Pantallas: internet primero (para tener siempre la última versión); sin señal, la copia
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await conTiempo(fetch(req, { cache: 'no-store' }), 6000);
        if (r.ok) c.put('/index.html', r.clone());
        return r;
      } catch {
        return (await c.match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  // Código de la app (nombre único por versión): la copia si está; si no, de internet y se guarda
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hay = await c.match(req);
      if (hay) return hay;
      const r = await fetch(req);
      if (r.ok) c.put(req, r.clone());
      return r;
    })());
    return;
  }
  // Logo e íconos: internet primero; sin señal, la copia
  if (/\.(png|svg|ico)$/.test(url.pathname) || url.pathname === '/manifest.json') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; }
      catch { return (await c.match(req)) || Response.error(); }
    })());
  }
});

// Avisos al celular: llegan aunque la app esté cerrada
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { cuerpo: e.data ? e.data.text() : '' }; }
  // el número sin ver también en el ícono de la app (donde el teléfono lo permite)
  try { if (typeof d.n === 'number' && self.navigator && 'setAppBadge' in self.navigator) self.navigator.setAppBadge(d.n).catch(() => {}); } catch { /* sin número en el ícono */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Infinosky', {
    body: d.cuerpo || '', icon: '/icono-192.png', badge: '/icono-192.png', data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const ws = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of ws) { if (w.url.startsWith(self.location.origin)) { await w.focus(); if ('navigate' in w) await w.navigate(url); return; } }
    await self.clients.openWindow(url);
  })());
});
