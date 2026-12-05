import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/AuthContext';
import { g } from '@/lib/gastro';
import { dibujarQR } from '@/lib/qr';
import { UtensilsCrossed, Store, Loader2, Plus, Trash2, Printer, Copy, RefreshCw } from 'lucide-react';

// Hoja A4 con el QR de cada mesa (para plastificar o poner en un portacartel)
async function imprimirQRs(mesas, nombre) {
  const base = window.location.origin + '/carta?m=';
  const tarjetas = [];
  for (const m of mesas) tarjetas.push(`<div class="t"><p class="n">${nombre ? nombre.replace(/</g, '') : ''}</p><img src="${await dibujarQR(base + m.token, 400)}"><p class="m">Mesa ${String(m.nombre).replace(/</g, '')}</p><p class="s">Escaneá para ver la carta, pedir o llamar al mozo</p></div>`);
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const d = f.contentWindow.document;
  d.open(); d.write(`<html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;margin:0}
.g{display:grid;grid-template-columns:1fr 1fr;gap:8mm}.t{border:1px dashed #999;border-radius:6mm;padding:6mm;text-align:center;break-inside:avoid}
img{width:55mm;height:55mm}.n{font-size:13pt;margin:0 0 2mm;font-weight:bold}.m{font-size:22pt;font-weight:bold;margin:2mm 0}.s{font-size:10pt;margin:0;color:#333}</style></head><body><div class="g">${tarjetas.join('')}</div></body></html>`); d.close();
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* */ } setTimeout(() => f.remove(), 60000); }, 500);
}

export default function GastroCard() {
  const { user, actualizarUsuario } = useAuth();
  const fijo = !!user?.rubro_fijo;
  const [d, setD] = useState(null);
  const [mesas, setMesas] = useState([]);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [cuantas, setCuantas] = useState('10');

  const aplicar = (r) => { setD(r); setMesas(r.mesas); setF({ propinas: r.conf.propinas.join(', '), carta_pedir: r.conf.carta_pedir, carta_llamar: r.conf.carta_llamar, anular_minutos: String(r.conf.anular_minutos), demora_alerta: String(r.conf.demora_alerta) }); };
  useEffect(() => { g('gastroConfig').then(aplicar).catch((e) => setMsg('❌ ' + e.message)); }, []);
  const guardar = async (extra = {}) => {
    setGuardando(true); setMsg('');
    try {
      const r = await g('gastroConfig', { guardar: true, mesas, propinas: f.propinas.split(/[,\s]+/).filter(Boolean).map(Number), carta_pedir: f.carta_pedir, carta_llamar: f.carta_llamar,
        anular_minutos: Number(f.anular_minutos), demora_alerta: Number(f.demora_alerta), ...extra });
      aplicar(r); actualizarUsuario?.({ rubro: r.rubro }); setMsg('✅ Guardado');
    } catch (e) { setMsg('❌ ' + e.message); }
    setGuardando(false);
  };
  const agregar = () => {
    const n = Math.max(1, Math.min(60, Number(cuantas) || 1));
    const usados = new Set(mesas.map((m) => String(m.nombre)));
    const nuevas = []; let i = 1;
    while (nuevas.length < n) { if (!usados.has(String(i))) nuevas.push({ nombre: String(i), zona: 'Salón' }); i++; }
    setMesas([...mesas, ...nuevas]);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><UtensilsCrossed className="h-4 w-4 text-primary" /> {fijo ? 'Mesas, cocina y carta QR' : 'Tipo de negocio'}</h3>
      <p className="text-sm text-muted-foreground mb-4">{fijo ? 'Las mesas del local, las propinas, el aviso de demora en cocina y la carta QR.' : 'Elegí si el sistema trabaja como supermercado o como bar / restaurante (mesas, cocina, carta QR y propinas).'}</p>
      {!d || !f ? (msg ? <p className="text-sm">{msg}</p> : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />) : (
        <div className="space-y-4">
          {!fijo && <div className="grid grid-cols-2 gap-2">
            {[['super', 'Supermercado', Store], ['gastro', 'Bar o restaurante', UtensilsCrossed]].map(([k, l, I]) => (
              <button key={k} onClick={() => guardar({ rubro: k })} className={`rounded-xl border p-3 text-sm flex flex-col items-center gap-1 ${d.rubro === k ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}><I className="h-5 w-5" />{l}</button>
            ))}
          </div>}
          {d.rubro === 'gastro' && <>
            <div className={`space-y-2 ${fijo ? '' : 'border-t border-border pt-4'}`}>
              <p className="text-sm font-medium">Mesas ({mesas.length})</p>
              <div className="max-h-64 overflow-y-auto space-y-1.5">
                {mesas.map((m, i) => (
                  <div key={m.id || 'n' + i} className="flex gap-2">
                    <Input value={m.nombre} onChange={(e) => setMesas(mesas.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} className="w-24" placeholder="Nombre" />
                    <Input value={m.zona} onChange={(e) => setMesas(mesas.map((x, j) => (j === i ? { ...x, zona: e.target.value } : x)))} className="flex-1" placeholder="Zona (Salón, Vereda…)" />
                    {m.token && <Button size="icon" variant="ghost" title="Cambiar el QR de esta mesa" onClick={() => { if (window.confirm(`¿Cambiar el QR de la mesa ${m.nombre}? El impreso deja de andar.`)) guardar({ qr_nuevo: m.id }); }}><RefreshCw className="h-4 w-4" /></Button>}
                    <Button size="icon" variant="ghost" onClick={() => setMesas(mesas.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Input value={cuantas} onChange={(e) => setCuantas(e.target.value)} inputMode="numeric" className="w-20" />
                <Button variant="outline" onClick={agregar}><Plus className="h-4 w-4" /> Agregar mesas</Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-border pt-4">
              <div><p className="text-xs text-muted-foreground mb-1">Propinas sugeridas (%)</p><Input value={f.propinas} onChange={(e) => setF({ ...f, propinas: e.target.value })} placeholder="0, 10, 15" /></div>
              <div><p className="text-xs text-muted-foreground mb-1">Aviso de demora en cocina (min)</p><Input value={f.demora_alerta} onChange={(e) => setF({ ...f, demora_alerta: e.target.value })} inputMode="numeric" /></div>
              <div className="col-span-2"><p className="text-xs text-muted-foreground mb-1">Minutos que tiene el mozo para anular un error de carga (después, solo el dueño)</p><Input value={f.anular_minutos} onChange={(e) => setF({ ...f, anular_minutos: e.target.value })} inputMode="numeric" className="w-24" /></div>
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-sm font-medium">Carta QR en las mesas</p>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.carta_llamar} onChange={(e) => setF({ ...f, carta_llamar: e.target.checked })} className="h-4 w-4" /> El cliente puede llamar al mozo y pedir la cuenta</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.carta_pedir} onChange={(e) => setF({ ...f, carta_pedir: e.target.checked })} className="h-4 w-4" /> El cliente puede pedir desde el celular (el mozo lo confirma)</label>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={!d.mesas.length} onClick={() => imprimirQRs(d.mesas, '')}><Printer className="h-4 w-4" /> Imprimir QR de las mesas</Button>
                <Button variant="outline" size="sm" onClick={async () => { const u = window.location.origin + '/carta'; try { await navigator.clipboard.writeText(u); setMsg('✅ Link copiado: ' + u); } catch { window.prompt('Link de la carta:', u); } }}><Copy className="h-4 w-4" /> Link de la carta (redes)</Button>
              </div>
              {mesas.some((m) => !m.token) && <p className="text-xs text-amber-400">Guardá para generar el QR de las mesas nuevas.</p>}
            </div>
            <Button className="w-full" onClick={() => guardar()} disabled={guardando}>{guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}</Button>
          </>}
          {msg && <p className="text-sm break-all">{msg}</p>}
        </div>
      )}
    </div>
  );
}
