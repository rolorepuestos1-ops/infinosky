import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import IconoVaca from '@/components/IconoVaca';
import { useAuth } from '@/lib/AuthContext';
import { c, useCampo, registrar, anotar, pendientes, describir, num, fecha, diasHasta, TIPOS } from '@/lib/campo';
import { ParaHacer, cuando } from '@/pages/campo/CampoTareas';
import { InstalarYAvisos } from '@/components/AvisosCelular';
import { Mic, ListTodo, Send, Loader2, CloudRain, Syringe, Tractor, Wallet, Bell, Sprout, CheckCircle2, WifiOff, Pencil, Undo2, Trash2 } from 'lucide-react';

const Reconocedor = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

// Inicio de la libreta: anotar hablando o escribiendo, avisos y cómo viene el campo
export default function CampoInicio() {
  const { user } = useAuth();
  const loc = useLocation(); const nav = useNavigate();
  const { d, error, cargar } = useCampo();
  const [txt, setTxt] = useState('');
  const [prop, setProp] = useState(null); // lo que no se entendió completo
  const [hecho, setHecho] = useState(null); // lo que se guardó (para deshacer)
  const [agendado, setAgendado] = useState(null); // tareas que se agendaron
  const [nuevosCli, setNuevosCli] = useState([]);
  const [avisoT, setAvisoT] = useState(null); // tarea marcada hecha (para deshacer)
  const [msg, setMsg] = useState(loc.state?.aviso || '');
  const [trab, setTrab] = useState(false);
  const [oyendo, setOyendo] = useState(false);
  const rec = useRef(null);
  const [cola, setCola] = useState(pendientes().length);
  useEffect(() => { const t = setInterval(() => setCola(pendientes().length), 3000); return () => clearInterval(t); }, []);
  useEffect(() => { if (loc.state?.aviso) window.history.replaceState({}, ''); }, [loc.state]);

  const escuchar = () => {
    if (!Reconocedor) return;
    if (oyendo) { rec.current?.stop(); return; }
    const r = new Reconocedor(); r.lang = 'es-AR'; r.interimResults = true; r.continuous = false;
    let dicho = '';
    r.onresult = (e) => { dicho = Array.from(e.results).map((x) => x[0].transcript).join(' '); setTxt(dicho); };
    r.onend = () => { setOyendo(false); if (dicho.trim().length >= 2) enviar(dicho); }; // cuando termina de hablar, se anota solo
    r.onerror = () => setOyendo(false);
    rec.current = r; setOyendo(true); setHecho(null); setProp(null); setMsg(''); r.start();
  };
  const enviar = async (texto = txt, extra = {}) => {
    if (texto.trim().length < 2) return;
    setTrab(true); setMsg(''); setHecho(null); setAgendado(null); setAvisoT(null);
    try {
      const r = await anotar(texto.trim(), extra);
      if (r.guardado || r.tareas?.length) { setHecho(r.guardado ? (r.guardados || [r.guardado]) : null); setAgendado(r.tareas?.length ? r.tareas : null); setNuevosCli(r.clientes_nuevos || []); setTxt(''); cargar(); setProp(r.falta !== undefined && r.propuesta ? { ...r, texto: texto.trim() } : null); }
      else if (r.pendiente) { setProp(null); setTxt(''); setMsg('Sin señal: lo guardé en el celular y se anota solo cuando vuelva la señal.'); setCola(pendientes().length); }
      else setProp({ ...r, texto: texto.trim() });
    } catch (e) { setMsg('❌ ' + e.message); }
    setTrab(false);
  };
  const deshacer = async () => { try { for (const h of hecho || []) await c('campoAnular', { id: h.id }); for (const t of agendado || []) await c('campoTareaBorrar', { id: t.id }); const n = (hecho || []).length + (agendado || []).length; setHecho(null); setAgendado(null); setMsg(n > 1 ? 'Listo, los borré.' : 'Listo, lo borré.'); cargar(); } catch (e) { setMsg('❌ ' + e.message); } };
  const comoNota = async () => { await registrar({ tipo: 'nota', nota: prop.texto, origen: 'voz' }); setProp(null); setTxt(''); setMsg('✅ Guardado como nota.'); cargar(); };
  const declarar = async (id) => { await c('campoDeclarado', { id }); cargar(); };

  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const S = d.saldos;
  const totalHac = Object.values(S.hacienda).reduce((a, h) => a + Object.values(h).reduce((x, y) => x + y, 0), 0);
  const sembrados = Object.values(S.estado).filter((e) => e.campana === d.campana && !e.cosecha).length;

  if (!d.campos.length) return <Vacio admin={user?.role === 'admin'} cargar={cargar} />;
  return (
    <div className="space-y-5 pb-24">
      <div className="flex items-end justify-between gap-2">
        <div><h1 className="text-2xl font-bold tracking-tight">{d.conf.productor || 'Mi campo'}</h1><p className="text-sm text-muted-foreground">Campaña {d.campana}</p></div>
        {d.sinSenal && <span className="text-xs rounded-full bg-muted px-3 py-1 flex items-center gap-1"><WifiOff className="h-3.5 w-3.5" /> Sin señal</span>}
        {cola > 0 && <span className="text-xs rounded-full bg-amber-500/15 text-amber-300 px-3 py-1 flex items-center gap-1"><WifiOff className="h-3.5 w-3.5" /> {cola} sin mandar</span>}
      </div>

      <div className="rounded-2xl border border-primary/40 bg-card p-3 space-y-2">
        <p className="text-sm font-medium">¿Qué pasó hoy? Hablá y se anota solo</p>
        {(
          <button onClick={() => { if (Reconocedor) escuchar(); else { const t = document.getElementById('campo-anotar'); t?.focus(); setMsg('Tocá el micrófono 🎤 del teclado, hablá y después la flechita.'); } }} className={`w-full rounded-2xl py-4 flex items-center justify-center gap-2 text-lg font-semibold ${oyendo ? 'bg-rose-600 text-white animate-pulse' : 'bg-primary text-primary-foreground'}`}>
            <Mic className="h-6 w-6" /> {oyendo ? 'Te escucho… tocá para terminar' : 'Tocá y hablá'}
          </button>
        )}
        <div className="flex gap-2">
          <textarea id="campo-anotar" value={txt} rows={1} onChange={(e) => { setTxt(e.target.value); setProp(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }} placeholder='O escribí: "llovió 40", "nacieron 4 terneros", "vacuné 120 vacas contra aftosa"' className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm resize-none" />
          <div className="flex flex-col gap-2">
            <Button size="icon" onClick={() => enviar()} disabled={trab || txt.trim().length < 2} className="h-11 w-11">{trab ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}</Button>
          </div>
        </div>
        {(hecho || agendado) && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3 flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="text-sm flex-1 space-y-1">{(agendado || []).map((t) => <p key={t.id}><b className="inline-flex items-center gap-1"><ListTodo className="h-3.5 w-3.5" /> Agendado en Para hacer:</b> {t.titulo}{t.lote && !t.titulo.toLowerCase().includes(t.lote.toLowerCase()) ? ` · ${t.lote}` : ''}{t.asignado ? ` · ${t.asignado}` : ''}{cuando(t).txt ? ` · ${cuando(t).txt}` : ''}</p>)}{nuevosCli.length > 0 && <p className="text-xs text-muted-foreground">Cliente nuevo: {nuevosCli.join(', ')} (lo podés completar en Clientes)</p>}{(hecho || []).map((h) => <p key={h.id}><b>Anotado en {TIPOS[h.tipo]}:</b> {describir(h, d.categorias)}{h.lote ? '' : (d.campos.find((x) => x.id === h.campo_id) ? ` · ${d.campos.find((x) => x.id === h.campo_id).nombre}` : '')}{h.fecha !== new Date().toISOString().slice(0, 10) ? ` · ${fecha(h.fecha)}` : ''}</p>)}</div>
            <Button size="sm" variant="ghost" onClick={deshacer}><Undo2 className="h-4 w-4" /> Deshacer</Button>
          </div>
        )}
        {prop && (
          <div className="rounded-xl bg-muted/40 p-3 space-y-2">
            {prop.pide_campo ? <>
              <p className="text-sm">¿En qué campo?</p>
              <div className="flex flex-wrap gap-2">{d.campos.map((x) => <Button key={x.id} variant="outline" onClick={() => enviar(prop.texto, { cid: prop.cid, campo_id: x.id })} disabled={trab}>{x.nombre}</Button>)}</div>
            </> : <>
              <p className="text-sm">{prop.propuesta?.tipo === 'nota' ? 'No lo pude ubicar en ninguna sección.' : `${hecho ? 'Lo otro que dijiste: me' : 'Me'} falta un dato: ${prop.falta}`}</p>
              <div className="flex gap-2 flex-wrap">
                {prop.propuesta?.tipo !== 'nota' && <Button onClick={() => nav('/campo/nuevo', { state: { propuesta: prop.propuesta } })}><Pencil className="h-4 w-4" /> Completar</Button>}
                <Button variant="outline" onClick={comoNota}>Guardar como nota</Button>
              </div>
            </>}
          </div>
        )}
        {msg && <p className="text-sm">{msg}</p>}
      </div>

      {avisoT && <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3 text-sm flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" /><span className="flex-1">{avisoT.texto}</span>{avisoT.id && <Button size="sm" variant="ghost" onClick={async () => { try { await c('campoTareaHecha', { id: avisoT.id, deshacer: true }); } catch (e) { setMsg('❌ ' + e.message); } setAvisoT(null); cargar(); }}><Undo2 className="h-4 w-4" /> Deshacer</Button>}</div>}
      <InstalarYAvisos />
      <ParaHacer d={d} cargar={cargar} onAviso={setAvisoT} />

      <div className="grid grid-cols-5 gap-2">
        {[['lluvia', CloudRain, 'Lluvia'], ['hacienda', IconoVaca, 'Hacienda'], ['sanidad', Syringe, 'Sanidad'], ['', Tractor, 'Labor'], ['gasto', Wallet, 'Gasto']].map(([t, I, l]) => (
          <Link key={l} to={t ? `/campo/nuevo?tipo=${t}` : '/campo/nuevo'} className="rounded-xl border border-border bg-card py-3 flex flex-col items-center gap-1 text-xs"><I className="h-5 w-5 text-primary" />{l}</Link>
        ))}
      </div>

      {S.avisos.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
          <p className="font-semibold flex items-center gap-2 text-amber-300"><Bell className="h-4 w-4" /> Para tener en cuenta</p>
          {S.avisos.map((a) => { const dd = diasHasta(a.fecha); return (
            <div key={a.tipo + a.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{a.texto}{a.tipo === 'insumo' ? '' : ' · '}<span className={dd < 0 ? 'text-rose-400' : dd <= 3 ? 'text-amber-300' : 'text-muted-foreground'}>{a.tipo === 'insumo' ? '' : dd < 0 ? `venció el ${fecha(a.fecha)}` : dd === 0 ? 'hoy' : `hasta el ${fecha(a.fecha)} (${dd} días)`}</span></span>
              {a.tipo === 'caravanas' && <Button size="sm" variant="outline" onClick={() => declarar(a.id)}>Ya lo declaré</Button>}
            </div>); })}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {d.campos.map((cp) => { const ll = S.lluvia[cp.id]; return (
          <Link key={cp.id} to="/campo/lluvias" className="rounded-xl border border-border bg-card p-3"><CloudRain className="h-4 w-4 text-sky-400 mb-1" /><p className="text-xl font-bold">{num(ll?.campana || 0, 0)} mm</p><p className="text-xs text-muted-foreground">{cp.nombre} en la campaña{ll?.ultima ? ` · última ${fecha(ll.ultima.fecha)}: ${num(ll.ultima.mm)} mm` : ''}</p></Link>
        ); })}
        <Link to="/campo/hacienda" className="rounded-xl border border-border bg-card p-3"><IconoVaca className="h-5 w-5 text-amber-400 mb-1" /><p className="text-xl font-bold">{totalHac}</p><p className="text-xs text-muted-foreground">Cabezas de hacienda</p></Link>
        <Link to="/campo/lotes" className="rounded-xl border border-border bg-card p-3"><Sprout className="h-4 w-4 text-emerald-400 mb-1" /><p className="text-xl font-bold">{sembrados}</p><p className="text-xs text-muted-foreground">Lotes sembrados sin cosechar</p></Link>
      </div>

      <div>
        <p className="font-semibold mb-2">Últimas anotaciones</p>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border">
          {pendientes().map((r) => <div key={r.cid} className="px-3 py-2 text-sm flex gap-2"><WifiOff className="h-4 w-4 text-amber-400 shrink-0" /><span className="flex-1">{TIPOS[r.tipo]} · {r.nota || ''} <small className="text-amber-300">sin mandar</small></span></div>)}
          {d.ultimos.filter((r) => !r.anulado).slice(0, 15).map((r) => (
            <div key={r.id} className={`px-3 py-2 text-sm flex gap-2 items-start ${r.anulado ? 'line-through opacity-50' : ''}`}><span className="text-muted-foreground w-12 shrink-0">{fecha(r.fecha)}</span><span className="flex-1 min-w-0">{r.tipo === 'nota' ? <><small className="text-muted-foreground">Nota · </small>{r.nota}</> : describir(r, d.categorias)}{r.tipo !== 'nota' && r.nota && !['anotacion', 'voz'].includes(r.origen) ? <small className="block text-muted-foreground">{r.nota}</small> : null}</span>
              {!r.anulado && <button title="Borrar" className="p-1 text-muted-foreground hover:text-rose-400" onClick={async () => { if (!window.confirm(`¿Borrar "${r.tipo === 'nota' ? r.nota : describir(r, d.categorias)}"?`)) return; try { await c('campoAnular', { id: r.id }); cargar(); } catch (e) { setMsg('❌ ' + e.message); } }}><Trash2 className="h-4 w-4" /></button>}</div>
          ))}
          {!d.ultimos.length && !pendientes().length && <p className="px-3 py-4 text-sm text-muted-foreground">Todavía no anotaste nada.</p>}
        </div>
      </div>
    </div>
  );
}

function Vacio({ admin, cargar }) {
  const [trab, setTrab] = useState(false); const [msg, setMsg] = useState('');
  const demo = async () => { setTrab(true); try { await c('campoDemo', { accion: 'cargar' }); await cargar(); } catch (e) { setMsg('❌ ' + e.message); } setTrab(false); };
  return (
    <div className="max-w-md mx-auto text-center space-y-4 py-10">
      <Sprout className="h-12 w-12 text-emerald-400 mx-auto" />
      <h1 className="text-2xl font-bold">Libreta de campo</h1>
      <p className="text-muted-foreground">Lluvias, lotes, hacienda, sanidad, galpón y plata, anotado hablando desde el celular.</p>
      {admin ? <>
        <Button className="w-full h-12" asChild><Link to="/campo/lotes">Cargar mi primer campo</Link></Button>
        <Button variant="outline" className="w-full" onClick={demo} disabled={trab}>{trab ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Ver con datos de ejemplo'}</Button>
      </> : <p className="text-sm">Pedile al dueño que cargue los campos.</p>}
      {msg && <p className="text-sm">{msg}</p>}
    </div>
  );
}
