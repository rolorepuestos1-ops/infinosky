import { base44 } from '@/api/base44Client';

// Devuelve un Set con los entidad_id de los registros eliminados del tipo dado.
// Sirve para excluir de las métricas cualquier venta/cuota/registro que fue
// movido a la papelera (entidad Eliminado).
export async function getEliminadosIds(tipo) {
  try {
    const items = await base44.entities.Eliminado.filter({ tipo });
    return new Set((items || []).map((i) => i.entidad_id).filter(Boolean));
  } catch (e) {
    return new Set();
  }
}