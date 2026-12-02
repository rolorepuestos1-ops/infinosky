import { Link, useSearchParams } from 'react-router-dom';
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
import {
  Plus, Search, Pencil, Trash2, Package, AlertTriangle, PackageMinus, PackagePlus, FileSpreadsheet, ClipboardCheck,
  Truck, Link2, Printer, CalendarClock, Camera,
} from 'lucide-react';
import { canSeeGanancias } from '@/lib/permissions';
import { CATEGORIAS_SUPER, buscarEnBase, contenidoDesde, ivaPorCategoria, precioPorMedida } from '@/lib/super';
import EtiquetasDialog, { precioCambiado } from '@/components/repuestos/EtiquetasDialog';
import ExportButton from '@/components/ExportButton';
import MoneyInput from '@/components/MoneyInput';
import SearchSelect from '@/components/SearchSelect';
import MovimientoStockDialog from '@/components/repuestos/MovimientoStockDialog';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import LeerVencimiento from '@/components/vencimientos/LeerVencimiento';
import ImportarListaDialog from '@/components/repuestos/ImportarListaDialog';
import PreciosProveedor from '@/components/repuestos/PreciosProveedor';
import ProveedoresLista from '@/components/repuestos/ProveedoresLista';
import UnirDialog from '@/components/repuestos/UnirDialog';
import ResumenDiaDialog from '@/components/reportes/ResumenDiaDialog';
import RentabilidadDialog from '@/components/reportes/RentabilidadDialog';
import AumentoPreciosDialog from '@/components/repuestos/AumentoPreciosDialog';
import { Dialog as DialogP, DialogContent as DialogPContent, DialogHeader as DialogPHeader, DialogTitle as DialogPTitle } from '@/components/ui/dialog';

const categorias = CATEGORIAS_SUPER;

const emptyRep = {
  codigo: '', nombre: '', categoria: 'otros',
  cantidad: '', stock_minimo: '5', precio_costo: '', precio_venta: '',
  contenido: '', unidad: 'g', iva: 21, vence: '',
};
const MOTIVOS = { vencido: 'Vencido', roto: 'Roto / dañado', faltante: 'Faltante / robo', consumo: 'Consumo interno', devolucion: 'Devolución al proveedor', otro: 'Otro' };
const FILTROS = { bajos: 'Poco stock', negativos: 'Vendidos sin stock', vencen: 'Vencen pronto', etiqueta: 'Etiqueta desactualizada' };
const en15 = () => new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10);

export default function Repuestos() {
  const { user } = useAuth();
  const [baseAviso, setBaseAviso] = useState('');
  // Al escanear el código en "Cargar producto", si el nombre está vacío se completa con la base Infinosky
  const [yaCargado, setYaCargado] = useState(null); // el código escaneado ya es un producto del súper
  const completarDesdeBase = async (codigo) => {
    if (!codigo || String(codigo).replace(/\D/g, '').length < 8) return null;
    setBaseAviso(''); setYaCargado(null);
    if (!editing) {
      const ex = await base44.functions.invoke('stockBuscar', { q: codigo }).then((r) => r.data?.exacto).catch(() => null);
      if (ex) { setYaCargado(ex); return null; }
    }
    const b = await buscarEnBase(codigo);
    if (!b) { setBaseAviso('No está en la base: completá el nombre a mano'); return null; }
    const c = contenidoDesde(b.presentacion, b.nombre);
    setForm((f) => (f.nombre ? f : { ...f, nombre: b.nombre, marca: f.marca || b.marca, categoria: b.categoria, codigo_barras: b.ean,
      contenido: c.contenido || f.contenido, unidad: c.unidad || f.unidad, iva: ivaPorCategoria(b.categoria) }));
    setBaseAviso('✓ Completado con la base de productos');
    return b;
  };
  // Vencimiento al cargar un producto nuevo con cantidad (foto de la fecha o a mano)
  const [vtoCfg, setVtoCfg] = useState(null);
  const [leerVto, setLeerVto] = useState(false);
  const escaneado = async (codigo) => {
    setForm((f) => ({ ...f, codigo_barras: codigo }));
    const b = await completarDesdeBase(codigo);
    const cat = b?.categoria;
    if (b && vtoCfg && (vtoCfg[cat] || vtoCfg.otros)?.pedir) setLeerVto(true);
  };
  const isAdmin = user?.role === 'admin';
  const verGanancias = canSeeGanancias(user);
  const [repuestos, setRepuestos] = useState([]);
  const [bajas, setBajas] = useState([]);
  const [params, setParams] = useSearchParams();
  const filtro = FILTROS[params.get('ver')] ? params.get('ver') : '';
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [openRep, setOpenRep] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyRep);
  const [saving, setSaving] = useState(false);

  const [openSal, setOpenSal] = useState(false);
  const [salForm, setSalForm] = useState({ repuesto_id: '', cantidad: '1', motivo: 'vencido', nota: '' });
  const [salSaving, setSalSaving] = useState(false);
  const [mov, setMov] = useState({ open: false, modo: 'entrada' });
  const [openImportar, setOpenImportar] = useState(false);
  const [openProvs, setOpenProvs] = useState(false);
  const [openEtiquetas, setOpenEtiquetas] = useState(false);
  const [unir, setUnir] = useState(null);
  const [verResumen, setVerResumen] = useState(false);
  const [verRenta, setVerRenta] = useState(false);
  const [verAumento, setVerAumento] = useState(false);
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
      const [reps, bjs] = await Promise.all([
        base44.entities.Repuesto.filter({ stock_minimo: { $gt: 0 } }, '-created_date', 20000), // solo "Mi stock"; las listas de proveedores se buscan en el servidor
        base44.entities.SalidaRepuesto.filter({ tipo: 'merma' }, '-created_date', 30).catch(() => []),
      ]);
      setRepuestos(reps);
      setBajas(bjs);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // "Mi stock" = lo que hay o se maneja; "Catálogo" = toda la lista del proveedor (incluye lo que nunca entró)
  const pasaFiltro = (r) => {
    const c = Number(r.cantidad || 0);
    if (filtro === 'bajos') return Number(r.stock_minimo || 0) > 0 && c >= 0 && c <= Number(r.stock_minimo || 0);
    if (filtro === 'negativos') return c < 0;
    if (filtro === 'vencen') return !!r.proximo_vence && c > 0 && r.proximo_vence <= en15();
    if (filtro === 'etiqueta') return precioCambiado(r);
    return true;
  };
  const filtered = vista === 'catalogo' ? catRes : repuestos.filter((r) => {
    if (!pasaFiltro(r)) return false;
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

  const openNewRep = () => {
    setEditing(null); setForm(emptyRep); setBaseAviso(''); setYaCargado(null); setOpenRep(true);
    base44.functions.invoke('vencConfig', {}).then((r) => setVtoCfg(r.data.categorias)).catch(() => setVtoCfg(null));
  };
  const openEditRep = (r) => {
    setEditing(r);
    setForm({
      ...r,
      cantidad: r.cantidad ?? '',
      stock_minimo: r.stock_minimo ?? '5',
      contenido: r.contenido ?? '', unidad: r.unidad || 'g', iva: r.iva ?? ivaPorCategoria(r.categoria),
      precio_costo: r.precio_costo ?? '',
      precio_venta: r.precio_venta ?? '',
    });
    setOpenRep(true);
  };

  const saveRep = async () => {
    if (!form.nombre) { alert('Ingresá el nombre del producto'); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        cantidad: Number(form.cantidad) || 0,
        stock_minimo: Number(form.stock_minimo) || 0,
        precio_costo: Number(form.precio_costo) || 0,
        precio_venta: Number(form.precio_venta) || 0,
        contenido: Number(String(form.contenido).replace(',', '.')) || null,
        unidad: ['g', 'ml', 'u'].includes(form.unidad) ? form.unidad : null,
        iva: Number(form.iva),
      };
      delete payload.vence;
      // Producto nuevo con stock y fecha: queda el lote para el aviso de vencimientos
      if (!editing && form.vence && payload.cantidad > 0) {
        payload.vencimientos = [{ fecha: form.vence, cantidad: payload.cantidad, ingreso: todayISO() }];
        payload.proximo_vence = form.vence;
      }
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

  const openBaja = (r) => {
    setSalForm({ repuesto_id: r ? r.id : '', cantidad: '1', motivo: r?.proximo_vence && r.proximo_vence <= todayISO() ? 'vencido' : 'roto', nota: '' });
    setOpenSal(true);
  };

  // Baja de mercadería: vencido, roto, faltante… Sale del stock al costo, sin tocar la caja
  const registrarBaja = async () => {
    const rep = repuestos.find((r) => r.id === salForm.repuesto_id);
    if (!rep) { alert('Elegí el producto'); return; }
    const cant = Number(String(salForm.cantidad).replace(',', '.')) || 0;
    if (cant <= 0) { alert('La cantidad tiene que ser mayor a 0'); return; }
    if (cant > Number(rep.cantidad || 0)) { alert(`No hay tanto en stock: el sistema dice ${rep.cantidad}. Si hay diferencia, primero contalo (botón del portapapeles).`); return; }
    setSalSaving(true);
    try {
      await base44.functions.invoke('stockSalida', { tipo: 'merma', motivo: salForm.motivo, nota: salForm.nota, items: [{ repuesto_id: rep.id, cantidad: cant }], fecha: todayISO() });
      setOpenSal(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSalSaving(false); }
  };

  const vencimientoListo = async (r) => {
    if (!confirm(`¿Ya revisaste el lote de "${r.nombre}" que vence el ${formatDate(r.proximo_vence)}?\n\nSe saca del aviso. Si hay que tirar mercadería, usá "Baja".`)) return;
    try { await base44.functions.invoke('stockVencimientoListo', { repuesto_id: r.id, fecha: r.proximo_vence }); await load(); }
    catch (e) { alert('Error: ' + e.message); }
  };

  const etiquetasPend = repuestos.filter(precioCambiado).length;

  return (
    <div>
      <PageHeader
        title="Productos y stock"
        subtitle={`${repuestos.length} productos${catTotal ? ` · ${catTotal.toLocaleString('es-AR')} en listas de proveedores` : ''}`}
        action={
          <div className="flex flex-wrap gap-2 justify-end">
            <Button onClick={() => setMov({ open: true, modo: 'entrada' })} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
              <PackagePlus className="h-4 w-4" /> Ingresar mercadería
            </Button>
            <Button variant="outline" onClick={() => openBaja(null)} className="gap-2">
              <PackageMinus className="h-4 w-4" /> Baja (vencido, roto…)
            </Button>
            <Button variant="outline" onClick={() => setOpenEtiquetas(true)} className="gap-2">
              <Printer className="h-4 w-4" /> Etiquetas{etiquetasPend > 0 && <span className="rounded-full bg-amber-400 text-black text-[11px] font-bold px-1.5" title="Productos con el precio cambiado">{etiquetasPend}</span>}
            </Button>
            {verGanancias && (
              <>
                <Button variant="outline" onClick={() => setVerResumen(true)} className="gap-2">📊 Resumen del día</Button>
                <Button variant="outline" onClick={() => setVerRenta(true)} className="gap-2">💹 Dónde se gana</Button>
              </>
            )}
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
            {isAdmin && (
              <Button onClick={openNewRep} className="gap-2">
                <Plus className="h-4 w-4" /> Cargar
              </Button>
            )}
          </div>
        }
      />

      {criticos.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 mb-4">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          <p className="text-sm text-rose-400">
            {criticos.length} producto(s) con poco stock. Revisá la reposición.
          </p>
        </div>
      )}

      {vista === 'stock' && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <span className="text-xs text-muted-foreground mr-1">Ver:</span>
          {[['', 'Todos'], ...Object.entries(FILTROS)].map(([k, t]) => (
            <button key={k || 'todos'} onClick={() => setParams(k ? { ver: k } : {})}
              className={`text-xs px-3 py-1 rounded-full border ${filtro === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{t}</button>
          ))}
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
            Mis productos ({repuestos.length})
          </button>
          <button onClick={() => setVista('catalogo')} className={`px-3 py-1.5 rounded-md text-xs font-medium ${vista === 'catalogo' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
            Listas de proveedores{catTotal != null ? ` (${catTotal.toLocaleString('es-AR')})` : ''}
          </button>
        </div>
        <ExportButton filename="productos" columns={repuestosColumns} rows={filtered} />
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
            ? (catBuscando ? 'Buscando…' : search ? 'No encontré ese producto en las listas de proveedores.' : 'Escribí arriba un código o una descripción para buscar en las listas de tus proveedores.')
            : filtro ? `No hay productos en "${FILTROS[filtro]}". 👍` : 'Todavía no hay mercadería en stock. Usá "Ingresar mercadería".'}</p>
        </div>
      ) : (
        <>
        {vista === 'catalogo' && search && (
          <p className="text-xs text-muted-foreground mb-2">
            {catAprox
              ? <span className="text-amber-400">No hay ninguno que diga todas las palabras que escribiste. Te muestro los más parecidos (falta una palabra).</span>
              : `${filtered.length}${filtered.length >= 60 ? '+' : ''} resultado${filtered.length === 1 ? '' : 's'} para "${search}". Si son muchos, agregá la marca o el tamaño.`}
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.slice(0, mostrar).map((r) => {
            const critico = Number(r.stock_minimo || 0) > 0 && Number(r.cantidad || 0) <= Number(r.stock_minimo || 0);
            const pm = precioPorMedida(r.precio_venta, r.contenido, r.unidad);
            const vence = r.proximo_vence && Number(r.cantidad || 0) > 0 && r.proximo_vence <= en15() ? r.proximo_vence : '';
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
                    {r.cantidad} u.{Number(r.cantidad || 0) < 0 ? ' · ¡Revisar!' : critico ? ' · Reponer' : ''}
                  </span>
                </div>
                <div className="mt-3 pt-3 border-t border-border/60 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Precio de venta</span>
                    <span className="font-medium text-foreground">{formatCurrency(r.precio_venta)}</span>
                  </div>
                  {pm && <div className="flex justify-between text-[11px]"><span className="text-muted-foreground">Por {pm.por}</span><span className="text-muted-foreground">{formatCurrency(pm.valor)}</span></div>}
                  {precioCambiado(r) && r.precio_etiqueta != null && <p className="text-[11px] text-amber-400">🏷️ La góndola dice {formatCurrency(r.precio_etiqueta)}: reimprimí la etiqueta</p>}
                  {vence && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={vence < todayISO() ? 'text-rose-400 font-semibold' : 'text-amber-400'}><CalendarClock className="h-3 w-3 inline mr-1" />{vence < todayISO() ? 'Vencido' : 'Vence'} {formatDate(vence)}</span>
                      <button onClick={() => vencimientoListo(r)} className="text-sky-400 underline shrink-0">Ya lo revisé</button>
                    </div>
                  )}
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
                    onClick={() => openBaja(r)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-primary hover:bg-primary/10 text-xs font-medium"
                  >
                    <PackageMinus className="h-3.5 w-3.5" /> Baja
                  </button>
                  <button onClick={() => contar(r)} title="Contar stock" className="flex items-center justify-center px-3 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
                    <ClipboardCheck className="h-3.5 w-3.5" />
                  </button>
                  {isAdmin && (
                    <>
                      <button onClick={() => setUnir(r)} title="Unir con el mismo producto de otro proveedor" className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-muted-foreground hover:bg-muted text-xs font-medium">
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
        verGanancias={verGanancias}
        isAdmin={isAdmin}
        onSaved={load}
      />
      {isAdmin && <AumentoPreciosDialog open={verAumento} onOpenChange={setVerAumento} onListo={() => { load(); setProvVer((v) => v + 1); }} />}
      {verGanancias && <ResumenDiaDialog open={verResumen} onOpenChange={setVerResumen} />}
      {verGanancias && <RentabilidadDialog open={verRenta} onOpenChange={setVerRenta} onVerArticulo={(m) => { setVerRenta(false); setVista('catalogo'); setSearch(m.codigo || m.nombre); }} />}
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

      <EtiquetasDialog open={openEtiquetas} onOpenChange={setOpenEtiquetas} productos={repuestos} onImpresas={load} />

      {bajas.length > 0 && vista === 'stock' && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-foreground mb-2">Últimas bajas de mercadería</h3>
          <div className="space-y-1.5">
            {bajas.slice(0, 10).map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 py-2 px-3 rounded-lg bg-card border border-border min-w-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground break-words">{s.repuesto_nombre}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(s.fecha)} · {s.cantidad} u. · {s.motivo_texto || MOTIVOS[s.motivo] || 'Baja'}</p>
                </div>
                {verGanancias && <span className="text-sm font-semibold text-rose-400 shrink-0">−{formatCurrency(s.monto_total)}</span>}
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
              <Input value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} placeholder="Código interno (opcional)" />
            </div>
            <div className="col-span-1">
              <Label>Marca</Label>
              <Input value={form.marca || ''} onChange={(e) => setForm({ ...form, marca: e.target.value })} placeholder="Ej: La Serenísima" />
            </div>
            <div className="col-span-1">
              <Label>Código de barras</Label>
              <Input value={form.codigo_barras || ''} onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })} placeholder="Escaneá o escribí"
                onBlur={() => completarDesdeBase(form.codigo_barras)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); completarDesdeBase(form.codigo_barras); } }} />
              {baseAviso && <p className={`text-[11px] mt-1 ${baseAviso.startsWith('✓') ? 'text-emerald-400' : 'text-amber-400'}`}>{baseAviso}</p>}
            </div>
            {!editing && (
              <div className="col-span-2 -mt-1">
                <EscanerCamara onCodigo={escaneado} texto="Escanear el código con la cámara" />
              </div>
            )}
            {yaCargado && (
              <div className="col-span-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <p>Este código ya está cargado: <b>{yaCargado.nombre}</b> (stock {yaCargado.cantidad}).</p>
                <p className="text-xs text-muted-foreground mt-1">Para sumar mercadería usá <b>Ingresar mercadería</b>; acá se crearía repetido.</p>
                <div className="flex gap-2 mt-2">
                  <Button size="sm" onClick={() => { setOpenRep(false); setYaCargado(null); setMov({ open: true, modo: 'entrada' }); }}>Ingresar mercadería</Button>
                  <Button size="sm" variant="outline" onClick={() => { const r = repuestos.find((x) => x.id === yaCargado.id) || yaCargado; setYaCargado(null); openEditRep(r); }}>Editarlo</Button>
                </div>
              </div>
            )}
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
              <Label>Contenido neto</Label>
              <div className="flex gap-1">
                <Input inputMode="decimal" value={form.contenido ?? ''} onChange={(e) => setForm({ ...form, contenido: e.target.value })} placeholder="Ej: 500" />
                <Select value={form.unidad || 'g'} onValueChange={(v) => setForm({ ...form, unidad: v })}>
                  <SelectTrigger className="w-20 shrink-0"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="g">g</SelectItem><SelectItem value="ml">ml</SelectItem><SelectItem value="u">u.</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>IVA</Label>
              <Select value={String(form.iva ?? 21)} onValueChange={(v) => setForm({ ...form, iva: Number(v) })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="21">21 %</SelectItem><SelectItem value="10.5">10,5 %</SelectItem><SelectItem value="0">Exento</SelectItem></SelectContent>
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
            {!editing && (
              <div className="col-span-2">
                <Label>Vence (opcional)</Label>
                <div className="flex gap-2">
                  <Input type="date" value={form.vence || ''} onChange={(e) => setForm({ ...form, vence: e.target.value })} className="flex-1" />
                  <Button type="button" variant="outline" className="gap-1 shrink-0" onClick={() => setLeerVto(true)}><Camera className="h-4 w-4" /> Cámara</Button>
                </div>
                {form.vence && !(Number(form.cantidad) > 0) && <p className="text-[11px] text-amber-400 mt-1">Poné la cantidad para que quede el aviso de vencimiento.</p>}
              </div>
            )}
            <div>
              <Label>Precio de costo</Label>
              <MoneyInput value={form.precio_costo} onChange={(val) => setForm({ ...form, precio_costo: val })} />
            </div>
            <div>
              <Label>Precio de venta</Label>
              <MoneyInput value={form.precio_venta} onChange={(val) => setForm({ ...form, precio_venta: val })} />
            </div>
            {(() => { const pm = precioPorMedida(form.precio_venta, String(form.contenido).replace(',', '.'), form.unidad); return pm ? <p className="col-span-2 text-[11px] text-muted-foreground">Precio por {pm.por}: {formatCurrency(pm.valor)} (sale en la etiqueta de góndola)</p> : null; })()}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenRep(false)}>Cancelar</Button>
            <Button onClick={saveRep} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
          </DialogFooter>
          <LeerVencimiento open={leerVto} producto={form.nombre} valor={form.vence} onListo={(f) => { setForm((x) => ({ ...x, vence: f })); setLeerVto(false); }} onClose={() => setLeerVto(false)} />
        </DialogContent>
      </Dialog>

      {/* Baja de mercadería */}
      <Dialog open={openSal} onOpenChange={setOpenSal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Baja de mercadería</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Label>Producto *</Label>
              <SearchSelect
                value={salForm.repuesto_id}
                onValueChange={(id) => setSalForm({ ...salForm, repuesto_id: id })}
                placeholder="Elegí el producto..."
                options={repuestos.map((r) => ({ value: r.id, label: `${r.nombre} (${r.cantidad} u.)`, keywords: `${r.codigo || ''} ${r.codigo_barras || ''}` }))}
              />
            </div>
            <div>
              <Label>Cantidad *</Label>
              <Input type="number" inputMode="decimal" value={salForm.cantidad} onChange={(e) => setSalForm({ ...salForm, cantidad: e.target.value })} />
            </div>
            <div>
              <Label>Motivo *</Label>
              <Select value={salForm.motivo} onValueChange={(v) => setSalForm({ ...salForm, motivo: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(MOTIVOS).map(([k, t]) => <SelectItem key={k} value={k}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Nota (opcional)</Label>
              <Input value={salForm.nota} onChange={(e) => setSalForm({ ...salForm, nota: e.target.value })} placeholder="Ej: lote del 10/12, se tiró" />
            </div>
            <p className="col-span-2 text-[11px] text-muted-foreground">Sale del stock al costo y queda registrada como pérdida. No toca la caja.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenSal(false)}>Cancelar</Button>
            <Button onClick={registrarBaja} disabled={salSaving}>{salSaving ? 'Guardando...' : 'Dar de baja'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}