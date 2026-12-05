import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { k } from '@/lib/coord';
import { ShoppingCart, Plus, Trash2 } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';

// Configuración de compras: desde qué monto aprueba el dueño, quiénes compran y los lugares de la empresa
export default function CoordCard() {
  const [d, setD] = useState(null);
  const [m, setM] = useState({ ars: '', usd: '' });
  const [nuevo, setNuevo] = useState('');
  const [msg, setMsg] = useState('');
  const cargar = () => k('coordDatos').then((x) => { setD(x); setM({ ars: x.conf.monto_aprobacion, usd: x.conf.monto_aprobacion_usd }); }).catch((e) => setMsg('❌ ' + e.message));
  useEffect(() => { cargar(); }, []);
  if (!d) return null;
  const hacer = async (f, ok) => { setMsg(''); try { await f(); if (ok) setMsg(ok); cargar(); } catch (e) { setMsg('❌ ' + e.message); } };
  const comp = d.conf.compradores || [];
  return (
    <div className="bg-card border border-border rounded-xl p-5 space-y-4">
      <h3 className="font-semibold flex items-center gap-2"><ShoppingCart className="h-4 w-4 text-primary" /> Compras</h3>
      <div>
        <p className="text-sm font-medium mb-1">Aprobación del dueño</p>
        <p className="text-xs text-muted-foreground mb-2">Las compras desde este monto (o sin monto) te llegan para aprobar. Las que arma el dueño no necesitan aprobación.</p>
        <div className="grid grid-cols-2 gap-2">
          <div><label className={lbl}>Desde $ (pesos)</label><Input value={m.ars} onChange={(e) => setM({ ...m, ars: e.target.value })} inputMode="decimal" className="h-11" /></div>
          <div><label className={lbl}>Desde US$ (dólares)</label><Input value={m.usd} onChange={(e) => setM({ ...m, usd: e.target.value })} inputMode="decimal" className="h-11" /></div>
        </div>
        <Button size="sm" className="mt-2" onClick={() => hacer(() => k('coordConfig', { monto_aprobacion: m.ars, monto_aprobacion_usd: m.usd }), 'Guardado.')}>Guardar montos</Button>
      </div>
      <div>
        <p className="text-sm font-medium mb-1">Quiénes compran</p>
        <p className="text-xs text-muted-foreground mb-2">Reciben los pedidos y arman las compras. El dueño siempre puede. Si no marcás a nadie, los pedidos le llegan al dueño.</p>
        <div className="space-y-2">{d.usuarios.filter((u) => u.role !== 'admin').map((u) => (
          <label key={u.id} className="flex items-center justify-between gap-2 text-sm"><span>{u.nombre}</span><Switch checked={comp.includes(u.id)} onCheckedChange={(v) => hacer(() => k('coordConfig', { compradores: v ? [...comp, u.id] : comp.filter((x) => x !== u.id) }))} /></label>
        ))}{!d.usuarios.filter((u) => u.role !== 'admin').length && <p className="text-xs text-muted-foreground">Invitá primero al comprador desde "Invitar usuario" (como Empleado) y después marcalo acá.</p>}</div>
      </div>
      <div>
        <p className="text-sm font-medium mb-1">Lugares de la empresa</p>
        <p className="text-xs text-muted-foreground mb-2">Campos, obras, sucursales, depósitos… Se crean solos cuando alguien pide "para el campo norte", o cargalos acá.</p>
        <div className="flex flex-wrap gap-2 mb-2">{d.lugares.map((l) => <span key={l.id} className="text-sm rounded-full border border-border px-3 py-1 flex items-center gap-1">{l.nombre}<button title="Borrar" onClick={() => hacer(() => k('coordLugarBorrar', { id: l.id }))}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button></span>)}</div>
        <div className="flex gap-2"><Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Ej: Campo Norte" className="h-10" /><Button size="sm" variant="outline" onClick={() => hacer(async () => { await k('coordLugarGuardar', { nombre: nuevo }); setNuevo(''); })}><Plus className="h-4 w-4" /> Agregar</Button></div>
      </div>
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}
