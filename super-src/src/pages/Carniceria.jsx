import { useEffect, useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency, todayISO } from '@/lib/format';
import { leerBalanza, leerConfigBalanza, balanzaDelServidor, guardarBalanzaServidor } from '@/lib/super';
import { Loader2, Beef, Scissors, Scale, ClipboardList, Settings2, CheckCircle2, AlertTriangle } from 'lucide-react';

// Carnicería: la media res entra, se desposta en cortes (kilos), los cortes se venden con la etiqueta
// de la balanza y el conteo de cámara muestra lo que falta.
const fecha = (f) => { const [a, m, d] = String(f || '').slice(0, 10).split('-'); return d ? `${d}/${m}/${a.slice(2)}` : f; };
const kg = (n) => `${(Number(n) || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`;
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;

function Campo({ label, children }) {
  return <label className="block"><span className="text-xs text-muted-foreground">{label}</span>{children}</label>;
}
function Aviso({ ok, children }) {
  if (!children) return null;
  return (
    <div className={`flex items-start gap-2 rounded-lg p-3 text-sm ${ok ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-red-500/10 text-red-700 dark:text-red-400'}`}>
      {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}<span>{children}</span>
    </div>
  );
}
const Tarjeta = ({ children, className = '' }) => <div className={`rounded-xl border border-border bg-card p-4 ${className}`}>{children}</div>;

// ---------------- Media res ----------------
function MediaRes({ medias, recargar, verPlata, isAdmin }) {
  const [f, setF] = useState({ fecha: todayISO(), frigorifico: '', tropa: '', kilos: '', precio_kg: '' });
  const [msg, setMsg] = useState(null); const [enviando, setEnviando] = useState(false);
  const frigos = useMemo(() => [...new Set(medias.map((m) => m.frigorifico).filter(Boolean))], [medias]);
  const guardar = async () => {
    setMsg(null);
    if (num(f.kilos) <= 0) return setMsg({ ok: false, t: 'Poné los kilos de la media res.' });
    setEnviando(true);
    try { await llamar('carneMediaResAlta', { ...f, kilos: num(f.kilos), precio_kg: num(f.precio_kg) }); setF({ ...f, tropa: '', kilos: '', precio_kg: f.precio_kg }); setMsg({ ok: true, t: 'Media res cargada. Cuando la despostes, cargá los cortes en "Despostar".' }); recargar(); }
    catch (e) { setMsg({ ok: false, t: e.message }); } finally { setEnviando(false); }
  };
  return (
    <div className="space-y-4">
      <Tarjeta>
        <p className="font-semibold mb-3">Entró una media res</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {isAdmin && <Campo label="Fecha"><Input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></Campo>}
          <Campo label="Frigorífico"><Input list="frigos" value={f.frigorifico} onChange={(e) => setF({ ...f, frigorifico: e.target.value })} /></Campo>
          <datalist id="frigos">{frigos.map((x) => <option key={x} value={x} />)}</datalist>
          <Campo label="Tropa (opcional)"><Input value={f.tropa} onChange={(e) => setF({ ...f, tropa: e.target.value })} /></Campo>
          <Campo label="Kilos"><Input inputMode="decimal" value={f.kilos} onChange={(e) => setF({ ...f, kilos: e.target.value })} placeholder="Ej: 112,5" /></Campo>
          <Campo label="Precio por kilo pagado"><Input inputMode="decimal" value={f.precio_kg} onChange={(e) => setF({ ...f, precio_kg: e.target.value })} placeholder="$" /></Campo>
        </div>
        {num(f.kilos) > 0 && num(f.precio_kg) > 0 && <p className="text-sm text-muted-foreground mt-2">Total: <b>{formatCurrency(num(f.kilos) * num(f.precio_kg))}</b></p>}
        <div className="mt-3 flex items-center gap-3"><Button onClick={guardar} disabled={enviando}>{enviando && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Cargar media res</Button></div>
        <div className="mt-3"><Aviso ok={msg?.ok}>{msg?.t}</Aviso></div>
      </Tarjeta>
      <Tarjeta>
        <p className="font-semibold mb-2">Últimas medias reses</p>
        {!medias.length && <p className="text-sm text-muted-foreground">Todavía no se cargó ninguna.</p>}
        <div className="divide-y divide-border">
          {medias.slice(0, 30).map((m) => (
            <div key={m.id} className="py-2 text-sm flex flex-wrap items-center justify-between gap-2">
              <div><b>{kg(m.kilos)}</b> · {m.frigorifico || 'Sin frigorífico'}{m.tropa ? ` · tropa ${m.tropa}` : ''}<span className="text-muted-foreground"> · {fecha(m.fecha)}</span></div>
              <div className="flex items-center gap-3">
                {verPlata && m.costo_total > 0 && <span className="text-muted-foreground">{formatCurrency(m.costo_total)}</span>}
                {m.estado === 'despostada'
                  ? <span className="text-emerald-600 font-medium">Despostada · rinde {m.rendimiento}%</span>
                  : <span className="text-amber-600 font-medium">Sin despostar</span>}
              </div>
            </div>
          ))}
        </div>
      </Tarjeta>
    </div>
  );
}

// ---------------- Despostar ----------------
function Despostar({ medias, cortes, recargar }) {
  const pendientes = medias.filter((m) => m.estado !== 'despostada');
  const [id, setId] = useState('');
  const [kilos, setKilos] = useState({}); const [hueso, setHueso] = useState(''); const [grasa, setGrasa] = useState('');
  const [msg, setMsg] = useState(null); const [enviando, setEnviando] = useState(false);
  useEffect(() => { if (!id && pendientes[0]) setId(pendientes[0].id); }, [pendientes.length]);
  const media = pendientes.find((m) => m.id === id);
  const suma = Object.values(kilos).reduce((a, v) => a + num(v), 0);
  const total = suma + num(hueso) + num(grasa);
  const resto = media ? media.kilos - total : 0;
  const guardar = async () => {
    setMsg(null); setEnviando(true);
    try {
      const r = await llamar('carneDespostar', { id, hueso: num(hueso), grasa: num(grasa), cortes: Object.entries(kilos).filter(([, v]) => num(v) > 0).map(([repuesto_id, v]) => ({ repuesto_id, kilos: num(v) })) });
      setMsg({ ok: true, t: `Listo: ${kg(r.kilos_cortes)} en cortes (rinde ${r.rendimiento}%). El stock de cada corte ya subió.${r.perdida > 0 ? ` Merma de desposte: ${kg(r.perdida)}.` : ''}` });
      setKilos({}); setHueso(''); setGrasa(''); setId(''); recargar();
    } catch (e) { setMsg({ ok: false, t: e.message }); } finally { setEnviando(false); }
  };
  if (!cortes.length) return <Tarjeta><p className="text-sm">Primero cargá los cortes en la pestaña <b>Cortes</b>.</p></Tarjeta>;
  if (!pendientes.length) return <Tarjeta><p className="text-sm text-muted-foreground">No hay medias reses sin despostar.</p><div className="mt-3"><Aviso ok={msg?.ok}>{msg?.t}</Aviso></div></Tarjeta>;
  return (
    <Tarjeta>
      <Campo label="Media res">
        <select className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm" value={id} onChange={(e) => setId(e.target.value)}>
          {pendientes.map((m) => <option key={m.id} value={m.id}>{fecha(m.fecha)} · {kg(m.kilos)} · {m.frigorifico || 'Sin frigorífico'}{m.tropa ? ` · tropa ${m.tropa}` : ''}</option>)}
        </select>
      </Campo>
      <p className="text-sm text-muted-foreground mt-3 mb-2">Pesá cada corte y cargá los kilos. Dejá vacío lo que no salió.</p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-2">
        {cortes.map((c) => (
          <Campo key={c.id} label={c.nombre}><Input inputMode="decimal" value={kilos[c.id] ?? ''} onChange={(e) => setKilos({ ...kilos, [c.id]: e.target.value })} placeholder="kg" /></Campo>
        ))}
        <Campo label="Hueso"><Input inputMode="decimal" value={hueso} onChange={(e) => setHueso(e.target.value)} placeholder="kg" /></Campo>
        <Campo label="Grasa / recorte"><Input inputMode="decimal" value={grasa} onChange={(e) => setGrasa(e.target.value)} placeholder="kg" /></Campo>
      </div>
      {media && (
        <div className="mt-4 rounded-lg bg-muted/50 p-3 text-sm grid grid-cols-2 md:grid-cols-4 gap-2">
          <div>Media res<br /><b>{kg(media.kilos)}</b></div>
          <div>Cortes<br /><b>{kg(suma)}</b> {media.kilos > 0 && <span className="text-muted-foreground">({(suma / media.kilos * 100).toFixed(1)}%)</span>}</div>
          <div>Hueso + grasa<br /><b>{kg(num(hueso) + num(grasa))}</b></div>
          <div>{resto >= 0 ? 'Merma (agua, oreo)' : 'Sobran'}<br /><b className={resto < -media.kilos * 0.02 ? 'text-red-600' : ''}>{kg(Math.abs(resto))}</b></div>
        </div>
      )}
      <div className="mt-3"><Button onClick={guardar} disabled={enviando || suma <= 0}>{enviando && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Guardar despostada</Button></div>
      <div className="mt-3"><Aviso ok={msg?.ok}>{msg?.t}</Aviso></div>
    </Tarjeta>
  );
}

// ---------------- Conteo de cámara ----------------
function Conteo({ cortes, recargar }) {
  const [reales, setReales] = useState({}); const [res, setRes] = useState(null); const [msg, setMsg] = useState(null); const [enviando, setEnviando] = useState(false);
  const guardar = async () => {
    setMsg(null); setEnviando(true);
    try {
      const r = await llamar('carneConteo', { conteos: Object.entries(reales).filter(([, v]) => String(v).trim() !== '').map(([repuesto_id, v]) => ({ repuesto_id, kilos: num(v) })) });
      setRes(r.diferencias); setReales({}); recargar();
      setMsg({ ok: true, t: r.diferencias.length ? 'Conteo guardado. El stock quedó igual a lo que pesaste.' : 'Conteo guardado: todo coincide con el sistema.' });
    } catch (e) { setMsg({ ok: false, t: e.message }); } finally { setEnviando(false); }
  };
  if (!cortes.length) return <Tarjeta><p className="text-sm">Primero cargá los cortes en la pestaña <b>Cortes</b>.</p></Tarjeta>;
  return (
    <Tarjeta>
      <p className="text-sm text-muted-foreground mb-3">Pesá lo que hay en la cámara y en la heladera del mostrador. Cargá solo los cortes que contaste.</p>
      <div className="divide-y divide-border">
        {cortes.map((c) => (
          <div key={c.id} className="py-2 grid grid-cols-[1fr_auto_7rem] items-center gap-3 text-sm">
            <span className="font-medium">{c.nombre}</span>
            <span className="text-muted-foreground">Sistema: {kg(c.kilos)}</span>
            <Input inputMode="decimal" value={reales[c.id] ?? ''} onChange={(e) => setReales({ ...reales, [c.id]: e.target.value })} placeholder="Real kg" />
          </div>
        ))}
      </div>
      <div className="mt-3"><Button onClick={guardar} disabled={enviando || !Object.values(reales).some((v) => String(v).trim() !== '')}>{enviando && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Guardar conteo</Button></div>
      <div className="mt-3"><Aviso ok={msg?.ok}>{msg?.t}</Aviso></div>
      {res?.length > 0 && (
        <div className="mt-3 text-sm divide-y divide-border">
          {res.map((d) => (
            <div key={d.repuesto_id} className="py-1.5 flex justify-between gap-2">
              <span>{d.nombre}</span>
              <span className={d.diferencia < 0 ? 'text-red-600 font-semibold' : 'text-emerald-600 font-semibold'}>
                {d.diferencia < 0 ? 'Faltan' : 'Sobran'} {kg(Math.abs(d.diferencia))}{d.valor ? ` (${formatCurrency(Math.abs(d.valor))})` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </Tarjeta>
  );
}

// ---------------- Informe ----------------
function Informe({ verPlata }) {
  const hace = (d) => { const x = new Date(); x.setDate(x.getDate() - d); return x.toISOString().slice(0, 10); };
  const [desde, setDesde] = useState(hace(6)); const [hasta, setHasta] = useState(todayISO());
  const [d, setD] = useState(null); const [error, setError] = useState('');
  useEffect(() => { setError(''); llamar('carneInforme', { desde, hasta }).then(setD).catch((e) => setError(e.message)); }, [desde, hasta]);
  const R = d?.resumen;
  const Dato = ({ t, v, rojo }) => <div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{t}</p><p className={`text-lg font-bold ${rojo ? 'text-red-600' : ''}`}>{v}</p></div>;
  return (
    <div className="space-y-4">
      <Tarjeta>
        <div className="flex flex-wrap gap-3 items-end">
          <Campo label="Desde"><Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></Campo>
          <Campo label="Hasta"><Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></Campo>
          <div className="flex gap-2">{[[6, 'Semana'], [29, '30 días']].map(([n, t]) => <Button key={n} variant="outline" size="sm" onClick={() => { setDesde(hace(n)); setHasta(todayISO()); }}>{t}</Button>)}</div>
        </div>
      </Tarjeta>
      <Aviso ok={false}>{error}</Aviso>
      {!R && !error && <Loader2 className="w-5 h-5 animate-spin" />}
      {R && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Dato t="Medias reses" v={`${R.medias} · ${kg(R.kilos_comprados)}`} />
            <Dato t="Rendimiento al despostar" v={R.rendimiento != null ? `${R.rendimiento}%` : '—'} />
            <Dato t="Vendido" v={kg(R.kilos_vendidos)} />
            <Dato t="Venta" v={formatCurrency(R.venta)} />
            {verPlata && <Dato t="Costo de lo vendido" v={formatCurrency(R.costo_vendido)} />}
            {verPlata && <Dato t="Ganancia" v={formatCurrency(R.ganancia)} />}
            <Dato t="Bajas (vencido, roto…)" v={kg(R.kilos_bajas)} />
            <Dato t="Faltante en conteos" v={`${kg(R.kilos_faltantes)}${R.valor_faltante ? ` · ${formatCurrency(R.valor_faltante)}` : ''}`} rojo={R.kilos_faltantes > 0} />
          </div>
          {Object.keys(R.frigorificos || {}).length > 0 && (
            <Tarjeta>
              <p className="font-semibold mb-2">Rendimiento por frigorífico</p>
              <div className="text-sm divide-y divide-border">
                {Object.entries(R.frigorificos).map(([n, f]) => <div key={n} className="py-1.5 flex justify-between"><span>{n} · {f.medias} media{f.medias === 1 ? '' : 's'} · {kg(f.kilos)}</span><b>{f.rendimiento}%</b></div>)}
              </div>
            </Tarjeta>
          )}
          <Tarjeta className="overflow-x-auto">
            <p className="font-semibold mb-2">Lo más vendido</p>
            {!d.cortes.length && <p className="text-sm text-muted-foreground">Sin movimientos en esas fechas.</p>}
            {d.cortes.length > 0 && (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground text-left"><tr><th className="py-1">Corte</th><th>Entró</th><th>Vendido</th><th>Venta</th><th>Bajas</th><th>Conteo</th><th>Stock hoy</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {d.cortes.map((c, i) => (
                    <tr key={c.nombre}><td className="py-1.5 font-medium">{c.vendido > 0 && i < 3 ? `${i + 1}. ` : ''}{c.nombre}</td><td>{kg(c.entro)}</td><td>{kg(c.vendido)}</td><td>{formatCurrency(c.venta)}</td><td>{c.bajas ? kg(c.bajas) : '—'}</td>
                      <td className={c.conteo < 0 ? 'text-red-600 font-semibold' : ''}>{c.conteo ? `${c.conteo > 0 ? '+' : ''}${kg(c.conteo)}` : '—'}</td><td className={c.stock < 0 ? 'text-red-600' : ''}>{kg(c.stock)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </Tarjeta>
          <p className="text-xs text-muted-foreground">El faltante sale de los conteos de cámara: lo que el sistema dice que tendría que haber (entró − vendido − bajas) contra lo que realmente se pesó.</p>
        </>
      )}
    </div>
  );
}

// ---------------- Cortes y balanza ----------------
function Cortes({ cortes, recargar, isAdmin, verPlata }) {
  const [edit, setEdit] = useState({}); const [msg, setMsg] = useState(null);
  const [balanza, setBalanza] = useState(() => leerConfigBalanza());
  const [etiqueta, setEtiqueta] = useState(''); const [asignar, setAsignar] = useState('');
  const [nuevo, setNuevo] = useState('');
  useEffect(() => { balanzaDelServidor().then(setBalanza); }, []);
  const leida = etiqueta.replace(/\D/g, '').length === 13 ? leerBalanza(etiqueta, { ...balanza, modo: 'peso' }) : null;
  const delPlu = leida ? cortes.find((c) => String(c.codigo).replace(/^0+/, '') === leida.plu.replace(/^0+/, '')) : null;

  const guardar = async (c, cambios) => {
    setMsg(null);
    try { await llamar('carneCorteGuardar', { id: c?.id, nombre: c?.nombre, codigo: c?.codigo, precio_kg: c?.precio_kg, ...cambios }); recargar(); return true; }
    catch (e) { setMsg({ ok: false, t: e.message }); return false; }
  };
  const tipicos = async () => { try { const r = await llamar('carneCortesTipicos'); setMsg({ ok: true, t: `Se crearon ${r.creados} cortes. Ahora poné el código de la balanza (PLU) y el precio por kilo de cada uno.` }); recargar(); } catch (e) { setMsg({ ok: false, t: e.message }); } };
  const modoPeso = async () => { const c = { ...balanza, modo: 'peso' }; await guardarBalanzaServidor(c); setBalanza(c); setMsg({ ok: true, t: 'Listo: la caja y el autocobro leen el peso de la etiqueta.' }); };

  return (
    <div className="space-y-4">
      <Tarjeta>
        <p className="font-semibold mb-1">Etiqueta de la balanza</p>
        <p className="text-sm text-muted-foreground mb-3">Escaneá una etiqueta (o escribí los 13 números del código de barras) para ver qué lee el sistema.</p>
        {balanza.modo !== 'peso' && (
          <div className="mb-3 rounded-lg bg-amber-500/10 p-3 text-sm">
            La caja está leyendo la etiqueta como <b>importe</b>. Tu balanza imprime el <b>peso</b> en el código. {isAdmin && <Button size="sm" className="ml-2" onClick={modoPeso}>Leer el peso</Button>}
          </div>
        )}
        <Input inputMode="numeric" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} placeholder="Código de la etiqueta" autoComplete="off" />
        {etiqueta.replace(/\D/g, '').length === 13 && !leida && <div className="mt-2"><Aviso ok={false}>No es un código de balanza válido (tiene que empezar con 2 y estar bien leído).</Aviso></div>}
        {leida && (
          <div className="mt-3 text-sm space-y-2">
            <p>Código del producto (PLU): <b>{leida.plu.replace(/^0+/, '') || '0'}</b> · Peso: <b>{kg(leida.pesoKg)}</b></p>
            {delPlu
              ? <Aviso ok>Es <b>{delPlu.nombre}</b> a {formatCurrency(delPlu.precio_kg)}/kg → cobra {formatCurrency(delPlu.precio_kg * leida.pesoKg)}. Tiene que dar lo mismo que el importe de la etiqueta.</Aviso>
              : isAdmin && (
                <div className="flex flex-wrap gap-2 items-center">
                  <span>Ese código no está asignado. ¿Qué corte es?</span>
                  <select className="h-9 rounded-md border border-input bg-background px-2" value={asignar} onChange={(e) => setAsignar(e.target.value)}>
                    <option value="">Elegir…</option>{cortes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                  <Button size="sm" disabled={!asignar} onClick={async () => { const c = cortes.find((x) => x.id === asignar); if (await guardar(c, { codigo: leida.plu.replace(/^0+/, '') })) { setMsg({ ok: true, t: `${c.nombre} quedó con el código ${leida.plu.replace(/^0+/, '')}.` }); setAsignar(''); } }}>Asignar</Button>
                </div>
              )}
          </div>
        )}
      </Tarjeta>

      <Tarjeta>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="font-semibold">Cortes</p>
          {isAdmin && <Button variant="outline" size="sm" onClick={tipicos}>Cargar cortes típicos</Button>}
        </div>
        <Aviso ok={msg?.ok}>{msg?.t}</Aviso>
        <p className="text-xs text-muted-foreground my-2">El código tiene que ser el mismo número que el corte tiene en la balanza, y el precio por kilo el mismo que la balanza.</p>
        <div className="divide-y divide-border">
          {cortes.map((c) => {
            const e = edit[c.id] || {};
            const cambio = (k, v) => setEdit({ ...edit, [c.id]: { ...e, [k]: v } });
            const sucio = e.codigo !== undefined || e.precio_kg !== undefined;
            return (
              <div key={c.id} className="py-2.5 text-sm space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-medium">{c.nombre}</p>
                  <p className="text-xs text-muted-foreground shrink-0">Stock {kg(c.kilos)}{verPlata && c.costo_kg ? ` · costo ${formatCurrency(c.costo_kg)}/kg` : ''}</p>
                </div>
                {verPlata && c.costo_kg > 0 && c.precio_kg > 0 && c.costo_kg >= c.precio_kg && <p className="text-xs text-rose-500">⚠ Te cuesta más de lo que lo vendés: subí el precio por kilo.</p>}
                <div className="grid grid-cols-[5.5rem_1fr_auto] gap-2 items-center">
                  <Input inputMode="numeric" disabled={!isAdmin} value={e.codigo ?? c.codigo} onChange={(x) => cambio('codigo', x.target.value)} placeholder="PLU" />
                  <Input inputMode="decimal" disabled={!isAdmin} value={e.precio_kg ?? (c.precio_kg || '')} onChange={(x) => cambio('precio_kg', x.target.value)} placeholder="Precio por kilo $" />
                  {isAdmin ? <Button size="sm" variant={sucio ? 'default' : 'outline'} disabled={!sucio} onClick={async () => { if (await guardar(c, { ...(e.codigo !== undefined && { codigo: e.codigo }), ...(e.precio_kg !== undefined && { precio_kg: num(e.precio_kg) }) })) setEdit({ ...edit, [c.id]: undefined }); }}>Guardar</Button> : <span />}
                </div>
              </div>
            );
          })}
        </div>
        {isAdmin && (
          <div className="mt-3 flex gap-2">
            <Input value={nuevo} onChange={(e) => setNuevo(e.target.value)} placeholder="Otro corte (ej: Chorizo)" />
            <Button variant="outline" disabled={!nuevo.trim()} onClick={async () => { if (await guardar(null, { nombre: nuevo.trim(), codigo: '', precio_kg: 0 })) setNuevo(''); }}>Agregar</Button>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}

const PESTANAS = [
  ['media', 'Media res', Beef], ['despostar', 'Despostar', Scissors], ['conteo', 'Conteo', Scale],
  ['informe', 'Informe', ClipboardList], ['cortes', 'Cortes', Settings2],
];

export default function Carniceria() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const verPlata = isAdmin || !!user?.ver_ganancias;
  const [tab, setTab] = useState('media');
  const [cortes, setCortes] = useState([]); const [medias, setMedias] = useState([]);
  const [cargando, setCargando] = useState(true); const [error, setError] = useState('');
  const recargar = async () => {
    try {
      const [c, m] = await Promise.all([llamar('carneCortes'), llamar('carneMediasReses')]);
      setCortes(c.cortes); setMedias(m.medias); setError('');
      if (!c.cortes.length) setTab((t) => (t === 'media' ? 'cortes' : t));
    } catch (e) { setError(e.message); } finally { setCargando(false); }
  };
  useEffect(() => { recargar(); }, []);

  return (
    <div>
      <PageHeader title="Carnicería" subtitle="Media res, despostada, conteo de cámara y faltantes" />
      <div className="flex flex-wrap gap-1 mb-4">
        {PESTANAS.map(([k, t, I]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${tab === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
            <I className="w-4 h-4" />{t}
          </button>
        ))}
      </div>
      <Aviso ok={false}>{error}</Aviso>
      {cargando ? <Loader2 className="w-5 h-5 animate-spin" /> : (
        <>
          {tab === 'media' && <MediaRes medias={medias} recargar={recargar} verPlata={verPlata} isAdmin={isAdmin} />}
          {tab === 'despostar' && <Despostar medias={medias} cortes={cortes} recargar={recargar} />}
          {tab === 'conteo' && <Conteo cortes={cortes} recargar={recargar} />}
          {tab === 'informe' && <Informe verPlata={verPlata} />}
          {tab === 'cortes' && <Cortes cortes={cortes} recargar={recargar} isAdmin={isAdmin} verPlata={verPlata} />}
        </>
      )}
    </div>
  );
}
