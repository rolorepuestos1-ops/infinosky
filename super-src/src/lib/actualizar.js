// El celular a veces se queda con la versión vieja de la app (caché del navegador o del hosting).
// Al abrir y cada vez que se vuelve a la app, se compara con la versión publicada; si cambió, recarga sola.
const actual = () => {
  const s = document.querySelector('script[type="module"][src*="/assets/"]');
  return s ? new URL(s.src, location.href).pathname : '';
};

async function revisar() {
  const mia = actual();
  if (!mia) return; // modo desarrollo
  try {
    const r = await fetch(`/index.html?v=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const html = await r.text();
    const m = html.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/) || html.match(/src="(\/assets\/index-[^"]+\.js)"/);
    if (!m) return;
    const publicada = new URL(m[1], location.href).pathname;
    if (publicada === mia) return;
    // una sola recarga por versión (si el hosting todavía no la sirve, no queda en bucle)
    const clave = `nf_recargado_${publicada}`;
    if (sessionStorage.getItem(clave)) return;
    sessionStorage.setItem(clave, '1');
    const url = new URL(location.href);
    url.searchParams.set('v', publicada.replace(/\D/g, '').slice(-6) || String(Date.now()));
    location.replace(url.toString());
  } catch { /* sin señal: se revisa la próxima vez */ }
}

export function vigilarVersion() {
  revisar();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) revisar(); });
  setInterval(revisar, 10 * 60 * 1000);
}
