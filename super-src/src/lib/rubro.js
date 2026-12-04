// Rubro de esta instalación (supermercado o bar / restaurante): lo fija la sesión del usuario.
// Así los textos y las categorías no hablan del súper cuando el sistema es de un bar.
let rubro = (() => { try { return localStorage.getItem('nf_rubro') || 'super'; } catch { return 'super'; } })();
export function fijarRubro(r) { rubro = r === 'gastro' ? 'gastro' : 'super'; try { localStorage.setItem('nf_rubro', rubro); } catch { /* */ } }
export const esGastro = () => rubro === 'gastro';
export const marca = () => (esGastro() ? 'Infinosky' : 'Infinosky Super');
export const lugar = () => (esGastro() ? 'el local' : 'el súper');

export const CATEGORIAS_GASTRO = {
  comidas: 'Comidas', bebidas: 'Bebidas sin alcohol', alcohol: 'Bebidas con alcohol', insumos: 'Insumos de cocina', descartables: 'Descartables', limpieza: 'Limpieza', otros: 'Otros',
};
