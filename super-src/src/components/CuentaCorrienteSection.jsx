import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { waLink } from '@/lib/whatsapp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { NotebookPen, Plus, Trash2, ArrowUpCircle, ArrowDownCircle, Pencil, MessageCircle, History, Loader2, RotateCcw } from 'lucide-react';
import ExportButton from '@/components/ExportButton';
import MoneyInput from '@/components/MoneyInput';
import SearchBar from '@/components/SearchBar';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';
import ReciboDialog from '@/components/ReciboDialog';
import { moverAEliminados } from '@/lib/papelera';
import BuscarCatalogo from '@/components/repuestos/BuscarCatalogo';
import { PuntosConfig, ClienteCuentaDialog } from '@/components/ClienteCuenta';
import { Link2 } from 'lucide-react';

const empty = { cliente_nombre: '', telefono: '', saldo: '', notas: '', fecha: '', renglones: [{ rubro: 'repuesto', detalle: '', monto: '' }] };
const sumaRenglones = (l) => (l || []).reduce((a, r) => a + (Number(r.monto) || 0), 0);
const tipoTxt = { fiado: 'Fiado', cobro: 'Pagó', ajuste: 'Corrección', inicial: 'Saldo inicial', detalle: 'Detalle de lo que debía', devolucion: 'Devolución' };
const RUBROS = [['repuesto', 'Repuesto'], ['mano_obra', 'Mano de obra'], ['otro', 'Otro']];
const rubroTxt = (r) => Object.fromEntries(RUBROS)[r] || '';
// Parte del saldo que todavía no tiene detalle (cuentas cargadas a mano solo con el total). Igual que en el servidor.
export const sinDetallar = (c) => {
  if (!(Number(c?.saldo || 0) > 0)) return 0;
  let s = Number(c.saldo || 0);
  (c.movimientos || []).forEach((m) => { if (['fiado', 'detalle', 'inicial'].includes(m.tipo)) s -= Number(m.monto || 0); else if (m.tipo === 'cobro' || m.tipo === 'devolucion') s += Number(m.monto || 0); });
  return Math.max(0, Math.round(s));
};
// Qué debe, en pocas palabras (para verlo en la lista sin abrir la cuenta)
const normNombre = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
// Resumen de cuenta para mandarle al cliente: qué se llevó, qué pagó y lo que queda (siempre suma igual al saldo)
const fechaCorta = (f) => { const p = String(f || '').slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}` : ''; };
export const resumenParaCliente = (c) => {
  const movs = c.movimientos || [];
  // solo lo que va desde la última vez que la cuenta quedó en cero
  let desde = 0;
  movs.forEach((m, i) => { if (['cobro', 'ajuste', 'devolucion'].includes(m.tipo) && Number(m.saldo) <= 0.5) desde = i + 1; });
  const periodo = movs.slice(desde);
  const lineas = [];
  let suma = 0;
  periodo.forEach((m) => {
    const monto = Number(m.monto || 0);
    if (['fiado', 'detalle', 'inicial'].includes(m.tipo)) {
      suma += monto;
      const dev = Number(m.devuelto || 0);
      lineas.push(`${fechaCorta(m.fecha)} · ${m.detalle || 'Compra'} — ${formatCurrency(monto)}${dev > 0.5 ? (dev >= monto - 0.5 ? ' (devuelto)' : ` (devolvió ${formatCurrency(dev)})`) : ''}`);
    } else if (m.tipo === 'cobro') {
      suma -= monto;
      const medio = String(m.medio || '').replace(/\$\s?[\d.,]+\s*/g, '').replace(/\s+/g, ' ').trim();
      lineas.push(`${fechaCorta(m.fecha)} · Pago${medio ? ` (${medio})` : ''} — −${formatCurrency(monto)}`);
    } else if (m.tipo === 'devolucion') {
      suma -= monto;
      lineas.push(`${fechaCorta(m.fecha)} · ${m.detalle || 'Devolución'} — −${formatCurrency(monto)}`);
    }
  });
  const saldo = Number(c.saldo || 0);
  const resto = Math.round(saldo - suma);
  const nombre = String(c.cliente_nombre || '').trim().split(/\s+/)[0] || '';
  const visibles = lineas.length > 60 ? [`(… ${lineas.length - 60} movimientos anteriores)`, ...lineas.slice(-60)] : lineas;
  return [
    `Hola ${nombre.charAt(0).toUpperCase() + nombre.slice(1)}, te pasamos el detalle de tu cuenta corriente en Infinosky Super:`,
    '',
    ...(resto > 0 ? [`Saldo anterior — ${formatCurrency(resto)}`] : []),
    ...visibles,
    ...(resto < 0 ? [`Descuento / ajuste — −${formatCurrency(-resto)}`] : []),
    '',
    `*Saldo a pagar: ${formatCurrency(saldo)}*`,
    '',
    'Si ya realizaste el pago, envianos el comprobante. ¡Muchas gracias!',
  ].join('\n');
};
const resumenDetalle = (c) => {
  const items = (c.movimientos || []).filter((m) => ['fiado', 'detalle', 'inicial'].includes(m.tipo) && m.detalle && Number(m.devuelto || 0) < Number(m.monto || 0) - 0.5);
  if (!items.length) return '';
  return items.slice(-4).map((m) => m.detalle).join(' · ') + (items.length > 4 ? ` · y ${items.length - 4} más` : '');
};
const textoArticulo = (r) => [[r.codigo, r.marca].filter(Boolean).join(' '), r.nombre].filter(Boolean).join(' - ').slice(0, 150);
function Rubros({ value, onChange }) {
  return (
    <div className="flex gap-1">
      {RUBROS.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`px-2 py-1 rounded-full border text-[11px] ${value === k ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}>{l}</button>
      ))}
    </div>
  );
}

// Cuentas corrientes (fiados): lo que se fía suma, lo que se cobra entra a la caja del día con su medio de pago.
// Cada movimiento queda en el historial de la cuenta.
export default function CuentaCorrienteSection() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [cuentas, setCuentas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);

  const [mov, setMov] = useState(null); // { cuenta, tipo: 'fiado' | 'cobro' }
  const [movMonto, setMovMonto] = useState('');
  const [movDetalle, setMovDetalle] = useState('');
  const [movPago, setMovPago] = useState(pagoInicial());
  const [movSaving, setMovSaving] = useState(false);
  const [movError, setMovError] = useState('');
  const [movRubro, setMovRubro] = useState('repuesto');
  const [det, setDet] = useState(null); // { cuenta, fecha, renglones: [{rubro, detalle, monto}] }
  const [detError, setDetError] = useState('');
  const [detSaving, setDetSaving] = useState(false);
  const [verHistId, setVerHistId] = useState(null);
  const [editH, setEditH] = useState(null); // { indice, detalle, rubro }
  const [recibo, setRecibo] = useState(null);
  const [search, setSearch] = useState('');
  const [ficha, setFicha] = useState(null); // link, DNI, límite y puntos del cliente

  const load = async () => {
    setLoading(true);
    try {
      const [data, clientes] = await Promise.all([
        base44.entities.CuentaCorriente.list('-created_date', 5000),
        base44.entities.Cliente.list('-created_date', 20000).catch(() => []),
      ]);
      // El teléfono se carga una sola vez, en el cliente: la cuenta con el mismo nombre (o vinculada) lo toma y queda guardado
      const tel = {};
      for (const cl of clientes) {
        if (!String(cl.telefono || '').trim()) continue;
        tel['id:' + cl.id] = cl.telefono;
        for (const n of [`${cl.nombre || ''} ${cl.apellido || ''}`, `${cl.apellido || ''} ${cl.nombre || ''}`]) if (normNombre(n)) tel[normNombre(n)] = tel[normNombre(n)] || cl.telefono;
      }
      const lista = data.map((c) => {
        if (String(c.telefono || '').trim()) return c;
        const t = tel['id:' + c.cliente_id] || tel[normNombre(c.cliente_nombre)];
        if (!t) return c;
        base44.entities.CuentaCorriente.update(c.id, { telefono: t }).catch(() => {});
        return { ...c, telefono: t };
      });
      setCuentas(lista);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);
  // la ficha abierta siempre muestra los datos recién cargados
  const verHist = verHistId ? cuentas.find((c) => c.id === verHistId) || null : null;
  const setVerHist = (c) => { setVerHistId(c ? c.id : null); setEditH(null); };
  const [hGuardando, setHGuardando] = useState(false);
  const [hError, setHError] = useState('');
  const abrirH = (indice, h, modo) => { setHError(''); setEditH({ indice, modo, detalle: h.detalle || '', rubro: h.rubro || '', monto: modo === 'devolver' ? Math.round(Number(h.monto || 0) - Number(h.devuelto || 0)) : Math.round(Number(h.monto || 0)), montoOriginal: Number(h.monto || 0), motivo: '' }); };
  const guardarEdicionH = async () => {
    setHError('');
    if (editH.modo !== 'devolver' && !editH.detalle.trim()) { setHError('El detalle no puede quedar vacío'); return; }
    if (editH.modo !== 'detalle' && !(Number(editH.monto) > 0)) { setHError('Poné el monto'); return; }
    const base = { id: verHist.id, indice: editH.indice };
    const datos = editH.modo === 'devolver' ? { ...base, tipo: 'devolucion', monto: Number(editH.monto), motivo: editH.motivo.trim() }
      : editH.modo === 'detalle' ? { ...base, tipo: 'editar_detalle', detalle: editH.detalle.trim(), rubro: editH.rubro || '' }
      : { ...base, tipo: 'modificar', detalle: editH.detalle.trim(), rubro: editH.rubro || '', ...(isAdmin ? { monto: Number(editH.monto) } : {}) };
    setHGuardando(true);
    try { await base44.functions.invoke('ccMovimiento', datos); setEditH(null); await load(); }
    catch (e) { setHError(e.message); } finally { setHGuardando(false); }
  };

  const openNew = () => { setEditing(null); setForm({ ...empty, fecha: todayISO(), renglones: [{ rubro: 'repuesto', detalle: '', monto: '' }] }); setOpen(true); };
  const openEdit = (c) => {
    setEditing(c);
    setForm({ ...empty, cliente_nombre: c.cliente_nombre, telefono: c.telefono || '', saldo: c.saldo ?? '', notas: c.notas || '' });
    setOpen(true);
  };

  const save = async () => {
    if (!form.cliente_nombre.trim()) { alert('Ingresá el nombre del cliente'); return; }
    const renglones = editing ? [] : (form.renglones || []).filter((r) => (r.detalle || '').trim() || Number(r.monto) > 0);
    if (!editing && renglones.some((r) => !(Number(r.monto) > 0))) { alert('Hay un renglón sin monto'); return; }
    if (!editing && renglones.some((r) => !(r.detalle || '').trim())) { alert('Escribí qué se llevó en cada renglón (ej: 2 filtros de aceite)'); return; }
    const saldo = editing ? (Number(form.saldo) || 0) : sumaRenglones(renglones);
    if (!editing && cuentas.some((c) => (c.cliente_nombre || '').trim().toLowerCase() === form.cliente_nombre.trim().toLowerCase())) {
      if (!confirm(`Ya hay una cuenta de "${form.cliente_nombre.trim()}". ¿Crear otra igual?`)) return;
    }
    setSaving(true);
    try {
      const payload = { cliente_nombre: form.cliente_nombre.trim(), telefono: form.telefono, notas: form.notas };
      if (editing) {
        await base44.entities.CuentaCorriente.update(editing.id, payload);
        // el saldo se cambia por el servidor, para que quede anotado en el historial
        if (Math.abs(saldo - Number(editing.saldo || 0)) >= 0.01) {
          await base44.functions.invoke('ccMovimiento', { id: editing.id, tipo: 'ajuste', saldo, detalle: 'Saldo corregido a mano' });
        }
      } else {
        await base44.entities.CuentaCorriente.create({
          ...payload, saldo, negocio: 'repuestos',
          // cada cosa que ya debe queda como un renglón del historial, con su detalle
          movimientos: (() => { let acum = 0; return renglones.map((r) => { acum += Number(r.monto) || 0; return { fecha: form.fecha || todayISO(), hora: new Date().toTimeString().slice(0, 5), tipo: 'fiado', monto: Number(r.monto) || 0, saldo: acum, detalle: r.detalle.trim(), rubro: r.rubro || '', medio: '', por: user?.full_name || user?.email || '' }; }); })(),
        });
      }
      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const remove = async (c) => {
    const s = Number(c.saldo || 0);
    if (!confirm(s > 0
      ? `${c.cliente_nombre} todavía debe ${formatCurrency(s)}.\n\n¿Eliminar la cuenta igual? Se va a la papelera (Eliminados) y se puede recuperar.`
      : `¿Eliminar la cuenta de ${c.cliente_nombre}? Se va a la papelera (Eliminados).`)) return;
    try { await moverAEliminados('cuenta_corriente', c, user); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const openMov = (c, tipo) => {
    setMov({ cuenta: c, tipo });
    setMovMonto(tipo === 'cobro' ? String(Math.round(Number(c.saldo || 0))) : '');
    setMovDetalle(''); setMovPago(pagoInicial()); setMovError(''); setMovRubro('repuesto');
  };
  const openDetallar = (c) => { setDet({ cuenta: c, fecha: '', renglones: [{ rubro: 'repuesto', detalle: '', monto: '' }] }); setDetError(''); };
  const setRenglon = (i, cambio) => setDet((d) => ({ ...d, renglones: d.renglones.map((r, j) => (j === i ? { ...r, ...cambio } : r)) }));
  const guardarDetalle = async () => {
    setDetError('');
    const rs = det.renglones.filter((r) => r.detalle.trim() || Number(r.monto) > 0);
    if (!rs.length) { setDetError('Agregá al menos un renglón'); return; }
    if (rs.some((r) => !r.detalle.trim())) { setDetError('Escribí el detalle de cada renglón (ej: bomba de agua)'); return; }
    if (rs.some((r) => !(Number(r.monto) > 0))) { setDetError('Hay un renglón sin monto'); return; }
    const tot = rs.reduce((a, r) => a + Number(r.monto), 0);
    const falta = sinDetallar(det.cuenta);
    if (tot > falta + 0.5) { setDetError(`Los renglones suman ${formatCurrency(tot)} y lo que falta detallar es ${formatCurrency(falta)}`); return; }
    setDetSaving(true);
    try {
      await base44.functions.invoke('ccMovimiento', { id: det.cuenta.id, tipo: 'detallar', fecha: det.fecha || '', renglones: rs.map((r) => ({ rubro: r.rubro, detalle: r.detalle.trim(), monto: Number(r.monto) })) });
      setDet(null); await load();
    } catch (e) { setDetError(e.message); } finally { setDetSaving(false); }
  };

  const registrarMov = async () => {
    const monto = Number(movMonto) || 0;
    setMovError('');
    if (monto <= 0) { setMovError('Poné el monto'); return; }
    const c = mov.cuenta;
    if (mov.tipo === 'fiado' && !movDetalle.trim()) { setMovError('Escribí qué se llevó (ej: 2 filtros de aceite)'); return; }
    if (mov.tipo === 'cobro') {
      if (monto > Number(c.saldo || 0) + 0.5) { setMovError(`Debe ${formatCurrency(c.saldo || 0)}: no se le puede cobrar más que eso`); return; }
      const ep = errorPago(movPago, monto); if (ep) { setMovError('Forma de pago: ' + ep); return; }
    }
    setMovSaving(true);
    try {
      const r = await base44.functions.invoke('ccMovimiento', {
        id: c.id, tipo: mov.tipo, monto, detalle: movDetalle.trim(), ...(mov.tipo === 'fiado' ? { rubro: movRubro } : {}),
        ...(mov.tipo === 'cobro' ? { pagos: pagosDe(movPago, monto) } : {}),
      });
      setMov(null);
      await load();
      if (mov.tipo === 'cobro') {
        setRecibo({
          tipo: 'Recibo de pago — cuenta corriente', numero: `CC-${String(Date.now()).slice(-6)}`, fecha: todayISO(),
          cliente: c.cliente_nombre, cliente_telefono: c.telefono || '', negocio: 'repuestos',
          detalle: [
            { label: 'Debía', value: formatCurrency(c.saldo || 0) },
            { label: 'Pagó', value: formatCurrency(monto) },
            { label: 'Forma de pago', value: r.data.detalle || '' },
            ...(movDetalle.trim() ? [{ label: 'Detalle', value: movDetalle.trim() }] : []),
          ],
          monto, saldoRestante: r.data.saldo,
        });
      }
    } catch (e) { setMovError(e.message); }
    finally { setMovSaving(false); }
  };

  const recordarCobro = (c) => {
    if (!c.telefono) { alert('Esta cuenta no tiene teléfono. Cargáselo en Clientes (con el mismo nombre) o tocá Editar en la cuenta, y se usa para el WhatsApp.'); return; }
    window.open(waLink(c.telefono, resumenParaCliente(c)), '_blank');
  };

  const cuentasFiltradas = cuentas.filter((c) => {
    const q = search.toLowerCase();
    if (!q) return true;
    const txt = `${c.cliente_nombre || ''} ${c.telefono || ''} ${c.notas || ''} ${(c.movimientos || []).map((m) => m.detalle || '').join(' ')}`.toLowerCase();
    return q.split(/\s+/).filter(Boolean).every((w) => txt.includes(w));
  }).sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0));
  const totalDeuda = cuentas.reduce((s, c) => s + Math.max(0, Number(c.saldo || 0)), 0);
  const deudores = cuentas.filter((c) => Number(c.saldo || 0) > 0).length;

  const cuentasColumns = [
    { label: 'Cliente', key: 'cliente_nombre' },
    { label: 'Teléfono', key: 'telefono' },
    { label: 'Saldo', key: 'saldo' },
    { label: 'Notas', key: 'notas' },
  ];
  const hist = verHist ? [...(verHist.movimientos || [])].reverse() : [];

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
          <NotebookPen className="h-4 w-4 text-amber-400" /> Clientes: fiado y puntos
        </h2>
        <div className="flex gap-2">
          <ExportButton filename="cuentas-corrientes" columns={cuentasColumns} rows={cuentasFiltradas} />
          <Button onClick={openNew} size="sm" className="gap-2">
            <Plus className="h-4 w-4" /> Nueva cuenta
          </Button>
        </div>
      </div>

      <PuntosConfig isAdmin={isAdmin} />

      <div className="grid grid-cols-2 gap-2 mb-3">
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"><p className="text-[11px] text-amber-400 uppercase">Te deben en total</p><p className="text-xl font-bold text-amber-300">{formatCurrency(totalDeuda)}</p></div>
        <div className="rounded-xl border border-border bg-card p-3"><p className="text-[11px] text-muted-foreground uppercase">Clientes que deben</p><p className="text-xl font-bold">{deudores}</p></div>
      </div>

      <div className="mb-3">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar por cliente, teléfono o lo que se llevó (ej: kit distribución)" />
      </div>

      {loading ? (
        <div className="flex justify-center py-8">
          <div className="w-7 h-7 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : cuentasFiltradas.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground/70 text-sm rounded-2xl border border-border bg-card">
          No hay cuentas corrientes registradas
        </div>
      ) : (
        <div className="space-y-2">
          {cuentasFiltradas.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-card border border-border flex-wrap">
              <div className="min-w-0 flex-1">
                <button type="button" onClick={() => setVerHist(c)} className="text-sm font-medium text-foreground break-words text-left hover:underline" title="Abrir la cuenta">{c.cliente_nombre}</button>
                <p className="text-xs text-muted-foreground break-words">{c.telefono ? `${c.telefono}` : 'Sin teléfono'}{c.dni ? ` · DNI ${c.dni}` : ''}{Number(c.limite) > 0 ? ` · límite ${formatCurrency(c.limite)}` : ''}{Number(c.puntos) > 0 ? ` · ⭐ ${c.puntos} puntos` : ''}</p>
                {resumenDetalle(c) && <button type="button" onClick={() => setVerHist(c)} className="block text-[11px] text-foreground/80 break-words text-left mt-0.5">🧾 {resumenDetalle(c)}</button>}
                {c.notas && <p className="text-[11px] text-muted-foreground break-words">📝 {c.notas.split('\n')[0]}</p>}
                {sinDetallar(c) > 0 && (
                  <button type="button" onClick={() => openDetallar(c)} className="mt-0.5 text-[11px] text-sky-400 underline text-left">
                    {formatCurrency(sinDetallar(c))} sin detalle por renglones · tocá para poner de qué es (qué productos se llevó)
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1 ml-auto max-w-full">
                <span className={`text-sm font-bold mr-1 ${Number(c.saldo || 0) > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {formatCurrency(c.saldo || 0)}
                </span>
                <Button size="sm" variant="outline" className="h-8 gap-1 text-emerald-400 border-emerald-500/40" onClick={() => openMov(c, 'cobro')} disabled={Number(c.saldo || 0) <= 0} title="Registrar un pago">
                  <ArrowDownCircle className="h-4 w-4" /> Cobrar
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1 text-amber-400 border-amber-500/40" onClick={() => openMov(c, 'fiado')} title="Fiar (sumar a lo que debe)">
                  <ArrowUpCircle className="h-4 w-4" /> Fiar
                </Button>
                <button onClick={() => setFicha(c)} title="Link para el cliente, DNI, límite y puntos" className="p-1.5 rounded-lg text-sky-500 hover:bg-sky-500/10"><Link2 className="h-4 w-4" /></button>
                <button onClick={() => setVerHist(c)} title="Abrir la cuenta y ver los movimientos" className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"><History className="h-4 w-4" /></button>
                {Number(c.saldo || 0) > 0 && (
                  <button onClick={() => recordarCobro(c)} title="Recordar el pago por WhatsApp" className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-500/10">
                    <MessageCircle className="h-4 w-4" />
                  </button>
                )}
                {isAdmin && (
                  <>
                    <button onClick={() => openEdit(c)} title="Editar" className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button onClick={() => remove(c)} title="Eliminar" className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <ClienteCuentaDialog cuenta={ficha ? cuentas.find((x) => x.id === ficha.id) || ficha : null} onClose={() => setFicha(null)} isAdmin={isAdmin} onCambio={load} />

      {/* Alta / edición */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar cuenta corriente' : 'Nueva cuenta corriente'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Label>Cliente *</Label>
              <Input value={form.cliente_nombre} onChange={(e) => setForm({ ...form, cliente_nombre: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label>Teléfono</Label>
              <Input value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="WhatsApp" />
            </div>
            {editing ? (
              <div className="col-span-2">
                <Label>Saldo (lo que debe)</Label>
                <MoneyInput value={form.saldo} onChange={(val) => setForm({ ...form, saldo: val })} />
                <p className="text-[10px] text-muted-foreground mt-1">Para cobros o fiados usá los botones Cobrar y Fiar: así entra a la caja y queda en el historial con su detalle.</p>
              </div>
            ) : (
              <div className="col-span-2 rounded-xl border border-border p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium">Lo que ya debe (detalle)</p>
                  <label className="text-[10px] text-muted-foreground flex items-center gap-1">Fecha
                    <Input type="date" value={form.fecha || ''} onChange={(e) => setForm({ ...form, fecha: e.target.value })} className="h-7 text-xs w-36" />
                  </label>
                </div>
                <BuscarCatalogo onElegir={(r) => setForm((f) => {
                  const nuevo = { rubro: 'repuesto', detalle: textoArticulo(r), monto: Math.round(Number(r.precio_venta) || 0) };
                  const l = [...(f.renglones || [])]; const u = l[l.length - 1];
                  if (u && !(u.detalle || '').trim() && !(Number(u.monto) > 0)) l[l.length - 1] = nuevo; else l.push(nuevo);
                  return { ...f, renglones: l };
                })} />
                {(form.renglones || []).map((r, i) => (
                  <div key={i} className="space-y-1 min-w-0">
                  <Rubros value={r.rubro || 'repuesto'} onChange={(v) => setForm({ ...form, renglones: form.renglones.map((x, j) => (j === i ? { ...x, rubro: v } : x)) })} />
                  <div className="flex gap-1.5 items-center min-w-0">
                    <Input value={r.detalle} onChange={(e) => setForm({ ...form, renglones: form.renglones.map((x, j) => (j === i ? { ...x, detalle: e.target.value } : x)) })} placeholder="Qué se llevó (ej: 2 filtros de aceite)" className="h-9 text-xs flex-1 min-w-0" />
                    <div className="w-32 shrink-0"><MoneyInput value={r.monto} onChange={(val) => setForm({ ...form, renglones: form.renglones.map((x, j) => (j === i ? { ...x, monto: val } : x)) })} /></div>
                    {form.renglones.length > 1 && <button type="button" onClick={() => setForm({ ...form, renglones: form.renglones.filter((_, j) => j !== i) })} className="p-1 text-muted-foreground hover:text-destructive shrink-0" aria-label="Quitar"><Trash2 className="h-4 w-4" /></button>}
                  </div>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setForm({ ...form, renglones: [...(form.renglones || []), { rubro: 'mano_obra', detalle: '', monto: '' }] })} className="text-[11px] text-sky-400 flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Otro renglón</button>
                  <p className="text-xs">Total que debe: <b className="text-amber-400">{formatCurrency(sumaRenglones(form.renglones))}</b></p>
                </div>
                <p className="text-[10px] text-muted-foreground">Si no debe nada todavía, dejalo vacío. Cada renglón queda en el historial de la cuenta.</p>
              </div>
            )}
            <div className="col-span-2">
              <Label>Notas</Label>
              <Input value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} placeholder="Opcional (ej: paga los viernes)" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cobrar / fiar */}
      <Dialog open={!!mov} onOpenChange={(o) => !o && !movSaving && setMov(null)}>
        <DialogContent className="max-w-md w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{mov?.tipo === 'fiado' ? 'Fiar (suma a lo que debe)' : 'Cobrar (registrar un pago)'}</DialogTitle>
          </DialogHeader>
          {mov && (
            <div className="py-1 space-y-3">
              <p className="text-sm"><b>{mov.cuenta.cliente_nombre}</b> · debe <b className="text-amber-400">{formatCurrency(mov.cuenta.saldo || 0)}</b></p>
              <div>
                <Label>{mov.tipo === 'fiado' ? 'Monto que se fía' : 'Cuánto paga'}</Label>
                <MoneyInput value={movMonto} onChange={(val) => setMovMonto(val)} autoFocus />
                {mov.tipo === 'cobro' && Number(movMonto) > 0 && Number(movMonto) < Number(mov.cuenta.saldo || 0) && (
                  <p className="text-[11px] text-muted-foreground mt-1">Pago parcial: le queda debiendo {formatCurrency(Number(mov.cuenta.saldo || 0) - Number(movMonto))}</p>
                )}
              </div>
              {mov.tipo === 'fiado' && <div><Label className="block mb-1">Es</Label><Rubros value={movRubro} onChange={setMovRubro} /></div>}
              {mov.tipo === 'fiado' && movRubro === 'repuesto' && (
                <BuscarCatalogo onElegir={(r) => { setMovDetalle(textoArticulo(r)); if (!(Number(movMonto) > 0)) setMovMonto(Math.round(Number(r.precio_venta) || 0)); }} />
              )}
              <div>
                <Label>{mov.tipo === 'fiado' ? 'Qué se llevó *' : 'Detalle (opcional)'}</Label>
                <Input value={movDetalle} onChange={(e) => setMovDetalle(e.target.value)} placeholder={mov.tipo === 'fiado' ? 'Ej: 2 filtros de aceite y 4 litros de aceite' : 'Ej: pagó a cuenta'} />
              </div>
              {mov.tipo === 'cobro' && (
                <div>
                  <Label>Forma de pago</Label>
                  <MedioPago total={Number(movMonto) || 0} value={movPago} onChange={setMovPago} sinCuentaCorriente />
                  <p className="text-[10px] text-muted-foreground mt-1">El cobro entra a la caja de hoy con este medio de pago.</p>
                </div>
              )}
              {movError && <p className="text-xs text-destructive">{movError}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMov(null)} disabled={movSaving}>Cancelar</Button>
            <Button onClick={registrarMov} disabled={movSaving} className={mov?.tipo === 'cobro' ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}>
              {movSaving ? <><Loader2 className="h-4 w-4 animate-spin mr-1" /> Guardando…</> : mov?.tipo === 'cobro' ? 'Registrar el pago' : 'Fiar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Historial */}
      <Dialog open={!!verHist} onOpenChange={(o) => !o && setVerHist(null)}>
        <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Cuenta de {verHist?.cliente_nombre}</DialogTitle></DialogHeader>
          <p className="text-sm">Debe hoy: <b className="text-amber-400">{formatCurrency(verHist?.saldo || 0)}</b>{verHist?.telefono ? <span className="text-muted-foreground"> · {verHist.telefono}</span> : ''}</p>
          {verHist && (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" className="h-8 gap-1 text-emerald-400 border-emerald-500/40" disabled={Number(verHist.saldo || 0) <= 0} onClick={() => { const c = verHist; setVerHist(null); openMov(c, 'cobro'); }}><ArrowDownCircle className="h-4 w-4" /> Cobrar</Button>
              <Button size="sm" variant="outline" className="h-8 gap-1 text-amber-400 border-amber-500/40" onClick={() => { const c = verHist; setVerHist(null); openMov(c, 'fiado'); }}><ArrowUpCircle className="h-4 w-4" /> Fiar</Button>
              <Button size="sm" variant="outline" className="h-8 gap-1" disabled={sinDetallar(verHist) <= 0} onClick={() => { const c = verHist; setVerHist(null); openDetallar(c); }} title={sinDetallar(verHist) > 0 ? '' : 'Todo lo que debe ya tiene detalle'}><Plus className="h-4 w-4" /> Poner detalle{sinDetallar(verHist) > 0 ? ` (${formatCurrency(sinDetallar(verHist))})` : ''}</Button>
              {Number(verHist.saldo || 0) > 0 && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => recordarCobro(verHist)}><MessageCircle className="h-4 w-4" /> WhatsApp</Button>}
              {isAdmin && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => { const c = verHist; setVerHist(null); openEdit(c); }}><Pencil className="h-4 w-4" /> Editar</Button>}
            </div>
          )}
          {verHist && (verHist.movimientos || []).some((m) => ['fiado', 'detalle', 'inicial'].includes(m.tipo)) && <p className="text-[11px] text-muted-foreground">{sinDetallar(verHist) <= 0 && Number(verHist.saldo || 0) > 0 ? <span className="text-emerald-400">✓ Todo lo que debe tiene detalle. </span> : ''}Si algo se cargó mal o lo devolvieron, tocá «Modificar» o «Lo devolvió» en ese renglón.</p>}
          {hist.length === 0 ? (
            <p className="text-xs text-muted-foreground">Todavía no hay movimientos anotados en esta cuenta.{verHist?.notas ? ' Notas anteriores:' : ''}</p>
          ) : (
            <div className="space-y-1">
              {hist.map((h, i) => { const indice = (verHist.movimientos || []).length - 1 - i; const esFiado = ['fiado', 'detalle', 'inicial'].includes(h.tipo); const resta = Number(h.monto || 0) - Number(h.devuelto || 0); return editH?.indice === indice ? (
                <div key={i} className={`rounded-lg border p-2 space-y-1.5 ${editH.modo === 'devolver' ? 'border-rose-500/60' : 'border-sky-500/50'}`}>
                  {editH.modo === 'devolver' ? (
                    <>
                      <p className="text-xs font-semibold text-rose-300">Lo devolvió: {h.detalle}</p>
                      <p className="text-[11px] text-muted-foreground">Se descuenta de lo que debe y queda anotado. Si devolvió solo una parte, poné ese monto.</p>
                      <Label className="text-[11px]">Monto que se descuenta</Label>
                      <MoneyInput value={editH.monto} onChange={(v) => setEditH({ ...editH, monto: v })} />
                      <Input value={editH.motivo} onChange={(e) => setEditH({ ...editH, motivo: e.target.value })} placeholder="Por qué (opcional): no le anduvo, no era el código…" className="h-8 text-xs" />
                      <p className="text-[10px] text-muted-foreground">Si el producto era del stock, acordate de volver a ingresarlo en Stock.</p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-semibold text-sky-300">{editH.modo === 'detalle' ? 'Corregir el detalle' : 'Modificar este renglón'}</p>
                      {esFiado && <Rubros value={editH.rubro} onChange={(v) => setEditH({ ...editH, rubro: v })} />}
                      {editH.modo === 'modificar' && <BuscarCatalogo placeholder="Buscar el producto correcto" onElegir={(r) => setEditH((e) => ({ ...e, detalle: textoArticulo(r), rubro: 'repuesto', ...(isAdmin && r.precio_venta ? { monto: Math.round(Number(r.precio_venta)) } : {}) }))} />}
                      <Label className="text-[11px]">Qué se llevó</Label>
                      <Input value={editH.detalle} onChange={(e) => setEditH({ ...editH, detalle: e.target.value })} className="h-8 text-xs" />
                      {editH.modo === 'modificar' && (isAdmin ? (
                        <>
                          <Label className="text-[11px]">Monto</Label>
                          <MoneyInput value={editH.monto} onChange={(v) => setEditH({ ...editH, monto: v })} />
                          {Number(editH.monto) > 0 && Math.round(Number(editH.monto)) !== Math.round(editH.montoOriginal) && h.tipo !== 'detalle' && (
                            <p className="text-[11px] text-amber-300">Lo que debe pasa de {formatCurrency(verHist.saldo)} a {formatCurrency(Number(verHist.saldo || 0) + Number(editH.monto) - editH.montoOriginal)}</p>
                          )}
                        </>
                      ) : <p className="text-[11px] text-muted-foreground">Monto: {formatCurrency(editH.montoOriginal)} (el monto lo cambia el dueño)</p>)}
                    </>
                  )}
                  {hError && <p className="text-[11px] text-destructive">{hError}</p>}
                  <div className="flex gap-1.5 justify-end">
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setEditH(null)} disabled={hGuardando}>Cancelar</Button>
                    <Button size="sm" className={`h-8 text-xs ${editH.modo === 'devolver' ? 'bg-rose-600 hover:bg-rose-700 text-white' : ''}`} onClick={guardarEdicionH} disabled={hGuardando}>{hGuardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : editH.modo === 'devolver' ? 'Descontar de la cuenta' : 'Guardar cambios'}</Button>
                  </div>
                </div>
              ) : (
                <div key={i} className="flex justify-between gap-2 text-xs border-b border-border/50 py-1.5 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className={`break-words ${esFiado && resta <= 0.5 ? 'line-through opacity-60' : ''}`}><b className={h.tipo === 'cobro' || h.tipo === 'devolucion' ? 'text-emerald-400' : h.tipo === 'ajuste' || h.tipo === 'detalle' ? 'text-sky-400' : 'text-amber-400'}>{tipoTxt[h.tipo] || h.tipo}</b>{h.rubro ? <span className="ml-1 px-1.5 py-0.5 rounded bg-muted text-[10px]">{rubroTxt(h.rubro)}</span> : ''} · {h.detalle}</p>
                    {Number(h.devuelto || 0) > 0 && <p className="text-[10px] font-semibold text-rose-300">↩ {resta <= 0.5 ? 'Devuelto entero' : `Devolvió ${formatCurrency(h.devuelto)} · queda ${formatCurrency(resta)} de este renglón`}</p>}
                    {h.modificado && <p className="text-[10px] text-sky-300 break-words">✎ Modificado {formatDate(h.modificado.fecha)} por {h.modificado.por} · antes: {h.modificado.antes?.detalle}{Number(h.modificado.antes?.monto) !== Number(h.monto) ? ` (${formatCurrency(h.modificado.antes?.monto)})` : ''}</p>}
                    <p className="text-[10px] text-muted-foreground">{formatDate(h.fecha)} {h.hora}{h.medio ? ` · ${h.medio}` : ''}{h.por ? ` · ${h.por}` : ''}</p>
                    {esFiado && (
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1" onClick={() => abrirH(indice, h, 'modificar')}><Pencil className="h-3 w-3" /> Modificar</Button>
                        {resta > 0.5 && Number(verHist.saldo || 0) > 0 && <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1 text-rose-300 border-rose-500/40" onClick={() => abrirH(indice, h, 'devolver')}><RotateCcw className="h-3 w-3" /> Lo devolvió</Button>}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold">{h.tipo === 'detalle' ? '' : h.tipo === 'cobro' || h.tipo === 'devolucion' ? '−' : h.monto < 0 ? '−' : '+'}{formatCurrency(Math.abs(h.monto))}</p>
                    <p className="text-[10px] text-muted-foreground">{h.tipo === 'detalle' ? 'ya estaba en el saldo' : `queda ${formatCurrency(h.saldo)}`}</p>
                  </div>
                  {!esFiado && isAdmin && <button type="button" onClick={() => abrirH(indice, h, 'detalle')} title="Corregir el detalle" className="p-1 text-muted-foreground hover:text-foreground shrink-0 self-start"><Pencil className="h-3.5 w-3.5" /></button>}
                </div>
              ); })}
            </div>
          )}
          {verHist?.notas && <pre className="text-[11px] whitespace-pre-wrap text-muted-foreground bg-muted/40 rounded-lg p-2 font-sans">{verHist.notas}</pre>}
        </DialogContent>
      </Dialog>

      {/* Detallar lo que ya debía */}
      <Dialog open={!!det} onOpenChange={(o) => !o && !detSaving && setDet(null)}>
        <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>De qué es lo que debe</DialogTitle></DialogHeader>
          {det && (() => {
            const falta = sinDetallar(det.cuenta);
            const tot = det.renglones.reduce((a, r) => a + (Number(r.monto) || 0), 0);
            return (
              <div className="space-y-3 py-1">
                <p className="text-sm"><b>{det.cuenta.cliente_nombre}</b> · debe <b className="text-amber-400">{formatCurrency(det.cuenta.saldo || 0)}</b> · sin detalle <b>{formatCurrency(falta)}</b></p>
                <p className="text-[11px] text-muted-foreground">Esto no cambia lo que debe: solo anota de qué es, para que quede en su historial.</p>
                <BuscarCatalogo onElegir={(r) => setDet((d) => {
                  const nuevo = { rubro: 'repuesto', detalle: textoArticulo(r), monto: Math.round(Number(r.precio_venta) || 0) };
                  const l = [...d.renglones]; const u = l[l.length - 1];
                  if (u && !u.detalle.trim() && !(Number(u.monto) > 0)) l[l.length - 1] = nuevo; else l.push(nuevo);
                  return { ...d, renglones: l };
                })} />
                {det.renglones.map((r, i) => (
                  <div key={i} className="rounded-lg border border-border p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Rubros value={r.rubro} onChange={(v) => setRenglon(i, { rubro: v })} />
                      {det.renglones.length > 1 && <button type="button" onClick={() => setDet({ ...det, renglones: det.renglones.filter((_, j) => j !== i) })} className="p-1 text-muted-foreground hover:text-destructive" aria-label="Quitar"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                    <div className="flex gap-1.5 min-w-0">
                      <Input value={r.detalle} onChange={(e) => setRenglon(i, { detalle: e.target.value })} placeholder={r.rubro === 'mano_obra' ? 'Ej: cambio de bomba de agua' : 'Ej: bomba de agua SKF'} className="h-9 text-xs flex-1 min-w-0" />
                      <div className="w-32 shrink-0"><MoneyInput value={r.monto} onChange={(val) => setRenglon(i, { monto: val })} /></div>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button type="button" onClick={() => setDet({ ...det, renglones: [...det.renglones, { rubro: 'mano_obra', detalle: '', monto: '' }] })} className="text-[11px] text-sky-400 flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Otro renglón</button>
                  <button type="button" onClick={() => { const i = det.renglones.length - 1; const resto = Math.max(0, falta - (tot - (Number(det.renglones[i].monto) || 0))); setRenglon(i, { monto: resto }); }} className="text-[11px] text-sky-400 underline">Poner el resto en el último renglón</button>
                </div>
                <p className={`text-xs ${Math.abs(falta - tot) < 1 ? 'text-emerald-400' : tot > falta ? 'text-rose-400' : 'text-muted-foreground'}`}>
                  Renglones: {formatCurrency(tot)} de {formatCurrency(falta)}{Math.abs(falta - tot) < 1 ? ' ✓ todo detallado' : tot > falta ? ' · se pasa' : ` · quedan ${formatCurrency(falta - tot)} sin detalle (lo podés completar después)`}
                </p>
                <label className="text-[11px] text-muted-foreground flex items-center gap-2">Fecha de cuando se lo llevó (opcional)
                  <Input type="date" value={det.fecha} onChange={(e) => setDet({ ...det, fecha: e.target.value })} className="h-8 text-xs w-40" />
                </label>
                {detError && <p className="text-xs text-destructive">{detError}</p>}
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDet(null)} disabled={detSaving}>Cancelar</Button>
            <Button onClick={guardarDetalle} disabled={detSaving}>{detSaving ? <><Loader2 className="h-4 w-4 animate-spin mr-1" /> Guardando…</> : 'Guardar el detalle'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReciboDialog open={!!recibo} onOpenChange={(o) => !o && setRecibo(null)} recibo={recibo} />
    </div>
  );
}
