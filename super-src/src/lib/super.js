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
  const t = `${texto} ${nombre}`.toLowerCase();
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
    return { ean: d.ean, nombre, marca: d.marca || '', presentacion: d.presentacion || '', categoria: categoriaDesde(d.categoria, d.nombre) };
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
