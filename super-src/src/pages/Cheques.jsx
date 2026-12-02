import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useNegocio } from '@/lib/negocioContext';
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
  Plus, Landmark, Camera, Loader2, Trash2, Pencil, CalendarClock, AlertTriangle,
} from 'lucide-react';
import MoneyInput from '@/components/MoneyInput';
import SearchBar from '@/components/SearchBar';

const estados = {
  en_cartera: { label: 'En cartera', cls: 'bg-primary/15 text-primary' },
  depositado: { label: 'Depositado', cls: 'bg-emerald-500/15 text-emerald-400' },
  entregado: { label: 'Entregado', cls: 'bg-amber-500/15 text-amber-400' },
  rechazado: { label: 'Rechazado', cls: 'bg-rose-500/15 text-rose-400' },
};

const origenes = {
  venta_auto: 'Venta de auto',
  cobro_cuota: 'Cobro de cuota',
  compra_repuesto: 'Compra de repuesto',
  pago_proveedor: 'Pago a proveedor',
  manual: 'Manual',
};

const empty = {
  tipo: 'entrante', banco: '', numero: '', emisor: '', beneficiario: '', cuit: '',
  importe: '', fecha_emision: todayISO(), fecha_vencimiento: '',
  estado: 'en_cartera', origen: 'manual', observaciones: '',
};

function diasHasta(fecha) {
  if (!fecha) return null;
  const d = new Date(fecha + 'T00:00:00');
  const hoy = new Date(todayISO() + 'T00:00:00');
  return Math.round((d - hoy) / 86400000);
}

export default function Cheques() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { negocio } = useNegocio();
  const [tab, setTab] = useState('entrante');
  const [cheques, setCheques] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanWarning, setScanWarning] = useState('');
  const [search, setSearch] = useState('');
  const fileRef = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await base44.entities.Cheque.list('-created_date', 20000);
      setCheques(data.filter((c) => (c.negocio || 'agencia') === negocio));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [negocio]);

  const filtrados = cheques.filter((c) => {
    if (c.tipo !== tab) return false;
    const q = search.toLowerCase();
    if (!q) return true;
    return `${c.banco || ''} ${c.numero || ''} ${c.emisor || ''} ${c.beneficiario || ''}`.toLowerCase().includes(q);
  });

  const enCartera = cheques.filter((c) => c.tipo === 'entrante' && c.estado === 'en_cartera');
  const totalCartera = enCartera.reduce((s, c) => s + Number(c.importe || 0), 0);
  const proximosVencer = enCartera.filter((c) => {
    const d = diasHasta(c.fecha_vencimiento);
    return d !== null && d >= 0 && d <= 7;
  });
  const vencidosORechazados = cheques.filter((c) => {
    if (c.estado === 'rechazado') return true;
    const d = diasHasta(c.fecha_vencimiento);
    return c.estado === 'en_cartera' && d !== null && d < 0;
  });

  const openNew = (tipo) => {
    setEditing(null);
    setForm({ ...empty, tipo, estado: tipo === 'saliente' ? 'entregado' : 'en_cartera' });
    setOpen(true);
  };

  const openEdit = (c) => {
    setEditing(c);
    setForm({
      tipo: c.tipo, banco: c.banco || '', numero: c.numero || '', emisor: c.emisor || '',
      beneficiario: c.beneficiario || '', cuit: c.cuit || '', importe: c.importe ?? '', fecha_emision: c.fecha_emision || todayISO(),
      fecha_vencimiento: c.fecha_vencimiento || '', estado: c.estado || 'en_cartera',
      origen: c.origen || 'manual', observaciones: c.observaciones || '',
    });
    setOpen(true);
  };

  const onScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setScanWarning('');
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const res = await base44.functions.invoke('escanearCheque', { file_url });
      const d = res.data?.data || res.data || {};
      const importeNum = Number(d.importe) || 0;
      const extraidos = {
        banco: d.banco || '',
        numero: d.numero || '',
        importe: importeNum > 0 ? importeNum : '',
        fecha_emision: d.fecha_emision || '',
        fecha_vencimiento: d.fecha_vencimiento || '',
        emisor: d.emisor || '',
        cuit: d.cuit || '',
      };
      setForm((f) => ({
        ...f,
        banco: extraidos.banco || f.banco,
        numero: extraidos.numero || f.numero,
        importe: extraidos.importe !== '' ? extraidos.importe : f.importe,
        fecha_emision: extraidos.fecha_emision || f.fecha_emision,
        fecha_vencimiento: extraidos.fecha_vencimiento || f.fecha_vencimiento,
        emisor: extraidos.emisor || f.emisor,
        cuit: extraidos.cuit || f.cuit,
      }));
      const claves = ['banco', 'numero', 'importe', 'fecha_vencimiento'];
      const nombres = { banco: 'banco', numero: 'número', importe: 'importe', fecha_vencimiento: 'fecha de pago' };
      const faltantes = claves.filter((k) => !extraidos[k]);
      if (faltantes.length >= 3) {
        setScanWarning('No se pudieron leer los datos del cheque. La imagen puede estar borrosa o mal enfocada. Tomá la foto nuevamente con buena luz y enfoque.');
      } else if (faltantes.length > 0) {
        setScanWarning(`Algunos campos no se pudieron leer (${faltantes.map((k) => nombres[k]).join(', ')}). Verificá los datos antes de guardar.`);
      } else {
        setScanWarning('');
      }
    } catch (err) {
      setScanWarning('No se pudo procesar el cheque: ' + (err?.message || err) + '. Intentá nuevamente.');
    } finally { setScanning(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const save = async () => {
    if (!form.banco || !form.numero || !form.importe || !form.fecha_vencimiento) {
      alert('Completá banco, número, importe y fecha de pago');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        importe: Number(form.importe) || 0,
        negocio,
      };
      if (editing) await base44.entities.Cheque.update(editing.id, payload);
      else await base44.entities.Cheque.create(payload);
      setOpen(false);
      await load();
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSaving(false); }
  };

  const cambiarEstado = async (c, estado) => {
    try { await base44.entities.Cheque.update(c.id, { estado }); await load(); }
    catch (e) { alert('Error: ' + e.message); }
  };

  const remove = async (c) => {
    if (!confirm(`¿Eliminar el cheque N° ${c.numero}?`)) return;
    try { await base44.entities.Cheque.delete(c.id); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  return (
    <div>
      <PageHeader
        title="Cheques"
        subtitle={negocio === 'repuestos' ? 'Casa de repuestos' : 'Agencia de autos'}
        action={
          <Button onClick={() => openNew(tab)} className="gap-2">
            <Plus className="h-4 w-4" /> Cargar cheque
          </Button>
        }
      />

      <div className="mb-4">
        <SearchBar value={search} onChange={setSearch} placeholder="Buscar por banco, número o emisor..." />
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <div className="rounded-2xl border border-primary/30 bg-primary/10 p-4">
          <div className="flex items-center gap-2 text-primary">
            <Landmark className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">En cartera</span>
          </div>
          <p className="text-2xl font-bold text-primary mt-1">{formatCurrency(totalCartera)}</p>
          <p className="text-xs text-primary mt-0.5">{enCartera.length} cheques</p>
        </div>
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-amber-400">
            <CalendarClock className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">Próximos a vencer</span>
          </div>
          <p className="text-2xl font-bold text-amber-300 mt-1">{proximosVencer.length}</p>
          <p className="text-xs text-amber-400 mt-0.5">vencen en ≤ 7 días</p>
        </div>
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
          <div className="flex items-center gap-2 text-rose-400">
            <AlertTriangle className="h-4 w-4" />
            <span className="text-xs font-medium uppercase">Vencidos / Rechazados</span>
          </div>
          <p className="text-2xl font-bold text-rose-300 mt-1">{vencidosORechazados.length}</p>
          <p className="text-xs text-rose-400 mt-0.5">requieren atención</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex p-1 rounded-xl bg-muted/50 border border-border mb-4 max-w-md">
        <button
          onClick={() => setTab('entrante')}
          className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${tab === 'entrante' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
        >
          Entrantes (Cartera)
        </button>
        <button
          onClick={() => setTab('saliente')}
          className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${tab === 'saliente' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}
        >
          Salientes (Emitidos)
        </button>
      </div>

      {/* Lista */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : filtrados.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Landmark className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay cheques {tab === 'entrante' ? 'entrantes' : 'salientes'}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtrados.map((c) => {
            const est = estados[c.estado] || estados.en_cartera;
            const d = diasHasta(c.fecha_vencimiento);
            const vencePronto = c.estado === 'en_cartera' && d !== null && d >= 0 && d <= 7;
            const vencido = c.estado === 'en_cartera' && d !== null && d < 0;
            return (
              <div key={c.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3 px-4 rounded-xl bg-card border border-border">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-foreground">{c.banco}</p>
                    <span className="text-xs text-muted-foreground">N° {c.numero}</span>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${est.cls}`}>{est.label}</span>
                    {vencePronto && <span className="text-[11px] text-amber-400">vence en {d}d</span>}
                    {vencido && <span className="text-[11px] text-rose-400">vencido</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {tab === 'entrante' ? `Emisor: ${c.emisor || '—'}` : `Beneficiario: ${c.beneficiario || '—'}`}
                    {' · '}Vence: {formatDate(c.fecha_vencimiento)}
                    {c.observaciones ? ` · ${c.observaciones}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold text-foreground">{formatCurrency(c.importe)}</span>
                  {tab === 'entrante' && c.estado === 'en_cartera' && (
                    <>
                      <button onClick={() => cambiarEstado(c, 'depositado')} className="text-[11px] px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25">Depositar</button>
                      <button onClick={() => cambiarEstado(c, 'entregado')} className="text-[11px] px-2 py-1 rounded-lg bg-amber-500/15 text-amber-400 hover:bg-amber-500/25">Entregar</button>
                    </>
                  )}
                  {isAdmin && (
                    <>
                      <button onClick={() => openEdit(c)} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => remove(c)} className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10"><Trash2 className="h-4 w-4" /></button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dialog carga/edición */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar cheque' : 'Cargar cheque'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2 flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={scanning}
                className="gap-2 flex-1"
              >
                {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                {scanning ? 'Leyendo cheque...' : 'Escanear con foto (IA)'}
              </Button>
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onScan} />
            </div>
            {scanWarning && (
              <div className="col-span-2 flex items-start gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{scanWarning}</span>
              </div>
            )}
            <div>
              <Label>Tipo</Label>
              <Select value={form.tipo} onValueChange={(v) => setForm({ ...form, tipo: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="entrante">Entrante (recibido)</SelectItem>
                  <SelectItem value="saliente">Saliente (emitido/entregado)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Banco *</Label>
              <Input value={form.banco} onChange={(e) => setForm({ ...form, banco: e.target.value })} placeholder="Ej: Banco Nación" />
            </div>
            <div>
              <Label>N° de cheque *</Label>
              <Input value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
            </div>
            <div>
              <Label>Importe *</Label>
              <MoneyInput value={form.importe} onChange={(val) => setForm({ ...form, importe: val })} />
            </div>
            <div>
              <Label>{form.tipo === 'entrante' ? 'Emisor / Firmante' : 'Beneficiario'}</Label>
              <Input value={form.tipo === 'entrante' ? form.emisor : form.beneficiario} onChange={(e) => form.tipo === 'entrante' ? setForm({ ...form, emisor: e.target.value }) : setForm({ ...form, beneficiario: e.target.value })} />
            </div>
            <div>
              <Label>CUIT del librador</Label>
              <Input value={form.cuit} onChange={(e) => setForm({ ...form, cuit: e.target.value })} placeholder="30-12345678-9" />
            </div>
            <div>
              <Label>Fecha de emisión</Label>
              <Input type="date" value={form.fecha_emision} onChange={(e) => setForm({ ...form, fecha_emision: e.target.value })} />
            </div>
            <div>
              <Label>Fecha de pago / vencimiento *</Label>
              <Input type="date" value={form.fecha_vencimiento} onChange={(e) => setForm({ ...form, fecha_vencimiento: e.target.value })} />
            </div>
            <div>
              <Label>Estado</Label>
              <Select value={form.estado} onValueChange={(v) => setForm({ ...form, estado: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="en_cartera">En cartera</SelectItem>
                  <SelectItem value="depositado">Depositado</SelectItem>
                  <SelectItem value="entregado">Entregado</SelectItem>
                  <SelectItem value="rechazado">Rechazado</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Origen / Destino</Label>
              <Select value={form.origen} onValueChange={(v) => setForm({ ...form, origen: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(origenes).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Observaciones</Label>
              <Input value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} />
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