import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import MoneyInput from '@/components/MoneyInput';
import { marca } from '@/lib/rubro';
import {
  Video, RotateCcw, Loader2, Share2, Download, Copy, ExternalLink, Globe, EyeOff, Clapperboard, ChevronDown, Save,
} from 'lucide-react';
import {
  armarVideo, subirVideo, datosDelVehiculo, formatoSoportado, whatsappVisible,
  muestrearVideo, armarPartes, partesSinIA,
} from '@/lib/videoAuto';

const datosDe = (v = {}) => ({
  tipo: v.tipo || 'auto',
  marca: v.marca || '',
  modelo: v.modelo || '',
  anio: v.anio ? String(v.anio) : '',
  kilometros: v.kilometros ? String(v.kilometros) : '',
  color: v.color || '',
  patente: v.patente || '',
  precio_venta: v.precio_venta || '',
});

// Lo que se guarda en Stock a partir del formulario (los vacíos no pisan nada)
const camposVehiculo = (d) => {
  const marca = d.marca.trim();
  const modelo = d.modelo.trim();
  return {
    tipo: d.tipo || 'auto',
    marca,
    modelo,
    anio: d.anio ? Number(d.anio) : null,
    kilometros: d.kilometros ? Number(d.kilometros) : null,
    color: d.color.trim() || null,
    patente: d.patente.trim().toUpperCase(),
    precio_venta: Number(d.precio_venta) || 0,
    sin_datos: !marca && !modelo,
  };
};

// Video del vehículo para el cliente. Se filma TODO en un solo video, la IA elige las partes
// (frente, lateral, interior, tablero, motor…) y el celular lo arma con logo, cartel de cada parte,
// precio y WhatsApp. Se puede hacer SIN cargar el vehículo: los datos son opcionales y se completan
// cuando quieras (antes de armar, después de armar o más adelante). Se publica en super.infinosky.com/autos
export default function VideoVehiculoDialog({ vehiculo, open, onOpenChange, isAdmin, onGuardado }) {
  const [id, setId] = useState(null); // null = video rápido, todavía sin vehículo guardado
  const [datos, setDatos] = useState(datosDe());
  const [verDatos, setVerDatos] = useState(false);
  const [sonido, setSonido] = useState(true);
  const [estado, setEstado] = useState('');
  const [partes, setPartes] = useState([]);
  const [sinIA, setSinIA] = useState(''); // motivo por el que no se pudo usar la IA
  const [comentario, setComentario] = useState('');
  const [mostrarPrecio, setMostrarPrecio] = useState(true);
  const [whatsapp, setWhatsapp] = useState('');
  const [waGuardado, setWaGuardado] = useState('');
  const [fase, setFase] = useState('inicio'); // inicio | cargar | analizando | armando | listo | subiendo
  const [avance, setAvance] = useState(0);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const [aviso, setAviso] = useState('');
  const [guardando, setGuardando] = useState(false);
  const inputRef = useRef(null);
  const lienzoRef = useRef(null);
  const audioRef = useRef(null);
  const clipsRef = useRef(null); // las partes elegidas del último video (para rearmar sin volver a usar la IA)
  const creadoRef = useRef(null); // id del vehículo que se acaba de crear desde un video rápido

  const ocupado = fase === 'analizando' || fase === 'armando' || fase === 'subiendo' || guardando;
  const link = id ? `${window.location.origin}/autos/?v=${id}` : '';
  const titulo = `${datos.marca} ${datos.modelo}`.trim();
  const esMoto = datos.tipo === 'moto';
  const tieneVideo = !!vehiculo?.video_url;

  useEffect(() => {
    if (!open || !vehiculo) return;
    // el video rápido recién se guardó: se queda en la misma pantalla, ya con el vehículo creado
    if (vehiculo.id && vehiculo.id === creadoRef.current) { creadoRef.current = null; setFase(vehiculo.video_url ? 'inicio' : fase); return; }
    setId(vehiculo.id || null);
    setDatos(datosDe(vehiculo));
    setVerDatos(!vehiculo.id ? false : !!vehiculo.sin_datos);
    setSonido(true);
    setPartes([]);
    setSinIA('');
    clipsRef.current = null;
    setComentario(vehiculo.video_comentario || '');
    setMostrarPrecio(vehiculo.video_mostrar_precio !== false);
    setFase(vehiculo.video_url ? 'inicio' : 'cargar');
    setAvance(0);
    setError('');
    setAviso('');
    setResultado(null);
    base44.functions.invoke('autosAjustes', {})
      .then((r) => { const w = whatsappVisible(r.data?.whatsapp); setWhatsapp(w); setWaGuardado(w); })
      .catch(() => {});
  }, [open, vehiculo?.id]);

  useEffect(() => () => { if (resultado?.url) URL.revokeObjectURL(resultado.url); }, [resultado]);
  useEffect(() => () => { try { audioRef.current?.close(); } catch { /* nada */ } }, []);

  const cerrar = (v) => { if (!ocupado) onOpenChange(v); };
  const avisar = (t) => { setAviso(t); setTimeout(() => setAviso(''), 3000); };

  // El sonido del motor necesita el permiso del toque: se prepara en el toque, antes de esperar nada
  const prepararSonido = () => {
    try { audioRef.current?.close(); } catch { /* nada */ }
    audioRef.current = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { audioRef.current = new AC(); audioRef.current.resume?.(); }
    } catch { audioRef.current = null; }
  };

  const elegir = () => {
    prepararSonido();
    if (inputRef.current) { inputRef.current.value = ''; inputRef.current.click(); }
  };

  const alElegir = (e) => {
    const file = e.target.files?.[0];
    if (file) procesar(file);
  };

  const datosVideo = () => datosDelVehiculo(
    { ...datos, anio: datos.anio, kilometros: Number(datos.kilometros) || 0, precio_venta: Number(datos.precio_venta) || 0 },
    { mostrarPrecio, comentario, whatsapp: waGuardado || whatsapp },
  );

  const armar = async (clips) => {
    if (!clips.some((c) => c.sonido)) { try { audioRef.current?.close(); } catch { /* nada */ } audioRef.current = null; }
    setFase('armando');
    setAvance(0);
    const r = await armarVideo({
      clips,
      datos: datosVideo(),
      lienzo: lienzoRef.current,
      onAvance: setAvance,
      audio: clips.some((c) => c.sonido) ? audioRef.current : null,
    });
    audioRef.current = null;
    setResultado((ant) => { if (ant?.url) URL.revokeObjectURL(ant.url); return { ...r, url: URL.createObjectURL(r.blob) }; });
    setFase('listo');
  };

  const procesar = async (file) => {
    setError('');
    setFase('analizando');
    setAvance(0);
    try {
      // 1) mirar el video
      setEstado('Mirando el video…');
      const m = await muestrearVideo(file, { onAvance: (x) => setAvance(x * 0.5) });
      // 2) la IA dice qué muestra cada momento
      let clips = [];
      let motivo = '';
      try {
        setEstado('Preparando las imágenes para la IA…');
        setAvance(0.55);
        const hojas = [];
        for (const [i, b] of m.hojas.entries()) {
          const up = await base44.integrations.Core.UploadFile({ file: new File([b], `hoja${i + 1}.jpg`, { type: 'image/jpeg' }) });
          hojas.push(up.file_url);
        }
        setEstado('La IA está eligiendo las mejores partes…');
        setAvance(0.65);
        const r = await base44.functions.invoke('videoAutoAnalizar', { hojas, n: m.n, tipo: id ? datos.tipo : '' }, { fondo: true });
        clips = armarPartes(m.dur, m.paso, r.data?.cuadros || []);
        if (!clips.length) motivo = 'la IA no encontró partes claras del vehículo en el video';
        // si la IA leyó los kilómetros y no estaban cargados, se completan
        if (r.data?.km && !datos.kilometros) setDatos((d) => ({ ...d, kilometros: String(r.data.km) }));
      } catch (er) {
        console.warn(er);
        motivo = er?.message || 'error desconocido';
      }
      if (!clips.length) clips = partesSinIA(m.dur);
      clips = clips.map((c) => ({ ...c, file }));
      clipsRef.current = clips;
      setSinIA(motivo);
      setPartes(clips.map((c) => c.titulo).filter(Boolean));
      // 3) armar el video final
      await armar(clips.map((c) => ({ ...c, sonido: c.sonido && sonido })));
    } catch (er) {
      setError(er.message || 'No se pudo armar el video');
      setFase(resultado ? 'listo' : 'cargar');
    }
  };

  // Volver a armar con los datos nuevos (no se vuelve a usar la IA)
  const rearmar = async () => {
    if (!clipsRef.current) { setFase('cargar'); return; }
    setError('');
    prepararSonido();
    try { await armar(clipsRef.current.map((c) => ({ ...c, sonido: c.sonido && sonido }))); }
    catch (er) { setError(er.message || 'No se pudo armar el video'); setFase('listo'); }
  };

  const nombreArchivo = () => `${titulo || 'vehiculo'} ${datos.anio || ''}`.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-');

  const compartirVideo = async () => {
    if (!resultado) return;
    const file = new File([resultado.blob], `${nombreArchivo()}.${resultado.ext}`, { type: resultado.tipo });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: titulo || marca() }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    descargar();
  };

  const descargar = () => {
    if (!resultado) return;
    const a = document.createElement('a');
    a.href = resultado.url;
    a.download = `${nombreArchivo()}.${resultado.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const copiarLink = async () => {
    try { await navigator.clipboard.writeText(link); avisar('Link copiado'); }
    catch { window.prompt('Copiá el link:', link); }
  };

  const compartirLink = async () => {
    const texto = titulo ? `${titulo}${datos.anio ? ` ${datos.anio}` : ''} — miralo en video:` : 'Miralo en video:';
    try {
      if (navigator.share) { await navigator.share({ title: titulo || marca(), text: texto, url: link }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(`${texto} ${link}`)}`, '_blank');
  };

  const guardarWhatsapp = async () => {
    if (!isAdmin || whatsapp === waGuardado) return;
    const r = await base44.functions.invoke('autosAjustes', { whatsapp });
    const w = whatsappVisible(r.data?.whatsapp);
    setWhatsapp(w);
    setWaGuardado(w);
  };

  // Guarda (o crea) el vehículo en Stock con los datos que haya; devuelve su id
  const guardarVehiculo = async (extra = {}) => {
    const campos = { ...camposVehiculo(datos), ...extra };
    if (id) { await base44.entities.Vehiculo.update(id, campos); return id; }
    const v = await base44.entities.Vehiculo.create({ ...campos, precio_compra: 0, estado: 'en_stock' });
    creadoRef.current = v.id;
    setId(v.id);
    return v.id;
  };

  const guardarDatos = async () => {
    setError('');
    setGuardando(true);
    try {
      const nuevoId = await guardarVehiculo({ video_mostrar_precio: mostrarPrecio, video_comentario: comentario.trim() });
      await onGuardado?.(nuevoId);
      avisar('Datos guardados');
    } catch (e) { setError(e.message || 'No se pudo guardar'); }
    finally { setGuardando(false); }
  };

  const publicar = async () => {
    if (!resultado) return;
    setError('');
    setFase('subiendo');
    setAvance(0);
    try {
      await guardarWhatsapp();
      const videoUrl = await subirVideo(resultado.blob, {
        ext: resultado.ext, anterior: vehiculo?.video_url || '', onAvance: (p) => setAvance(p * 0.95),
      });
      let portada = '';
      if (resultado.portada) {
        try {
          const up = await base44.integrations.Core.UploadFile({ file: new File([resultado.portada], 'portada.jpg', { type: 'image/jpeg' }) });
          portada = up.file_url || '';
        } catch { /* la página funciona igual sin portada */ }
      }
      const nuevoId = await guardarVehiculo({
        video_url: videoUrl,
        video_portada: portada,
        video_publicado: true,
        video_mostrar_precio: mostrarPrecio,
        video_comentario: comentario.trim(),
        video_fecha: new Date().toISOString(),
      });
      setAvance(1);
      await onGuardado?.(nuevoId);
      setFase('inicio');
      avisar('¡Publicado! Ya podés mandar el link.');
    } catch (e) {
      setError(e.message || 'No se pudo publicar');
      setFase('listo');
    }
  };

  const cambiarPublicado = async (valor) => {
    setError('');
    try {
      await base44.entities.Vehiculo.update(id, {
        video_publicado: valor, video_mostrar_precio: mostrarPrecio, video_comentario: comentario.trim(),
      });
      await onGuardado?.(id);
      avisar(valor ? 'Datos actualizados en la página' : 'Se sacó de la página');
    } catch (e) { setError(e.message || 'No se pudo guardar'); }
  };

  if (!vehiculo) return null;
  const sinSoporte = typeof window !== 'undefined' && !formatoSoportado();
  const set = (k) => (e) => setDatos({ ...datos, [k]: e?.target ? e.target.value : e });

  // ----- formulario de datos (siempre opcional) -----
  const formularioDatos = (
    <div className="rounded-xl border border-border">
      <button type="button" onClick={() => setVerDatos(!verDatos)} className="w-full flex items-center justify-between p-3 text-left">
        <span className="font-medium text-foreground">
          Datos del vehículo <span className="text-muted-foreground font-normal">(opcional)</span>
          {titulo && !verDatos && <span className="block text-xs text-muted-foreground font-normal">{titulo} {datos.anio}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 transition-transform ${verDatos ? 'rotate-180' : ''}`} />
      </button>
      {verDatos && (
        <div className="grid grid-cols-2 gap-3 px-3 pb-3">
          <div className="col-span-2 flex gap-1 p-1 rounded-xl bg-muted/40 border border-border">
            {[['auto', 'Auto'], ['moto', 'Moto']].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setDatos({ ...datos, tipo: k })}
                className={`flex-1 py-1.5 rounded-lg text-sm font-medium ${datos.tipo === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{l}</button>
            ))}
          </div>
          <div><Label>Marca</Label><Input value={datos.marca} onChange={set('marca')} /></div>
          <div><Label>Modelo</Label><Input value={datos.modelo} onChange={set('modelo')} /></div>
          <div><Label>Año</Label><Input type="number" inputMode="numeric" value={datos.anio} onChange={set('anio')} /></div>
          <div><Label>Kilómetros</Label><Input type="number" inputMode="numeric" value={datos.kilometros} onChange={set('kilometros')} /></div>
          <div><Label>Color</Label><Input value={datos.color} onChange={set('color')} /></div>
          <div><Label>Patente</Label><Input value={datos.patente} onChange={(e) => setDatos({ ...datos, patente: e.target.value.toUpperCase() })} /></div>
          <div className="col-span-2"><Label>Precio de venta</Label><MoneyInput value={datos.precio_venta} onChange={set('precio_venta')} /></div>
          <div className="col-span-2 flex items-center justify-between">
            <Label>Mostrar el precio</Label>
            <Switch checked={mostrarPrecio} onCheckedChange={setMostrarPrecio} />
          </div>
          <div className="col-span-2">
            <Label>Comentario</Label>
            <Textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Ej: único dueño, service al día, cubiertas nuevas" />
          </div>
          {fase === 'listo' && clipsRef.current && (
            <Button variant="outline" onClick={rearmar} className="col-span-2 gap-2"><RotateCcw className="h-4 w-4" /> Poner estos datos en el video</Button>
          )}
          {fase === 'inicio' && (
            <Button variant="outline" onClick={guardarDatos} disabled={guardando} className="col-span-2 gap-2"><Save className="h-4 w-4" /> {guardando ? 'Guardando…' : 'Guardar datos'}</Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={cerrar}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Video className="h-5 w-5" /> {titulo ? `${titulo} ${datos.anio || ''}` : 'Video rápido'}</DialogTitle>
        </DialogHeader>

        <input ref={inputRef} type="file" accept="video/*" className="hidden" onChange={alElegir} />

        {error && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 text-sm p-3">{error}</div>}
        {aviso && <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-sm p-3">{aviso}</div>}

        {/* ===== Ya tiene video ===== */}
        {fase === 'inicio' && tieneVideo && (
          <div className="space-y-3">
            <video src={vehiculo.video_url} poster={vehiculo.video_portada || undefined} controls playsInline className="w-full max-h-[55vh] rounded-xl bg-black" />
            {vehiculo.video_publicado ? (
              <>
                <p className="text-xs text-muted-foreground break-all">Página para el cliente: {link}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={compartirLink} className="gap-2"><Share2 className="h-4 w-4" /> Enviar link</Button>
                  <Button variant="outline" onClick={copiarLink} className="gap-2"><Copy className="h-4 w-4" /> Copiar link</Button>
                  <Button variant="outline" onClick={() => window.open(link, '_blank')} className="gap-2"><ExternalLink className="h-4 w-4" /> Ver página</Button>
                  <Button variant="outline" onClick={() => cambiarPublicado(false)} className="gap-2"><EyeOff className="h-4 w-4" /> Sacar de la página</Button>
                </div>
              </>
            ) : (
              <Button onClick={() => cambiarPublicado(true)} className="w-full gap-2"><Globe className="h-4 w-4" /> Volver a publicar</Button>
            )}
            {formularioDatos}
            <Button variant="secondary" onClick={() => setFase('cargar')} className="w-full gap-2"><Clapperboard className="h-4 w-4" /> Hacer un video nuevo</Button>
          </div>
        )}

        {/* ===== Elegir el video ===== */}
        {fase === 'cargar' && (
          <div className="space-y-3">
            {sinSoporte && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-sm p-3">
                Este navegador no puede armar el video. Abrí la app en Google Chrome (Android) o Safari (iPhone).
              </div>
            )}
            <div className="rounded-xl border border-border bg-muted/30 p-3 text-sm text-foreground space-y-1">
              <p className="font-semibold">Filmá todo en un solo video, sin cortar:</p>
              {esMoto ? (
                <>
                  <p>1. Una vuelta caminando despacio alrededor de la moto.</p>
                  <p>2. El tablero (que se lean los kilómetros).</p>
                  <p>3. El motor, en marcha si querés que se escuche.</p>
                </>
              ) : (
                <>
                  <p>1. Una vuelta caminando despacio alrededor del vehículo.</p>
                  <p>2. El interior y el tablero (que se lean los kilómetros).</p>
                  <p>3. El baúl abierto y el motor, en marcha si querés que se escuche.</p>
                </>
              )}
              <p className="text-muted-foreground pt-1">El sistema elige solo las mejores partes y arma el video.</p>
            </div>

            <Button onClick={elegir} disabled={sinSoporte} className="w-full h-14 text-base gap-2">
              <Video className="h-5 w-5" /> Filmar o elegir el video
            </Button>

            <div className="rounded-xl border border-border p-3 space-y-3">
              <div className="flex items-center justify-between">
                <Label>Que se escuche el motor</Label>
                <Switch checked={sonido} onCheckedChange={setSonido} />
              </div>
              <div>
                <Label>WhatsApp para consultas</Label>
                <Input
                  inputMode="tel" value={whatsapp} disabled={!isAdmin}
                  onChange={(e) => setWhatsapp(e.target.value)} onBlur={() => guardarWhatsapp().catch((er) => setError(er.message))}
                  placeholder="Con característica, sin 0 ni 15. Ej: 2392 412345"
                />
                {!isAdmin && !whatsapp && <p className="text-[11px] text-amber-400 mt-1">El dueño tiene que cargar el WhatsApp de la agencia.</p>}
              </div>
            </div>
            {formularioDatos}
            {tieneVideo && <Button variant="ghost" onClick={() => setFase('inicio')} className="w-full">Volver al video actual</Button>}
          </div>
        )}

        {/* ===== Mirando el video ===== */}
        {fase === 'analizando' && (
          <div className="space-y-3 py-6">
            <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round(avance * 100)}%` }} /></div>
            <p className="text-sm text-center text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> {estado}
            </p>
            <p className="text-xs text-center text-amber-400">No salgas de esta pantalla hasta que termine.</p>
          </div>
        )}

        {/* ===== Armando (se ve en vivo) ===== */}
        <div className={fase === 'armando' ? 'space-y-3' : 'hidden'}>
          <canvas ref={lienzoRef} className="w-full max-w-[260px] mx-auto aspect-[9/16] rounded-xl bg-black block" />
          <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round(avance * 100)}%` }} /></div>
          <p className="text-sm text-center text-muted-foreground flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Armando el video… {Math.round(avance * 100)}%
          </p>
          <p className="text-xs text-center text-amber-400">No salgas de esta pantalla ni bloquees el celular hasta que termine.</p>
        </div>

        {/* ===== Video listo ===== */}
        {(fase === 'listo' || fase === 'subiendo') && resultado && (
          <div className="space-y-3">
            <video src={resultado.url} controls playsInline className="w-full max-h-[55vh] rounded-xl bg-black" />
            {sinIA && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-sm p-3">
                    La IA no pudo elegir las partes, por eso salió el video entero acelerado y sin carteles.<br />
                    <span className="text-xs">Motivo: {sinIA}</span>
                  </div>
                )}
            {fase === 'subiendo' ? (
              <>
                <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round(avance * 100)}%` }} /></div>
                <p className="text-sm text-center text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Publicando… {Math.round(avance * 100)}%
                </p>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={compartirVideo} className="gap-2 h-12"><Share2 className="h-4 w-4" /> Compartir video</Button>
                  <Button variant="outline" onClick={descargar} className="gap-2 h-12"><Download className="h-4 w-4" /> Descargar</Button>
                </div>
                <Button variant="secondary" onClick={publicar} className="w-full h-12 gap-2"><Globe className="h-5 w-5" /> Publicar en la página</Button>
                {!titulo && (
                  <p className="text-[11px] text-muted-foreground">Se puede publicar sin datos: queda en Stock como "Sin datos" y los completás cuando quieras.</p>
                )}
                {formularioDatos}
                {partes.length > 0 && (
                  <p className="text-xs text-muted-foreground">Partes que eligió: {[...new Set(partes)].join(' · ')}</p>
                )}
                <Button variant="ghost" onClick={() => setFase('cargar')} className="w-full gap-2"><Video className="h-4 w-4" /> Otro video</Button>
                {resultado.ext === 'webm' && (
                  <p className="text-[11px] text-amber-400">Este navegador lo guardó en formato WebM. Para mandarlo directo por WhatsApp o Instagram conviene Chrome actualizado; el link de la página funciona igual.</p>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
