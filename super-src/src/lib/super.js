// Infinosky Super — utilidades de supermercado: base de productos, categorías y códigos de balanza.
import { base44 } from '@/api/base44Client';

export const CATEGORIAS_SUPER = {
  almacen: 'Almacén', bebidas: 'Bebidas', lacteos: 'Lácteos y huevos', fiambreria: 'Fiambrería',
  carniceria: 'Carnicería', verduleria: 'Frutas y verduras', panaderia: 'Panadería', congelados: 'Congelados',
  golosinas: 'Golosinas y snacks', limpieza: 'Limpieza', perfumeria: 'Perfumería', bebes: 'Bebés',
  mascotas: 'Mascotas', bazar: 'Bazar', otros: 'Otros',
};

// Categoría de la base (texto libre) -> categoría del sistema
export function categoriaDesde(texto = '', nombre = '') {
  // Primero manda el nombre del producto (la categoría de la fuente a veces viene mal: "Fideos al huevo" en Lácteos)
  const n = String(nombre).toLowerCase();
  if (/^(fideo|tallar|spaghetti|mostachol|tirabuz|ñoqui|arroz|harina|polenta|yerba|az[uú]car|sal fina|sal gruesa|aceite (de )?(girasol|oliva|maíz|mezcla)|lenteja|garbanzo|poroto|pur[eé] de tomate|tomate perita|caf[eé]|t[eé] |mate cocido|mayonesa|ketchup|mostaza|vinagre|galletitas? de agua)/.test(n)) return 'almacen';
  const t = `${nombre} ${texto}`.toLowerCase();
  const reglas = [
    ['bebes', /beb[eé]s?\b|pañal/], ['mascotas', /mascota|perro|gato|alimento p\/|balanceado/],
    ['lacteos', /l[aá]cte|leche|yogur|queso|manteca|huevo|crema de leche/],
    ['bebidas', /bebida|gaseosa|jugo|agua|vino|cerveza|fernet|aperitivo|soda|energ/],
    ['golosinas', /golosina|snack|chicle|caramelo|chocolate|alfajor|galletit/],
    ['fiambreria', /fiambre|jam[oó]n|salame|mortadela/], ['carniceria', /carne|pollo|cerdo|carnicer/],
    ['verduleria', /fruta|verdura/], ['panaderia', /panader|panific|pan |facturas|bud[ií]n/],
    ['congelados', /congelad|helado/],
    ['limpieza', /limpieza|lavandina|detergente|jab[oó]n en polvo|suavizante|desinfect|insecticida|aromatiz|espiral/],
    ['perfumeria', /perfumer|shampoo|champ|acondicionador|desodorante|crema dental|dentífrico|higiene|toallit|afeit/],
    ['almacen', /almac[eé]n|comida|aceite|arroz|fideo|harina|az[uú]car|yerba|caf[eé]|t[eé] |conserva|salsa|sal |cereal|legumbre/],
  ];
  for (const [k, re] of reglas) if (re.test(t)) return k;
  return 'otros';
}

export const normalizarEAN = (c) => {
  const d = String(c || '').replace(/\D/g, '');
  return d.length === 8 || d.length === 12 ? d.padStart(13, '0') : d;
};

export function eanValido(c) {
  if (!/^\d{8}$|^\d{12,14}$/.test(c)) return false;
  const d = c.split('').map(Number); const dv = d.pop();
  let t = 0; d.reverse().forEach((n, i) => { t += n * (i % 2 === 0 ? 3 : 1); });
  return (10 - (t % 10)) % 10 === dv;
}

// Nombres que vienen TODO EN MAYÚSCULAS en la base: se pasan a "Detergente Liq Concent…" para que se lean bien
const CHICAS = new Set(['de', 'del', 'la', 'el', 'con', 'sin', 'en', 'y', 'x', 'p/', 'c/', 'a']);
export function prolijarNombre(t = '') {
  const s = String(t).replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
  const letras = s.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  if (!letras || letras.replace(/[^A-ZÁÉÍÓÚÑ]/g, '').length / letras.length < 0.7) return s;
  return s.toLowerCase().split(' ').map((w, i) => (i > 0 && CHICAS.has(w)) || /^\d/.test(w) || /^(cm3|cc|ml|g|gr|grs|kg|l|lt|lts|un|u)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Busca el producto en la base Infinosky. Devuelve { nombre, marca, presentacion, categoria } o null.
export async function buscarEnBase(codigo) {
  const ean = normalizarEAN(codigo);
  if (ean.length < 13) return null;
  try {
    const r = await base44.functions.invoke('buscarProductoBase', { ean });
    const d = r.data;
    if (!d?.encontrado) return null;
    const nombre = d.presentacion && !d.nombre.toLowerCase().includes(d.presentacion.toLowerCase())
      ? `${d.nombre} ${d.presentacion}` : d.nombre;
    return { ean: d.ean, nombre: prolijarNombre(nombre), marca: prolijarNombre(d.marca || ''), presentacion: d.presentacion || '', categoria: categoriaDesde(d.categoria, d.nombre) };
  } catch { return null; }
}

// ---- Códigos de balanza (prefijo 2): 2 + PLU (5 dígitos) + importe o peso (5 dígitos) + verificador
export const BALANZA_DEF = { modo: 'precio', decimales: 0 }; // modo: 'precio' (importe en $) o 'peso' (gramos)
export function leerConfigBalanza() {
  try { return { ...BALANZA_DEF, ...JSON.parse(localStorage.getItem('super_balanza') || '{}') }; } catch { return BALANZA_DEF; }
}
export function guardarConfigBalanza(c) { try { localStorage.setItem('super_balanza', JSON.stringify(c)); } catch { /* */ } }

export function leerBalanza(codigo, cfg = leerConfigBalanza()) {
  const c = String(codigo || '').replace(/\D/g, '');
  if (c.length !== 13 || c[0] !== '2' || !eanValido(c)) return null;
  const plu = c.slice(2, 7);         // dígitos 3 a 7
  const valor = Number(c.slice(7, 12)); // dígitos 8 a 12
  if (cfg.modo === 'peso') return { plu, pesoKg: valor / 1000 };
  return { plu, importe: valor / Math.pow(10, Number(cfg.decimales) || 0) };
}

// ---- Contenido neto (para el precio por kilo / litro de la góndola) ----
// Devuelve { contenido, unidad } con unidad 'g', 'ml' o 'u'; lo saca de la presentación o del nombre ("Yerba 1 kg").
export function contenidoDesde(...textos) {
  for (const t of textos) {
    const m = String(t || '').toLowerCase().replace(',', '.')
      .match(/(\d+(?:\.\d+)?)\s*(kgs?|kilos?|grs?|gramos|g|ml|cc|cm3|lts?|litros?|l|un|u|unidades)(?![a-z])/);
    if (!m) continue;
    const n = Number(m[1]); const u = m[2];
    if (!(n > 0)) continue;
    if (/^k/.test(u)) return { contenido: n * 1000, unidad: 'g' };
    if (/^(g|gr|grs|gramos)$/.test(u)) return { contenido: n, unidad: 'g' };
    if (/^(ml|cc|cm3)$/.test(u)) return { contenido: n, unidad: 'ml' };
    if (/^(l|lt|lts|litro|litros)$/.test(u)) return { contenido: n * 1000, unidad: 'ml' };
    return { contenido: n, unidad: 'u' };
  }
  return { contenido: '', unidad: '' };
}

// IVA habitual por categoría (se puede cambiar en cada producto). 10,5 %: carnes, frutas y verduras frescas, panificados.
export function ivaPorCategoria(cat) {
  return ['carniceria', 'verduleria', 'panaderia'].includes(cat) ? 10.5 : 21;
}

// Precio por unidad de medida (Res. 4/2025): por 1 kg / 1 l; hasta 50 g o ml, por 10 g / 10 ml; por unidad si viene en unidades.
export function precioPorMedida(precio, contenido, unidad) {
  const p = Number(precio) || 0; const c = Number(contenido) || 0;
  if (!(p > 0) || !(c > 0) || !['g', 'ml', 'u'].includes(unidad)) return null;
  if (unidad === 'u') return c > 1 ? { valor: p / c, por: 'unidad' } : null;
  if (c <= 50) return { valor: (p / c) * 10, por: unidad === 'g' ? '10 g' : '10 ml' };
  const valor = (p / c) * 1000;
  if (Math.abs(valor - p) < 0.01) return null; // igual al precio: no hace falta mostrarlo
  return { valor, por: unidad === 'g' ? 'kg' : 'litro' };
}

// Precio sin impuestos nacionales (sin IVA)
export function precioSinImpuestos(precio, iva) {
  const p = Number(precio) || 0; const i = iva === undefined || iva === null || iva === '' ? 21 : Number(iva);
  return p / (1 + i / 100);
}

// La configuración de la balanza vale para todas las cajas y el autocobro: se guarda en el servidor
// (y se copia en el equipo para funcionar rápido).
export async function balanzaDelServidor() {
  try {
    const c = (await base44.entities.Config.list('-created_date', 1))?.[0];
    if (c?.balanza && typeof c.balanza === 'object') { guardarConfigBalanza(c.balanza); return { ...BALANZA_DEF, ...c.balanza }; }
  } catch { /* sin conexión: queda la del equipo */ }
  return leerConfigBalanza();
}
export async function guardarBalanzaServidor(b) {
  guardarConfigBalanza(b);
  const c = (await base44.entities.Config.list('-created_date', 1))?.[0];
  if (c?.id) await base44.entities.Config.update(c.id, { balanza: b });
  else await base44.entities.Config.create({ balanza: b });
}
