import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDate } from '@/lib/format';
import { Loader2, ScanFace, UserPlus, CheckCircle2, Ban, Trash2, Camera } from 'lucide-react';
import { cargarCaras, analizar, abrirCamara, cerrarCamara } from '@/lib/caras';

// Alta de clientes para el autocobro con reconocimiento facial.
// El empleado carga al cliente; queda pendiente hasta que el dueño lo habilita (si lo carga el dueño, queda habilitado).

function Captura({ onMuestras }) {
  const video = useRef(null);
  const [estado, setEstado] = useState('cargando');
  const [msg, setMsg] = useState('Preparando la cámara…');
  const fa = useRef(null);
  useEffect(() => {
    let s = null; let vivo = true;
    (async () => {
      try {
        fa.current = await cargarCaras();
        if (!vivo) return;
        s = await abrirCamara(video.current);
        setEstado('listo'); setMsg('Que mire de frente a la cámara, sin anteojos de sol ni gorra.');
      } catch (e) { setEstado('error'); setMsg(e.message); }
    })();
    return () => { vivo = false; cerrarCamara(s); };
  }, []);
  const tomar = async () => {
    setEstado('tomando'); setMsg('Tomando muestras… que no se mueva.');
    const ms = [];
    let vistas = 0, fallas = 0, ultimoError = '';
    const fin = Date.now() + 10000;
    while (ms.length < 5 && Date.now() < fin) {
      try {
        const r = await analizar(fa.current, video.current);
        if (r.caras === 1) vistas++;
        if (r.caras === 1 && r.ancho >= 0.12 && r.ojos > 0.13) ms.push(r.descriptor);
        else if (r.caras > 1) setMsg('Hay más de una cara en la imagen.');
        else if (r.caras === 1 && r.ancho < 0.12) setMsg('Que se acerque un poco más.');
        else if (r.caras === 1) setMsg('Que mire de frente con los ojos abiertos.');
        else setMsg('Buscando la cara…');
      } catch (e) { fallas++; ultimoError = e?.message || String(e); }
      await new Promise((ok) => setTimeout(ok, 200));
    }
    if (ms.length < 3) {
      setEstado('listo');
      setMsg(fallas > 3 ? `El equipo no pudo analizar la imagen (${ultimoError.slice(0, 80)}).`
        : vistas === 0 ? 'No se detectó ninguna cara. Que mire de frente, con luz de frente.'
        : 'Se vio la cara pero no alcanzaron las muestras. Que no se mueva y probá de nuevo.');
      return;
    }
    setEstado('ok'); setMsg(`Listo: ${ms.length} muestras tomadas.`);
    onMuestras(ms);
  };
  return (
    <div className="space-y-2">
      <div className="relative w-56 h-56 mx-auto rounded-full overflow-hidden border-4 border-primary/60 bg-black">
        <video ref={video} className="w-full h-full object-cover -scale-x-100" muted playsInline />
        {(estado === 'cargando' || estado === 'tomando') && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Loader2 className="h-10 w-10 animate-spin text-white" /></div>}
        {estado === 'ok' && <div className="absolute inset-0 flex items-center justify-center bg-emerald-600/40"><CheckCircle2 className="h-14 w-14 text-white" /></div>}
      </div>
      <p className={`text-xs text-center ${estado === 'error' ? 'text-rose-400' : 'text-muted-foreground'}`}>{msg}</p>
      {(estado === 'listo' || estado === 'ok') && <Button type="button" variant="outline" className="w-full gap-2" onClick={tomar}><Camera className="h-4 w-4" /> {estado === 'ok' ? 'Volver a tomar' : 'Tomar la cara'}</Button>}
    </div>
  );
}

export default function ClientesAutocobro() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [lista, setLista] = useState(null);
  const [activo, setActivo] = useState(false);
  const [alta, setAlta] = useState(false);
  const [form, setForm] = useState({ nombre: '', dni: '', telefono: '', consiente: false });
  const [muestras, setMuestras] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cargar = async () => {
    const [l, c] = await Promise.all([base44.functions.invoke('caraClientes', {}), base44.functions.invoke('caraConfig', {})]);
    setLista(l.data.clientes || []); setActivo(!!c.data.activo);
  };
  useEffect(() => { cargar().catch((e) => setError(e.message)); }, []);

  const abrirAlta = () => { setForm({ nombre: '', dni: '', telefono: '', consiente: false }); setMuestras([]); setError(''); setAlta(true); };
  const guardar = async () => {
    setError('');
    if (!form.consiente) { setError('El cliente tiene que aceptar el uso de su cara.'); return; }
    if (muestras.length < 3) { setError('Falta tomar la cara.'); return; }
    setGuardando(true);
    try {
      await base44.functions.invoke('caraAlta', { ...form, muestras });
      setAlta(false); cargar();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };
  const cambiarActivo = async (v) => { try { await base44.functions.invoke('caraConfig', { activo: v }); setActivo(v); } catch (e) { alert(e.message); } };
  const estado = async (c, e) => { try { await base44.functions.invoke('caraEstado', { id: c.id, estado: e }); cargar(); } catch (er) { alert(er.message); } };
  const borrar = async (c) => {
    if (!confirm(`¿Borrar a ${c.nombre}? Se elimina su firma facial para siempre.`)) return;
    try { await base44.functions.invoke('caraBorrar', { id: c.id }); cargar(); } catch (e) { alert(e.message); }
  };

  const pendientes = (lista || []).filter((c) => c.estado === 'pendiente').length;
  const ESTADO = { habilitado: ['Habilitado', 'bg-emerald-500/15 text-emerald-400'], pendiente: ['Pendiente', 'bg-amber-500/15 text-amber-400'], suspendido: ['Suspendido', 'bg-rose-500/15 text-rose-400'] };

  return (
    <div>
      <PageHeader title="Clientes del autocobro" subtitle="Solo los clientes habilitados pueden usar el autocobro, identificándose con la cara"
        action={<div className="flex flex-wrap gap-2 justify-end"><Link to="/autocobro?prueba=1"><Button variant="outline" className="gap-2"><ScanFace className="h-4 w-4" /> Probar la cara</Button></Link><Button onClick={abrirAlta} className="gap-2"><UserPlus className="h-4 w-4" /> Dar de alta</Button></div>} />

      {isAdmin && (
        <div className="rounded-xl border border-border bg-card p-4 mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold flex items-center gap-2"><ScanFace className="h-4 w-4 text-primary" /> Pedir la cara en el autocobro</p>
            <p className="text-xs text-muted-foreground">{activo ? 'Activado: el autocobro queda bloqueado hasta que un cliente habilitado se identifica.' : 'Desactivado: cualquiera puede usar el autocobro.'}</p>
          </div>
          <Switch checked={activo} onCheckedChange={cambiarActivo} />
        </div>
      )}
      {isAdmin && pendientes > 0 && <p className="text-sm text-amber-400 mb-3">Hay {pendientes} {pendientes === 1 ? 'cliente esperando' : 'clientes esperando'} que lo habilites.</p>}
      {error && !alta && <p className="text-sm text-rose-400 mb-3">{error}</p>}

      {!lista ? <Loader2 className="h-6 w-6 animate-spin" /> : lista.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Todavía no hay clientes dados de alta.</div>
      ) : (
        <div className="space-y-2">
          {lista.map((c) => (
            <div key={c.id} className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="font-semibold break-words">{c.nombre} <span className={`ml-1 text-[11px] px-2 py-0.5 rounded-full ${ESTADO[c.estado]?.[1] || ''}`}>{ESTADO[c.estado]?.[0] || c.estado}</span></p>
                <p className="text-xs text-muted-foreground">DNI {c.dni}{c.telefono ? ` · ${c.telefono}` : ''} · {c.usos} {c.usos === 1 ? 'uso' : 'usos'}{c.ultimo_uso ? ` · último ${formatDate(c.ultimo_uso.slice(0, 10))}` : ''}</p>
                <p className="text-[11px] text-muted-foreground">Alta por {c.alta_por || '—'} · consentimiento {c.consentimiento ? formatDate(c.consentimiento.slice(0, 10)) : '—'}</p>
              </div>
              {isAdmin && (
                <div className="flex gap-1.5">
                  {c.estado !== 'habilitado'
                    ? <Button size="sm" className="gap-1 bg-emerald-600 hover:bg-emerald-500 text-white" onClick={() => estado(c, 'habilitado')}><CheckCircle2 className="h-3.5 w-3.5" /> Habilitar</Button>
                    : <Button size="sm" variant="outline" className="gap-1" onClick={() => estado(c, 'suspendido')}><Ban className="h-3.5 w-3.5" /> Suspender</Button>}
                  <Button size="sm" variant="outline" className="text-rose-400" onClick={() => borrar(c)}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={alta} onOpenChange={setAlta}>
        <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Dar de alta un cliente</DialogTitle></DialogHeader>
          {alta && <Captura onMuestras={setMuestras} />}
          <div className="space-y-2">
            <div><Label>Nombre y apellido *</Label><Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>DNI *</Label><Input inputMode="numeric" value={form.dni} onChange={(e) => setForm({ ...form, dni: e.target.value })} /></div>
              <div><Label>Teléfono</Label><Input inputMode="tel" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /></div>
            </div>
            <label className="flex items-start gap-2 text-xs rounded-lg border border-border p-2">
              <input type="checkbox" className="mt-0.5" checked={form.consiente} onChange={(e) => setForm({ ...form, consiente: e.target.checked })} />
              <span>El cliente acepta que el comercio guarde una firma numérica de su cara (no una foto) solo para identificarlo en el autocobro, y sabe que puede pedir que la borren cuando quiera.</span>
            </label>
            {error && <p className="text-sm text-rose-400">{error}</p>}
            <Button className="w-full" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : isAdmin ? 'Guardar y habilitar' : 'Guardar (el dueño lo habilita)'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
