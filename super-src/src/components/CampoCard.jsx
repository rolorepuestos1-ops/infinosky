import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { c } from '@/lib/campo';
import { Sprout, Loader2 } from 'lucide-react';

// Nombre del productor, campaña en curso y datos de ejemplo
export default function CampoCard() {
  const [f, setF] = useState(null); const [msg, setMsg] = useState(''); const [trab, setTrab] = useState(false);
  useEffect(() => { c('campoDatos').then((r) => setF(r.conf)).catch((e) => setMsg('❌ ' + e.message)); }, []);
  const guardar = async () => { setTrab(true); try { setF(await c('campoConfig', f)); setMsg('✅ Guardado'); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false); };
  const demo = async (accion) => {
    if (accion === 'borrar' && !window.confirm('Se borran todos los campos, lotes, insumos y anotaciones. ¿Seguir?')) return;
    setTrab(true); try { await c('campoDemo', { accion }); setMsg(accion === 'borrar' ? '✅ Libreta vacía, lista para cargar lo real.' : '✅ Datos de ejemplo cargados.'); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false);
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-4"><Sprout className="h-4 w-4 text-emerald-400" /> Libreta de campo</h3>
      {!f ? (msg ? <p className="text-sm">{msg}</p> : <Loader2 className="h-5 w-5 animate-spin" />) : (
        <div className="space-y-3">
          <div><label className="text-xs text-muted-foreground mb-1 block">Productor o empresa</label><Input value={f.productor} onChange={(e) => setF({ ...f, productor: e.target.value })} /></div>
          <div><label className="text-xs text-muted-foreground mb-1 block">Campaña en curso</label><Input value={f.campana} onChange={(e) => setF({ ...f, campana: e.target.value })} placeholder="2026/27" /></div>
          <Button className="w-full" onClick={guardar} disabled={trab}>Guardar</Button>
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button size="sm" variant="outline" onClick={() => demo('cargar')} disabled={trab}>Cargar datos de ejemplo</Button>
            <Button size="sm" variant="ghost" className="text-rose-400" onClick={() => demo('borrar')} disabled={trab}>Borrar todo</Button>
          </div>
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
