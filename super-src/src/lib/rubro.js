// Rubro de esta instalación (supermercado o bar / restaurante): lo fija la sesión del usuario.
// Así los textos y las categorías no hablan del súper cuando el sistema es de un bar.
let conocido = (() => { try { return localStorage.getItem('nf_rubro') || ''; } catch { return ''; } })();
let rubro = conocido || 'super';
export function fijarRubro(r) { rubro = ['gastro', 'agro', 'campo', 'compras'].includes(r) ? r : 'super'; conocido = rubro; try { localStorage.setItem('nf_rubro', rubro); } catch { /* */ } }
export const esGastro = () => rubro === 'gastro';
export const esAgro = () => rubro === 'agro';
export const marca = () => (rubro === 'super' ? 'Infinosky Super' : 'Infinosky');
export const lugar = () => ({ gastro: 'el local', agro: 'la empresa', campo: 'el campo', compras: 'la empresa', super: 'el súper' }[rubro]);

export const CATEGORIAS_GASTRO = {
  comidas: 'Comidas', bebidas: 'Bebidas sin alcohol', alcohol: 'Bebidas con alcohol', insumos: 'Insumos de cocina', descartables: 'Descartables', limpieza: 'Limpieza', otros: 'Otros',
};

// Nombre que va al lado del logo, para distinguir cada sistema (antes de entrar, sale de la dirección)
export function nombreSistema() {
  const host = typeof window !== 'undefined' ? window.location.hostname.split('.')[0] : '';
  const porHost = { campo: 'Campo', bar: 'Bares', super: 'Súper', agro: 'Agroquímicos', agroquimicos: 'Agroquímicos', compras: 'Compras' }[host];
  return porHost || (conocido ? { campo: 'Campo', gastro: 'Bares', agro: 'Agroquímicos', compras: 'Compras', super: 'Súper' }[conocido] : '') || '';
}
