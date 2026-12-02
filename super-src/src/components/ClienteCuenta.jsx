import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { formatCurrency } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Link2, MessageCircle, Copy, Star, RefreshCw, CheckCircle2 } from 'lucide-react';

// Cuenta del cliente del súper: link para que vea lo que debe y sus puntos, DNI, límite de fiado y puntos.
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
// WhatsApp de Argentina: 2392 123456 → 5492392123456
export const telWa = (t) => {
  let d = String(t || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9')) d = d.slice(1);
  d = d.replace(/^(\d{2,4})15(\d{6,8})$/, '$1$2'); // saca el 15 del celular
  return d.length === 10 ? '549' + d : String(t || '').replace(/\D/g, '');
};

// ---- Configuración de los puntos (solo el dueño)
export function PuntosConfig({ isAdmin }) {
  const [c, setC] = useState(null); const [f, setF] = useState(null); const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  useEffect(() => { llamar('ctaCliPuntosConfig').then((r) => { setC(r); setF(r); }).catch(() => {}); }, []);
  if (!c || !f) return null;
  const guardar = async (cambios) => {
    setError(''); setMsg('');
    try { const r = await llamar('ctaCliPuntosConfig', cambios); setC(r); setF(r); setMsg('Guardado'); setTimeout(() => setMsg(''), 2000); }
    catch (e) { setError(e.message); }
  };
  const devuelve = f.cada > 0 ? (num(f.valor) / num(f.cada)) * 100 : 0;
  const sucio = num(f.cada) !== c.cada || num(f.valor) !== c.valor || num(f.minimo) !== c.minimo;
  if (!isAdmin && !c.activo) return null;
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 mb-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold flex items-center gap-2"><Star className="h-4 w-4 text-amber-500" /> Puntos para los clientes</p>
        {isAdmin && <Switch checked={c.activo} onCheckedChange={(v) => guardar({ activo: v })} />}
      </div>
      {!isAdmin && <p className="text-xs text-muted-foreground mt-1">1 punto cada {formatCurrency(c.cada)} pagados · cada punto vale {formatCurrency(c.valor)} · se usan desde {c.minimo} puntos</p>}
      {isAdmin && c.activo && (
        <>
          <div className="grid grid-cols-3 gap-2 mt-3">
            <div><Label className="text-[11px]">1 punto cada</Label><Input inputMode="decimal" value={f.cada} onChange={(e) => setF({ ...f, cada: e.target.value })} /></div>
            <div><Label className="text-[11px]">Cada punto vale</Label><Input inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} /></div>
            <div><Label className="text-[11px]">Se usan desde</Label><Input inputMode="numeric" value={f.minimo} onChange={(e) => setF({ ...f, minimo: e.target.value })} /></div>
          </div>
          <p className="text-xs text-muted-foreground mt-2">El cliente recupera el <b>{devuelve.toLocaleString('es-AR', { maximumFractionDigits: 2 })}%</b> de lo que paga. Lo que se fía suma recién cuando lo paga.</p>
          {sucio && <Button size="sm" className="mt-2" onClick={() => guardar({ cada: num(f.cada), valor: num(f.valor), minimo: Math.round(num(f.minimo)) })}>Guardar</Button>}
        </>
      )}
      {isAdmin && !c.activo && <p className="text-xs text-muted-foreground mt-1">Apagado. Prendelo para que los clientes sumen puntos en la caja y en el autocobro.</p>}
      {msg && <p className="text-xs text-emerald-500 mt-1">{msg}</p>}
      {error && <p className="text-xs text-rose-500 mt-1">{error}</p>}
    </div>
  );
}

// ---- Ficha del cliente: link, datos, límite y puntos
export function ClienteCuentaDialog({ cuenta, onClose, isAdmin, onCambio }) {
  const [datos, setDatos] = useState(null);
  const [link, setLink] = useState(''); const [copiado, setCopiado] = useState(false);
  const [hist, setHist] = useState([]); const [conf, setConf] = useState(null);
  const [aj, setAj] = useState({ puntos: '', motivo: '' });
  const [error, setError] = useState(''); const [ok, setOk] = useState(''); const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (!cuenta) return;
    setError(''); setOk(''); setLink(''); setCopiado(false); setAj({ puntos: '', motivo: '' });
    setDatos({ dni: cuenta.dni || '', telefono: cuenta.telefono || '', limite: cuenta.limite ? String(cuenta.limite) : '' });
    llamar('ctaCliPuntosHistorial', { id: cuenta.id }).then((r) => setHist(r.movimientos || [])).catch(() => setHist([]));
    llamar('ctaCliPuntosConfig').then(setConf).catch(() => {});
  }, [cuenta?.id]);
  if (!cuenta || !datos) return null;

  const pedirLink = async (nuevo = false) => {
    setError(''); setCargando(true);
    try { const r = await llamar('ctaCliLink', { id: cuenta.id, nuevo }); const l = window.location.origin + r.ruta; setLink(l); if (nuevo) setOk('Listo: el link anterior ya no funciona.'); return l; }
    catch (e) { setError(e.message); return ''; } finally { setCargando(false); }
  };
  const copiar = async () => {
    const l = link || await pedirLink(); if (!l) return;
    try { await navigator.clipboard.writeText(l); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { /* el link queda a la vista para copiarlo a mano */ }
  };
  const mandar = async () => {
    const tel = datos.telefono || cuenta.telefono;
    if (!tel) { setError('Cargá el teléfono del cliente para mandárselo por WhatsApp'); return; }
    const w = window.open('', '_blank'); // se abre ya (en iPhone, si se abre después de esperar, lo bloquea)
    const l = link || await pedirLink();
    if (!l) { w?.close(); return; }
    const txt = `Hola ${String(cuenta.cliente_nombre || '').split(' ')[0]}! Desde este link podés ver tu cuenta${conf?.activo ? ' y tus puntos' : ''} cuando quieras:\n${l}\nEs personal, no lo compartas.`;
    const url = `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(txt)}`;
    if (w) w.location.href = url; else window.location.href = url;
  };
  const guardarDatos = async () => {
    setError(''); setOk('');
    try {
      await llamar('ctaCliDatos', { id: cuenta.id, dni: datos.dni, telefono: datos.telefono, ...(isAdmin && { limite: num(datos.limite) }) });
      setOk('Datos guardados'); onCambio?.();
    } catch (e) { setError(e.message); }
  };
  const ajustar = async () => {
    setError(''); setOk('');
    try {
      const r = await llamar('ctaCliPuntosAjuste', { id: cuenta.id, puntos: Math.round(Number(aj.puntos)), motivo: aj.motivo });
      setHist(r.movimientos || []); setAj({ puntos: '', motivo: '' }); setOk(`Ahora tiene ${r.cuenta.puntos} puntos`); onCambio?.();
    } catch (e) { setError(e.message); }
  };
  const puntos = hist[0]?.saldo ?? cuenta.puntos ?? 0;

  return (
    <Dialog open={!!cuenta} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{cuenta.cliente_nombre}</DialogTitle></DialogHeader>

        <div className="rounded-xl border border-border p-3">
          <p className="text-sm font-semibold flex items-center gap-2"><Link2 className="h-4 w-4" /> Link para el cliente</p>
          <p className="text-xs text-muted-foreground mt-0.5">Desde el celular ve lo que debe, qué se llevó y sus puntos. No necesita usuario ni clave.</p>
          <div className="flex flex-wrap gap-2 mt-2">
            <Button size="sm" className="gap-1.5 bg-emerald-600 hover:bg-emerald-500" onClick={mandar} disabled={cargando}><MessageCircle className="h-4 w-4" /> Mandar por WhatsApp</Button>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={copiar} disabled={cargando}>{copiado ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}{copiado ? 'Copiado' : 'Copiar link'}</Button>
            {isAdmin && <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => { if (confirm('El link que ya tiene el cliente deja de funcionar. ¿Hacer uno nuevo?')) pedirLink(true); }}><RefreshCw className="h-4 w-4" /> Link nuevo</Button>}
          </div>
          {link && <p className="text-[11px] text-muted-foreground break-all mt-2 select-all">{link}</p>}
        </div>

        <div className="rounded-xl border border-border p-3 space-y-2">
          <p className="text-sm font-semibold">Datos</p>
          <div className="grid grid-cols-2 gap-2">
            <div><Label className="text-[11px]">DNI (para los puntos del autocobro)</Label><Input inputMode="numeric" value={datos.dni} onChange={(e) => setDatos({ ...datos, dni: e.target.value })} /></div>
            <div><Label className="text-[11px]">Teléfono</Label><Input inputMode="tel" value={datos.telefono} onChange={(e) => setDatos({ ...datos, telefono: e.target.value })} /></div>
          </div>
          {isAdmin && (
            <div><Label className="text-[11px]">Límite de fiado (vacío = sin límite)</Label><Input inputMode="decimal" value={datos.limite} onChange={(e) => setDatos({ ...datos, limite: e.target.value })} placeholder="$" /></div>
          )}
          {!isAdmin && cuenta.limite > 0 && <p className="text-xs text-muted-foreground">Límite de fiado: {formatCurrency(cuenta.limite)}</p>}
          <Button size="sm" variant="outline" onClick={guardarDatos}>Guardar datos</Button>
        </div>

        {(conf?.activo || puntos > 0) && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
            <p className="text-sm font-semibold flex items-center gap-2"><Star className="h-4 w-4 text-amber-500" /> {puntos} puntos{conf ? ` · valen ${formatCurrency(puntos * conf.valor)}` : ''}</p>
            {hist.length > 0 && (
              <div className="mt-2 text-xs divide-y divide-border max-h-48 overflow-y-auto">
                {hist.map((m, i) => (
                  <div key={i} className="py-1.5 flex justify-between gap-2"><span className="text-muted-foreground">{m.fecha?.slice(8, 10)}/{m.fecha?.slice(5, 7)} · {m.detalle}</span><b className={m.puntos < 0 ? 'text-rose-500' : 'text-emerald-500'}>{m.puntos > 0 ? '+' : ''}{m.puntos}</b></div>
                ))}
              </div>
            )}
            {isAdmin && (
              <div className="grid grid-cols-[5rem_1fr_auto] gap-2 mt-3">
                <Input inputMode="numeric" value={aj.puntos} onChange={(e) => setAj({ ...aj, puntos: e.target.value.replace(/[^\d-]/g, '') })} placeholder="+50 / -20" />
                <Input value={aj.motivo} onChange={(e) => setAj({ ...aj, motivo: e.target.value })} placeholder="Motivo (ej: regalo)" />
                <Button size="sm" variant="outline" onClick={ajustar} disabled={!Number(aj.puntos) || !aj.motivo.trim()}>Corregir</Button>
              </div>
            )}
          </div>
        )}

        {error && <p className="text-sm text-rose-500">{error}</p>}
        {ok && <p className="text-sm text-emerald-500">{ok}</p>}
        {cargando && <Loader2 className="h-4 w-4 animate-spin" />}
      </DialogContent>
    </Dialog>
  );
}
