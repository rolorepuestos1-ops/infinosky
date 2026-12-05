import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { c, fecha, diasHasta, TIPOS } from '@/lib/campo';
import { Circle, CheckCircle2, Loader2, Trash2, Pencil, ListTodo, Send, Undo2, User as UserIcon, MapPin, CalendarDays } from 'lucide-react';

const sel = 'rounded-md border border-border bg-background px-2 h-9 text-sm';

export function cuando(t) {
  if (!t.vence) return { txt: '', cls: 'text-muted-foreground' };
  const dd = diasHasta(t.vence);
  if (dd < 0) return { txt: `atrasada (${fecha(t.vence)})`, cls: 'text-rose-400' };
  if (dd === 0) return { txt: 'hoy', cls: 'text-amber-300' };
  if (dd === 1) return { txt: 'mañana', cls: 'text-amber-200' };
  return { txt: `para el ${fecha(t.vence)}`, cls: 'text-muted-foreground' };
}

// Una tarea: tocar el círculo la marca hecha (si era una labor completa, queda anotada sola en la libreta)
export function TareaFila({ t, usuarios = [], lotes = [], puedeEditar, onCambio, onAviso }) {
  const [trab, setTrab] = useState(false);
  const [editar, setEditar] = useState(false);
  const hecha = t.estado === 'hecha';
  const q = cuando(t);
  const marcar = async () => {
    setTrab(true);
    try {
      const r = await c('campoTareaHecha', { id: t.id, deshacer: hecha });
      if (!hecha) onAviso?.({ texto: `Hecha: ${t.titulo}${r.registro ? ` · anotada en la libreta (${TIPOS[r.registro.tipo]})` : ''}`, id: t.id });
      onCambio?.();
    } catch (e) { onAviso?.({ texto: '❌ ' + e.message }); }
    setTrab(false);
  };
  const guardar = async (cambio) => { try { await c('campoTareaGuardar', { id: t.id, ...cambio }); onCambio?.(); } catch (e) { onAviso?.({ texto: '❌ ' + e.message }); } };
  const borrar = async () => { if (!window.confirm(`¿Borrar la tarea "${t.titulo}"?`)) return; try { await c('campoTareaBorrar', { id: t.id }); onCambio?.(); } catch (e) { onAviso?.({ texto: '❌ ' + e.message }); } };
  return (
    <div className="px-3 py-2.5">
      <div className="flex items-start gap-2">
        <button onClick={marcar} disabled={trab} title={hecha ? 'Volver a pendiente' : 'Marcar hecha'} className="mt-0.5 shrink-0">
          {trab ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : hecha ? <CheckCircle2 className="h-6 w-6 text-emerald-400" /> : <Circle className="h-6 w-6 text-muted-foreground" />}
        </button>
        <div className="flex-1 min-w-0">
          <p className={`text-sm ${hecha ? 'line-through text-muted-foreground' : 'font-medium'}`}>{t.titulo}</p>
          <p className="text-xs flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
            {t.lote && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{t.lote}</span>}
            {t.asignado && <span className="flex items-center gap-1"><UserIcon className="h-3 w-3" />{t.asignado}</span>}
            {!hecha && q.txt && <span className={`flex items-center gap-1 ${q.cls}`}><CalendarDays className="h-3 w-3" />{q.txt}</span>}
            {hecha && <span>hecha {t.hecha_fecha ? fecha(t.hecha_fecha) : ''}{t.hecha_por ? ` por ${t.hecha_por}` : ''}{t.registro_id ? ' · anotada en la libreta' : ''}</span>}
          </p>
        </div>
        {puedeEditar && !hecha && <button className="p-1 text-muted-foreground" title="Cambiar" onClick={() => setEditar(!editar)}><Pencil className="h-4 w-4" /></button>}
        {puedeEditar && <button className="p-1 text-muted-foreground hover:text-rose-400" title="Borrar" onClick={borrar}><Trash2 className="h-4 w-4" /></button>}
      </div>
      {editar && (
        <div className="mt-2 ml-8 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input type="date" defaultValue={t.vence || ''} className={sel} onChange={(e) => guardar({ vence: e.target.value })} />
          <select defaultValue={t.asignado || ''} className={sel} onChange={(e) => guardar({ asignado: e.target.value })}>
            <option value="">Cualquiera</option>
            {usuarios.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
          <select defaultValue={t.lote_id || ''} className={sel} onChange={(e) => guardar({ lote_id: e.target.value })}>
            <option value="">Sin lote</option>
            {lotes.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

// Tarjeta del inicio: lo que hay que hacer (primero lo atrasado)
export function ParaHacer({ d, cargar, onAviso }) {
  const { user } = useAuth();
  const ts = d.tareas || [];
  if (!ts.length) return null;
  const atras = ts.filter((t) => t.vence && diasHasta(t.vence) < 0).length;
  return (
    <div className={`rounded-2xl border bg-card ${atras ? 'border-rose-500/40' : 'border-border'}`}>
      <div className="px-3 pt-3 flex items-center justify-between">
        <p className="font-semibold flex items-center gap-2"><ListTodo className="h-4 w-4 text-primary" /> Para hacer <span className="text-xs text-muted-foreground font-normal">({ts.length}{atras ? `, ${atras} atrasada${atras > 1 ? 's' : ''}` : ''})</span></p>
        <Link to="/campo/tareas" className="text-xs text-primary">Ver todas</Link>
      </div>
      <div className="divide-y divide-border">
        {ts.slice(0, 5).map((t) => <TareaFila key={t.id} t={t} usuarios={d.usuarios} lotes={d.lotes} puedeEditar={user?.role === 'admin' || t.por === d.yo} onCambio={cargar} onAviso={onAviso} />)}
      </div>
    </div>
  );
}

// Página completa de tareas
export default function CampoTareas() {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [lotes, setLotes] = useState([]);
  const [txt, setTxt] = useState('');
  const [trab, setTrab] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [verHechas, setVerHechas] = useState(false);
  const cargar = () => c('campoTareas').then(setD).catch((e) => setAviso({ texto: '❌ ' + e.message }));
  useEffect(() => { cargar(); c('campoDatos').then((r) => setLotes(r.lotes || [])).catch(() => {}); }, []);
  const agregar = async () => {
    if (txt.trim().length < 2) return;
    setTrab(true);
    try {
      const r = await c('campoAnotar', { texto: txt.trim(), forzar_tarea: true, cid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` });
      const n = (r.tareas || []).length;
      setAviso({ texto: n ? `Agendada: ${r.tareas.map((t) => t.titulo).join(' · ')}` : 'Anotado en la libreta.' }); setTxt(''); cargar();
    } catch (e) { setAviso({ texto: '❌ ' + e.message }); }
    setTrab(false);
  };
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const pend = d.tareas.filter((t) => t.estado !== 'hecha');
  const hechas = d.tareas.filter((t) => t.estado === 'hecha').sort((a, b) => (b.hecha_fecha || '').localeCompare(a.hecha_fecha || ''));
  const grupos = [
    ['Atrasadas', pend.filter((t) => t.vence && diasHasta(t.vence) < 0)],
    ['Hoy', pend.filter((t) => t.vence && diasHasta(t.vence) === 0)],
    ['Próximas', pend.filter((t) => t.vence && diasHasta(t.vence) > 0)],
    ['Sin fecha', pend.filter((t) => !t.vence)],
  ];
  const fila = (t) => <TareaFila key={t.id} t={t} usuarios={d.usuarios} lotes={lotes} puedeEditar={user?.role === 'admin' || t.por === d.yo} onCambio={cargar} onAviso={setAviso} />;
  return (
    <div className="space-y-4 pb-24 max-w-2xl">
      <div><h1 className="text-2xl font-bold tracking-tight">Para hacer</h1><p className="text-sm text-muted-foreground">Dictalo en el inicio ("hay que hacer el eléctrico en la parcela 20 el viernes") o escribilo acá.</p></div>
      <div className="flex gap-2">
        <input value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') agregar(); }} placeholder='Ej: "que Pedro arregle el molino el lunes"' className="flex-1 rounded-xl border border-border bg-background px-3 h-11 text-sm" />
        <Button size="icon" className="h-11 w-11" onClick={agregar} disabled={trab || txt.trim().length < 2}>{trab ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}</Button>
      </div>
      {aviso && <div className="rounded-xl bg-muted/40 p-3 text-sm flex items-center gap-2"><span className="flex-1">{aviso.texto}</span>{aviso.id && <Button size="sm" variant="ghost" onClick={async () => { await c('campoTareaHecha', { id: aviso.id, deshacer: true }); setAviso(null); cargar(); }}><Undo2 className="h-4 w-4" /> Deshacer</Button>}</div>}
      {!pend.length && <p className="text-sm text-muted-foreground">No hay nada pendiente.</p>}
      {grupos.filter(([, ts]) => ts.length).map(([g, ts]) => (
        <div key={g}>
          <p className={`text-sm font-semibold mb-1 ${g === 'Atrasadas' ? 'text-rose-400' : ''}`}>{g} ({ts.length})</p>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border">{ts.map(fila)}</div>
        </div>
      ))}
      {hechas.length > 0 && (
        <div>
          <button className="text-sm text-muted-foreground" onClick={() => setVerHechas(!verHechas)}>{verHechas ? 'Ocultar' : 'Ver'} las hechas ({hechas.length})</button>
          {verHechas && <div className="mt-1 rounded-2xl border border-border bg-card divide-y divide-border">{hechas.slice(0, 50).map(fila)}</div>}
        </div>
      )}
    </div>
  );
}
