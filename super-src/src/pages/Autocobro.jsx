import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency, kilos } from '@/lib/format';
import IdentificarCara from '@/components/autocobro/IdentificarCara';
import TecladoPantalla, { aplicarTecla } from '@/components/autocobro/TecladoPantalla';
import SeguridadCamara from '@/components/autocobro/SeguridadCamara';
import { buscarEnBase } from '@/lib/super';
import { leerBalanza, leerConfigBalanza, balanzaDelServidor, normalizarEAN, eanValido } from '@/lib/super';
import { imprimirHTML, htmlTicket, htmlFactura } from '@/lib/ticket';
import { cargarLibQR, dibujarQR } from '@/lib/qr';
import { usePromos, aplicarPromos, promoDeProducto } from '@/lib/promos';
import { Minus, Plus, Trash2, Loader2, CheckCircle2, ScanLine, X, LogOut, Search, Camera, Keyboard, Tag, CreditCard, QrCode } from 'lucide-react';

// Pantalla de autocobro: el cliente escanea sus productos y paga con QR de Mercado Pago.
// Los precios los calcula el servidor; la venta se registra sola cuando Mercado Pago confirma el pago.
const esCompu = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
const redondear = (n) => Math.round(n * 100) / 100;

function Configurar({ onListo }) {
  const [f, setF] = useState({ token: '', nombre: '', calle: '', numero: '', ciudad: '', provincia: 'Buenos Aires', lat: '', lng: '' });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ubicar = () => navigator.geolocation?.getCurrentPosition((p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })));
  const guardar = async () => {
    setGuardando(true); setError('');
    try {
      await base44.functions.invoke('mpConfigurar', { token: f.token.trim(), sucursal: { nombre: f.nombre, calle: f.calle, numero: f.numero, ciudad: f.ciudad, provincia: f.provincia, lat: f.lat, lng: f.lng } });
      onListo();
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  };
  return (
    <div className="max-w-lg mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-bold">Configurar el cobro con QR</h1>
      <p className="text-sm text-muted-foreground">Se hace una sola vez. En Mercado Pago entrá a <b>Tu negocio → Configuración → Credenciales de producción</b> (o en mercadopago.com.ar/developers) y copiá el <b>Access Token</b> (empieza con APP_USR-). Queda guardado solo en el servidor.</p>
      <div><Label>Access Token de Mercado Pago</Label><Input value={f.token} onChange={set('token')} placeholder="APP_USR-..." autoComplete="off" /></div>
      <div><Label>Nombre del comercio</Label><Input value={f.nombre} onChange={set('nombre')} placeholder="Ej: Súper Central" /></div>
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2"><Label>Calle</Label><Input value={f.calle} onChange={set('calle')} /></div>
        <div><Label>Número</Label><Input value={f.numero} onChange={set('numero')} inputMode="numeric" /></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><Label>Ciudad</Label><Input value={f.ciudad} onChange={set('ciudad')} /></div>
        <div><Label>Provincia</Label><Input value={f.provincia} onChange={set('provincia')} /></div>
      </div>
      <Button type="button" variant="outline" onClick={ubicar} className="w-full">{f.lat ? `📍 Ubicación tomada (${f.lat}, ${f.lng})` : '📍 Tomar la ubicación del comercio (estando en el local)'}</Button>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      <Button onClick={guardar} disabled={guardando} className="w-full h-12">{guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Guardar y crear la caja de autocobro'}</Button>
      <Link to="/autocobro?prueba=1" className="block text-center text-sm text-amber-400 underline">Probar solo la cara (sin Mercado Pago, no cobra)</Link>
      <Link to="/" className="block text-center text-sm text-muted-foreground underline">Volver</Link>
    </div>
  );
}

export default function Autocobro() {
  const { user } = useAuth();
  const [estadoMP, setEstadoMP] = useState(null);
  const [lineas, setLineas] = useState([]);
  const [codigo, setCodigo] = useState('');
  const [aviso, setAviso] = useState(null);
  const [cobro, setCobro] = useState(null);   // { order_id, qr, total, estado }
  const [creando, setCreando] = useState(false);
  // Cámara para leer códigos: apagada si hay lector de mano (se recuerda en el equipo); el cliente la puede prender
  const [camaraCodigos, setCamaraCodigos] = useState(() => { try { const v = localStorage.getItem('autocobro_camara'); return v ? v === '1' : !window.matchMedia('(pointer:fine)').matches; } catch { return false; } });
  const usarCamara = (v) => { setCamaraCodigos(v); try { localStorage.setItem('autocobro_camara', v ? '1' : '0'); } catch { /* */ } };
  const [buscar, setBuscar] = useState(false);
  const [aMano, setAMano] = useState(false); // escribir el código de barras con el teclado en pantalla
  const [codigoMano, setCodigoMano] = useState('');
  const [texto, setTexto] = useState('');
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [cliente, setCliente] = useState(null);
  // Seguridad (opcional): foto de cada compra, revisión con IA y aviso de producto sin escanear
  const camSeg = useRef(null);
  const ultimoEscaneo = useRef(0);
  const avisosSinEscanear = useRef(0);
  const [videoCodigos, setVideoCodigos] = useState(null);
  useEffect(() => { avisosSinEscanear.current = 0; }, [cliente]); // { pase, nombre } cuando el autocobro pide la cara
  // Modo prueba (?prueba=1): pide la cara aunque no esté activada y no cobra; sirve sin Mercado Pago configurado
  const [params] = useSearchParams();
  const prueba = params.get('prueba') === '1';
  // Ticket impreso al pagar: se activa en cada cabina una sola vez abriendo /autocobro?ticket=1 (y se apaga con ?ticket=0)
  const [conTicket] = useState(() => {
    try {
      const t = params.get('ticket'); if (t === '1' || t === '0') localStorage.setItem('autocobro_ticket', t);
      const a = params.get('ancho'); if (a === '58' || a === '80') localStorage.setItem('ticket_ancho', a);
      return localStorage.getItem('autocobro_ticket') === '1';
    } catch { return false; }
  });
  const comercio = useRef(null);
  useEffect(() => { if (conTicket) base44.entities.Config.list('-created_date', 1).then((r) => { comercio.current = r?.[0] || null; }).catch(() => {}); }, [conTicket]);
  const entrada = useRef(null);
  const [balanza, setBalanza] = useState(() => leerConfigBalanza());
  useEffect(() => { balanzaDelServidor().then(setBalanza); }, []);

  useEffect(() => { cargarLibQR(); }, []);
  // Factura electrónica de ARCA (si el dueño la activó con "facturar cada venta")
  const arca = useRef(null);
  useEffect(() => { base44.functions.invoke('arcaEstadoCaja', {}).then((r) => { arca.current = r.data; }).catch(() => {}); }, []);
  const navegar = useNavigate();
  // Salir del kiosco pide el PIN del dueño: el cliente no puede pasar al resto del sistema
  const salir = async () => {
    // En modo prueba el dueño sale directo (no es la pantalla de los clientes)
    if (prueba && user?.role === 'admin') { navegar('/'); return; }
    const pin = prompt('PIN del dueño para salir del autocobro');
    if (pin === null) return;
    try {
      const r = (await base44.functions.invoke('mpSalirKiosco', { pin })).data;
      if (r?.sin_pin) alert('Ojo: no hay PIN configurado. Ponelo en Configuración para que los clientes no puedan salir del autocobro.');
      if (user?.role === 'kiosco') { base44.auth.logout('/login'); return; }
      navegar('/');
    } catch (e) { alert(e.message || 'PIN incorrecto'); }
  };
  const cargarEstado = () => base44.functions.invoke('mpEstado', {}).then((r) => setEstadoMP(r.data)).catch(() => setEstadoMP({ configurado: false }));
  useEffect(() => { cargarEstado(); }, []);

  const promos = usePromos();
  const bruto = redondear(lineas.reduce((a, l) => a + l.precio * l.cantidad, 0));
  // Promociones del día: el mismo cálculo que hace el servidor al armar el cobro
  const promo = useMemo(() => aplicarPromos(lineas.map((l) => ({ repuesto_id: l.rep.id, cantidad: l.cantidad, precio_unitario: l.precio })), promos), [lineas, promos]);
  const total = redondear(bruto - promo.descuento);
  const enfocar = () => { if (esCompu()) setTimeout(() => entrada.current?.focus(), 30); };
  useEffect(enfocar, [cobro]);
  const avisar = (texto, tipo = 'ok') => { setAviso({ texto, tipo }); clearTimeout(avisar.t); avisar.t = setTimeout(() => setAviso(null), 3500); };

  const agregar = (rep, cantidad = 1, extra = {}) => {
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.rep.id === rep.id && !l.pesable && !extra.pesable);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + cantidad } : l));
      return [{ key: `${rep.id}-${Date.now()}`, rep, cantidad, precio: Number(rep.precio_venta) || 0, ...extra }, ...ls];
    });
    ultimoEscaneo.current = Date.now();
    if (navigator.vibrate) navigator.vibrate(40);
  };

  const procesar = async (valor) => {
    const d = String(valor || '').replace(/\D/g, '');
    setCodigo('');
    if (!d || cobro) return;
    try {
      const bz = leerBalanza(d, balanza);
      const q = bz ? bz.plu : normalizarEAN(d);
      if (!bz && !eanValido(q)) { avisar('No se leyó bien. Probá de nuevo.', 'error'); return; }
      const r = (await base44.functions.invoke('stockBuscar', { q: bz ? bz.plu : (d.length === 13 ? d : q), limite: 5 })).data || {};
      const rep = r.exacto || (r.resultados || []).find((x) => (bz ? String(x.codigo).replace(/^0+/, '') === bz.plu.replace(/^0+/, '') : normalizarEAN(x.codigo_barras) === q));
      if (!rep && prueba) {
        // Modo prueba: si el producto no está cargado en el sistema, se muestra igual desde la base de productos (sin precio)
        const b = await buscarEnBase(d.length === 13 ? d : q).catch(() => null);
        agregar({ id: `prueba-${q}`, nombre: b ? `${b.nombre}` : `Código ${q}`, precio_venta: 0 });
        avisar(b ? `${b.nombre} (prueba: sin precio cargado)` : `Código ${q} (no está en el sistema)`);
        return;
      }
      if (!rep) { avisar('No encontramos ese código. Buscalo por nombre o llamá al personal.', 'error'); setBuscar(true); return; }
      if (!(Number(rep.precio_venta) > 0)) { avisar(`${rep.nombre} no tiene precio cargado. Llamá al personal.`, 'error'); return; }
      if (bz) {
        const pu = Number(rep.precio_venta);
        if (bz.pesoKg != null) agregar(rep, bz.pesoKg, { pesable: true });
        else { const kg = Math.max(0.001, Math.round(bz.importe / pu * 1000) / 1000); agregar(rep, kg, { pesable: true, precio: bz.importe / kg, importe: bz.importe }); }
      } else agregar(rep);
      avisar(rep.nombre);
    } catch (e) { avisar(e.message || 'Sin conexión', 'error'); } finally { enfocar(); }
  };

  // Lector de mano (USB): escribe los números muy rápido y termina con Enter. Se captura aunque ningún campo
  // tenga el foco, así el cliente no tiene que tocar nada
  const procesarRef = useRef(procesar); procesarRef.current = procesar;
  useEffect(() => {
    let buf = ''; let ult = 0;
    const tecla = (e) => {
      if (buscar || cobro || aMano) return;
      const enCampo = e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName);
      if (enCampo) return; // si el campo tiene el foco, lo maneja el formulario
      const ahora = Date.now();
      if (ahora - ult > 80) buf = '';
      ult = ahora;
      if (e.key === 'Enter') { if (buf.length >= 6) { procesarRef.current(buf); e.preventDefault(); } buf = ''; return; }
      if (/^\d$/.test(e.key)) buf += e.key;
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [buscar, cobro, aMano]);

  // Buscar por nombre (producto sin código o que no se lee)
  useEffect(() => {
    if (!buscar) return undefined;
    const q = texto.trim();
    if (q.length < 2) { setResultados([]); return undefined; }
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = (await base44.functions.invoke('stockBuscar', { q, limite: 20 })).data || {};
        const lista = [r.exacto, ...(r.resultados || [])].filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);
        setResultados(prueba ? lista : lista.filter((x) => Number(x.precio_venta) > 0 && Number(x.stock_minimo || 0) + Number(x.cantidad || 0) !== 0));
      } catch { setResultados([]); } finally { setBuscando(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [texto, buscar]);
  const elegir = (rep) => { agregar(rep); avisar(rep.nombre); setBuscar(false); setTexto(''); setResultados([]); enfocar(); };

  const pagar = async (medio = 'qr') => {
    if (!lineas.length) return;
    setCreando(true);
    try {
      const items = lineas.map((l) => ({ repuesto_id: l.rep.id, cantidad: l.cantidad, ...(l.importe ? { importe: l.importe } : {}) }));
      const foto = estadoMP?.seg?.foto ? camSeg.current?.capturar() || '' : '';
      const r = (await base44.functions.invoke('mpCrearOrden', { items, pase: cliente?.pase || '', medio })).data;
      if (estadoMP?.seg?.foto || estadoMP?.seg?.aviso) base44.functions.invoke('segFoto', { order_id: r.order_id, imagen: foto, avisos: avisosSinEscanear.current }).catch(() => {});
      // Tarjeta: el total ya está en el posnet de la cabina
      if (r.tipo === 'point') { setCobro({ order_id: r.order_id, tarjeta: true, total: r.total, estado: 'esperando', desde: Date.now() }); return; }
      const qr = await dibujarQR(r.qr_data);
      if (!qr) {
        base44.functions.invoke('mpCancelarOrden', { order_id: r.order_id }).catch(() => {});
        throw new Error('No se pudo mostrar el QR. Revisá la conexión a internet y probá de nuevo.');
      }
      setCobro({ order_id: r.order_id, qr, total: r.total, estado: 'esperando', desde: Date.now() });
    } catch (e) {
      avisar(e.message, 'error');
      if (e.status === 403 && estadoMP?.cara) setCliente(null); // el pase venció: que se identifique de nuevo
    } finally { setCreando(false); }
  };

  // Pregunta el estado del pago cada 2,5 segundos
  useEffect(() => {
    if (!cobro || cobro.estado !== 'esperando') return undefined;
    let vivo = true;
    const t = setInterval(async () => {
      try {
        const r = (await base44.functions.invoke('mpEstadoOrden', { order_id: cobro.order_id })).data;
        if (!vivo) return;
        if (r.estado === 'esperando' && r.en_posnet) setCobro((c) => (c && !c.en_posnet ? { ...c, en_posnet: true } : c));
        if (r.estado === 'pagado') {
          setCobro((c) => ({ ...c, estado: 'pagado', puntos: r.puntos || null }));
          if (conTicket || (arca.current?.activa && arca.current?.auto)) {
            const pts = r.puntos;
            const lin = lineas.map((l) => ({ nombre: l.rep.nombre, cantidad: l.cantidad, pesable: !!l.pesable, precio: l.precio }));
            const pr = promo; const br = bruto; const tot = cobro.total; const tarj = cobro.tarjeta;
            (async () => {
              let factura = '';
              if (arca.current?.activa && arca.current?.auto && r.venta_id) {
                try {
                  const f = (await Promise.race([base44.functions.invoke('arcaFacturar', { venta_id: r.venta_id }), new Promise((_, x) => setTimeout(() => x(new Error('tiempo')), 9000))])).data;
                  if (f.estado === 'autorizada') factura = htmlFactura(f.factura, await dibujarQR(f.factura.qr, 240));
                } catch { /* queda pendiente y se hace sola */ }
              }
              if (!conTicket) return;
              imprimirHTML(htmlTicket({ comercio: comercio.current, total: tot, pago: tarj ? ({ debito: 'Tarjeta de débito', credito: 'Tarjeta de crédito' }[r.medio] || 'Tarjeta') : 'QR / Mercado Pago',
                lineas: lin, factura,
                extra: (pr.detalle.length ? `<p>Subtotal ${formatCurrency(br)}<br>${pr.detalle.map((x) => `Promo ${x.nombre}${x.veces > 1 ? ` (x${x.veces})` : ''}: −${formatCurrency(x.monto)}`).join('<br>')}</p>` : '') + (pts?.ganados > 0 ? `<p>Sumaste ${pts.ganados} puntos · Tenés ${pts.total}</p>` : '') }));
            })();
          }
          setLineas([]); avisosSinEscanear.current = 0;
          if (estadoMP?.seg?.ia && estadoMP?.seg?.foto) base44.functions.invoke('segRevisar', { order_id: cobro.order_id }).catch(() => {});
        }
        else if (r.estado !== 'esperando') setCobro((c) => ({ ...c, estado: r.estado }));
      } catch { /* reintenta */ }
    }, 2500);
    return () => { vivo = false; clearInterval(t); };
  }, [cobro?.order_id, cobro?.estado]);

  // Después de pagar, a los 8 segundos vuelve a empezar
  useEffect(() => {
    if (cobro?.estado !== 'pagado') return undefined;
    const t = setTimeout(() => { setCobro(null); setCliente(null); }, 8000);
    return () => clearTimeout(t);
  }, [cobro?.estado]);

  // Si el cliente se va sin terminar: a los 3 minutos sin tocar nada, la pantalla se vuelve a bloquear
  useEffect(() => {
    if (!cliente || cobro) return undefined;
    const t = setTimeout(() => { setLineas([]); setCliente(null); }, 180000);
    return () => clearTimeout(t);
  }, [cliente, lineas, cobro]);

  const cancelar = async () => {
    if (cobro?.order_id && cobro.estado === 'esperando') base44.functions.invoke('mpCancelarOrden', { order_id: cobro.order_id }).catch(() => {});
    setCobro(null);
  };

  if (!estadoMP) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  if (!estadoMP.configurado && !prueba) {
    return user?.role === 'admin' ? <Configurar onListo={cargarEstado} />
      : <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center"><p>El dueño tiene que configurar el cobro con Mercado Pago.</p><Link to="/" className="underline">Volver</Link></div>;
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <ScanLine className="h-6 w-6 text-primary shrink-0" />
          <div className="min-w-0">
            <p className="text-lg sm:text-xl font-bold leading-tight">Autocobro{prueba && <span className="ml-2 text-[10px] font-semibold rounded-full bg-amber-400 text-black px-2 py-0.5 align-middle">PRUEBA</span>}</p>
            <p className="text-xs text-muted-foreground truncate">{cliente ? `Hola, ${cliente.nombre} 👋` : prueba ? 'No se cobra ni se descuenta stock' : estadoMP.sucursal}</p>
          </div>
        </div>
        <button onClick={salir} className="text-xs text-muted-foreground flex items-center gap-1 opacity-60 shrink-0"><LogOut className="h-3.5 w-3.5" /> Salir</button>
      </header>

      {(estadoMP.cara || prueba) && !cliente ? <IdentificarCara onListo={setCliente} prueba={prueba} /> : (<>
      <main className="flex-1 w-full max-w-3xl lg:max-w-6xl mx-auto p-3 sm:p-4 pb-36 grid gap-3 lg:grid-cols-2 lg:items-start content-start">
        <div className="space-y-3 lg:sticky lg:top-3">
        {camaraCodigos && <EscanerCamara onCodigo={procesar} continuo embebido onVideo={setVideoCodigos} />}
        <SeguridadCamara ref={camSeg} activa={!!(estadoMP.seg?.foto || estadoMP.seg?.aviso)} aviso={!!estadoMP.seg?.aviso} videoExterno={camaraCodigos ? videoCodigos : null}
          ultimoEscaneo={ultimoEscaneo} onSinEscanear={() => { avisosSinEscanear.current += 1; avisar('¿Te olvidaste de escanear algo? Pasá cada producto por el lector.', 'error'); }} />
        {(estadoMP.seg?.foto || estadoMP.seg?.aviso) && <p className="text-xs text-muted-foreground text-center">📷 Este autocobro registra imágenes por seguridad.</p>}
        <form onSubmit={(e) => { e.preventDefault(); procesar(codigo); }} className={camaraCodigos ? 'hidden' : ''}>
          <div className="rounded-2xl border-2 border-dashed border-primary/40 p-6 text-center">
            <ScanLine className="h-12 w-12 mx-auto text-primary mb-2" />
            <p className="text-xl font-semibold">Pasá cada producto por el lector</p>
            <input ref={entrada} value={codigo} onChange={(e) => setCodigo(e.target.value)} className="sr-only" tabIndex={-1} aria-hidden="true" autoComplete="off" />
          </div>
        </form>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-12 text-base gap-2" onClick={() => { setBuscar(true); setTexto(''); }}><Search className="h-5 w-5" /> Buscar por nombre</Button>
          <Button variant="outline" className="h-12 text-base gap-2" onClick={() => { setAMano(true); setCodigoMano(''); }}><Keyboard className="h-5 w-5" /> Escribir el código</Button>
          <Button variant="outline" className="h-12 text-base gap-2 col-span-2" onClick={() => usarCamara(!camaraCodigos)}><Camera className="h-5 w-5" /> {camaraCodigos ? 'Usar el lector' : 'Usar la cámara'}</Button>
        </div>

        {aviso && <div className={`rounded-2xl px-5 py-4 text-lg font-semibold text-center ${aviso.tipo === 'error' ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}`}>{aviso.texto}</div>}
        </div>
        <div className="space-y-2">

        {lineas.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground"><p className="text-2xl font-semibold text-foreground">{camaraCodigos ? 'Mostrá cada producto a la cámara' : 'Pasá cada producto por el lector'}</p><p className="mt-1">Tu compra va apareciendo acá. Cuando termines, pagás con el QR desde tu celular.</p></div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground px-1">{(() => { const n = lineas.reduce((a, l) => a + (l.pesable ? 1 : l.cantidad), 0); return `${n} ${n === 1 ? 'producto' : 'productos'}`; })()}</p>
            {lineas.map((l, i) => (
              <div key={l.key} className={`rounded-2xl border p-3 sm:p-4 transition-colors ${i === 0 ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-border bg-card'}`}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base sm:text-lg font-medium break-words min-w-0">{l.rep.nombre}</p>
                  <div className="text-right shrink-0">
                    <b className={`text-base sm:text-lg ${promo.por_linea[i] ? 'line-through text-muted-foreground font-normal' : ''}`}>{formatCurrency(l.precio * l.cantidad)}</b>
                    {promo.por_linea[i] > 0 && <p className="text-base sm:text-lg font-bold text-emerald-400">{formatCurrency(l.precio * l.cantidad - promo.por_linea[i])}</p>}
                  </div>
                </div>
                {(() => { const pr = promoDeProducto(promos, l.rep.id); return pr && !promo.por_linea[i] ? <p className="text-sm text-emerald-400 mt-1 flex items-center gap-1"><Tag className="h-4 w-4" /> {pr.nombre}</p> : null; })()}
                <div className="flex items-center justify-between gap-2 mt-2">
                  <p className="text-sm text-muted-foreground">{l.pesable ? `${kilos(l.cantidad)} kg` : `${formatCurrency(l.precio)} c/u`}</p>
                  <div className="flex items-center gap-2">
                    {!l.pesable && (<>
                      <button onClick={() => setLineas((ls) => ls.map((x) => (x.key === l.key ? { ...x, cantidad: Math.max(1, x.cantidad - 1) } : x)))} className="h-10 w-10 rounded-xl border border-border flex items-center justify-center"><Minus className="h-4 w-4" /></button>
                      <span className="w-7 text-center text-lg font-bold">{l.cantidad}</span>
                      <button onClick={() => setLineas((ls) => ls.map((x) => (x.key === l.key ? { ...x, cantidad: x.cantidad + 1 } : x)))} className="h-10 w-10 rounded-xl border border-border flex items-center justify-center"><Plus className="h-4 w-4" /></button>
                    </>)}
                    <button onClick={() => setLineas((ls) => ls.filter((x) => x.key !== l.key))} className="h-10 w-10 rounded-xl flex items-center justify-center text-muted-foreground" title="Sacar"><Trash2 className="h-5 w-5" /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        </div>
      </main>

      <footer className="fixed bottom-0 inset-x-0 bg-background/95 backdrop-blur border-t border-border p-4">
        <div className="max-w-3xl lg:max-w-6xl mx-auto flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">Total{promo.descuento > 0 && <span className="text-emerald-400 font-semibold"> · ahorrás {formatCurrency(promo.descuento)} con promos</span>}</p>
            <p className="text-3xl sm:text-4xl font-bold leading-tight">{formatCurrency(total)}</p>
            {lineas.length > 0 && <button className="text-xs text-muted-foreground underline" onClick={() => { if (confirm('¿Borrar toda la lista y empezar de nuevo?')) setLineas([]); }}>Empezar de nuevo</button>}
            {cliente && lineas.length === 0 && <button className="text-xs text-muted-foreground underline" onClick={() => setCliente(null)}>Terminar</button>}
          </div>
          {prueba ? <Button onClick={() => { setLineas([]); setCliente(null); }} className="h-14 px-5 sm:px-8 text-lg sm:text-xl bg-amber-500 hover:bg-amber-400 text-black shrink-0">Fin de la prueba</Button> : (
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            {estadoMP?.point && (
              <Button onClick={() => pagar('tarjeta')} disabled={!lineas.length || creando} className="h-14 px-5 sm:px-8 text-lg sm:text-xl bg-emerald-600 hover:bg-emerald-500 text-white gap-2">
                {creando ? <Loader2 className="h-6 w-6 animate-spin" /> : <><CreditCard className="h-6 w-6" /> Pagar con tarjeta</>}
              </Button>
            )}
            <Button onClick={() => pagar('qr')} disabled={!lineas.length || creando} className="h-14 px-5 sm:px-8 text-lg sm:text-xl bg-sky-500 hover:bg-sky-400 text-white gap-2">
              {creando ? <Loader2 className="h-6 w-6 animate-spin" /> : <>{estadoMP?.point && <QrCode className="h-6 w-6" />} Pagar con QR</>}
            </Button>
          </div>)}
        </div>
      </footer>
      </>)}

      {buscar && !cobro && (
        <div className="fixed inset-0 z-50 bg-background flex flex-col">
          <div className="flex items-center gap-2 p-3 border-b border-border">
            <Search className="h-6 w-6 text-muted-foreground shrink-0" />
            <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribí el nombre del producto (ej: yerba, leche)" className="h-14 text-xl" inputMode="none" />
            <Button variant="outline" className="h-14 px-5" onClick={() => { setBuscar(false); enfocar(); }}>Cerrar</Button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 max-w-3xl w-full mx-auto">
            {buscando && <p className="text-center text-muted-foreground py-4"><Loader2 className="h-6 w-6 animate-spin inline" /></p>}
            {!buscando && texto.trim().length >= 2 && resultados.length === 0 && <p className="text-center text-lg text-muted-foreground py-8">No encontramos ese producto. Llamá al personal.</p>}
            {resultados.map((r) => (
              <button key={r.id} onClick={() => elegir(r)} className="w-full rounded-2xl border border-border bg-card p-4 flex items-center justify-between gap-3 text-left active:bg-primary/20">
                <span className="text-lg font-medium break-words min-w-0">{r.nombre}</span>
                <b className="text-lg shrink-0">{Number(r.precio_venta) > 0 ? formatCurrency(r.precio_venta) : 'sin precio'}</b>
              </button>
            ))}
          </div>
          <div className="border-t border-border p-3 bg-background"><TecladoPantalla onTecla={(v) => setTexto((t) => aplicarTecla(t, v))} /></div>
        </div>
      )}

      {aMano && !cobro && (
        <div className="fixed inset-0 z-50 bg-background flex flex-col items-center justify-center gap-4 p-4">
          <p className="text-2xl font-bold">Escribí los números del código de barras</p>
          <p className="text-4xl font-mono tracking-widest min-h-[3rem] break-all text-center">{codigoMano || <span className="text-muted-foreground text-2xl">— — —</span>}</p>
          <TecladoPantalla numerico onTecla={(v) => setCodigoMano((t) => aplicarTecla(t, v).slice(0, 14))} />
          <div className="flex gap-2 w-full max-w-sm">
            <Button variant="outline" className="h-14 flex-1 text-lg" onClick={() => setAMano(false)}>Cancelar</Button>
            <Button className="h-14 flex-1 text-lg" disabled={codigoMano.length < 6} onClick={() => { const c = codigoMano; setAMano(false); procesar(c); }}>Agregar</Button>
          </div>
        </div>
      )}

      {cobro && (
        <div className="fixed inset-0 z-50 bg-background/95 flex flex-col items-center justify-center p-6 text-center">
          {cobro.estado === 'esperando' && cobro.tarjeta && (<>
            <CreditCard className="h-20 w-20 text-sky-400" />
            <p className="text-3xl font-bold mt-4">Pagá {formatCurrency(cobro.total)} en el posnet</p>
            <p className="text-xl text-muted-foreground mt-2">{cobro.en_posnet ? 'Seguí las indicaciones del posnet.' : 'Apoyá, insertá o pasá tu tarjeta en el posnet de al lado.'}</p>
            <p className="mt-6 flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Esperando el pago…</p>
            <Button variant="outline" onClick={cancelar} className="mt-6 gap-2"><X className="h-4 w-4" /> Cancelar</Button>
          </>)}
          {cobro.estado === 'esperando' && !cobro.tarjeta && (<>
            <p className="text-2xl font-bold">Pagá {formatCurrency(cobro.total)}</p>
            <p className="text-muted-foreground mt-1">Escaneá el QR con Mercado Pago o la app de tu banco</p>
            <img src={cobro.qr} alt="QR de pago" className="mt-5 w-72 h-72 sm:w-96 sm:h-96 rounded-2xl bg-white p-3" />
            <p className="mt-4 flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Esperando el pago…</p>
            <Button variant="outline" onClick={cancelar} className="mt-6 gap-2"><X className="h-4 w-4" /> Cancelar</Button>
          </>)}
          {cobro.estado === 'pagado' && (<>
            <CheckCircle2 className="h-24 w-24 text-emerald-400" />
            <p className="text-4xl font-bold mt-4">¡Pago aprobado!</p>
            <p className="text-xl text-muted-foreground mt-2">Gracias por tu compra. Ya podés retirar tus productos{conTicket ? ' y tu ticket' : ''}.</p>
            {cobro.puntos?.ganados > 0 && <p className="text-xl font-semibold text-amber-500 mt-4">Sumaste {cobro.puntos.ganados} {cobro.puntos.ganados === 1 ? 'punto' : 'puntos'} · Tenés {cobro.puntos.total}</p>}
          </>)}
          {['expired', 'canceled', 'refunded', 'failed'].includes(cobro.estado) && (<>
            <p className="text-2xl font-bold">El pago no se completó</p>
            <p className="text-muted-foreground mt-1">{cobro.estado === 'failed' ? 'La tarjeta fue rechazada. Probá con otra o pagá con QR.' : cobro.estado === 'expired' ? `Pasó el tiempo ${cobro.tarjeta ? 'para pagar' : 'del QR'}.` : 'Se canceló el cobro.'} Tus productos siguen en la lista.</p>
            <Button onClick={() => setCobro(null)} className="mt-6">Volver</Button>
          </>)}
        </div>
      )}
    </div>
  );
}
