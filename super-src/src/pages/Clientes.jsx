import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, monthLabel } from '@/lib/format';
import { waLink, buildRecordatorioMessage } from '@/lib/whatsapp';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Plus, Search, Pencil, Trash2, Phone, MessageCircle, Wallet, ChevronRight, Mic } from 'lucide-react';
import ExportButton from '@/components/ExportButton';
import ClienteVoiceAssistant from '@/components/ClienteVoiceAssistant';
import { useNegocio } from '@/lib/negocioContext';

const empty = { nombre: '', apellido: '', dni_cuit: '', telefono: '', direccion: '' };

export default function Clientes() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [clientes, setClientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [planCuotas, setPlanCuotas] = useState([]);
  const [planVentas, setPlanVentas] = useState([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [vozOpen, setVozOpen] = useState(false);
  const { negocio } = useNegocio();

  const load = async () => {
    setLoading(true);
    try {
      const data = await base44.entities.Cliente.list('-created_date', 20000);
      setClientes(data.filter((c) => (c.negocio || 'agencia') === negocio));
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [negocio]);

  const filtered = clientes.filter((c) => {
    const q = search.toLowerCase();
    return !q || `${c.nombre} ${c.apellido} ${c.dni_cuit} ${c.telefono}`.toLowerCase().includes(q);
  });

  const normDni = (d) => (d || '').replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
  // los que tienen DNI se cuentan una vez por DNI; los que no tienen DNI (comunes en el mostrador) se cuentan igual
  const totalUnicos = new Set(clientes.map((c) => normDni(c.dni_cuit) || `id:${c.id}`)).size;
  const gruposClientes = (() => {
    const map = new Map();
    filtered.forEach((c) => {
      const key = normDni(c.dni_cuit) || `id:${c.id}`;
      if (!map.has(key)) {
        map.set(key, { representante: c, ids: [c.id] });
      } else {
        const g = map.get(key);
        g.ids.push(c.id);
        const score = (cl) => (cl.telefono ? 1 : 0) + (cl.direccion ? 1 : 0) + (cl.apellido ? 1 : 0);
        if (score(c) > score(g.representante)) g.representante = c;
      }
    });
    return Array.from(map.values());
  })();

  const clientesColumns = [
    { label: 'Nombre', key: 'nombre' },
    { label: 'Apellido', key: 'apellido' },
    { label: 'DNI/CUIT', key: 'dni_cuit' },
    { label: 'Teléfono', key: 'telefono' },
    { label: 'Dirección', key: 'direccion' },
  ];

  const openNew = () => { setEditing(null); setForm(empty); setOpen(true); };
  const openEdit = (c) => { setEditing(c); setForm({ ...c }); setOpen(true); };

  // Pre-llena el formulario con datos extraídos por voz y abre el modal si está cerrado
  const aplicarVoz = (data) => {
    setForm((prev) => ({
      ...prev,
      nombre: data.nombre || prev.nombre || '',
      apellido: data.apellido || prev.apellido || '',
      dni_cuit: data.dni_cuit || prev.dni_cuit || '',
      telefono: data.telefono || prev.telefono || '',
      direccion: data.direccion || prev.direccion || '',
    }));
    if (!editing) setEditing(null);
    setOpen(true);
  };

  const save = async () => {
    if (!form.nombre || !form.apellido) { alert('Completá nombre y apellido'); return; }
    setSaving(true);
    try {
      if (editing) {
        await base44.entities.Cliente.update(editing.id, form);
      } else {
        await base44.entities.Cliente.create({ ...form, negocio });
      }
      setOpen(false);
      await load();
    } catch (e) {
      alert('Error al guardar: ' + e.message);
    } finally { setSaving(false); }
  };

  const remove = async (c) => {
    if (!confirm(`¿Eliminar a ${c.nombre} ${c.apellido}?`)) return;
    try { await base44.entities.Cliente.delete(c.id); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const openDetalle = async (grupo) => {
    const c = grupo.representante;
    setDetalle(c);
    setPlanCuotas([]);
    setPlanVentas([]);
    setPlanLoading(true);
    try {
      const ventas = await base44.entities.Venta.list('-created_date', 20000).catch(() => []);
      const ids = grupo.ids;
      const propias = ventas.filter((v) => ids.includes(v.cliente_id));
      setPlanVentas(propias);
      if (propias.length) {
        const cuotas = await base44.entities.Cuota.list('-created_date', 20000).catch(() => []);
        setPlanCuotas(cuotas.filter((cu) => propias.some((v) => v.id === cu.venta_id)));
      }
    } catch (e) { console.error(e); }
    finally { setPlanLoading(false); }
  };

  return (
    <div>
      <PageHeader
        title="Clientes"
        subtitle={`${totalUnicos} ${totalUnicos === 1 ? 'cliente registrado' : 'clientes registrados'}`}
        action={
          <div className="flex gap-2">
            <ExportButton filename="clientes" columns={clientesColumns} rows={gruposClientes.map((g) => g.representante)} />
            <Button variant="secondary" onClick={() => { setEditing(null); setForm(empty); setVozOpen(true); }} className="gap-2">
              <Mic className="h-4 w-4 text-primary" /> Por voz
            </Button>
            <Button onClick={openNew} className="gap-2">
              <Plus className="h-4 w-4" /> Nuevo
            </Button>
          </div>
        }
      />

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
        <Input
          placeholder="Buscar por nombre, DNI o teléfono..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <p className="text-sm">No hay clientes para mostrar</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {gruposClientes.map((g) => {
            const c = g.representante;
            return (
            <div key={c.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-start justify-between">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">{c.nombre} {c.apellido}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{c.dni_cuit ? `DNI/CUIT: ${c.dni_cuit}` : c.telefono ? `Tel: ${c.telefono}` : 'Sin DNI cargado'}</p>
                </div>
                <div className="flex gap-1 shrink-0">
                  {c.telefono && (
                    <a
                      href={`https://wa.me/${c.telefono.replace(/[^0-9]/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="p-2 rounded-lg text-emerald-400 hover:bg-emerald-500/10"
                      title="WhatsApp"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </a>
                  )}
                  <button onClick={() => openEdit(c)} className="p-2 rounded-lg text-muted-foreground hover:bg-muted">
                    <Pencil className="h-4 w-4" />
                  </button>
                  {isAdmin && (
                    <button onClick={() => remove(c)} className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              {(c.telefono || c.direccion) && (
                <div className="mt-3 pt-3 border-t border-border/60 space-y-1">
                  {c.telefono && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Phone className="h-3 w-3" /> {c.telefono}
                    </p>
                  )}
                  {c.direccion && <p className="text-xs text-muted-foreground">{c.direccion}</p>}
                </div>
              )}
              <button
                onClick={() => openDetalle(g)}
                className="mt-3 w-full flex items-center justify-between gap-2 py-2 px-3 rounded-lg bg-muted/40 hover:bg-muted text-xs font-medium text-foreground transition-colors"
              >
                <span className="flex items-center gap-1.5"><Wallet className="h-3.5 w-3.5" /> Ver plan de cuotas</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ); })}
        </div>
      )}

      <Dialog open={!!detalle} onOpenChange={(o) => !o && setDetalle(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detalle?.nombre} {detalle?.apellido}</DialogTitle>
          </DialogHeader>
          {detalle && (
            <div className="py-1 max-h-[70vh] overflow-y-auto">
              {planLoading ? (
                <div className="flex justify-center py-8">
                  <div className="w-7 h-7 border-4 border-border border-t-primary rounded-full animate-spin" />
                </div>
              ) : planVentas.length === 0 ? (
                <p className="text-sm text-muted-foreground/70 text-center py-8">Este cliente no tiene ventas ni plan de cuotas.</p>
              ) : (
                <div className="space-y-4">
                  {planVentas.map((v) => {
                    const cuotas = planCuotas.filter((c) => c.venta_id === v.id);
                    const pendientes = cuotas.filter((c) => c.estado === 'pendiente');
                    const totalPendiente = pendientes.reduce((s, c) => s + Number(c.monto || 0), 0);
                    const recordatorioMsg = buildRecordatorioMessage({
                      cliente_nombre: `${detalle.nombre} ${detalle.apellido}`,
                      pendientes: pendientes.map((c) => ({ numero: c.numero, periodo: monthLabel(c.periodo), monto: formatCurrency(c.monto) })),
                      total: formatCurrency(totalPendiente),
                    });
                    const wa = detalle.telefono ? waLink(detalle.telefono, recordatorioMsg) : null;
                    return (
                      <div key={v.id} className="rounded-xl border border-border p-3">
                        <p className="text-sm font-semibold text-foreground">{v.vehiculo_descripcion}</p>
                        <p className="text-xs text-muted-foreground mb-2">{formatCurrency(v.precio_venta)} · {v.cantidad_cuotas} cuotas · Pagado {formatCurrency(v.monto_pagado)}</p>
                        <div className="grid grid-cols-3 gap-1.5 mb-3">
                          {cuotas.map((c) => (
                            <div key={c.id} className={`text-center rounded-lg py-1.5 px-1 text-[11px] ${c.estado === 'pagada' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/10 text-amber-400'}`}>
                              <p className="font-medium">#{c.numero}</p>
                              <p className="truncate">{monthLabel(c.periodo)}</p>
                            </div>
                          ))}
                        </div>
                        {pendientes.length > 0 && (
                          wa ? (
                            <a href={wa} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-medium hover:bg-emerald-600 transition-colors">
                              <MessageCircle className="h-4 w-4" /> Enviar recordatorio por WhatsApp
                            </a>
                          ) : (
                            <p className="text-xs text-muted-foreground/70 text-center py-1">El cliente no tiene teléfono cargado para WhatsApp.</p>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetalle(null)} className="w-full">Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Editar cliente' : 'Nuevo cliente'}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-2">
            <div className="col-span-2">
              <Button type="button" variant="secondary" onClick={() => setVozOpen(true)} className="w-full gap-2 mb-1">
                <Mic className="h-4 w-4 text-primary" /> Cargar por voz
              </Button>
            </div>
            <div className="col-span-1">
              <Label>Nombre *</Label>
              <Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="col-span-1">
              <Label>Apellido *</Label>
              <Input value={form.apellido} onChange={(e) => setForm({ ...form, apellido: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label>DNI / CUIT <span className="text-muted-foreground font-normal">(opcional)</span></Label>
              <Input value={form.dni_cuit} onChange={(e) => setForm({ ...form, dni_cuit: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label>Teléfono (WhatsApp)</Label>
              <Input value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="Ej: 5491134567890" />
            </div>
            <div className="col-span-2">
              <Label>Dirección</Label>
              <Input value={form.direccion} onChange={(e) => setForm({ ...form, direccion: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Guardando...' : 'Guardar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ClienteVoiceAssistant
        open={vozOpen}
        onClose={() => setVozOpen(false)}
        onConfirm={aplicarVoz}
      />
    </div>
  );
}