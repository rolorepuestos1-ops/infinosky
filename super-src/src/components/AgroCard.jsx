import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { a } from '@/lib/agro';
import { FlaskConical, Loader2 } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';

// Datos que salen en el remito, depósitos, numeración y alertas de vencimiento
export default function AgroCard() {
  const [c, setC] = useState(null);
  const [deps, setDeps] = useState('');
  const [msg, setMsg] = useState('');
  const [trab, setTrab] = useState(false);
  const aplicar = (r) => { setC(r.conf || r); setDeps((r.conf || r).depositos.join('\n')); };
  useEffect(() => { a('agroDatos').then(aplicar).catch((e) => setMsg('❌ ' + e.message)); }, []);
  const e = (k, v) => setC({ ...c, empresa: { ...c.empresa, [k]: v } });
  const guardar = async () => {
    setTrab(true); setMsg('');
    try { aplicar(await a('agroConfig', { empresa: c.empresa, depositos: deps.split('\n'), pv: c.pv, proximo: c.proximo, dias_vto: c.dias_vto })); setMsg('✅ Guardado'); } catch (x) { setMsg('❌ ' + x.message); }
    setTrab(false);
  };
  const demo = async (accion) => {
    if (accion === 'borrar' && !window.confirm('Se borran TODOS los productos, lotes, remitos, ingresos, clientes y envases del depósito. ¿Seguir?')) return;
    setTrab(true); setMsg('');
    try { await a('agroDemo', { accion }); aplicar(await a('agroDatos')); setMsg(accion === 'borrar' ? '✅ Depósito vacío, listo para cargar lo real.' : '✅ Datos de ejemplo cargados.'); } catch (x) { setMsg('❌ ' + x.message); }
    setTrab(false);
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><FlaskConical className="h-4 w-4 text-primary" /> Depósito de agroquímicos</h3>
      <p className="text-sm text-muted-foreground mb-4">Lo que sale impreso en el remito, los depósitos y la numeración.</p>
      {!c ? (msg ? <p className="text-sm">{msg}</p> : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2"><label className={lbl}>Razón social</label><Input value={c.empresa.razon_social} onChange={(x) => e('razon_social', x.target.value)} /></div>
            <div><label className={lbl}>CUIT</label><Input value={c.empresa.cuit} onChange={(x) => e('cuit', x.target.value)} /></div>
            <div><label className={lbl}>Registro de expendedor / depósito</label><Input value={c.empresa.registro} onChange={(x) => e('registro', x.target.value)} /></div>
            <div><label className={lbl}>Domicilio</label><Input value={c.empresa.domicilio} onChange={(x) => e('domicilio', x.target.value)} /></div>
            <div><label className={lbl}>Localidad</label><Input value={c.empresa.localidad} onChange={(x) => e('localidad', x.target.value)} /></div>
            <div><label className={lbl}>Responsable técnico</label><Input value={c.empresa.responsable} onChange={(x) => e('responsable', x.target.value)} /></div>
            <div><label className={lbl}>Matrícula</label><Input value={c.empresa.matricula} onChange={(x) => e('matricula', x.target.value)} /></div>
          </div>
          <div><label className={lbl}>Depósitos (uno por renglón)</label><textarea value={deps} onChange={(x) => setDeps(x.target.value)} rows={3} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" /></div>
          <div className="grid grid-cols-3 gap-2">
            <div><label className={lbl}>Punto de remito</label><Input value={c.pv} onChange={(x) => setC({ ...c, pv: x.target.value.replace(/\D/g, '') })} inputMode="numeric" /></div>
            <div><label className={lbl}>Próximo número</label><Input value={c.proximo} onChange={(x) => setC({ ...c, proximo: x.target.value.replace(/\D/g, '') })} inputMode="numeric" /></div>
            <div><label className={lbl}>Avisar vencimiento (días antes)</label><Input value={c.dias_vto} onChange={(x) => setC({ ...c, dias_vto: x.target.value.replace(/\D/g, '') })} inputMode="numeric" /></div>
          </div>
          <Button className="w-full" onClick={guardar} disabled={trab}>{trab ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button size="sm" variant="outline" onClick={() => demo('cargar')} disabled={trab}>Cargar datos de ejemplo</Button>
            <Button size="sm" variant="ghost" className="text-rose-400" onClick={() => demo('borrar')} disabled={trab}>Borrar todo el depósito</Button>
          </div>
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
