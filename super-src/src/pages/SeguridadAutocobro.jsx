import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { Loader2, ShieldCheck, Camera, AlertTriangle, CheckCircle2, Image as ImageIcon } from 'lucide-react';
import { CAM_SEG } from '@/components/autocobro/SeguridadCamara';

// Panel del dueño: activar o no cada control, elegir la cámara de control de este equipo y revisar las compras.
function Opcion({ titulo, texto, valor, onCambio, deshabilitada }) {
  return (
    <div className="flex items-start justify-between gap-3 py-3 border-b border-border/60 last:border-0">
      <div className="min-w-0"><p className="font-semibold">{titulo}</p><p className="text-xs text-muted-foreground">{texto}</p></div>
      <Switch checked={valor} onCheckedChange={onCambio} disabled={deshabilitada} />
    </div>
  );
}

export default function SeguridadAutocobro() {
  const [conf, setConf] = useState(null);
  const [datos, setDatos] = useState(null);
  const [soloRevisar, setSoloRevisar] = useState(true);
  const [dias, setDias] = useState(7);
  const [foto, setFoto] = useState(null);
  const [error, setError] = useState('');
  const [camaras, setCamaras] = useState([]);
  const [camara, setCamara] = useState(() => { try { return localStorage.getItem(CAM_SEG) || ''; } catch { return ''; } });
  const vista = useRef(null); const vistaStream = useRef(null);

  const cargar = async () => {
    try {
      const [c, l] = await Promise.all([base44.functions.invoke('segConfig', {}), base44.functions.invoke('segLista', { dias, solo_revisar: soloRevisar })]);
      setConf(c.data); setDatos(l.data);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { cargar(); }, [dias, soloRevisar]);

  const cambiar = async (k, v) => {
    setError('');
    try { const r = await base44.functions.invoke('segConfig', { [k]: v }); setConf(r.data); } catch (e) { setError(e.message); cargar(); }
  };

  // Cámara de control de ESTE equipo (el del autocobro)
  const buscarCamaras = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop());
      const l = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      setCamaras(l);
    } catch { setError('No se pudo acceder a las cámaras de este equipo.'); }
  };
  useEffect(() => {
    if (!camaras.length) return undefined;
    let vivo = true;
    (async () => {
      vistaStream.current?.getTracks().forEach((t) => t.stop());
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: camara ? { deviceId: { exact: camara } } : { facingMode: 'environment' } });
        if (!vivo) { s.getTracks().forEach((t) => t.stop()); return; }
        vistaStream.current = s; if (vista.current) { vista.current.srcObject = s; vista.current.play().catch(() => {}); }
      } catch { /* */ }
    })();
    return () => { vivo = false; vistaStream.current?.getTracks().forEach((t) => t.stop()); };
  }, [camara, camaras.length]);
  const elegirCamara = (id) => { setCamara(id); try { localStorage.setItem(CAM_SEG, id); } catch { /* */ } };

  const verFoto = async (c) => {
    setFoto({ compra: c, imagen: null });
    try { const r = await base44.functions.invoke('segFotoVer', { order_id: c.order_id }); setFoto({ compra: c, imagen: r.data.imagen }); }
    catch (e) { setFoto({ compra: c, imagen: null, error: e.message }); }
  };
  const marcar = async (c, estado) => {
    try { await base44.functions.invoke('segMarcar', { order_id: c.order_id, estado }); setFoto(null); cargar(); } catch (e) { alert(e.message); }
  };

  const R = datos?.resumen;
  return (
    <div>
      <PageHeader title="Seguridad del autocobro" subtitle="Controles opcionales: el dueño elige cuáles usar" />
      {error && <p className="text-sm text-rose-400 mb-3">{error}</p>}

      <div className="rounded-xl border border-border bg-card p-4 mb-4">
        <p className="font-semibold flex items-center gap-2 mb-1"><ShieldCheck className="h-4 w-4 text-primary" /> Controles</p>
        {!conf ? <Loader2 className="h-5 w-5 animate-spin" /> : (<>
          <Opcion titulo="Foto de cada compra" texto="Al pagar, la cámara de control saca una foto de la zona de embolsado y queda guardada con la venta (60 días)." valor={conf.foto} onCambio={(v) => cambiar('foto', v)} />
          <Opcion titulo="Revisión con IA" texto={conf.ia_disponible ? 'La IA compara la foto con el ticket y te marca las compras donde ve productos sin pagar. Tiene un costo chico por foto.' : 'Primero activá la IA en Configuración.'}
            valor={conf.ia} onCambio={(v) => cambiar('ia', v)} deshabilitada={!conf.foto || !conf.ia_disponible} />
          <Opcion titulo="Aviso de producto sin escanear" texto='Si la cámara ve que pasa un producto y el lector no lee nada, la pantalla le dice al cliente "¿Te olvidaste de escanear algo?".' valor={conf.aviso} onCambio={(v) => cambiar('aviso', v)} />
          {(conf.foto || conf.aviso) && <p className="text-[11px] text-amber-400 mt-2">Poné un cartel visible: "Este autocobro registra imágenes por seguridad". La pantalla también lo avisa.</p>}
        </>)}
      </div>

      {conf && (conf.foto || conf.aviso) && (
        <div className="rounded-xl border border-border bg-card p-4 mb-4">
          <p className="font-semibold flex items-center gap-2 mb-1"><Camera className="h-4 w-4 text-primary" /> Cámara de control de este equipo</p>
          <p className="text-xs text-muted-foreground mb-2">Hacelo desde el equipo del autocobro. Elegí la cámara que mira desde arriba la zona donde se escanea y embolsa (no la de la cara).</p>
          {!camaras.length ? <Button variant="outline" onClick={buscarCamaras}>Ver las cámaras de este equipo</Button> : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {camaras.map((c, i) => (
                  <button key={c.deviceId} onClick={() => elegirCamara(c.deviceId)} className={`text-xs px-3 py-1.5 rounded-lg border ${camara === c.deviceId ? 'bg-primary text-primary-foreground border-primary' : 'border-border'}`}>{c.label || `Cámara ${i + 1}`}</button>
                ))}
              </div>
              <video ref={vista} className="w-full max-w-md rounded-lg bg-black aspect-video object-cover" muted playsInline autoPlay />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Button size="sm" variant={soloRevisar ? 'default' : 'outline'} onClick={() => setSoloRevisar(true)}>Para revisar</Button>
        <Button size="sm" variant={!soloRevisar ? 'default' : 'outline'} onClick={() => setSoloRevisar(false)}>Todas las compras</Button>
        <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
          <option value={1}>Hoy</option><option value={7}>7 días</option><option value={30}>30 días</option>
        </select>
        {R && <span className="text-xs text-muted-foreground">{R.compras} compras · {R.revisar} para revisar · {R.avisos} avisos de producto sin escanear</span>}
      </div>

      {!datos ? <Loader2 className="h-6 w-6 animate-spin" /> : datos.compras.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{soloRevisar ? 'No hay compras para revisar. 👍' : 'No hay compras del autocobro en estas fechas.'}</div>
      ) : (
        <div className="space-y-2">
          {datos.compras.map((c) => {
            const rev = c.revision?.estado; const marcada = rev === 'revisar' && !c.revisado;
            return (
              <div key={c.order_id} className={`rounded-xl border p-3 min-w-0 ${marcada ? 'border-rose-500/50 bg-rose-500/5' : 'border-border bg-card'}`}>
                <div className="flex flex-wrap justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{formatCurrency(c.total)} <span className="text-xs text-muted-foreground font-normal">· {new Date(c.fecha).toLocaleString('es-AR')}{c.cliente ? ` · ${c.cliente}` : ''}</span></p>
                    <p className="text-xs text-muted-foreground break-words">{c.lineas.map((l) => `${l.cantidad} × ${l.nombre}`).join(' · ')}</p>
                  </div>
                  <div className="flex gap-1.5 items-start">
                    {c.foto && <Button size="sm" variant="outline" className="gap-1" onClick={() => verFoto(c)}><ImageIcon className="h-3.5 w-3.5" /> Foto</Button>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2 text-[11px]">
                  {marcada && <span className="rounded-full px-2 py-0.5 bg-rose-500/15 text-rose-400 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> La IA vio: {(c.revision.diferencias || []).join(', ') || c.revision.observacion}</span>}
                  {rev === 'ok' && <span className="rounded-full px-2 py-0.5 bg-emerald-500/15 text-emerald-400">IA: coincide con el ticket</span>}
                  {rev === 'pendiente' && <span className="rounded-full px-2 py-0.5 bg-muted text-muted-foreground">IA revisando…</span>}
                  {c.avisos > 0 && <span className="rounded-full px-2 py-0.5 bg-amber-500/15 text-amber-400">{c.avisos} {c.avisos === 1 ? 'aviso' : 'avisos'} de producto sin escanear</span>}
                  {c.revisado && <span className={`rounded-full px-2 py-0.5 ${c.revisado.estado === 'problema' ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'}`}>Revisado: {c.revisado.estado === 'problema' ? 'había un problema' : 'estaba bien'}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!foto} onOpenChange={(o) => !o && setFoto(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Foto de la compra</DialogTitle></DialogHeader>
          {foto?.error ? <p className="text-sm text-rose-400">{foto.error}</p> : !foto?.imagen ? <Loader2 className="h-6 w-6 animate-spin" /> : <img src={foto.imagen} alt="Zona de embolsado al pagar" className="w-full rounded-lg" />}
          {foto?.compra && (<>
            <p className="text-xs text-muted-foreground break-words">Ticket: {foto.compra.lineas.map((l) => `${l.cantidad} × ${l.nombre}`).join(' · ')}</p>
            {foto.compra.revision?.vistos?.length > 0 && <p className="text-xs text-muted-foreground break-words">La IA vio: {foto.compra.revision.vistos.join(', ')}</p>}
            <div className="flex gap-2 justify-end">
              <Button variant="outline" className="gap-1" onClick={() => marcar(foto.compra, 'ok')}><CheckCircle2 className="h-4 w-4" /> Estaba bien</Button>
              <Button variant="outline" className="gap-1 text-rose-400" onClick={() => marcar(foto.compra, 'problema')}><AlertTriangle className="h-4 w-4" /> Había un problema</Button>
            </div>
          </>)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
