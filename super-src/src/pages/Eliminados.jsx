import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Trash2, RotateCcw, Lock, ShieldCheck, FileText, Wallet, Car, ShoppingCart } from 'lucide-react';
import SearchBar from '@/components/SearchBar';

const tipoLabel = { comprobante: 'Comprobante', gasto: 'Gasto', vehiculo: 'Vehículo', venta: 'Venta', cuenta_corriente: 'Cuenta corriente', movimiento: 'Movimiento de caja' };
const tipoIcon = {
  comprobante: FileText, gasto: Wallet, vehiculo: Car, venta: ShoppingCart, cuenta_corriente: Wallet, movimiento: Wallet,
};
const entityMap = { comprobante: 'Comprobante', gasto: 'Movimiento', vehiculo: 'Vehiculo', venta: 'Venta', cuenta_corriente: 'CuentaCorriente', movimiento: 'Movimiento' };

// Quita los metadatos para poder recrear el registro tal como estaba.
const limpio = (obj) => {
  const c = { ...obj };
  delete c.id; delete c.created_date; delete c.updated_date; delete c.created_by_id;
  return c;
};

const categoriaLabel = {
  taller: 'Taller', nafta: 'Nafta', alquiler: 'Alquiler', impuestos: 'Impuestos',
  cobro_cuotas: 'Cobro de cuotas', sueldos: 'Sueldos', otros: 'Otros',
  venta_auto: 'Venta de auto', venta_repuesto: 'Venta de repuesto',
  aporte_capital: 'Aporte capital', gestoria: 'Gestoría',
  gastos_generales: 'Gastos generales', compra_vehiculo: 'Compra de vehículo',
  compra_repuesto: 'Compra de repuesto',
};
const negocioLabel = { agencia: 'Agencia', repuestos: 'Casa de repuestos', taller: 'Taller', varios: 'Varios' };

// Extrae datos destacados según el tipo de registro eliminado.
// Devuelve { titulo, monto, entidad, fechaCreacion }
function detalles(tipo, datos) {
  if (!datos) return { titulo: '—', monto: null, entidad: '', fechaCreacion: '' };
  if (tipo === 'comprobante') {
    return {
      titulo: datos.proveedor || datos.descripcion || datos.numero_factura || 'Comprobante',
      monto: Number(datos.monto_total || 0),
      entidad: [categoriaLabel[datos.categoria] || datos.categoria, datos.numero_factura && `N° ${datos.numero_factura}`].filter(Boolean).join(' · '),
      fechaCreacion: datos.fecha || datos.created_date || '',
    };
  }
  if (tipo === 'cuenta_corriente') {
    return { titulo: datos.cliente_nombre || 'Cuenta corriente', monto: Number(datos.saldo || 0), entidad: datos.telefono ? `Tel: ${datos.telefono}` : 'Saldo al borrarla', fechaCreacion: datos.created_date || '' };
  }
  if (tipo === 'gasto' || tipo === 'movimiento') {
    return {
      titulo: datos.concepto || 'Gasto',
      monto: Number(datos.monto || 0),
      entidad: [categoriaLabel[datos.categoria] || datos.categoria, negocioLabel[datos.negocio] || ''].filter(Boolean).join(' · '),
      fechaCreacion: datos.fecha || datos.created_date || '',
    };
  }
  if (tipo === 'vehiculo') {
    return {
      titulo: `${datos.marca || ''} ${datos.modelo || ''} ${datos.anio ? `· ${datos.anio}` : ''}`.trim() || 'Vehículo',
      monto: Number(datos.precio_compra || datos.precio_venta || 0),
      entidad: datos.patente ? `Patente: ${datos.patente}` : '',
      fechaCreacion: datos.created_date || '',
    };
  }
  if (tipo === 'venta') {
    return {
      titulo: datos.vehiculo_descripcion || 'Venta',
      monto: Number(datos.precio_venta || datos.monto_total || 0),
      entidad: datos.cliente_nombre ? `Cliente: ${datos.cliente_nombre}` : '',
      fechaCreacion: datos.fecha || datos.created_date || '',
    };
  }
  // Cliente u otros futuros
  return {
    titulo: datos.nombre ? `${datos.nombre} ${datos.apellido || ''}`.trim() : (datos.concepto || 'Registro'),
    monto: Number(datos.monto || datos.monto_total || 0) || null,
    entidad: datos.dni_cuit || datos.telefono || '',
    fechaCreacion: datos.created_date || '',
  };
}

export default function Eliminados() {
  const [pinConfig, setPinConfig] = useState(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const c = await base44.entities.Config.list('-created_date', 5);
        setPinConfig(c[0] || null);
      } catch (e) { console.error(e); }
      finally { setConfigLoading(false); }
    })();
  }, []);

  const loadItems = async () => {
    setLoading(true);
    try {
      const data = await base44.entities.Eliminado.list('-created_date', 500);
      setItems(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (unlocked) loadItems(); }, [unlocked]);

  const submitPin = (e) => {
    e?.preventDefault();
    const pin = pinConfig?.pin_eliminados;
    if (!pin) {
      setPinError('El dueño debe configurar el PIN en Configuración.');
      return;
    }
    if (pinInput === pin) {
      setUnlocked(true);
      setPinError('');
    } else {
      setPinError('PIN incorrecto');
      setPinInput('');
    }
  };

  const restaurar = async (it) => {
    if (!confirm(`¿Restaurar este ${tipoLabel[it.tipo].toLowerCase()}? Volverá a aparecer en su sección.`)) return;
    try {
      const Ent = base44.entities[entityMap[it.tipo]];
      const nuevo = await Ent.create(it.datos);
      const rel = it.datos_relacionados || {};
      if (it.tipo === 'venta') {
        if (rel.cuotas?.length) {
          await base44.entities.Cuota.bulkCreate(rel.cuotas.map((c) => ({ ...limpio(c), venta_id: nuevo.id })));
        }
        if (rel.movimientos?.length) {
          await base44.entities.Movimiento.bulkCreate(rel.movimientos.map(limpio));
        }
        if (rel.vehiculoPermuta) {
          await base44.entities.Vehiculo.create(limpio(rel.vehiculoPermuta));
        }
        // El vehículo de la venta vuelve a figurar como vendido
        if (nuevo.vehiculo_id) {
          try { await base44.entities.Vehiculo.update(nuevo.vehiculo_id, { estado: 'vendido', cliente_id: nuevo.cliente_id || '' }); } catch (e) {}
        }
      }
      await base44.entities.Eliminado.delete(it.id);
      await loadItems();
    } catch (e) { alert('Error al restaurar: ' + e.message); }
  };

  const eliminarDefinitivo = async (it) => {
    if (!confirm('¿Eliminar DEFINITIVAMENTE este registro? Esta acción no se puede deshacer.')) return;
    try { await base44.entities.Eliminado.delete(it.id); await loadItems(); }
    catch (e) { alert('Error: ' + e.message); }
  };

  const itemsFiltrados = items.filter((it) => {
    const q = search.toLowerCase();
    if (!q) return true;
    const d = detalles(it.tipo, it.datos);
    return `${d.titulo || ''} ${d.entidad || ''} ${it.eliminado_por_nombre || ''}`.toLowerCase().includes(q);
  });

  // Pantalla de PIN
  if (!unlocked) {
    return (
      <div>
        <PageHeader title="Eliminados" subtitle="Papelera de reciclaje" />
        <div className="max-w-sm mx-auto mt-8">
          <div className="rounded-2xl border border-border bg-card p-6 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mb-3">
              <Lock className="h-7 w-7 text-primary" />
            </div>
            <h3 className="font-semibold text-foreground mb-1">Acceso restringido</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Ingresá el PIN de seguridad de 4 dígitos para ver los registros eliminados.
            </p>
            {configLoading ? (
              <div className="flex justify-center py-4">
                <div className="w-7 h-7 border-4 border-border border-t-primary rounded-full animate-spin" />
              </div>
            ) : !pinConfig?.pin_eliminados ? (
              <p className="text-xs text-amber-400">
                No hay PIN configurado. El dueño debe configurarlo en Configuración para habilitar la papelera.
              </p>
            ) : (
              <form onSubmit={submitPin} className="space-y-3">
                <Input
                  inputMode="numeric"
                  maxLength={4}
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="text-center text-2xl tracking-[0.5em] font-bold"
                  autoFocus
                />
                {pinError && <p className="text-xs text-rose-400">{pinError}</p>}
                <Button type="submit" className="w-full gap-2">
                  <ShieldCheck className="h-4 w-4" /> Desbloquear
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Eliminados"
        subtitle="Registros borrados · restaurar o eliminar definitivamente"
        action={
          <Button variant="outline" onClick={() => setUnlocked(false)} className="gap-2">
            <Lock className="h-4 w-4" /> Bloquear
          </Button>
        }
      />

      <div className="mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar en la papelera..." />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : itemsFiltrados.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Trash2 className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">La papelera está vacía</p>
        </div>
      ) : (
        <div className="space-y-3">
          {itemsFiltrados.map((it) => {
            const Icon = tipoIcon[it.tipo] || FileText;
            const d = detalles(it.tipo, it.datos);
            return (
              <div key={it.id} className="rounded-2xl bg-card border border-border overflow-hidden">
                {/* Encabezado: badge + título + monto */}
                <div className="p-4 pb-3">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary shrink-0">
                      <Icon className="h-3 w-3" /> {tipoLabel[it.tipo] || it.tipo}
                    </span>
                    {d.monto != null && d.monto > 0 && (
                      <span className="text-base font-bold text-foreground whitespace-nowrap">
                        {formatCurrency(d.monto)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-foreground break-words leading-snug">{d.titulo}</p>
                </div>

                {/* Cuerpo: entidad asociada + fecha creación original */}
                {(d.entidad || d.fechaCreacion) && (
                  <div className="px-4 pb-3 space-y-1">
                    {d.entidad && (
                      <p className="text-xs text-muted-foreground break-words">{d.entidad}</p>
                    )}
                    {d.fechaCreacion && (
                      <p className="text-xs text-muted-foreground/70">
                        Creado el {formatDate((d.fechaCreacion || '').slice(0, 10))}
                      </p>
                    )}
                  </div>
                )}

                {/* Pie: eliminado por + botones */}
                <div className="flex flex-col gap-2 px-4 py-3 border-t border-border/60 bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-[11px] text-muted-foreground/70">
                    Eliminado el {formatDate((it.fecha_eliminacion || '').slice(0, 10))} por {it.eliminado_por_nombre || '—'}
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => restaurar(it)} className="gap-1.5">
                      <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => eliminarDefinitivo(it)} className="gap-1.5">
                      <Trash2 className="h-3.5 w-3.5" /> Definitivo
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}