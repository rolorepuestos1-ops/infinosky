import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Plus, Search, Pencil, Trash2, Car, TrendingUp, Wrench, ChevronDown, Video } from 'lucide-react';
import { canSeeGanancias } from '@/lib/permissions';
import ExportButton from '@/components/ExportButton';
import MoneyInput from '@/components/MoneyInput';
import VehiculoVoiceButton from '@/components/VehiculoVoiceButton';
import { moverAEliminados } from '@/lib/papelera';
import VideoVehiculoDialog from '@/components/VideoVehiculoDialog';

const empty = {
  tipo: 'auto', marca: '', modelo: '', anio: '', patente: '', color: '', kilometros: '',
  precio_compra: '', precio_venta: '', estado: 'en_stock', vencimiento_papeles: '',
};

const estadoLabel = {
  en_stock: { label: 'En stock', cls: 'bg-emerald-500/15 text-emerald-400' },
  reservado: { label: 'Reservado', cls: 'bg-amber-500/15 text-amber-400' },
  vendido: { label: 'Vendido', cls: 'bg-muted text-foreground' },
};

const catLabel = {
  taller: 'Taller', nafta: 'Nafta', alquiler: 'Alquiler', impuestos: 'Impuestos',
  cobro_cuotas: 'Cobro cuotas', sueldos: 'Sueldos', otros: 'Otros',
};

export default function Vehiculos() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const verGanancias = canSeeGanancias(user);
  const [vehiculos, setVehiculos] = useState([]);
  const [comprobantes, setComprobantes] = useState([]);
  const [salidas, setSalidas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filtro, setFiltro] = useState('en_stock');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(new Set());
  const [tipoFiltro, setTipoFiltro] = useState('auto');
  const [videoId, setVideoId] = useState(null);
  const videoVehiculo = videoId ? vehiculos.find((x) => x.id === videoId) : null;

  const load = async () => {
    setLoading(true);
    try {
      const [vehs, comps, sals] = await Promise.all([
        base44.entities.Vehiculo.list('-created_date', 20000),
        base44.entities.Comprobante.list('-created_date', 20000),
        base44.entities.SalidaRepuesto.list('-created_date', 20000),
      ]);
      setVehiculos(vehs);
      setComprobantes(comps);
      setSalidas(sals);
    }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // Gastos de reacondicionamiento por vehículo (egresos vinculados)
  const gastosMap = {};
  const gastosListMap = {};
  comprobantes.forEach((c) => {
    if (c.vehiculo_id && c.tipo_movimiento === 'egreso') {
      gastosMap[c.vehiculo_id] = (gastosMap[c.vehiculo_id] || 0) + Number(c.monto_total || 0);
      if (!gastosListMap[c.vehiculo_id]) gastosListMap[c.vehiculo_id] = [];
      gastosListMap[c.vehiculo_id].push(c);
    }
  });
  salidas.forEach((s) => {
    if (s.vehiculo_id && s.tipo === 'uso_interno') {
      gastosMap[s.vehiculo_id] = (gastosMap[s.vehiculo_id] || 0) + Number(s.monto_total || 0);
      if (!gastosListMap[s.vehiculo_id]) gastosListMap[s.vehiculo_id] = [];
      gastosListMap[s.vehiculo_id].push({
        id: s.id, proveedor: `Repuesto: ${s.repuesto_nombre}`, fecha: s.fecha, monto_total: s.monto_total,
      });
    }
  });

  const toggleGastos = (id) => setExpanded((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // Vehículos activos en stock: excluye vendidos (entregados)
  const activos = vehiculos.filter((v) => v.estado !== 'vendido');
  // Contador de la pestaña actual: solo unidades realmente disponibles (En stock)
  const enStockCount = vehiculos.filter(
    (v) => v.estado === 'en_stock' && (tipoFiltro === 'sin' ? !v.tipo : v.tipo === tipoFiltro)
  ).length;

  const totalValorVenta = activos.reduce((acc, v) => acc + Number(v.precio_venta || 0), 0);
  const totalCapitalInvertido = activos.reduce(
    (acc, v) => acc + Number(v.precio_compra || 0) + (gastosMap[v.id] || 0),
    0
  );

  const filtered = vehiculos.filter((v) => {
    const q = search.toLowerCase();
    const matchQ = !q || `${v.marca} ${v.modelo} ${v.patente} ${v.anio}`.toLowerCase().includes(q);
    const matchF = filtro === 'todos' || v.estado === filtro;
    const matchT = tipoFiltro === 'sin' ? !v.tipo : v.tipo === tipoFiltro;
    return matchQ && matchF && matchT;
  });

  const vehiculosColumns = [
    { label: 'Marca', key: 'marca' },
    { label: 'Modelo', key: 'modelo' },
    { label: 'Año', key: 'anio' },
    { label: 'Patente', key: 'patente' },
    { label: 'Tipo', value: (v) => (v.tipo === 'moto' ? 'Moto' : 'Auto') },
    { label: 'Color', key: 'color' },
    { label: 'Kilómetros', key: 'kilometros' },
    { label: 'Estado', value: (v) => estadoLabel[v.estado]?.label || v.estado },
    { label: 'Precio de venta', value: (v) => v.precio_venta },
    ...(isAdmin ? [
      { label: 'Precio de compra', value: (v) => v.precio_compra },
      { label: 'Gastos del vehículo', value: (v) => gastosMap[v.id] || 0 },
      { label: 'Costo total', value: (v) => Number(v.precio_compra || 0) + (gastosMap[v.id] || 0) },
      { label: 'Ganancia estimada', value: (v) => Number(v.precio_venta || 0) - (Number(v.precio_compra || 0) + (gastosMap[v.id] || 0)) },
    ] : []),
    { label: 'Venc. papelería', key: 'vencimiento_papeles' },
  ];

  const openNew = () => { setEditing(null); setForm(empty); setOpen(true); };
  const openEdit = (v) => { setEditing(v); setForm({ ...v, tipo: v.tipo || '', anio: v.anio || '', precio_compra: v.precio_compra || '', precio_venta: v.precio_venta || '' }); setOpen(true); };

  const save = async () => {
    if (!form.marca || !form.modelo || !form.patente) return;
    if (!form.tipo) { alert('Seleccioná el tipo de vehículo (Auto o Moto)'); return; }
    setSaving(true);
    const payload = {
      ...form,
      estado: form.estado || 'en_stock',
      anio: form.anio ? Number(form.anio) : null,
      kilometros: form.kilometros ? Number(form.kilometros) : null,
      color: form.color || null,
      precio_compra: Number(form.precio_compra) || 0,
      precio_venta: Number(form.precio_venta) || 0,
      vencimiento_papeles: form.vencimiento_papeles || null,
    };
    try {
      if (editing) await base44.entities.Vehiculo.update(editing.id, payload);
      else await base44.entities.Vehiculo.create({ ...payload, estado: 'en_stock' });
      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const remove = async (v) => {
    if (!confirm(`¿Eliminar ${v.marca} ${v.modelo} (${v.patente})? Se moverá a la papelera.`)) return;
    try { await moverAEliminados('vehiculo', v, user); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  return (
    <div>
      <PageHeader
        title="Stock de vehículos"
        subtitle={`${enStockCount} vehículos en stock`}
        action={
          <Button onClick={openNew} className="gap-2">
            <Plus className="h-4 w-4" /> Cargar
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="flex gap-1 p-1 rounded-xl bg-muted/40 border border-border w-full sm:w-fit">
          {[
            { key: 'auto', label: 'Stock Autos' },
            { key: 'moto', label: 'Stock Motos' },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTipoFiltro(t.key)}
              className={`flex-1 sm:flex-none px-5 py-1.5 rounded-lg text-sm font-medium transition-colors ${tipoFiltro === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {vehiculos.some((v) => !v.tipo) && (
          <button
            onClick={() => setTipoFiltro('sin')}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors ${tipoFiltro === 'sin' ? 'bg-amber-500/20 text-amber-300 border-amber-500/50' : 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500/20'}`}
          >
            {vehiculos.filter((v) => !v.tipo).length} sin clasificar
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
          <Input placeholder="Buscar por marca, modelo o patente..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos los estados</SelectItem>
            <SelectItem value="en_stock">En stock</SelectItem>
            <SelectItem value="reservado">Reservados</SelectItem>
            <SelectItem value="vendido">Vendidos</SelectItem>
          </SelectContent>
        </Select>
        <ExportButton filename="vehiculos" columns={vehiculosColumns} rows={filtered} />
      </div>

      {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Total valor de venta (público)</p>
            <p className="text-2xl font-bold text-foreground mt-1 break-words">{formatCurrency(totalValorVenta)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">Facturación esperada de la flota activa</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wide">Total valor de toma / Capital invertido</p>
            <p className="text-2xl font-bold text-foreground mt-1 break-words">{formatCurrency(totalCapitalInvertido)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">Costo real invertido en la flota actual</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Car className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay vehículos para mostrar</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((v) => {
            const est = estadoLabel[v.estado] || estadoLabel.en_stock;
            const gastos = gastosMap[v.id] || 0;
            const costoTotal = Number(v.precio_compra || 0) + gastos;
            const ganancia = Number(v.precio_venta || 0) - costoTotal;
            const gastosItems = gastosListMap[v.id] || [];
            return (
              <div key={v.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex items-start justify-between">
                  <div className="min-w-0">
                    <p className={`font-semibold truncate ${v.marca || v.modelo ? 'text-foreground' : 'text-amber-400'}`}>{v.marca || v.modelo ? `${v.marca || ''} ${v.modelo || ''}` : 'Sin datos (video rápido)'}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {v.anio || 'S/A'} · {v.patente}{v.color ? ` · ${v.color}` : ''}{v.kilometros ? ` · ${Number(v.kilometros).toLocaleString('es-AR')} km` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {v.tipo && (
                      <span className={`text-[11px] font-medium px-2 py-1 rounded-full ${v.tipo === 'moto' ? 'bg-purple-500/15 text-purple-400' : 'bg-sky-500/15 text-sky-400'}`}>{v.tipo === 'moto' ? 'Moto' : 'Auto'}</span>
                    )}
                    {!v.tipo && (
                      <span className="text-[11px] font-medium px-2 py-1 rounded-full bg-amber-500/15 text-amber-400">Sin clasificar</span>
                    )}
                    <span className={`text-[11px] font-medium px-2 py-1 rounded-full ${est.cls}`}>{est.label}</span>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-border/60 space-y-1.5">
                  {isAdmin ? (
                    <>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Precio de compra</span>
                        <span className="font-medium text-foreground">{formatCurrency(v.precio_compra)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <button
                          type="button"
                          onClick={() => gastosItems.length && toggleGastos(v.id)}
                          className={`text-muted-foreground flex items-center gap-1 ${gastosItems.length ? 'hover:text-foreground' : 'cursor-default'}`}
                        >
                          <Wrench className="h-3 w-3" /> Gastos del vehículo
                          {gastosItems.length > 0 && <span className="text-muted-foreground/70">({gastosItems.length})</span>}
                          {gastosItems.length > 0 && <ChevronDown className={`h-3 w-3 transition-transform ${expanded.has(v.id) ? 'rotate-180' : ''}`} />}
                        </button>
                        <span className="font-medium text-foreground">{formatCurrency(gastos)}</span>
                      </div>
                      {expanded.has(v.id) && gastosItems.length > 0 && (
                        <div className="ml-3 space-y-1.5 pb-1 mt-1 border-l border-border/50 pl-3">
                          {gastosItems.map((g) => {
                            const concepto = g.descripcion || g.proveedor || catLabel[g.categoria] || 'Gasto';
                            return (
                              <div key={g.id} className="flex justify-between text-[11px]">
                                <div className="min-w-0 pr-2">
                                  <p className="text-foreground/90 truncate">{concepto}</p>
                                  <p className="text-muted-foreground/70">{formatDate(g.fecha)}</p>
                                </div>
                                <span className="shrink-0 font-medium text-foreground">{formatCurrency(g.monto_total)}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex justify-between text-xs pt-1.5 mt-1 px-2 py-1.5 rounded-lg bg-muted/50 border border-border/60">
                        <span className="text-muted-foreground font-medium flex items-center gap-1"><Wrench className="h-3 w-3" /> Costo total (compra + gastos)</span>
                        <span className="font-bold text-foreground">{formatCurrency(costoTotal)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Precio de venta</span>
                        <span className="font-medium text-foreground">{formatCurrency(v.precio_venta)}</span>
                      </div>
                      {v.estado !== 'vendido' && ganancia > 0 && (
                        <div className="flex justify-between text-xs pt-1.5 border-t border-border/40">
                          <span className="text-muted-foreground flex items-center gap-1"><TrendingUp className="h-3 w-3" /> Ganancia estimada</span>
                          <span className="font-semibold text-emerald-400">{formatCurrency(ganancia)}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Precio de venta</span>
                      <span className="font-medium text-foreground">{formatCurrency(v.precio_venta)}</span>
                    </div>
                  )}
                </div>
                <div className="flex gap-1 mt-3 pt-3 border-t border-border/60">
                  <button onClick={() => openEdit(v)} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-muted-foreground hover:bg-slate-100 text-xs font-medium">
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </button>
                  <button onClick={() => setVideoId(v.id)} className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium ${v.video_url && v.video_publicado ? 'text-emerald-400 hover:bg-emerald-500/10' : 'text-muted-foreground hover:bg-slate-100'}`}>
                    <Video className="h-3.5 w-3.5" /> {v.video_url && v.video_publicado ? 'Video publicado' : 'Video'}
                  </button>
                  {isAdmin && (
                    <button onClick={() => remove(v)} className="flex items-center justify-center px-3 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <VideoVehiculoDialog
        vehiculo={videoVehiculo}
        open={!!videoVehiculo}
        onOpenChange={(o) => { if (!o) setVideoId(null); }}
        isAdmin={isAdmin}
        onGuardado={load}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar vehículo' : 'Cargar vehículo'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            {isAdmin && (
              <div className="col-span-2">
                <VehiculoVoiceButton onResult={(d) => setForm((f) => ({
                  ...f,
                  marca: d.marca || f.marca,
                  modelo: d.modelo || f.modelo,
                  anio: d.anio || f.anio,
                  patente: (d.patente || f.patente).toUpperCase(),
                  color: d.color || f.color,
                  kilometros: d.kilometros || f.kilometros,
                  precio_compra: d.precio_compra || f.precio_compra,
                  precio_venta: d.precio_venta || f.precio_venta,
                }))} />
              </div>
            )}
            <div className="col-span-2">
              <Label>Tipo *</Label>
              <Select value={form.tipo} onValueChange={(val) => setForm({ ...form, tipo: val })}>
                <SelectTrigger><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto</SelectItem>
                  <SelectItem value="moto">Moto</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-1">
              <Label>Marca *</Label>
              <Input value={form.marca} onChange={(e) => setForm({ ...form, marca: e.target.value })} />
            </div>
            <div className="col-span-1">
              <Label>Modelo *</Label>
              <Input value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} />
            </div>
            <div className="col-span-1">
              <Label>Año</Label>
              <Input type="number" value={form.anio} onChange={(e) => setForm({ ...form, anio: e.target.value })} />
            </div>
            <div className="col-span-1">
              <Label>Patente *</Label>
              <Input value={form.patente} onChange={(e) => setForm({ ...form, patente: e.target.value.toUpperCase() })} />
            </div>
            <div className="col-span-1">
              <Label>Color</Label>
              <Input value={form.color || ''} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            </div>
            <div className="col-span-1">
              <Label>Kilómetros</Label>
              <Input type="number" value={form.kilometros || ''} onChange={(e) => setForm({ ...form, kilometros: e.target.value })} />
            </div>
            {isAdmin && (
              <div className="col-span-1">
                <Label>Precio de compra / Toma</Label>
                <MoneyInput value={form.precio_compra} onChange={(val) => setForm({ ...form, precio_compra: val })} />
              </div>
            )}
            <div className={isAdmin ? "col-span-1" : "col-span-2"}>
              <Label>Precio de venta</Label>
              <MoneyInput value={form.precio_venta} onChange={(val) => setForm({ ...form, precio_venta: val })} />
            </div>
            <div className="col-span-2">
              <Label>Estado</Label>
              <Select value={form.estado} onValueChange={(val) => setForm({ ...form, estado: val })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="en_stock">En stock</SelectItem>
                  <SelectItem value="reservado">Reservado</SelectItem>
                  <SelectItem value="vendido">Vendido</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Vencimiento de papelería</Label>
              <Input type="date" value={form.vencimiento_papeles || ''} onChange={(e) => setForm({ ...form, vencimiento_papeles: e.target.value })} />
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