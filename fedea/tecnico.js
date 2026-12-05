// Panel del técnico: consulta el estado de cada sistema instalado.
// Los links quedan guardados solo en este celular.
(function () {
  const CLAVE = 'infinosky_tecnico';
  const $ = (id) => document.getElementById(id);
  const leer = () => { try { return JSON.parse(localStorage.getItem(CLAVE) || '[]'); } catch { return []; } };
  const guardar = (l) => { try { localStorage.setItem(CLAVE, JSON.stringify(l)); } catch { /* */ } };
  const estados = {};

  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = (u) => { try { return new URL(u).host; } catch { return u; } };
  const hace = (iso) => {
    if (!iso) return '—';
    const m = Math.round((Date.now() - new Date(iso.replace(' ', 'T')).getTime()) / 60000);
    if (isNaN(m)) return iso;
    if (m < 2) return 'recién';
    if (m < 60) return `hace ${m} min`;
    if (m < 48 * 60) return `hace ${Math.round(m / 60)} h`;
    return `hace ${Math.round(m / 1440)} días`;
  };

  // Acepta el link del panel (#agregar=...) o directo el de consulta
  function linkSalud(texto) {
    texto = String(texto || '').trim();
    const m = texto.match(/agregar=([A-Za-z0-9_-]+)/);
    if (m) {
      let b = m[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      try { texto = window.atob(b); } catch { return null; }
    }
    try { const u = new URL(texto); if (u.searchParams.get('accion') === 'salud' && u.searchParams.get('t')) return u.toString(); } catch { /* */ }
    return null;
  }
  function agregar(texto) {
    const url = linkSalud(texto);
    if (!url) { alert('Ese link no es de control técnico.'); return false; }
    const l = leer();
    const i = l.findIndex((x) => host(x.url) === host(url));
    if (i >= 0) l[i].url = url; else l.push({ url, nombre: '' });
    guardar(l);
    consultar(url);
    return true;
  }

  async function consultar(url) {
    estados[url] = { cargando: true };
    pintar();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      const d = await r.json().catch(() => ({}));
      estados[url] = r.ok ? { ok: true, d, cuando: Date.now() } : { ok: false, error: d.error || `Respondió con error ${r.status}`, cuando: Date.now(), codigo: r.status };
    } catch (e) {
      estados[url] = { ok: false, error: e.name === 'AbortError' ? 'No respondió en 12 segundos' : 'No responde (sin conexión o sitio caído)', cuando: Date.now() };
    }
    clearTimeout(t);
    pintar();
  }
  const consultarTodo = () => leer().forEach((x) => consultar(x.url));

  // Qué revisar: rojo = no anda, amarillo = anda pero hay que mirar algo
  function avisos(s) {
    const a = [];
    if (!s || s.cargando) return a;
    if (!s.ok) { a.push(['r', s.codigo === 403 ? 'El dueño cambió el link de control (pedile el nuevo).' : s.error]); return a; }
    const d = s.d;
    if (d.base && !d.base.ok) a.push(['r', 'La base de datos no responde: ' + (d.base.error || '')]);
    if (d.base && d.base.ok && !d.base.con_dueno) a.push(['a', 'Todavía no se registró el dueño.']);
    if (!d.respaldo || !d.respaldo.ultima) a.push(['a', 'No hay copias de seguridad todavía.']);
    else if (Date.now() - new Date(d.respaldo.ultima.replace(' ', 'T')).getTime() > 36 * 3600 * 1000) a.push(['a', 'La última copia de seguridad es de ' + hace(d.respaldo.ultima) + '.']);
    if (d.errores_24h > 0) a.push(['a', `${d.errores_24h} error${d.errores_24h === 1 ? '' : 'es'} del servidor en las últimas 24 h.`]);
    if (d.arca && d.arca.pendientes > 0) a.push(['a', `${d.arca.pendientes} factura${d.arca.pendientes === 1 ? '' : 's'} esperando que ARCA responda.`]);
    if (d.arca && d.arca.certificado_vence) {
      const dias = Math.round((new Date(d.arca.certificado_vence).getTime() - Date.now()) / 86400000);
      if (dias < 0) a.push(['r', 'El certificado de ARCA está vencido.']);
      else if (dias < 30) a.push(['a', `El certificado de ARCA vence en ${dias} días.`]);
    }
    if (d.disco_libre_gb != null && d.disco_libre_gb < 1) a.push(['r', `Queda poco espacio en el servidor (${d.disco_libre_gb} GB).`]);
    return a;
  }
  const color = (a, s) => (!s || s.cargando ? 'var(--gris)' : a.some((x) => x[0] === 'r') ? 'var(--rojo)' : a.length ? 'var(--amarillo)' : 'var(--verde)');

  function pintar() {
    const l = leer();
    let bien = 0, mirar = 0, mal = 0;
    $('lista').innerHTML = l.length ? '' : '<div class="vacio">Todavía no agregaste ningún local.<br>Pedile al dueño el link de control técnico.</div>';
    l.forEach((x, i) => {
      const s = estados[x.url];
      const a = avisos(s);
      const c = color(a, s);
      if (s && !s.cargando) { if (c === 'var(--verde)') bien++; else if (c === 'var(--rojo)') mal++; else mirar++; }
      const d = s && s.ok ? s.d : null;
      const nombre = x.nombre || (d && d.local) || host(x.url);
      const div = document.createElement('div');
      div.className = 'local';
      div.innerHTML = `
        <div class="cab"><span class="punto" style="background:${c}"></span><span class="nombre">${esc(nombre)}</span>${s && s.cargando ? '<span class="host">consultando…</span>' : ''}</div>
        <div class="host">${esc(host(x.url))}${s && s.cuando ? ' · revisado ' + hace(new Date(s.cuando).toISOString()) : ''}</div>
        ${d ? `<div class="grilla">
          <div><span>Versión</span>${esc(d.version || '—')}</div>
          <div><span>Última actividad</span>${esc(hace(d.base && d.base.ultima_escritura))}</div>
          <div><span>Copia de seguridad</span>${esc(d.respaldo && d.respaldo.ultima ? hace(d.respaldo.ultima) + (d.respaldo.mb ? ' (' + d.respaldo.mb + ' MB)' : '') : 'ninguna')}</div>
          <div><span>Base de datos</span>${esc(d.base && d.base.ok ? (d.base.mb != null ? d.base.mb + ' MB' : 'anda') : 'con problemas')}</div>
          <div><span>ARCA</span>${esc(d.arca && d.arca.configurado ? 'conectado (' + d.arca.entorno + ')' : 'sin configurar')}</div>
          <div><span>Mercado Pago</span>${esc(d.mercado_pago && d.mercado_pago.configurado ? 'conectado' + (d.mercado_pago.posnet ? ' + posnet' : '') : 'sin configurar')}</div>
          <div><span>Espacio libre</span>${esc(d.disco_libre_gb != null ? d.disco_libre_gb + ' GB' : '—')}</div>
          <div><span>Acceso de soporte</span>${esc(d.soporte_hasta ? 'habilitado hasta ' + new Date(d.soporte_hasta).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : 'cerrado')}</div>
        </div>` : ''}
        ${a.length ? '<ul class="avisos">' + a.map(([k, t]) => `<li class="${k}">${esc(t)}</li>`).join('') + '</ul>' : ''}
        ${d && d.errores_ultimos && d.errores_ultimos.length ? '<div class="errores">' + d.errores_ultimos.map(esc).join('\n') + '</div>' : ''}
        <div class="acc">
          <button class="sec" data-a="ver">Revisar</button>
          <button class="sec" data-a="nombre">Cambiar nombre</button>
          <button class="sec" data-a="quitar">Quitar</button>
        </div>`;
      div.querySelector('[data-a="ver"]').onclick = () => consultar(x.url);
      div.querySelector('[data-a="nombre"]').onclick = () => {
        const n = prompt('Nombre para reconocerlo:', x.nombre || nombre);
        if (n === null) return;
        const ll = leer(); ll[i].nombre = n.trim(); guardar(ll); pintar();
      };
      div.querySelector('[data-a="quitar"]').onclick = () => {
        if (!confirm('¿Quitar ' + nombre + ' de la lista?')) return;
        const ll = leer(); ll.splice(i, 1); guardar(ll); pintar();
      };
      $('lista').appendChild(div);
    });
    $('resumen').innerHTML = l.length ? `<div><b style="color:var(--verde)">${bien}</b><span>andan bien</span></div><div><b style="color:var(--amarillo)">${mirar}</b><span>para mirar</span></div><div><b style="color:var(--rojo)">${mal}</b><span>con problemas</span></div>` : '';
  }

  $('agregar').onclick = () => { if (agregar($('nuevo').value)) $('nuevo').value = ''; };
  $('actualizar').onclick = consultarTodo;
  if (location.hash.includes('agregar=')) {
    agregar(location.hash);
    window.history.replaceState(null, '', location.pathname);
  }
  pintar();
  consultarTodo();
  setInterval(consultarTodo, 120000);
})();
