import { base44 } from '@/api/base44Client';

// Claves internas que no deben persistir en el snapshot del registro.
const STRIP_KEYS = ['id', 'created_date', 'updated_date', 'created_by_id'];

const strip = (obj) => {
  if (!obj) return null;
  const c = { ...obj };
  STRIP_KEYS.forEach((k) => delete c[k]);
  return c;
};

const ENTITY = {
  comprobante: 'Comprobante',
  gasto: 'Movimiento',
  vehiculo: 'Vehiculo',
  venta: 'Venta',
  cuenta_corriente: 'CuentaCorriente',
  movimiento: 'Movimiento',
};

// Mueve un registro a la papelera: guarda un snapshot en la entidad Eliminado
// (con quién lo borró y cuándo) y luego elimina el registro original.
// `relacionados` (opcional) guarda datos extra a restaurar (ej: cuotas de una venta).
export async function moverAEliminados(tipo, record, user, relacionados = null) {
  if (!record || !record.id) throw new Error('Registro inválido');
  if (!ENTITY[tipo]) throw new Error('Tipo no soportado: ' + tipo);

  await base44.entities.Eliminado.create({
    tipo,
    entidad_id: record.id,
    fecha_eliminacion: new Date().toISOString(),
    eliminado_por_nombre: user?.full_name || user?.email || '—',
    eliminado_por_id: user?.id || '',
    datos: strip(record),
    datos_relacionados: relacionados || null,
  });

  await base44.entities[ENTITY[tipo]].delete(record.id);
}