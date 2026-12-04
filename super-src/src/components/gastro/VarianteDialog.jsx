import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/format';
import { Minus, Plus } from 'lucide-react';

// Elegir punto, guarnición, extras… de un plato, con cantidad y nota para la cocina
export default function VarianteDialog({ producto, onCerrar, onAgregar, conNota = true }) {
  const [sel, setSel] = useState({});
  const [cant, setCant] = useState(1);
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  if (!producto) return null;
  const grupos = producto.variantes || [];
  const tocar = (g, op) => setSel((s) => {
    const act = s[g.nombre] || [];
    if (g.max <= 1) return { ...s, [g.nombre]: act[0] === op.nombre ? [] : [op.nombre] };
    if (act.includes(op.nombre)) return { ...s, [g.nombre]: act.filter((x) => x !== op.nombre) };
    if (act.length >= g.max) return s;
    return { ...s, [g.nombre]: [...act, op.nombre] };
  });
  const extra = grupos.reduce((a, g) => a + (g.opciones || []).filter((o) => (sel[g.nombre] || []).includes(o.nombre)).reduce((b, o) => b + Number(o.precio || 0), 0), 0);
  const unit = Number(producto.precio || producto.precio_venta || 0) + extra;
  const agregar = () => {
    const falta = grupos.find((g) => g.obligatorio && !(sel[g.nombre] || []).length);
    if (falta) { setError(`Elegí "${falta.nombre}"`); return; }
    const variantes = grupos.flatMap((g) => (sel[g.nombre] || []).map((o) => ({ grupo: g.nombre, opcion: o, precio: Number((g.opciones.find((x) => x.nombre === o) || {}).precio || 0) })));
    onAgregar({ repuesto_id: producto.id, nombre: producto.nombre, cantidad: cant, variantes, nota: nota.trim(), precio: unit });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{producto.nombre}</DialogTitle></DialogHeader>
        {producto.descripcion && <p className="text-sm text-muted-foreground -mt-2">{producto.descripcion}</p>}
        <div className="space-y-4">
          {grupos.map((g) => (
            <div key={g.nombre}>
              <p className="text-sm font-medium mb-1.5">{g.nombre} <span className="text-xs text-muted-foreground">{g.obligatorio ? '· obligatorio' : '· opcional'}{g.max > 1 ? ` · hasta ${g.max}` : ''}</span></p>
              <div className="flex flex-wrap gap-2">
                {g.opciones.map((op) => {
                  const on = (sel[g.nombre] || []).includes(op.nombre);
                  return (
                    <button key={op.nombre} type="button" onClick={() => { tocar(g, op); setError(''); }}
                      className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>
                      {op.nombre}{Number(op.precio) > 0 ? ` +${formatCurrency(op.precio)}` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {conNota && <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota para la cocina (ej: sin cebolla)" maxLength={120} />}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Button type="button" size="icon" variant="outline" onClick={() => setCant((c) => Math.max(1, c - 1))}><Minus className="h-4 w-4" /></Button>
              <span className="text-xl font-bold w-8 text-center">{cant}</span>
              <Button type="button" size="icon" variant="outline" onClick={() => setCant((c) => Math.min(30, c + 1))}><Plus className="h-4 w-4" /></Button>
            </div>
            <b className="text-lg">{formatCurrency(unit * cant)}</b>
          </div>
          {error && <p className="text-sm text-rose-400">{error}</p>}
        </div>
        <DialogFooter><Button className="w-full h-12" onClick={agregar}>Agregar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
