import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Loader2, Store, ChevronDown, Star, Wallet, CheckCircle2 } from 'lucide-react';

// Página que ve el CLIENTE del súper desde su celular (sin usuario ni clave): lo que debe, qué se llevó y sus puntos.
// Se entra solo con el link secreto que le manda el comercio.
const plata = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const fecha = (f) => { const [a, m, d] = String(f || '').split('-'); return d ? `${d}/${m}/${a.slice(2)}` : f; };
const cant = (n) => (Number.isInteger(Number(n)) ? Number(n) : `${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 })} kg`);
const TIPOS = { fiado: 'Compra', detalle: 'Compra', inicial: 'Saldo anterior', cobro: 'Pago', devolucion: 'Devolución', ajuste: 'Corrección' };

function Movimiento({ m }) {
  const [abierto, setAbierto] = useState(false);
  const pago = m.tipo === 'cobro' || m.tipo === 'devolucion';
  const items = Array.isArray(m.items) ? m.items : [];
  return (
    <div className="py-3">
      <button type="button" disabled={!items.length} onClick={() => setAbierto(!abierto)} className="w-full flex items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <p className="font-medium text-[15px]">{TIPOS[m.tipo] || 'Movimiento'}{items.length ? ` · ${items.length} ${items.length === 1 ? 'producto' : 'productos'}` : ''}</p>
          <p className="text-xs text-neutral-500 truncate">{fecha(m.fecha)} {m.hora || ''}{!items.length && m.detalle ? ` · ${m.detalle}` : ''}{pago && m.medio ? ` · ${m.medio}` : ''}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className={`font-semibold ${pago ? 'text-emerald-600' : 'text-neutral-900'}`}>{pago ? '−' : ''}{plata(Math.abs(m.monto))}</span>
          {items.length > 0 && <ChevronDown className={`w-4 h-4 text-neutral-400 transition ${abierto ? 'rotate-180' : ''}`} />}
        </div>
      </button>
      {abierto && (
        <div className="mt-2 rounded-xl bg-neutral-50 px-3 py-2 text-sm">
          {items.map((it, i) => (
            <div key={i} className="flex justify-between gap-3 py-1"><span className="text-neutral-700">{cant(it.cantidad)} × {it.nombre}</span><span className="text-neutral-500 shrink-0">{plata(it.importe)}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MiCuenta() {
  const t = new URLSearchParams(useLocation().search).get('t') || '';
  const [d, setD] = useState(null); const [error, setError] = useState('');
  const [verPuntos, setVerPuntos] = useState(false);

  useEffect(() => {
    document.title = 'Mi cuenta';
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m);
    fetch('/api/index.php?accion=mi_cuenta', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-NF-App': '1' }, body: JSON.stringify({ t }) })
      .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'No se pudo abrir la cuenta'); setD(j); })
      .catch((e) => setError(e.message === 'Failed to fetch' ? 'Sin conexión. Probá de nuevo.' : e.message));
    return () => m.remove();
  }, [t]);

  const fondo = 'min-h-screen bg-neutral-100 text-neutral-900';
  if (error) return <div className={`${fondo} flex items-center justify-center p-6`}><div className="bg-white rounded-2xl p-6 text-center max-w-sm shadow-sm"><p className="font-semibold">No se pudo abrir tu cuenta</p><p className="text-sm text-neutral-500 mt-1">{error}</p></div></div>;
  if (!d) return <div className={`${fondo} flex items-center justify-center`}><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>;

  const p = d.puntos;
  const nombre = (d.cliente || '').split(' ')[0];
  return (
    <div className={fondo}>
      <div className="max-w-md mx-auto px-4 pb-10">
        <header className="pt-6 pb-4 flex items-center gap-2 text-neutral-600">
          <Store className="w-5 h-5" />
          <div className="min-w-0"><p className="font-semibold text-neutral-900 truncate">{d.comercio.nombre || 'Mi comercio'}</p>{d.comercio.direccion && <p className="text-xs truncate">{d.comercio.direccion}</p>}</div>
        </header>
        <h1 className="text-2xl font-bold mb-4">Hola{nombre ? `, ${nombre}` : ''}</h1>

        <section className="bg-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-neutral-500"><Wallet className="w-4 h-4" /> Tu cuenta</div>
          {d.saldo > 0.5 ? (
            <>
              <p className="text-4xl font-bold mt-2">{plata(d.saldo)}</p>
              <p className="text-sm text-neutral-500">es lo que debés hoy</p>
              {d.limite > 0 && (
                <div className="mt-4">
                  <div className="h-2 rounded-full bg-neutral-100 overflow-hidden"><div className="h-full bg-neutral-800" style={{ width: `${Math.min(100, d.saldo / d.limite * 100)}%` }} /></div>
                  <p className="text-xs text-neutral-500 mt-1.5">Podés llevar hasta {plata(d.limite)} · te quedan {plata(Math.max(0, d.limite - d.saldo))}</p>
                </div>
              )}
            </>
          ) : (
            <p className="flex items-center gap-2 text-xl font-semibold text-emerald-600 mt-2"><CheckCircle2 className="w-6 h-6" /> Estás al día</p>
          )}
        </section>

        {p && (
          <section className="bg-gradient-to-br from-amber-400 to-orange-500 text-white rounded-2xl p-5 shadow-sm mt-4">
            <div className="flex items-center gap-2 text-sm text-white/90"><Star className="w-4 h-4 fill-white" /> Tus puntos</div>
            <p className="text-4xl font-bold mt-2">{p.total.toLocaleString('es-AR')}</p>
            <p className="text-sm text-white/90">{p.total >= p.minimo ? `Valen ${plata(p.total * p.valor)} de descuento en tu próxima compra. Pedilo en la caja.` : `Te faltan ${(p.minimo - p.total).toLocaleString('es-AR')} para poder usarlos (desde ${p.minimo}).`}</p>
            <p className="text-xs text-white/80 mt-3">Sumás 1 punto por cada {plata(p.cada)} que pagás · cada punto vale {plata(p.valor)}</p>
            {p.movimientos.length > 0 && (
              <button type="button" onClick={() => setVerPuntos(!verPuntos)} className="mt-3 text-sm font-medium underline underline-offset-2">{verPuntos ? 'Ocultar' : 'Ver'} movimientos de puntos</button>
            )}
            {verPuntos && (
              <div className="mt-2 rounded-xl bg-white/15 px-3 py-1 text-sm divide-y divide-white/20">
                {p.movimientos.map((m, i) => (
                  <div key={i} className="flex justify-between gap-2 py-1.5"><span className="truncate">{fecha(m.fecha)} · {m.detalle}</span><b className="shrink-0">{m.puntos > 0 ? '+' : ''}{m.puntos}</b></div>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="bg-white rounded-2xl px-5 py-2 shadow-sm mt-4">
          <p className="text-sm text-neutral-500 pt-3">Movimientos</p>
          {!d.movimientos.length && <p className="text-sm text-neutral-500 py-4">Todavía no hay movimientos.</p>}
          <div className="divide-y divide-neutral-100">{d.movimientos.map((m, i) => <Movimiento key={i} m={m} />)}</div>
        </section>
        <p className="text-center text-xs text-neutral-400 mt-6">Este link es personal. No lo compartas.</p>
      </div>
    </div>
  );
}
