import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';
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
import RepuestosDashboard from '@/components/RepuestosDashboard';
import {
  Plus, Search, Pencil, Trash2, Package, AlertTriangle, ArrowDownToLine, Wrench, FileText, Zap, PackagePlus, FileSpreadsheet, ClipboardCheck,
  Truck, Link2, Sparkles,
} from 'lucide-react';
import { canSeeGanancias } from '@/lib/permissions';
import { CATEGORIAS_SUPER, buscarEnBase } from '@/lib/super';
import ReciboDialog from '@/components/ReciboDialog';
import ExportButton from '@/components/ExportButton';
import MoneyInput from '@/components/MoneyInput';
import VentaClienteDialog from '@/components/repuestos/VentaClienteDialog';
import SearchSelect from '@/components/SearchSelect';
import MovimientoStockDialog from '@/components/repuestos/MovimientoStockDialog';
import ImportarListaDialog from '@/components/repuestos/ImportarListaDialog';
import PreciosProveedor from '@/components/repuestos/PreciosProveedor';
import ProveedoresLista from '@/components/repuestos/ProveedoresLista';
import UnirDialog from '@/components/repuestos/UnirDialog';
import AsesorDialog from '@/components/repuestos/AsesorDialog';
import EncarguesDialog from '@/components/repuestos/EncarguesDialog';
import PresupuestoDialog, { sinRespuesta } from '@/components/repuestos/PresupuestoDialog';
import ResumenDiaDialog from '@/components/reportes/ResumenDiaDialog';
import RentabilidadDialog from '@/components/reportes/RentabilidadDialog';
import ClientesRepDialog from '@/components/repuestos/ClientesRepDialog';
import AumentoPreciosDialog from '@/components/repuestos/AumentoPreciosDialog';
import GastoDialog from '@/components/GastoDialog';
import { Dialog as DialogP, DialogContent as DialogPContent, DialogHeader as DialogPHeader, DialogTitle as DialogPTitle } from '@/components/ui/dialog';

const categorias = CATEGORIAS_SUPER;

const emptyRep = {
  codigo: '', nombre: '', categoria: 'otros',
  cantidad: '', stock_minimo: '5', precio_costo: '', precio_venta: '',
};

export default function Repuestos() {
  const { user } = useAuth();
  const [baseAviso, setBaseAviso] = useState('');
  // Al escanear el código en "Cargar producto", si el nombre está vacío se completa con la base Infinosky
  const completarDesdeBase = async (codigo) => {
    if (!codigo || String(codigo).replace(/\D/g, '').length < 8) return;
    setBaseAviso('');
    const b = await buscarEnBase(codigo);
    if (!b) { setBaseAviso(''); return; }
    setForm((f) => (f.nombre ? f : { ...f, nombre: b.nombre, marca: f.marca || b.marca, categoria: b.categoria, codigo_barras: b.ean }));
    setBaseAviso('✓ Completado con la base de productos');
  };
  const isAdmin = user?.role === 'admin';
  const verGanancias = canSeeGanancias(user);
  const { negocio } = useNegocio();
  const [repuestos, setRepuestos] = useState([]);
  const [vehiculos, setVehiculos] = useState([]);
  const [salidas, setSalidas] = useState([]);
  const [cuentas, setCuentas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [openRep, setOpenRep] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyRep);
  const [saving, setSaving] = useState(false);

  const [openSal, setOpenSal] = useState(false);
  const [salPago, setSalPago] = useState(pagoInicial());
  const [salForm, setSalForm] = useState({
    repuesto_id: '', cantidad: '1', tipo: 'venta_mostrador',
    vehiculo_id: '', precio_unitario: '', fecha: todayISO(),
  });
  const [salSaving, setSalSaving] = useState(false);
  const [recibo, setRecibo] = useState(null);
  const [reciboOpen, setReciboOpen] = useState(false);
  const [openVentaRapida, setOpenVentaRapida] = useState(false);
  const [mov, setMov] = useState({ open: false, modo: 'entrada' });
  const [openImportar, setOpenImportar] = useState(false);
  const [openProvs, setOpenProvs] = useState(false);
  const [unir, setUnir] = useState(null);
  const [openAsesor, setOpenAsesor] = useState(false);
  const [encargues, setEncargues] = useState({ open: false, inicial: null });
  const [encPend, setEncPend] = useState(0);
  const [presu, setPresu] = useState({ open: false, inicial: null });
  const [presuPend, setPresuPend] = useState(0);
  const contarPresu = () => base44.entities.Presupuesto.filter({ estado: 'enviado' }, '-created_date', 300).then((r) => setPresuPend((r || []).filter(sinRespuesta).length)).catch(() => {});
  useEffect(() => { contarPresu(); }, []);
  const [verResumen, setVerResumen] = useState(false);
  const [verRenta, setVerRenta] = useState(false);
  const [verClientes, setVerClientes] = useState(false);
  const [verAumento, setVerAumento] = useState(false);
  const [abrirGasto, setAbrirGasto] = useState(0);
  const [asesorInicial, setAsesorInicial] = useState(null);
  useEffect(() => { base44.entities.Encargue.filter({ estado: 'pendiente' }, '-created_date', 500).then((r) => setEncPend((r || []).length)).catch(() => {}); }, []);
  const [mostrar, setMostrar] = useState(60);
  const [vista, setVista] = useState('stock');
  const [catRes, setCatRes] = useState([]);
  const [catTotal, setCatTotal] = useState(null);
  const [catBuscando, setCatBuscando] = useState(false);
  const [catAprox, setCatAprox] = useState(false);
  const [provs, setProvs] = useState([]);
  const [provFiltro, setProvFiltro] = useState('');
  const [provVer, setProvVer] = useState(0);

  // Cantidad de artículos del catálogo (para mostrarla en la pestaña)
  useEffect(() => {
    base44.functions.invoke('stockBuscar', { q: '' }).then((r) => setCatTotal(r.data.total_catalogo ?? null)).catch(() => {});
  }, []);

  // Catálogo completo del proveedor: se busca en el servidor (pueden ser decenas de miles)
  useEffect(() => {
    if (vista !== 'catalogo') return;
    const t = setTimeout(async () => {
      setCatBuscando(true);
      try {
        const r = await base44.functions.invoke('stockBuscar', { q: search || '', limite: 60, proveedor: provFiltro });
        setCatTotal(r.data.total_catalogo ?? null);
        setCatRes(r.data.exacto ? [r.data.exacto] : r.data.resultados);
        setCatAprox(!!r.data.aproximado);
      } catch (e) { setCatRes([]); setCatAprox(false); } finally { setCatBuscando(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [vista, search, provFiltro, provVer]);

  // Proveedores cargados (para ver la lista de uno solo)
  useEffect(() => {
    if (vista !== 'catalogo' || !verGanancias) return;
    base44.functions.invoke('stockProveedores', {}).then((r) => setProvs(r.data.proveedores || [])).catch(() => {});
  }, [vista, verGanancias, openImportar, provVer]);

  const load = async () => {
    setLoading(true);
    try {
      const [reps, vehs, sals, ctas] = await Promise.all([
        base44.entities.Repuesto.filter({ stock_minimo: { $gt: 0 } }, '-created_date', 10000), // solo "Mi stock"; el catálogo se busca en el servidor
        base44.entities.Vehiculo.list('-created_date', 20000),
        base44.entities.SalidaRepuesto.list('-created_date', 500),
        base44.entities.CuentaCorriente.list('-created_date', 20000),
      ]);
      setRepuestos(reps);
      setVehiculos(vehs.filter((v) => v.estado === 'en_stock' || v.estado === 'reservado'));
      setSalidas(sals);
      setCuentas(ctas);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const vehDesc = (id) => {
    const v = vehiculos.find((x) => x.id === id);
    return v ? `${v.marca} ${v.modelo} (${v.patente})` : '';
  };

  // "Mi stock" = lo que hay o se maneja; "Catálogo" = toda la lista del proveedor (incluye lo que nunca entró)
  const filtered = vista === 'catalogo' ? catRes : repuestos.filter((r) => {
    const q = search.toLowerCase();
    return !q || `${r.codigo || ''} ${r.codigo_barras || ''} ${r.nombre || ''} ${r.marca || ''}`.toLowerCase().includes(q);
  });

  const repuestosColumns = [
    { label: 'Código', key: 'codigo' },
    { label: 'Nombre', key: 'nombre' },
    { label: 'Categoría', value: (r) => categorias[r.categoria] || r.categoria },
    { label: 'Cantidad', key: 'cantidad' },
    { label: 'Stock mínimo', key: 'stock_minimo' },
    { label: 'Precio de venta', key: 'precio_venta' },
    ...(verGanancias ? [
      { label: 'Precio de costo', key: 'precio_costo' },
      { label: 'Margen unitario', value: (r) => Number(r.precio_venta || 0) - Number(r.precio_costo || 0) },
    ] : []),
  ];

  const criticos = repuestos.filter((r) => Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0));

  const openNewRep = () => { setEditing(null); setForm(emptyRep); setOpenRep(true); };
  const openEditRep = (r) => {
    setEditing(r);
    setForm({
      ...r,
      cantidad: r.cantidad ?? '',
      stock_minimo: r.stock_minimo ?? '5',
      precio_costo: r.precio_costo ?? '',
      precio_venta: r.precio_venta ?? '',
    });
    setOpenRep(true);
  };

  const saveRep = async () => {
    if (!form.nombre) { alert('Ingresa el nombre del repuesto'); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        cantidad: Number(form.cantidad) || 0,
        stock_minimo: Number(form.stock_minimo) || 0,
        precio_costo: Number(form.precio_costo) || 0,
        precio_venta: Number(form.precio_venta) || 0,
      };
      if (editing) await base44.entities.Repuesto.update(editing.id, payload);
      else await base44.entities.Repuesto.create(payload);
      setOpenRep(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const contar = async (r) => {
    const v = prompt(`Conteo de "${r.nombre}"\nEl sistema dice ${r.cantidad}. ¿Cuántos hay realmente?`, String(r.cantidad ?? 0));
    if (v === null || v.trim() === '') return;
    const n = Number(v.replace(',', '.'));
    if (!(n >= 0)) { alert('Cantidad inválida'); return; }
    try { await base44.functions.invoke('stockAjustar', { repuesto_id: r.id, cantidad_real: n, motivo: 'conteo manual' }); await load(); }
    catch (e) { alert('Error: ' + e.message); }
  };

  const removeRep = async (r) => {
    if (!confirm(`¿Eliminar ${r.nombre}?`)) return;
    try { await base44.entities.Repuesto.delete(r.id); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const openSalida = (r) => {
    setSalForm({
      repuesto_id: r ? r.id : '',
      cantidad: '1',
      tipo: 'venta_mostrador',
      vehiculo_id: '',
      precio_unitario: r ? String(r.precio_venta || '') : '',
      fecha: todayISO(),
    });
    setOpenSal(true);
  };

  const onRepuestoChange = (id) => {
    const r = repuestos.find((x) => x.id === id);
    setSalForm((f) => ({ ...f, repuesto_id: id, precio_unitario: r ? String(r.precio_venta || '') : '' }));
  };

  const registrarSalida = async () => {
    const rep = repuestos.find((r) => r.id === salForm.repuesto_id);
    if (!rep) { alert('Seleccioná un repuesto'); return; }
    const cant = Number(salForm.cantidad) || 0;
    if (cant <= 0) { alert('La cantidad debe ser mayor a 0'); return; }
    if (cant > Number(rep.cantidad || 0)) { alert(`Stock insuficiente. Disponible: ${rep.cantidad}`); return; }
    if (salForm.tipo === 'uso_interno' && !salForm.vehiculo_id) {
      alert('Seleccioná el vehículo al que se le asignó el repuesto');
      return;
    }
    if (salForm.tipo !== 'uso_interno') { const ep = errorPago(salPago, (Number(salForm.precio_unitario) || 0) * cant); if (ep) { alert('Forma de pago: ' + ep); return; } }
    setSalSaving(true);
    try {
      // El servidor descuenta el stock y registra la caja en un solo paso
      await base44.functions.invoke('stockSalida', {
        items: [salForm.tipo === 'uso_interno'
          ? { repuesto_id: rep.id, cantidad: cant }
          : { repuesto_id: rep.id, cantidad: cant, precio_unitario: Number(salForm.precio_unitario) || 0 }],
        tipo: salForm.tipo,
        vehiculo_id: salForm.tipo === 'uso_interno' ? salForm.vehiculo_id : '',
        fecha: salForm.fecha,
        medio_pago: salPago.modo === 'mixto' ? 'mixto' : salPago.medio,
        pagos: salForm.tipo === 'uso_interno' ? [] : pagosDe(salPago, (Number(salForm.precio_unitario) || 0) * cant),
      });
      setOpenSal(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSalSaving(false); }
  };

  const generarReciboSalida = (s) => {
    setRecibo({
      tipo: 'Comprobante de venta',
      numero: `REP-${String(s.id || '').slice(-6).toUpperCase()}`,
      fecha: s.fecha,
      cliente: s.cliente_nombre || 'Consumidor final',
      cliente_telefono: s.telefono || '',
      negocio: 'repuestos',
      detalle: [
        { label: 'Repuesto', value: s.repuesto_nombre || '—' },
        { label: 'Cantidad', value: `${s.cantidad} u.` },
        { label: 'Precio unitario', value: formatCurrency(s.precio_unitario) },
      ],
      monto: Number(s.monto_total || 0),
      saldoRestante: null,
    });
    setReciboOpen(true);
  };

  return (
    <div>
      <PageHeader
        title="Stock del comercio"
        subtitle={`${repuestos.length} en stock${catTotal ? ` · ${catTotal.toLocaleString('es-AR')} en el catálogo del proveedor` : ''}`}
        action={
          <div className="flex flex-wrap gap-2 justify-end">
            <Button onClick={() => setMov({ open: true, modo: 'entrada' })} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
              <PackagePlus className="h-4 w-4" /> Ingresar mercadería
            </Button>
            <Button onClick={() => { setAsesorInicial(null); setOpenAsesor(true); }} className="gap-2 bg-sky-600 hover:bg-sky-700 text-white">
              <Sparkles className="h-4 w-4" /> Asesor IA
            </Button>
            <Button onClick={() => setAbrirGasto((n) => n + 1)} variant="outline" className="gap-2">
              💸 Gasto
            </Button>
            <Button onClick={() => setVerClientes(true)} variant="outline" className="gap-2">
              👤 Clientes
            </Button>
            <Button onClick={() => setPresu({ open: true, inicial: null, verPendientes: presuPend > 0 })} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
              💲 Presupuesto{presuPend > 0 && <span className="rounded-full bg-amber-400 text-black text-[11px] font-bold px-1.5" title="Sin respuesta, para volver a escribir">{presuPend}</span>}
            </Button>
            {verGanancias && (
              <>
                <Button variant="outline" onClick={() => setVerResumen(true)} className="gap-2">📊 Resumen del día</Button>
                <Button variant="outline" onClick={() => setVerRenta(true)} className="gap-2">💹 Dónde se gana</Button>
              </>
            )}
            <Button onClick={() => setEncargues({ open: true, inicial: null })} className={`gap-2 text-white ${encPend > 0 ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-700 hover:bg-emerald-800'}`}>
              📝 Encargues{encPend > 0 ? <span className="rounded-full bg-white text-rose-700 text-[11px] font-bold px-1.5">{encPend}</span> : ''}
            </Button>
            {isAdmin && (
              <Button variant="outline" onClick={() => setVerAumento(true)} className="gap-2">
                📈 Aumentar precios
              </Button>
            )}
            {isAdmin && (
              <Button variant="outline" onClick={() => setOpenImportar(true)} className="gap-2">
                <FileSpreadsheet className="h-4 w-4" /> Importar lista
              </Button>
            )}
            {isAdmin && (
              <Button variant="outline" onClick={() => setOpenProvs(true)} className="gap-2">
                <Truck className="h-4 w-4" /> Proveedores
              </Button>
            )}
            <Button onClick={() => setOpenVentaRapida(true)} className="gap-2 bg-amber-500 hover:bg-amber-600 text-white">
              <Zap className="h-4 w-4" /> Venta rápida
            </Button>
            <Button variant="outline" onClick={() => setMov({ open: true, modo: 'salida' })} className="gap-2">
              <ArrowDownToLine className="h-4 w-4" /> Salida
            </Button>
            {isAdmin && (
              <Button onClick={openNewRep} className="gap-2">
                <Plus className="h-4 w-4" /> Cargar
              </Button>
            )}
          </div>
        }
      />

      {negocio === 'repuestos' && (
        <RepuestosDashboard repuestos={repuestos} salidas={salidas} cuentas={cuentas} />
      )}

      {criticos.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 mb-4">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          <p className="text-sm text-rose-400">
            {criticos.length} repuesto(s) en stock crítico. Revisá el inventario.
          </p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
          <Input
            placeholder={vista === 'catalogo' ? 'Buscar en el catálogo: código o descripción…' : 'Buscar por código o nombre...'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex rounded-lg border border-border p-0.5 shrink-0">
          <button onClick={() => setVista('stock')} className={`px-3 py-1.5 rounded-md text-xs font-medium ${vista === 'stock' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
            Mi stock ({repuestos.length})
          </button>
          <button onClick={() => setVista('catalogo')} className={`px-3 py-1.5 rounded-md text-xs font-medium ${vista === 'catalogo' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
            Catálogo{catTotal != null ? ` (${catTotal.toLocaleString('es-AR')})` : ''}
          </button>
        </div>
        <ExportButton filename="repuestos" columns={repuestosColumns} rows={filtered} />
      </div>

      {vista === 'catalogo' && verGanancias && provs.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <span className="text-xs text-muted-foreground mr-1">Ver lista de:</span>
          {[{ clave: '', nombre: 'Todos los proveedores' }, ...provs].map((p) => (
            <button key={p.clave || 'todos'} onClick={() => setProvFiltro(p.clave ? p.nombre : '')}
              className={`text-xs px-3 py-1 rounded-full border ${provFiltro === (p.clave ? p.nombre : '') ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>
              {p.nombre}{p.articulos ? ` (${Number(p.articulos).toLocaleString('es-AR')})` : ''}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Package className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">{vista === 'catalogo'
            ? (catBuscando ? 'Buscando…' : search ? 'No encontré ese repuesto en el catálogo.' : 'Escribí arriba un código o una descripción para buscar en el catálogo del proveedor.')
            : 'Todavía no hay mercadería en stock. Usá "Ingresar mercadería".'}</p>
        </div>
      ) : (
        <>
        {vista === 'catalogo' && search && (
          <p className="text-xs text-muted-foreground mb-2">
            {catAprox
              ? <span className="text-amber-400">No hay ninguno que diga todas las palabras que escribiste. Te muestro los más parecidos (falta una palabra).</span>
              : `${filtered.length}${filtered.length >= 60 ? '+' : ''} resultado${filtered.length === 1 ? '' : 's'} para "${search}". Si son muchos, agregá el modelo, el año o "con/sin ABS".`}
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.slice(0, mostrar).map((r) => {
            const critico = Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0);
            const margen = Number(r.precio_venta || 0) - Number(r.precio_costo || 0);
            return (
              <div key={r.id} className={`rounded-2xl border bg-card p-4 ${critico ? 'border-rose-500/60 ring-1 ring-rose-500/40' : 'border-border'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground break-words">{r.nombre}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {r.codigo ? `${r.codigo} · ` : ''}{r.marca ? `${r.marca} · ` : ''}{r.rubro || categorias[r.categoria] || r.categoria}
                    </p>
                    {r.elegido_antes > 0 && <p className="text-[11px] font-semibold text-sky-400 mt-0.5">🧠 Ya lo eligieron {r.elegido_antes} {r.elegido_antes === 1 ? 'vez' : 'veces'} para este pedido</p>}
                  </div>
                  <span className={`text-[11px] font-medium px-2 py-1 rounded-full shrink-0 ${critico ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
                    {r.cantidad} u.{critico ? ' · ¡Crítico!' : ''}
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-border/60 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Precio de venta</span>
                    <span className="font-medium text-foreground">{formatCurrency(r.precio_venta)}</span>
                  </div>
                  {verGanancias && (
                    <>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Precio de costo{r.proveedor ? ` (${r.proveedor})` : ''}</span>
                        <span className="font-medium text-foreground">{formatCurrency(r.precio_costo)}</span>
                      </div>
                      <PreciosProveedor repuesto={r} destacar={provFiltro} />
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Margen unitario</span>
                        <span className="font-medium text-emerald-400">{formatCurrency(margen)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Stock mínimo</span>
                        <span className="font-medium text-foreground">{r.stock_minimo ?? 0} u.</span>
                      </div>
                    </>
                  )}
                </div>
                <div className="flex gap-1 mt-3 pt-3 border-t border-border/60">
                  <button
                    onClick={() => openSalida(r)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-primary hover:bg-primary/10 text-xs font-medium"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" /> Salida
                  </button>
                  <button onClick={() => contar(r)} title="Contar stock" className="flex items-center justify-center px-3 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                    <ClipboardCheck className="h-3.5 w-3.5" />
                  </button>
                  {isAdmin && (
                    <>
                      <button onClick={() => setUnir(r)} title="Unir con el mismo repuesto de otro proveedor" className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                        <Link2 className="h-3.5 w-3.5" /> Unir
                      </button>
                      <button onClick={() => openEditRep(r)} className="flex items-center justify-center px-3 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => removeRep(r)} className="flex items-center justify-center px-3 py-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}

      {!loading && filtered.length > mostrar && (
        <div className="text-center mt-4">
          <p className="text-xs text-muted-foreground mb-2">Mostrando {mostrar} de {filtered.length}. Usá el buscador para encontrar más rápido.</p>
          <Button variant="outline" size="sm" onClick={() => setMostrar((m) => m + 120)}>Ver más</Button>
        </div>
      )}

      <MovimientoStockDialog
        open={mov.open}
        modoInicial={mov.modo}
        onOpenChange={(o) => setMov((m) => ({ ...m, open: o }))}
        vehiculos={vehiculos}
        verGanancias={verGanancias}
        isAdmin={isAdmin}
        onSaved={load}
      />
      {isAdmin && <AumentoPreciosDialog open={verAumento} onOpenChange={setVerAumento} onListo={() => { load(); setProvVer((v) => v + 1); }} />}
      <GastoDialog open={abrirGasto > 0} onOpenChange={(o) => !o && setAbrirGasto(0)} negocio="repuestos" />
      <ClientesRepDialog open={verClientes} onOpenChange={setVerClientes}
        onAsesor={(ini) => { setVerClientes(false); setAsesorInicial(ini); setOpenAsesor(true); }}
        onPresupuesto={(ini) => { setVerClientes(false); setPresu({ open: true, inicial: ini }); }}
        onEncargue={(ini) => { setVerClientes(false); setEncargues({ open: true, inicial: ini }); }} />
      <AsesorDialog open={openAsesor} onOpenChange={setOpenAsesor} inicial={asesorInicial} onVerEnCatalogo={(r) => { setOpenAsesor(false); setVista('catalogo'); setSearch(r.codigo || r.nombre); }}
        onEncargar={(inicial) => { setOpenAsesor(false); setEncargues({ open: true, inicial }); }}
        onPresupuestar={(inicial) => { setOpenAsesor(false); setPresu({ open: true, inicial }); }} />
      <PresupuestoDialog open={presu.open} inicial={presu.inicial} verPendientes={presu.verPendientes} onCambio={contarPresu} onOpenChange={(o) => { setPresu({ open: o, inicial: null }); if (!o) contarPresu(); }} />
      {verGanancias && <ResumenDiaDialog open={verResumen} onOpenChange={setVerResumen} />}
      {verGanancias && <RentabilidadDialog open={verRenta} onOpenChange={setVerRenta} onVerArticulo={(m) => { setVerRenta(false); setVista('catalogo'); setSearch(m.codigo || m.nombre); }} />}
      <EncarguesDialog open={encargues.open} inicial={encargues.inicial} onOpenChange={(o) => setEncargues({ open: o, inicial: null })} onCambio={setEncPend} />
      {isAdmin && <UnirDialog repuesto={unir} onClose={() => setUnir(null)} onUnido={() => { load(); setProvVer((v) => v + 1); }} />}
      {isAdmin && <ImportarListaDialog open={openImportar} onOpenChange={setOpenImportar} onSaved={load} />}
      {isAdmin && (
        <DialogP open={openProvs} onOpenChange={setOpenProvs}>
          <DialogPContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
            <DialogPHeader><DialogPTitle>Proveedores</DialogPTitle></DialogPHeader>
            <p className="text-xs text-muted-foreground">Con el lápiz le ponés a cada proveedor su nombre, su % de ganancia y si su lista viene SIN IVA (se le suma) o CON IVA incluido. Así todos se comparan con el precio real que pagás. El tacho quita una lista cargada por error.</p>
            {openProvs && <ProveedoresLista onCambio={() => { load(); setProvFiltro(''); setProvVer((v) => v + 1); }} />}
          </DialogPContent>
        </DialogP>
      )}

      {/* Ventas realizadas (comprobantes) */}
      {salidas.filter((s) => s.tipo === 'venta_mostrador').length > 0 && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold text-foreground">Últimas ventas</h3>
            <Link to="/ventas-repuestos" className="text-xs text-sky-400 underline">Ver todas las ventas (a quién, cuánto y cómo pagó)</Link>
          </div>
          <div className="space-y-2">
            {salidas.filter((s) => s.tipo === 'venta_mostrador').slice(0, 10).map((s) => (
              <div key={s.id} className="flex items-center justify-between py-2 px-3 rounded-lg bg-card border border-border">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{s.repuesto_nombre}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(s.fecha)} · {s.cantidad} u. · <b className="text-foreground/80">{s.cliente_nombre || 'Consumidor final'}</b></p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm font-semibold text-foreground">{formatCurrency(s.monto_total)}</span>
                  <button onClick={() => generarReciboSalida(s)} className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-primary hover:bg-primary/10 text-xs font-medium">
                    <FileText className="h-3.5 w-3.5" /> Comprobante
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dialog carga/edición repuesto */}
      <Dialog open={openRep} onOpenChange={setOpenRep}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar producto' : 'Cargar producto'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-1">
              <Label>Código</Label>
              <Input value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} placeholder="Ej: F-001" />
            </div>
            <div className="col-span-1">
              <Label>Marca</Label>
              <Input value={form.marca || ''} onChange={(e) => setForm({ ...form, marca: e.target.value })} placeholder="Ej: Mann" />
            </div>
            <div className="col-span-1">
              <Label>Código de barras</Label>
              <Input value={form.codigo_barras || ''} onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })} placeholder="Escaneá o escribí"
                onBlur={() => completarDesdeBase(form.codigo_barras)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); completarDesdeBase(form.codigo_barras); } }} />
              {baseAviso && <p className="text-[11px] text-emerald-400 mt-1">{baseAviso}</p>}
            </div>
            <div className="col-span-1">
              <Label>Nombre *</Label>
              <Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label>Categoría</Label>
              <Select value={form.categoria} onValueChange={(v) => setForm({ ...form, categoria: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(categorias).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Cantidad</Label>
              <Input type="number" value={form.cantidad} onChange={(e) => setForm({ ...form, cantidad: e.target.value })} />
            </div>
            <div>
              <Label>Stock mínimo</Label>
              <Input type="number" value={form.stock_minimo} onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })} />
            </div>
            <div>
              <Label>Precio de costo</Label>
              <MoneyInput value={form.precio_costo} onChange={(val) => setForm({ ...form, precio_costo: val })} />
            </div>
            <div>
              <Label>Precio de venta</Label>
              <MoneyInput value={form.precio_venta} onChange={(val) => setForm({ ...form, precio_venta: val })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenRep(false)}>Cancelar</Button>
            <Button onClick={saveRep} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog salida */}
      <Dialog open={openSal} onOpenChange={setOpenSal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Salida de repuesto</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Label>Repuesto *</Label>
              <SearchSelect
                value={salForm.repuesto_id}
                onValueChange={onRepuestoChange}
                placeholder="Seleccionar repuesto..."
                options={repuestos.map((r) => ({ value: r.id, label: `${r.codigo ? r.codigo + ' - ' : ''}${r.nombre} (${r.cantidad} u.)`, keywords: r.codigo }))}
              />
            </div>
            <div>
              <Label>Cantidad *</Label>
              <Input type="number" value={salForm.cantidad} onChange={(e) => setSalForm({ ...salForm, cantidad: e.target.value })} />
            </div>
            <div>
              <Label>Fecha</Label>
              <Input type="date" value={salForm.fecha} onChange={(e) => setSalForm({ ...salForm, fecha: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label>Tipo de salida *</Label>
              <Select value={salForm.tipo} onValueChange={(v) => setSalForm({ ...salForm, tipo: v, vehiculo_id: v === 'venta_mostrador' ? '' : salForm.vehiculo_id })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="venta_mostrador">Venta a mostrador</SelectItem>
                  <SelectItem value="uso_interno">Uso interno (Taller / Agencia)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {salForm.tipo === 'uso_interno' && (
              <div className="col-span-2">
                <Label>Asignar a vehículo *</Label>
                <SearchSelect
                  value={salForm.vehiculo_id}
                  onValueChange={(v) => setSalForm({ ...salForm, vehiculo_id: v })}
                  placeholder="Seleccionar vehículo del stock..."
                  options={vehiculos.map((v) => ({ value: v.id, label: `${v.marca} ${v.modelo} (${v.patente})`, keywords: v.patente }))}
                />
                <p className="text-[11px] text-muted-foreground/70 mt-1 flex items-center gap-1">
                  <Wrench className="h-3 w-3" /> Se sumará al gasto de reacondicionamiento del auto.
                </p>
              </div>
            )}
            {salForm.tipo !== 'uso_interno' && (
            <div className="col-span-2">
              <Label>Precio unitario</Label>
              <MoneyInput value={salForm.precio_unitario} onChange={(val) => setSalForm({ ...salForm, precio_unitario: val })} />
            </div>
            )}
            {salForm.tipo !== 'uso_interno' && (
            <div className="col-span-2">
              <Label>Forma de pago</Label>
              <MedioPago total={(Number(salForm.precio_unitario) || 0) * (Number(salForm.cantidad) || 0)} value={salPago} onChange={setSalPago} />
            </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenSal(false)}>Cancelar</Button>
            <Button onClick={registrarSalida} disabled={salSaving}>{salSaving ? 'Procesando...' : 'Registrar salida'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReciboDialog open={reciboOpen} onOpenChange={setReciboOpen} recibo={recibo} />

      <VentaClienteDialog rapida open={openVentaRapida} onOpenChange={setOpenVentaRapida} onHecho={load} />
    </div>
  );
}