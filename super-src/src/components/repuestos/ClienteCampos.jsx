import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Input } from '@/components/ui/input';
import { Car, UserCheck, X } from 'lucide-react';

export const autoTexto = (v) => [v.marca, v.modelo, v.anio].filter(Boolean).join(' ') + (v.patente ? ` · ${v.patente}` : '');

// Cliente + auto para presupuestos y encargues: busca en los clientes guardados y completa teléfono y autos.
// value: { cliente, telefono, vehiculo, cliente_id, vehiculo_cliente_id, patente, chasis, motor, auto_marca, auto_modelo, auto_anio }
export default function ClienteCampos({ value, onChange }) {
  const [sug, setSug] = useState([]);
  const [autos, setAutos] = useState([]);
  const [foco, setFoco] = useState(false);
  const set = (c) => onChange({ ...value, ...c });

  useEffect(() => {
    const q = (value.cliente || '').trim();
    if (!foco || q.length < 2 || value.cliente_id) { setSug([]); return; }
    const t = setTimeout(() => base44.functions.invoke('stockClientesBuscar', { q }).then((r) => setSug((r.data.clientes || []).slice(0, 6))).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [value.cliente, foco, value.cliente_id]);

  const elegir = (c) => {
    setSug([]); setAutos(c.vehiculos || []);
    const v = (c.vehiculos || []).length === 1 ? c.vehiculos[0] : null;
    set({ cliente: c.nombre, telefono: c.telefono || value.telefono, cliente_id: c.id, ...(v ? deAuto(v) : {}) });
  };
  const deAuto = (v) => ({ vehiculo: autoTexto(v), vehiculo_cliente_id: v.id || '', patente: v.patente || '', chasis: v.chasis || '', motor: v.motor || '', auto_marca: v.marca || '', auto_modelo: v.modelo || '', auto_anio: v.anio || '' });

  return (
    <div className="space-y-2 min-w-0">
      <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
        <div className="relative">
          <Input value={value.cliente || ''} onFocus={() => setFoco(true)} onBlur={() => setTimeout(() => setFoco(false), 200)}
            onChange={(e) => set({ cliente: e.target.value, cliente_id: '' })} placeholder="Cliente (nombre y apellido)" className={value.cliente_id ? 'pr-7 border-emerald-500/60' : ''} />
          {value.cliente_id && <UserCheck className="h-4 w-4 text-emerald-400 absolute right-2 top-2.5" title="Cliente guardado" />}
          {sug.length > 0 && (
            <div className="absolute z-50 left-0 right-0 mt-1 rounded-lg border border-border bg-popover shadow-lg max-h-60 overflow-y-auto">
              {sug.map((c) => (
                <button key={c.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(c)} className="w-full text-left px-2.5 py-2 hover:bg-muted/60 border-b border-border/50 last:border-0">
                  <p className="text-xs font-medium">{c.nombre}{c.telefono ? ` · ${c.telefono}` : ''}</p>
                  {c.vehiculos?.length > 0 && <p className="text-[10px] text-muted-foreground">{c.vehiculos.map(autoTexto).join(' / ')}</p>}
                </button>
              ))}
            </div>
          )}
        </div>
        <Input value={value.telefono || ''} onChange={(e) => set({ telefono: e.target.value })} placeholder="WhatsApp (ej: 341 555 1234)" inputMode="tel" />
      </div>
      {autos.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {autos.map((v, i) => (
            <button key={v.id || i} type="button" onClick={() => set(deAuto(v))}
              className={`text-[11px] rounded-full px-2 py-1 border flex items-center gap-1 ${value.vehiculo_cliente_id === v.id ? 'border-emerald-500 bg-emerald-500/10' : 'border-border'}`}>
              <Car className="h-3 w-3" /> {autoTexto(v)}
            </button>
          ))}
        </div>
      )}
      <Input value={value.vehiculo || ''} onChange={(e) => set({ vehiculo: e.target.value, vehiculo_cliente_id: '' })} placeholder="Auto (marca, modelo, año)" />
      <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
        <Input value={value.patente || ''} onChange={(e) => set({ patente: e.target.value.toUpperCase(), vehiculo_cliente_id: '' })} placeholder="Patente" className="font-mono text-xs" />
        <Input value={value.chasis || ''} onChange={(e) => set({ chasis: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''), vehiculo_cliente_id: '' })} placeholder="Nº de chasis (opcional)" className="font-mono text-xs" />
      </div>
      {value.cliente_id && (
        <button type="button" onClick={() => { setAutos([]); set({ cliente_id: '', vehiculo_cliente_id: '' }); }} className="text-[10px] text-muted-foreground flex items-center gap-1"><X className="h-3 w-3" /> Es otro cliente</button>
      )}
    </div>
  );
}
