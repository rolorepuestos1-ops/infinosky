import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useNegocio } from '@/lib/negocioContext';
import CierreCajaCard from '@/components/CierreCajaCard';
import { Calculator, TrendingUp, TrendingDown, Plus, Wallet } from 'lucide-react';
import { canSeeGanancias } from '@/lib/permissions';
import MoneyInput from '@/components/MoneyInput';
import { moverAEliminados } from '@/lib/papelera';
import { Trash2 } from 'lucide-react';
import SearchBar from '@/components/SearchBar';

const categorias = ['pago_proveedor', 'gastos_varios', 'sueldos', 'alquiler', 'impuestos', 'fletes', 'venta_repuesto', 'cambio_inicial', 'aporte_capital', 'retiro_dueno', 'otros'];
const CAT = {
  pago_proveedor: 'Pago a proveedor', fletes: 'Fletes', cambio_inicial: 'Cambio / fondo de caja', gastos_varios: 'Gastos varios', comisionista: 'Comisionista', taller: 'Taller', nafta: 'Nafta', alquiler: 'Alquiler', impuestos: 'Impuestos y servicios',
  sueldos: 'Sueldos', cobro_cuotas: 'Cobro de cuota', venta_auto: 'Venta de auto', venta_repuesto: 'Venta', cobro_cuenta_corriente: 'Cobro de cuenta corriente',
  sena: 'Seña', aporte_capital: 'Aporte de capital', retiro_dueno: 'Retiro del dueño', compra_repuesto: 'Compra de mercadería', compra_vehiculo: 'Compra de vehículo', otros: 'Otros',
};
const catNombre = (c) => CAT[c] || (c ? c.replace(/_/g, ' ') : 'Otros');
const MEDIO = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', debito: 'Débito', credito: 'Crédito', mercadopago: 'QR / Mercado Pago', cheque: 'Cheque', mixto: 'Mixto' };
const medioNombre = (m) => MEDIO[m] || m || 'Efectivo';

export default function Caja() {
  const [nombres, setNombres] = useState({}); // email → nombre de quien cargó el movimiento
  useEffect(() => { base44.entities.User.list().then((l) => setNombres(Object.fromEntries((l || []).map((x) => [x.email, x.full_name || x.email])))).catch(() => {}); }, []);
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const verGanancias = canSeeGanancias(user);
  const { negocio } = useNegocio();
  const [desde, setDesde] = useState(todayISO());
  const [hasta, setHasta] = useState(todayISO());
  const [preset, setPreset] = useState('hoy');
  const [movimientos, setMovimientos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    tipo: 'egreso', concepto: '', monto: '', fecha: todayISO(),
    categoria: 'otros', medio_pago: 'efectivo',
  });
  const [saving, setSaving] = useState(false);
  const [gananciaDia, setGananciaDia] = useState(0);
  const [q, setQ] = useState('');

  const toISO = (date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const aplicarHoy = () => {
    const t = todayISO();
    setDesde(t); setHasta(t); setPreset('hoy');
  };
  const aplicarSemana = () => {
    const base = new Date(`${todayISO()}T00:00:00`);
    const dow = base.getDay();
    const monday = new Date(base);
    monday.setDate(base.getDate() - (dow === 0 ? 6 : dow - 1));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    setDesde(toISO(monday)); setHasta(toISO(sunday)); setPreset('semana');
  };
  const aplicarMes = () => {
    const [y, m] = todayISO().split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    setDesde(`${y}-${String(m).padStart(2, '0')}-01`);
    setHasta(`${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`);
    setPreset('mes');
  };

  const esRango = desde !== hasta;

  const load = async () => {
    setLoading(true);
    try {
      const all = await base44.entities.Movimiento.filter(
        { fecha: { $gte: desde, $lte: hasta } },
        '-created_date', 2000
      );
      setMovimientos(all.filter((m) => (m.negocio || 'agencia') === negocio));
      if (verGanancias && negocio === 'repuestos') {
        const r = await base44.functions.invoke('stockVentasLista', { desde, hasta });
        setGananciaDia(Number(r.data?.ganancia || 0));
      }
      if (verGanancias && negocio === 'agencia') {
        const [ventas, vehiculos, comprobantes] = await Promise.all([
          base44.entities.Venta.list('-created_date', 20000),
          base44.entities.Vehiculo.list('-created_date', 20000),
          base44.entities.Comprobante.list('-created_date', 20000),
        ]);
        const gastosPorVeh = {};
        comprobantes.forEach((c) => {
          if (c.vehiculo_id && c.tipo_movimiento === 'egreso') {
            gastosPorVeh[c.vehiculo_id] = (gastosPorVeh[c.vehiculo_id] || 0) + Number(c.monto_total || 0);
          }
        });
        const vehMap = {};
        vehiculos.forEach((v) => { vehMap[v.id] = v; });
        const gan = ventas
          .filter((v) => v.fecha >= desde && v.fecha <= hasta)
          .reduce((s, v) => {
            const veh = vehMap[v.vehiculo_id];
            if (!veh) return s;
            return s + (Number(v.precio_venta || 0) - Number(veh.precio_compra || 0) - (gastosPorVeh[veh.id] || 0));
          }, 0);
        setGananciaDia(gan);
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [desde, hasta, negocio]);

  const ingresos = movimientos.filter((m) => m.tipo === 'ingreso');
  const egresos = movimientos.filter((m) => m.tipo === 'egreso');
  const totalIngresos = ingresos.reduce((s, m) => s + Number(m.monto || 0), 0);
  const totalEgresos = egresos.reduce((s, m) => s + Number(m.monto || 0), 0);
  const saldo = totalIngresos - totalEgresos;
  // el buscador solo filtra la lista; los totales de arriba son siempre los del período
  const coincide = (m) => {
    const t = `${m.concepto || ''} ${catNombre(m.categoria)} ${medioNombre(m.medio_pago)} ${m.created_by || ''} ${m.comisionista || ''} ${m.monto || ''}`.toLowerCase();
    return q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w));
  };
  const ingresosV = ingresos.filter(coincide);
  const egresosV = egresos.filter(coincide);

  // por medio de pago (efectivo, transferencia, tarjeta, cheque…): la suma da el total
  const porMedio = {};
  movimientos.forEach((m) => {
    const k = m.medio_pago || 'efectivo';
    porMedio[k] = porMedio[k] || { ing: 0, egr: 0 };
    porMedio[k][m.tipo === 'ingreso' ? 'ing' : 'egr'] += Number(m.monto || 0);
  });
  const ordenMedios = ['efectivo', 'debito', 'credito', 'mercadopago', 'transferencia', 'tarjeta', 'cheque'];
  const medios = [...new Set([...ordenMedios.filter((k) => k === 'efectivo' || k === 'transferencia' || porMedio[k]), ...Object.keys(porMedio)])];

  const eliminar = async (m) => {
    const deVenta = ['venta_auto', 'venta_repuesto', 'cobro_cuotas', 'cobro_cuenta_corriente', 'sena'].includes(m.categoria);
    if (!confirm(`¿Eliminar "${m.concepto}" (${formatCurrency(m.monto)})?${deVenta ? '\n\nOjo: es de una venta o un cobro. Borrarlo de la caja NO anula la venta ni el cobro: usalo solo si se cargó por error.' : ''}\n\nSe va a la papelera (Eliminados) y se puede recuperar.`)) return;
    try { await moverAEliminados('movimiento', m, user); await load(); } catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  // IVA del día (de comprobantes del día)
  const ivaCredito = movimientos.reduce((s, m) => s + Number(m.iva_credito || 0), 0);

  const openNew = () => setForm({ tipo: 'egreso', concepto: '', monto: '', fecha: hasta, categoria: 'otros', medio_pago: 'efectivo' });
  const save = async () => {
    if (!form.concepto || !(Number(form.monto) > 0)) { alert('Completá concepto y monto'); return; }
    setSaving(true);
    try {
      await base44.entities.Movimiento.create({
        ...form,
        monto: Number(form.monto) || 0,
        fecha: form.fecha || hasta,
        negocio,
      });
      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  return (
    <div>
      <PageHeader
        title="Cierre de caja"
        subtitle={`${esRango ? `Arqueo por período · ${formatDate(desde)} a ${formatDate(hasta)}` : `Arqueo diario · ${formatDate(desde)}`}`}
        action={
          <Button onClick={() => { openNew(); setOpen(true); }} className="gap-2">
            <Plus className="h-4 w-4" /> Movimiento
          </Button>
        }
      />

      <div className="mb-4 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={preset === 'hoy' ? 'default' : 'outline'} onClick={aplicarHoy}>Hoy</Button>
          <Button size="sm" variant={preset === 'semana' ? 'default' : 'outline'} onClick={aplicarSemana}>Esta semana</Button>
          <Button size="sm" variant={preset === 'mes' ? 'default' : 'outline'} onClick={aplicarMes}>Este mes</Button>
          <Button size="sm" variant={preset === 'personalizado' ? 'default' : 'outline'} onClick={() => setPreset('personalizado')}>Personalizado</Button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 max-w-md">
          <div className="flex-1">
            <Label>Desde</Label>
            <Input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setPreset('personalizado'); }} />
          </div>
          <div className="flex-1">
            <Label>Hasta</Label>
            <Input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); setPreset('personalizado'); }} />
          </div>
        </div>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="flex items-center gap-2 text-emerald-400">
            <TrendingUp className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">Ingresos</span>
          </div>
          <p className="text-2xl font-bold text-emerald-300 mt-1">{formatCurrency(totalIngresos)}</p>
          <p className="text-xs text-emerald-400 mt-0.5">{ingresos.length} movimientos</p>
        </div>
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
          <div className="flex items-center gap-2 text-rose-400">
            <TrendingDown className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">Egresos</span>
          </div>
          <p className="text-2xl font-bold text-rose-300 mt-1">{formatCurrency(totalEgresos)}</p>
          <p className="text-xs text-rose-400 mt-0.5">{egresos.length} movimientos</p>
        </div>
        <div className={`rounded-2xl border p-4 ${saldo >= 0 ? 'border-primary bg-primary' : 'border-rose-500/40 bg-rose-500/15'}`}>
          <div className={`flex items-center gap-2 ${saldo >= 0 ? 'text-white/70' : 'text-rose-400'}`}>
            <Calculator className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">{esRango ? 'Saldo del período' : 'Saldo del día'}</span>
          </div>
          <p className={`text-2xl font-bold mt-1 ${saldo >= 0 ? 'text-white' : 'text-rose-300'}`}>{formatCurrency(saldo)}</p>
          <p className={`text-xs mt-0.5 ${saldo >= 0 ? 'text-white/60' : 'text-rose-400'}`}>{esRango ? `${formatDate(desde)} - ${formatDate(hasta)}` : formatDate(desde)}</p>
        </div>
      </div>

      {/* Desglose por medio de pago */}
      <div className={`grid grid-cols-2 ${medios.length > 2 ? 'lg:grid-cols-4' : ''} gap-3 mb-6`}>
        {medios.map((k) => {
          const x = porMedio[k] || { ing: 0, egr: 0 };
          const neto = x.ing - x.egr;
          return (
            <div key={k} className="rounded-2xl border border-border bg-card p-4">
              <div className="text-xs font-medium uppercase text-muted-foreground">{medioNombre(k)}</div>
              <p className={`text-xl font-bold mt-1 ${neto >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{formatCurrency(neto)}</p>
              <p className="text-[11px] text-muted-foreground/70 mt-0.5">Ing {formatCurrency(x.ing)} · Egr {formatCurrency(x.egr)}</p>
            </div>
          );
        })}
      </div>

      {!esRango && !loading && <CierreCajaCard negocio={negocio} fecha={desde} movimientos={movimientos} />}

      {verGanancias && (
        <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4 mb-6">
          {negocio === 'repuestos' ? (<>
          <div className="flex items-center gap-2 text-primary">
            <TrendingUp className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">{esRango ? 'Ganancia de las ventas del período' : 'Ganancia de las ventas del día'}</span>
          </div>
          <p className="text-2xl font-bold text-primary mt-1">{formatCurrency(gananciaDia)}</p>
          <p className="text-xs text-primary mt-0.5">Precio de venta − costo, solo de los artículos que tienen el costo cargado</p>
          </>) : (<>
          <div className="flex items-center gap-2 text-primary">
            <TrendingUp className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">{esRango ? 'Ganancia bruta real del período' : 'Ganancia bruta real del día'}</span>
          </div>
          <p className="text-2xl font-bold text-primary mt-1">{formatCurrency(gananciaDia)}</p>
          <p className="text-xs text-primary mt-0.5">Venta − costo de adquisición − reacondicionamiento (ventas del {esRango ? 'período' : formatDate(desde)})</p>
          </>)}
        </div>
      )}

      {/* Detalle */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : movimientos.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Wallet className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">Sin movimientos {esRango ? `entre ${formatDate(desde)} y ${formatDate(hasta)}` : `el ${formatDate(desde)}`}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <SearchBar value={q} onChange={setQ} placeholder="Buscar en los movimientos (cliente, concepto, medio, quién lo cargó)" />
          {q && ingresosV.length + egresosV.length === 0 && <p className="text-xs text-muted-foreground">Ningún movimiento coincide con «{q}».</p>}
          {ingresosV.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" /> Ingresos
              </h3>
              <div className="space-y-1.5">
                {ingresosV.map((m) => (
                  <div key={m.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-card border border-border">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground break-words">{m.concepto}</p>
                      <p className="text-xs text-muted-foreground">{esRango ? `${formatDate(m.fecha)} · ` : ''}{catNombre(m.categoria)} · {medioNombre(m.medio_pago)}{m.created_by ? ` · ${nombres[m.created_by] || m.created_by}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-sm font-semibold text-emerald-400">+{formatCurrency(m.monto)}</span>
                      {isAdmin && <button onClick={() => eliminar(m)} title="Eliminar (se va a la papelera)" className="p-1 rounded text-muted-foreground hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {egresosV.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-rose-400" /> Egresos
              </h3>
              <div className="space-y-1.5">
                {egresosV.map((m) => (
                  <div key={m.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-card border border-border">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground break-words">{m.concepto}</p>
                      <p className="text-xs text-muted-foreground">{esRango ? `${formatDate(m.fecha)} · ` : ''}{catNombre(m.categoria)} · {medioNombre(m.medio_pago)}{m.comisionista ? ` · ${m.comisionista}` : ''}{m.created_by ? ` · ${nombres[m.created_by] || m.created_by}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-sm font-semibold text-rose-400">-{formatCurrency(m.monto)}</span>
                      {isAdmin && <button onClick={() => eliminar(m)} title="Eliminar (se va a la papelera)" className="p-1 rounded text-muted-foreground hover:text-rose-400"><Trash2 className="h-3.5 w-3.5" /></button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuevo movimiento</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Label>Tipo</Label>
              <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ingreso">Ingreso</SelectItem>
                  <SelectItem value="egreso">Egreso</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Concepto *</Label>
              <Input value={form.concepto} onChange={(e) => setForm({ ...form, concepto: e.target.value })} placeholder="Ej: bolsas, luz, sueldo..." />
            </div>
            <div>
              <Label>Monto *</Label>
              <MoneyInput value={form.monto} onChange={(val) => setForm({ ...form, monto: val })} />
            </div>
            <div>
              <Label>Fecha</Label>
              <Input type="date" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div>
              <Label>Categoría</Label>
              <Select value={form.categoria} onValueChange={(v) => setForm({ ...form, categoria: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {categorias.map((c) => <SelectItem key={c} value={c}>{catNombre(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Medio de pago</Label>
              <Select value={form.medio_pago} onValueChange={(v) => setForm({ ...form, medio_pago: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="efectivo">Efectivo</SelectItem>
                  <SelectItem value="transferencia">Transferencia</SelectItem>
                  <SelectItem value="tarjeta">Tarjeta</SelectItem>
                  <SelectItem value="cheque">Cheque</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}