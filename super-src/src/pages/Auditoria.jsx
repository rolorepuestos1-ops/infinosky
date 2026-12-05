import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate } from '@/lib/format';
import {
  ShoppingCart, Wallet, ArrowDownToLine, ArrowUpCircle, ReceiptText, History, User, Trash2, LifeBuoy, NotebookPen,
} from 'lucide-react';
import SearchBar from '@/components/SearchBar';
import { describir as describirCampo } from '@/lib/campo';

const entidadMap = {
  Venta: 'Venta',
  'Cobro de cuota': 'Cuota',
  Ingreso: 'Movimiento',
  Egreso: 'Movimiento',
  'Venta / salida de producto': 'SalidaRepuesto',
  'Baja de mercadería': 'SalidaRepuesto',
  'Venta anulada': 'SalidaRepuesto',
  Comprobante: 'Comprobante',
};

const tipoCls = {
  Venta: 'bg-primary/15 text-primary',
  'Cobro de cuota': 'bg-emerald-500/15 text-emerald-400',
  Ingreso: 'bg-emerald-500/15 text-emerald-400',
  Egreso: 'bg-rose-500/15 text-rose-400',
  'Venta / salida de producto': 'bg-amber-500/15 text-amber-400',
  'Baja de mercadería': 'bg-amber-500/15 text-amber-400',
  'Venta anulada': 'bg-rose-500/15 text-rose-400',
  Comprobante: 'bg-muted text-foreground',
  'Soporte técnico': 'bg-sky-500/15 text-sky-400',
  'Libreta de campo': 'bg-emerald-500/15 text-emerald-400',
};

export default function Auditoria() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [loading, setLoading] = useState(true);
  const [eventos, setEventos] = useState([]);
  const [borrando, setBorrando] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [users, ventas, cuotas, movimientos, salidas, comprobantes] = await Promise.all([
          base44.entities.User.list(),
          base44.entities.Venta.list('-created_date', 200),
          base44.entities.Cuota.list('-created_date', 300),
          base44.entities.Movimiento.list('-created_date', 300),
          base44.entities.SalidaRepuesto.list('-created_date', 300),
          base44.entities.Comprobante.list('-created_date', 300),
        ]);
        const userMap = {};
        users.forEach((u) => { userMap[u.id] = u.full_name || u.email || '—'; });

        const evs = [];
        ventas.forEach((v) => evs.push({
          id: v.id, tipo: 'Venta', icon: ShoppingCart, fecha: v.created_date,
          descripcion: `${v.vehiculo_descripcion || 'Vehículo'} → ${v.cliente_nombre || 'Cliente'}`,
          monto: v.precio_venta, user: userMap[v.created_by_id] || '—',
        }));
        cuotas.filter((c) => c.estado === 'pagada').forEach((c) => evs.push({
          id: c.id, tipo: 'Cobro de cuota', icon: Wallet, fecha: c.created_date,
          descripcion: `Cuota #${c.numero} (${c.periodo})`, monto: c.monto,
          user: userMap[c.created_by_id] || '—',
        }));
        movimientos.forEach((m) => evs.push({
          id: m.id, tipo: m.tipo === 'ingreso' ? 'Ingreso' : 'Egreso',
          icon: m.tipo === 'ingreso' ? ArrowUpCircle : ArrowDownToLine,
          fecha: m.created_date, descripcion: m.concepto, monto: m.monto,
          user: userMap[m.created_by_id] || '—',
        }));
        salidas.forEach((s) => evs.push({
          id: s.id,
          tipo: s.tipo === 'venta_mostrador' ? 'Venta / salida de producto' : s.tipo === 'venta_anulada' ? 'Venta anulada' : 'Baja de mercadería',
          icon: ArrowDownToLine, fecha: s.created_date,
          descripcion: `${s.repuesto_nombre} x${s.cantidad}${s.vehiculo_descripcion ? ' → ' + s.vehiculo_descripcion : ''}`,
          monto: s.monto_total, user: userMap[s.created_by_id] || '—',
        }));
        comprobantes.forEach((c) => evs.push({
          id: c.id, tipo: 'Comprobante', icon: ReceiptText, fecha: c.created_date,
          descripcion: `${c.proveedor || c.tipo}${c.descripcion ? ' · ' + c.descripcion : ''}`,
          monto: c.monto_total, user: userMap[c.created_by_id] || '—',
        }));

        // Lo que hizo el soporte técnico con el acceso temporal que dio el dueño
        if (isAdmin) {
          try {
            const sop = (await base44.functions.invoke('soporteEstado', {})).data;
            (sop.registro || []).forEach((r, i) => evs.push({
              id: 'sop' + i + r.fecha, tipo: 'Soporte técnico', icon: LifeBuoy, fecha: r.fecha,
              descripcion: r.detalle ? `${r.que}: ${r.detalle}` : r.que, monto: null, user: 'Soporte técnico',
            }));
          } catch { /* sin registro de soporte */ }
        }
        // Libreta de campo: cada anotación con quién la cargó (y si se borró)
        if (user?.rubro === 'campo') {
          try {
            const rs = (await base44.functions.invoke('campoRegistros', {})).data.registros || [];
            rs.forEach((r) => evs.push({
              id: 'c' + r.id, tipo: 'Libreta de campo', icon: NotebookPen, fecha: r.creado || r.fecha,
              descripcion: (r.tipo === 'nota' ? 'Nota: ' + r.nota : describirCampo(r)) + (r.anulado ? ` · borrado por ${r.anulado.por}` : ''), monto: null, user: r.por || '—',
            }));
          } catch { /* sin libreta */ }
        }
        evs.sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
        setEventos(evs.slice(0, 100));
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, []);

  const handleDelete = async (ev) => {
    const entidad = entidadMap[ev.tipo];
    if (!entidad || !ev.id) return;
    if (!window.confirm(`¿Eliminar definitivamente este registro de auditoría?\n${ev.tipo} · ${ev.descripcion}`)) return;
    try {
      setBorrando(ev.id + ev.tipo);
      await base44.entities[entidad].delete(ev.id);
      setEventos((prev) => prev.filter((e) => !(e.id === ev.id && e.tipo === ev.tipo)));
    } catch (e) {
      console.error(e);
      alert('No se pudo eliminar el registro.');
    } finally {
      setBorrando(null);
    }
  };

  const eventosFiltrados = eventos.filter((ev) => {
    const q = search.toLowerCase();
    if (!q) return true;
    return `${ev.descripcion || ''} ${ev.tipo || ''} ${ev.user || ''}`.toLowerCase().includes(q);
  });

  return (
    <div>
      <PageHeader
        title="Auditoría"
        subtitle="Historial de operaciones por empleado"
      />

      <div className="mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar por descripción, tipo o empleado..." />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : eventosFiltrados.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <History className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">Sin movimientos registrados</p>
        </div>
      ) : (
        <div className="space-y-2">
          {eventosFiltrados.map((ev) => {
            const Icon = ev.icon;
            return (
              <div key={ev.id + ev.tipo} className="flex items-center gap-3 py-2.5 px-3 rounded-lg bg-card border border-border">
                <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${tipoCls[ev.tipo] || 'bg-muted text-foreground'}`}>
                      {ev.tipo}
                    </span>
                    <span className="text-sm font-medium text-foreground truncate">{ev.descripcion}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                    <User className="h-3 w-3" /> {ev.user}
                    {ev.fecha && <> · {formatDate(ev.fecha.slice(0, 10))}</>}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {ev.monto != null && (
                    <span className="text-sm font-semibold text-foreground">{formatCurrency(ev.monto)}</span>
                  )}
                  {isAdmin && entidadMap[ev.tipo] && (
                    <button
                      type="button"
                      onClick={() => handleDelete(ev)}
                      disabled={borrando === ev.id + ev.tipo}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                      title="Eliminar registro"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}