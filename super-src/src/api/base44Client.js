// Cliente propio de Infinosky Super.
// Reemplaza al SDK de Base44 con la MISMA forma de uso (base44.entities.X.list(), etc.)
// para que todas las pantallas sigan funcionando igual, pero contra el servidor
// PHP + MySQL del hosting propio (carpeta /api).

const API = '/api/index.php';

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
    this.response = { status, data };
  }
}

// Varias sucursales: la que eligió el dueño en este equipo ('' = la que le toca, 'todas' = todas juntas)
export function sucursalElegida() { try { return localStorage.getItem('nf_sucursal') || ''; } catch { return ''; } }

async function llamar(accion, cuerpo = {}) {
  let res;
  try {
    res = await fetch(`${API}?accion=${accion}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-NF-App': '1', 'X-NF-Sucursal': sucursalElegida() },
      body: JSON.stringify(cuerpo),
    });
  } catch (e) {
    throw new ApiError('Sin conexión con el servidor. Revisá tu internet.', 0);
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* respuesta vacía */ }
  if (!res.ok) throw new ApiError(data?.error || `Error ${res.status}`, res.status, data);
  return data;
}

// Tareas largas (IA que busca en internet): el servidor responde enseguida con un número de tarea
// y la app pregunta cada 2,5 s cómo viene. onEstado recibe el texto del paso en curso.
export async function llamarEnFondo(nombre, parametros = {}, onEstado) {
  const inicio = await llamar('funcion', { nombre, parametros, fondo: true });
  if (!inicio?.tarea) return { data: inicio };
  const limite = Date.now() + 9 * 60 * 1000;
  let fallos = 0; let vuelta = 0;
  while (Date.now() < limite) {
    await new Promise((ok) => setTimeout(ok, vuelta++ < 5 ? 1000 : 2500));
    let r;
    try { r = await llamar('tarea', { id: inicio.tarea }); fallos = 0; }
    catch (e) { if (e.status === 0 && ++fallos < 6) continue; throw e; } // cortes de señal: se reintenta
    if (!r.listo) { onEstado?.(r.estado); continue; }
    if (r.codigo >= 400) throw new ApiError(r.datos?.error || `Error ${r.codigo}`, r.codigo, r.datos);
    return { data: r.datos };
  }
  throw new ApiError('La consulta tardó demasiado. Probá de nuevo.', 504);
}

const FONDO = new Set(['stockProveedorEditar', 'stockAuditarLista', 'stockLeerCaptura', 'respaldoHacer', 'reporteRentabilidad', 'stockAumentoPrecios', 'stockAumentoDeshacer', 'stockEncarguesRanking', 'stockLeerArchivo', 'stockAsesor', 'stockAsesorVerificar', 'stockLeerCedula', 'stockBuscarWeb', 'stockLeerEstante', 'stockLeerVideo', 'stockLeerFactura', 'stockInterpretarVoz', 'stockEmparejar', 'chatSoporte', 'escanearCheque', 'escanearComprobante']);

// Base44 acepta list(orden, limite) y filter(filtro, orden, limite)
function crearEntidad(entidad) {
  return {
    list: (orden, limite, saltar) => llamar('listar', { entidad, orden, limite, saltar }),
    filter: (filtro = {}, orden, limite, saltar) => llamar('listar', { entidad, filtro, orden, limite, saltar }),
    get: (id) => llamar('obtener', { entidad, id }),
    create: (datos) => llamar('crear', { entidad, datos }),
    bulkCreate: (items) => llamar('crear_varios', { entidad, items }),
    update: (id, datos) => llamar('actualizar', { entidad, id, datos }),
    delete: (id) => llamar('eliminar', { entidad, id }),
    deleteMany: (filtro = {}) => llamar('eliminar_varios', { entidad, filtro }),
  };
}

const usuarios = {
  list: () => llamar('usuarios_listar'),
  filter: async (filtro = {}) => {
    const todos = await llamar('usuarios_listar');
    return todos.filter((u) => Object.entries(filtro).every(([k, v]) => u[k] === v));
  },
  get: async (id) => (await llamar('usuarios_listar')).find((u) => u.id === id),
  update: (id, datos) => llamar('usuarios_actualizar', { id, datos }),
  delete: (id) => llamar('usuarios_eliminar', { id }),
};

const NOMBRES = [
  'Cheque', 'Cliente', 'Comprobante', 'Config', 'CuentaCorriente', 'Cuota', 'Eliminado', 'Encargue', 'Presupuesto', 'CierreCaja',
  'Invitacion', 'Movimiento', 'Repuesto', 'SalidaRepuesto', 'Vehiculo', 'Venta',
];
const entities = { User: usuarios };
NOMBRES.forEach((n) => { entities[n] = crearEntidad(n); });

const irAlLogin = () => {
  const { pathname, search } = window.location;
  if (pathname.startsWith('/login')) return;
  const libres = ['/', '/register', '/forgot-password', '/reset-password', '/registro-invitado'];
  // después de entrar vuelve a la pantalla que se abrió (ej: super.infinosky.com/foto)
  window.location.href = libres.includes(pathname) ? '/login' : `/login?returnTo=${encodeURIComponent(pathname + search)}`;
};

const auth = {
  me: () => llamar('me'),
  isAuthenticated: async () => { try { await llamar('me'); return true; } catch { return false; } },
  loginViaEmailPassword: (email, password) => llamar('login', { email, password }),
  register: ({ email, password, full_name, token }) => llamar('registrar', { email, password, full_name, token }),
  updateMe: (datos) => llamar('actualizar_me', datos),
  logout: async (redirigir) => {
    try { await llamar('logout'); } catch { /* igual salimos */ }
    if (redirigir !== undefined) window.location.href = '/login';
  },
  redirectToLogin: irAlLogin,
  // Funciones de Base44 que no se usan en el hosting propio
  setToken: () => {},
  verifyOtp: async () => ({}),
  resendOtp: async () => ({}),
  loginWithProvider: () => { alert('El ingreso con Google no está disponible. Usá tu email y contraseña.'); },
  resetPasswordRequest: async () => ({}),
  resetPassword: async () => { throw new ApiError('Pedile al administrador que te cambie la contraseña.', 400); },
};

const functions = {
  // Las funciones de IA que pueden tardar se hacen como tarea en segundo plano (el hosting corta lo que pasa de 1 minuto)
  invoke: async (nombre, parametros = {}, opciones = {}) => (FONDO.has(nombre) || opciones.fondo
    ? llamarEnFondo(nombre, parametros, opciones.onEstado)
    : { data: await llamar('funcion', { nombre, parametros }) }),
};

const integrations = {
  Core: {
    UploadFile: async ({ file }) => {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${API}?accion=subir`, {
        method: 'POST', credentials: 'same-origin', headers: { 'X-NF-App': '1' }, body: fd,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(data?.error || 'No se pudo subir el archivo', res.status, data);
      return data;
    },
  },
};

// Asistente de chat: la conversación se guarda en el celular/navegador
// y cada respuesta la genera el servidor con IA (función "chatSoporte").
const CONV_KEY = 'nf_chat_';
const suscriptores = {};
const leerConv = (id) => { try { return JSON.parse(localStorage.getItem(CONV_KEY + id)); } catch { return null; } };
const guardarConv = (c) => {
  try { localStorage.setItem(CONV_KEY + c.id, JSON.stringify({ ...c, messages: c.messages.slice(-40) })); } catch { /* sin espacio */ }
  (suscriptores[c.id] || []).forEach((fn) => fn({ ...c }));
};
const agents = {
  createConversation: async () => {
    const c = { id: 'c' + Date.now().toString(36), messages: [] };
    guardarConv(c);
    return c;
  },
  getConversation: async (id) => {
    const c = leerConv(id);
    if (!c) throw new ApiError('Conversación no encontrada', 404);
    return c;
  },
  subscribeToConversation: (id, fn) => {
    (suscriptores[id] = suscriptores[id] || []).push(fn);
    return () => { suscriptores[id] = (suscriptores[id] || []).filter((f) => f !== fn); };
  },
  addMessage: async (conv, mensaje) => {
    const c = leerConv(conv.id) || { id: conv.id, messages: [] };
    c.messages = [...c.messages, { role: 'user', content: mensaje.content }];
    guardarConv(c);
    let respuesta;
    try {
      const historial = c.messages.slice(-12).map((m) => ({ role: m.role, content: String(m.content || '').replace(/^<rol>.*?<\/rol>\s*/, '') }));
      const r = (await llamarEnFondo('chatSoporte', { mensajes: historial })).data;
      respuesta = r.respuesta || 'No tengo respuesta para eso.';
    } catch (e) {
      respuesta = '⚠️ ' + e.message;
    }
    c.messages = [...c.messages, { role: 'assistant', content: respuesta }];
    guardarConv(c);
    return c;
  },
};

// Restaurar copia de seguridad (conserva los id originales)
const importar = (entidad, items) => llamar('importar', { entidad, items });

// Clave de inteligencia artificial (voz y escaneo)
const ia = {
  estado: () => llamar('ia_estado'),
  guardar: (clave) => llamar('ia_guardar', { clave }),
};

export const base44 = { entities, auth, functions, integrations, agents, importar, ia };
export default base44;
