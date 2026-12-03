import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LOGO, logoOnError } from '@/lib/logo';

// Pantalla de ofertas para un televisor del local: pasa sola las promos del día, los combos y las ofertas por vencimiento.
// Se abre con el link secreto que da Promociones → «Pantalla para el televisor». Se actualiza sola cada 3 minutos.
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

async function pedir(t) {
  const r = await fetch('/api/index.php?accion=pantalla_ofertas', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', 'X-NF-App': '1' }, body: JSON.stringify({ t }) });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error || 'Sin conexión');
  return d;
}

function Foto({ p, grande }) {
  return p.foto
    ? <img src={p.foto} alt="" className={`${grande ? 'h-[38vh]' : 'h-[22vh]'} w-auto max-w-full object-contain rounded-3xl bg-white p-[1.5vh] shadow-2xl`} />
    : <div className={`${grande ? 'h-[38vh] w-[38vh]' : 'h-[22vh] w-[22vh]'} rounded-3xl bg-white/10 flex items-center justify-center text-[6vh]`}>🛒</div>;
}

function Slide({ o }) {
  const p0 = o.productos[0];
  const cuando = o.dias?.length ? `Solo los ${o.dias.map((d) => DIAS[d]).join(' y ')}` : o.hasta ? `Hasta el ${o.hasta.split('-').reverse().slice(0, 2).join('/')}` : 'Todos los días';
  return (
    <div className="h-full w-full grid grid-cols-2 items-center gap-[4vw] px-[6vw]">
      <div className="flex flex-wrap items-center justify-center gap-[2vw]">
        {o.productos.slice(0, o.tipo === 'combo' ? 3 : 1).map((p) => <Foto key={p.id} p={p} grande={o.tipo !== 'combo'} />)}
      </div>
      <div className="space-y-[2.5vh]">
        <span className="inline-block rounded-full bg-amber-400 text-black font-black px-[2vw] py-[0.8vh] text-[4vh] uppercase tracking-wide">
          {o.tipo === 'combo' ? 'Combo' : o.tipo === 'precio' ? 'Oferta' : o.etiqueta}
        </span>
        <p className="text-[6vh] font-extrabold leading-[1.05]">{o.tipo === 'combo' ? o.productos.map((p) => `${p.cantidad > 1 ? p.cantidad + ' ' : ''}${p.nombre}`).join(' + ') : p0.nombre}</p>
        {o.tipo === 'nxm' && <p className="text-[5vh] font-bold text-amber-300">Llevá {o.etiqueta.split('x')[0]}, pagá {o.etiqueta.split('x')[1]}</p>}
        {o.tipo === 'segunda' && <p className="text-[5vh] font-bold text-amber-300">La 2da unidad al {o.etiqueta.replace('2da al ', '')} de descuento</p>}
        {(o.tipo === 'combo' || o.tipo === 'precio') ? (
          <div className="flex items-end gap-[2vw]">
            <p className="text-[13vh] font-black leading-none text-emerald-400">{pesos(o.precio)}</p>
            {o.antes > o.precio && <p className="text-[5vh] line-through text-white/50 mb-[1.5vh]">{pesos(o.antes)}</p>}
          </div>
        ) : <p className="text-[9vh] font-black leading-none text-emerald-400">{pesos(p0.precio)} <span className="text-[3.5vh] font-semibold text-white/60">c/u</span></p>}
        {o.tipo !== 'combo' && o.tipo !== 'precio' && o.productos.length > 1 && <p className="text-[3vh] text-white/70">También en: {o.productos.slice(1, 5).map((p) => p.nombre).join(' · ')}{o.productos.length > 5 ? '…' : ''}</p>}
        <p className="text-[3vh] text-white/60">{cuando}</p>
      </div>
    </div>
  );
}

export default function PantallaOfertas() {
  const [sp] = useSearchParams();
  const t = sp.get('t') || '';
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [hora, setHora] = useState(new Date());
  useEffect(() => {
    let vivo = true;
    const cargar = () => pedir(t).then((x) => { if (vivo) { setD(x); setError(''); } }).catch((e) => { if (vivo) setError(e.message); });
    cargar();
    const a = setInterval(cargar, 3 * 60 * 1000);
    const b = setInterval(() => setHora(new Date()), 30000);
    return () => { vivo = false; clearInterval(a); clearInterval(b); };
  }, [t]);
  const n = d?.ofertas?.length || 0;
  useEffect(() => { if (n < 2) return undefined; const x = setInterval(() => setI((v) => (v + 1) % n), 8000); return () => clearInterval(x); }, [n]);
  const pantallaCompleta = () => { try { document.documentElement.requestFullscreen?.(); } catch { /* */ } };

  return (
    <div onClick={pantallaCompleta} className="fixed inset-0 bg-gradient-to-br from-[#0b1a3a] via-[#0a1228] to-black text-white overflow-hidden cursor-none select-none">
      <header className="absolute top-0 inset-x-0 h-[12vh] flex items-center justify-between px-[4vw]">
        <div className="flex items-center gap-[1.5vw]">
          <img src={d?.comercio?.logo || LOGO} onError={logoOnError} alt="" className="h-[7vh] w-auto" />
          <span className="text-[4.5vh] font-extrabold">{d?.comercio?.nombre || ''}</span>
        </div>
        <span className="text-[4vh] font-bold text-white/80">{hora.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
      </header>
      <main className="absolute top-[12vh] bottom-[8vh] inset-x-0">
        {!d && !error && <p className="h-full flex items-center justify-center text-[4vh] text-white/60">Cargando ofertas…</p>}
        {error && !d && <p className="h-full flex items-center justify-center text-[4vh] text-white/60 text-center px-[8vw]">{error}</p>}
        {d && n === 0 && <p className="h-full flex items-center justify-center text-[5vh] text-white/70 text-center px-[8vw]">Hoy no hay ofertas cargadas</p>}
        {d && n > 0 && <div key={i} className="h-full animate-in fade-in duration-700"><Slide o={d.ofertas[i % n]} /></div>}
      </main>
      <footer className="absolute bottom-0 inset-x-0 h-[8vh] flex items-center justify-center gap-[0.8vw]">
        {n > 1 && d.ofertas.map((_, k) => <span key={k} className={`h-[1.2vh] rounded-full transition-all ${k === i % n ? 'w-[3vw] bg-amber-400' : 'w-[1.2vh] bg-white/30'}`} />)}
      </footer>
    </div>
  );
}
