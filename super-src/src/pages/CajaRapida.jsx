import { useEffect, useMemo, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import MedioPago, { pagoInicial, pagosDe, errorPago, nombreMedio } from '@/components/MedioPago';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import { imprimirHTML, htmlFactura } from '@/lib/ticket';
import { dibujarQR } from '@/lib/qr';
import { usePromos, aplicarPromos, promoDeProducto } from '@/lib/promos';
import { useCajaOffline, buscarSinConexion, promosSinConexion, encolarVenta, nuevoIdOffline, subirPendientes, fechaCopia } from '@/lib/offline';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { formatCurrency, todayISO, kilos } from '@/lib/format';
import { buscarEnBase, leerBalanza, leerConfigBalanza, guardarBalanzaServidor, balanzaDelServidor, normalizarEAN, eanValido, categoriasDelRubro, nombreCategoria } from '@/lib/super';
import { Minus, Plus, Trash2, ShoppingCart, Loader2, Printer, Scale, Search, Tag, WifiOff, CloudUpload } from 'lucide-react';

// Caja rápida de supermercado: escanear varios productos, armar el ticket, cobrar y calcular el vuelto.
// El servidor descuenta el stock y registra la venta y la caja en un solo paso.
const redondear = (n) => Math.round(n * 100) / 100;
const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const esCompu = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;

export default function CajaRapida() {
  const { user } = useAuth();
  const [lineas, setLineas] = useState([]);
  const [codigo, setCodigo] = useState('');
  const [aviso, setAviso] = useState(null);         // { tipo: 'ok'|'error', texto }
  const [buscando, setBuscando] = useState(false);
  const [resultados, setResultados] = useState([]); // búsqueda por nombre
  const [alta, setAlta] = useState(null);           // producto que no está en el stock
  const [cobrar, setCobrar] = useState(false);
  const [pago, setPago] = useState(pagoInicial());
  const [pagaCon, setPagaCon] = useState('');
  const [clienteFiado, setClienteFiado] = useState('');
  const [cuentas, setCuentas] = useState([]);
  const [ptsConf, setPtsConf] = useState(null);
  const [usarPuntos, setUsarPuntos] = useState(false);
  // Factura electrónica de ARCA
  const [arca, setArca] = useState(null);
  useEffect(() => { base44.functions.invoke('arcaEstadoCaja', {}).then((r) => setArca(r.data)).catch(() => {}); }, []);
  const [fact, setFact] = useState({ pedir: false, doc: '', cond: 5 });
  const [guardando, setGuardando] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [balanza, setBalanza] = useState(leerConfigBalanza());
  const [verBalanza, setVerBalanza] = useState(false);
  useEffect(() => { balanzaDelServidor().then(setBalanza); }, []);
  const entrada = useRef(null);
  const [comercio, setComercio] = useState(null);
  useEffect(() => { base44.entities.Config.list('-created_date', 1).then((r) => setComercio(r?.[0] || null)).catch(() => {}); }, []);

  const off = useCajaOffline();
  const [promosOff, setPromosOff] = useState([]);
  const [copiaHora, setCopiaHora] = useState(null);
  useEffect(() => {
    if (off.enLinea) return;
    promosSinConexion(todayISO()).then(setPromosOff);
    fechaCopia().then(setCopiaHora);
  }, [off.enLinea]);
  const promosOnline = usePromos();
  const promos = off.enLinea ? promosOnline : promosOff;
  const bruto = useMemo(() => redondear(lineas.reduce((a, l) => a + l.precio_unitario * l.cantidad, 0)), [lineas]);
  // Promociones del día (2x1, 2da unidad, combos): mismo cálculo que el servidor
  const promo = useMemo(() => aplicarPromos(lineas.map((l) => ({ repuesto_id: l.rep.id, cantidad: l.cantidad, precio_unitario: l.precio_unitario })), promos), [lineas, promos]);
  const total = redondear(bruto - promo.descuento);
  const unidades = lineas.reduce((a, l) => a + (l.pesable ? 1 : l.cantidad), 0);
  const enfocar = () => { if (esCompu()) setTimeout(() => entrada.current?.focus(), 30); };
  useEffect(enfocar, []);
  const avisar = (texto, tipo = 'ok') => { setAviso({ texto, tipo }); clearTimeout(avisar.t); avisar.t = setTimeout(() => setAviso(null), 2500); };

  const sumarLinea = (rep, cantidad = 1, extra = {}) => {
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.rep.id === rep.id && !l.pesable && !extra.pesable);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + cantidad } : l));
      return [{ key: `${rep.id}-${Date.now()}`, rep, cantidad, precio_unitario: Number(rep.precio_venta) || 0, ...extra }, ...ls];
    });
    if (navigator.vibrate) navigator.vibrate(40);
  };

  // Sin internet: busca en la copia de productos guardada en el equipo
  const buscarStock = async (q) => {
    try {
      const r = await base44.functions.invoke('stockBuscar', { q, limite: 12 });
      if (!off.enLinea) off.marcarConexion();
      return r.data || {};
    } catch (e) {
      if (e.status) throw e;
      off.marcarSinConexion();
      const r = await buscarSinConexion(q);
      if (!r) throw new Error('Sin internet y este equipo todavía no tiene la copia de productos.');
      return r;
    }
  };

  const procesar = async (valor) => {
    let texto = String(valor || '').trim();
    setCodigo('');
    // Cantidad antes del código: "6*7790..." o "6x7790..." (para no escanear 6 veces el mismo)
    let mult = 1;
    const mm = texto.match(/^(\d{1,3})\s*[*xX]\s*(.+)$/);
    if (mm) { mult = Number(mm[1]) || 1; texto = mm[2].trim(); }
    if (!texto) { if (lineas.length) abrirCobro(); return; }
    setResultados([]); setBuscando(true);
    try {
      const digitos = texto.replace(/\D/g, '');
      // 1) Código de balanza (empieza con 2)
      const bz = digitos === texto ? leerBalanza(digitos, balanza) : null;
      if (bz) {
        const r = await buscarStock(bz.plu);
        const rep = r.exacto || (r.resultados || []).find((x) => String(x.codigo).replace(/^0+/, '') === bz.plu.replace(/^0+/, ''));
        if (!rep) { avisar(`Producto de balanza ${bz.plu} no cargado. Cargalo en Productos con código ${bz.plu}.`, 'error'); return; }
        const pu = Number(rep.precio_venta) || 0;
        if (bz.pesoKg != null) sumarLinea(rep, bz.pesoKg, { pesable: true, precio_unitario: pu });
        else {
          // La etiqueta trae el importe: se calcula el peso y se ajusta el precio para que el total dé exacto
          const kg = pu > 0 ? Math.max(0.001, Math.round(bz.importe / pu * 1000) / 1000) : 1;
          sumarLinea(rep, kg, { pesable: true, precio_unitario: bz.importe / kg, precio_kg: pu });
        }
        avisar(`${rep.nombre}: ${formatCurrency(bz.importe ?? pu * bz.pesoKg)}`);
        return;
      }
      // 2) Código de barras
      if (digitos === texto && digitos.length >= 8) {
        const ean = normalizarEAN(digitos);
        if (!eanValido(ean)) { avisar('Código mal leído, escaneá de nuevo', 'error'); return; }
        const r = await buscarStock(digitos.length === 13 ? digitos : ean);
        const rep = r.exacto || (r.resultados || []).find((x) => normalizarEAN(x.codigo_barras) === ean);
        if (rep) { const pr = promoDeProducto(promos, rep.id); sumarLinea(rep, mult); avisar(`${mult > 1 ? `${mult} × ` : ''}${rep.nombre} · ${formatCurrency(rep.precio_venta)}${pr ? ` · 🏷 ${pr.nombre}` : ''}`); return; }
        if (!off.enLinea) { avisar('Sin internet no se pueden dar de alta productos nuevos. Cobralo cuando vuelva la conexión.', 'error'); return; }
        const b = await buscarEnBase(ean);
        setAlta({ ean, nombre: b?.nombre || '', marca: b?.marca || '', categoria: b?.categoria || 'otros', precio: '', deBase: !!b });
        return;
      }
      // 3) Texto: buscar por nombre
      const r = await buscarStock(texto);
      const lista = r.exacto ? [r.exacto] : (r.resultados || []);
      if (!lista.length) avisar('No encontré productos con ese nombre', 'error');
      else if (lista.length === 1) { sumarLinea(lista[0], mult); avisar(lista[0].nombre); }
      else setResultados(lista);
    } catch (e) { avisar(e.message || 'Error de conexión', 'error'); }
    finally { setBuscando(false); enfocar(); }
  };

  const darDeAlta = async () => {
    const precio = num(alta.precio);
    if (!alta.nombre.trim()) { avisar('Poné el nombre', 'error'); return; }
    if (precio <= 0) { avisar('Poné el precio de venta', 'error'); return; }
    try {
      const rep = await base44.entities.Repuesto.create({
        nombre: alta.nombre.trim(), marca: alta.marca, categoria: alta.categoria, codigo_barras: alta.ean,
        precio_venta: precio, cantidad: 0, stock_minimo: 1,
      });
      sumarLinea(rep); avisar(`Dado de alta: ${rep.nombre}`); setAlta(null); enfocar();
    } catch (e) { avisar(e.message, 'error'); }
  };

  const cambiar = (key, c) => setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...c } : l)));
  const quitar = (key) => setLineas((ls) => ls.filter((l) => l.key !== key));

  const abrirCobro = () => {
    if (!lineas.length) return;
    setPago(pagoInicial()); setPagaCon(''); setClienteFiado(''); setUsarPuntos(false); setFact({ pedir: !!arca?.auto, doc: '', cond: 5 }); setCobrar(true);
    base44.functions.invoke('ctaCliLista', {}).then((r) => { setCuentas(r.data.cuentas || []); setPtsConf(r.data.puntos || null); }).catch(() => {});
  };
  // Cliente de la venta (opcional): para fiarle, sumarle puntos o que use los que tiene
  const sinTildes = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const cuentaSel = useMemo(() => {
    const t = sinTildes(clienteFiado); const d = clienteFiado.replace(/\D/g, '');
    if (t.length < 3) return null;
    return cuentas.find((c) => sinTildes(c.nombre) === t || (d.length >= 6 && c.dni === d)) || null;
  }, [clienteFiado, cuentas]);
  const puedeCanjear = !!(ptsConf?.activo && cuentaSel && cuentaSel.puntos >= ptsConf.minimo);
  const descPuntos = usarPuntos && puedeCanjear ? redondear(Math.min(cuentaSel.puntos * ptsConf.valor, total)) : 0;
  const puntosUsar = descPuntos > 0 ? Math.ceil(descPuntos / ptsConf.valor - 1e-9) : 0;
  const aPagar = redondear(total - descPuntos);
  const conFiado = pagosDe(pago, aPagar).some((x) => x.medio === 'cuenta_corriente');
  const editarCantidad = (l) => {
    const v = prompt(`Cantidad de "${l.rep.nombre}"`, String(l.cantidad));
    if (v === null) return;
    const n = Number(String(v).replace(',', '.'));
    if (!(n > 0)) { quitar(l.key); return; }
    cambiar(l.key, { cantidad: n });
  };
  const vuelto = pago.modo === 'uno' && pago.medio === 'efectivo' && num(pagaCon) > 0 ? redondear(num(pagaCon) - aPagar) : null;

  const confirmarCobro = async () => {
    const ep = errorPago(pago, aPagar); if (ep) { avisar('Forma de pago: ' + ep, 'error'); return; }
    if (vuelto != null && vuelto < 0) { avisar('El pago no alcanza', 'error'); return; }
    if (conFiado && clienteFiado.trim().length < 3) { avisar('Para fiar, poné el nombre del cliente', 'error'); return; }
    setGuardando(true);
    try {
      const items = lineas.map((l) => ({ repuesto_id: l.rep.id, cantidad: l.cantidad, precio_unitario: l.precio_unitario }));
      const nombreCli = cuentaSel ? cuentaSel.nombre : clienteFiado.trim();
      const payload = {
        items, tipo: 'venta_mostrador', fecha: todayISO(), caja: true,
        cliente_nombre: nombreCli.length >= 3 ? nombreCli : 'Consumidor final', cliente_dni: '',
        cuenta_id: cuentaSel?.id || '', cuenta_nombre: nombreCli, puntos_usar: puntosUsar,
        medio_pago: pago.modo === 'uno' ? pago.medio : 'mixto', pagos: pagosDe(pago, aPagar),
      };
      let r; let sinConexion = false;
      try { r = await base44.functions.invoke('stockSalida', payload); }
      catch (e) {
        if (e.status) throw e;
        // Sin internet: la venta queda guardada en el equipo y se sube sola cuando vuelve la conexión
        if (conFiado || puntosUsar > 0) throw new Error('Sin internet no se puede fiar ni usar puntos. Cobrá en efectivo, tarjeta o transferencia.');
        const oid = nuevoIdOffline();
        await encolarVenta({ offline_id: oid, creado: new Date().toISOString(), total: aPagar, cajero: user?.full_name || user?.email || '',
          payload: { ...payload, offline_id: oid, hora: new Date().toLocaleString('es-AR') } });
        off.marcarSinConexion(); off.refrescar(); sinConexion = true; r = { data: {} };
      }
      setTicket({ sinConexion,
        fecha: new Date(), cajero: user?.full_name || user?.email || '', lineas, total, bruto, promos: promo.detalle, descPuntos, puntos: r.data?.puntos || null, cliente: nombreCli.length >= 3 ? nombreCli : '',
        pago: aPagar <= 0 ? 'Con puntos' : (pago.modo === 'uno' ? nombreMedio(pago.medio) : pagosDe(pago, aPagar).map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + ')) + (descPuntos > 0 ? ` + ${formatCurrency(descPuntos)} con puntos` : ''),
        pagaCon: vuelto != null ? num(pagaCon) : null, vuelto,
      });
      setLineas([]); setCobrar(false);
      // Factura de ARCA: se pide después de registrar la venta (si ARCA no responde, queda pendiente y se hace sola)
      const ventaId = r.data?.salidas?.[0]?.venta_id;
      if (!sinConexion && arca?.activa && fact.pedir && ventaId) {
        setTicket((t) => (t ? { ...t, facturaEstado: 'pidiendo' } : t));
        base44.functions.invoke('arcaFacturar', { venta_id: ventaId, doc: fact.doc, cond: fact.cond, nombre: nombreCli.length >= 3 ? nombreCli : '' })
          .then((f) => setTicket((t) => (t ? { ...t, facturaEstado: f.data.estado, factura: f.data.factura || null, facturaError: f.data.error || '' } : t)))
          .catch((e) => setTicket((t) => (t ? { ...t, facturaEstado: 'pendiente', facturaError: e.message } : t)));
      }
    } catch (e) { avisar(e.message || 'No se pudo cobrar', 'error'); }
    finally { setGuardando(false); }
  };

  const imprimir = async () => {
    const t = ticket; if (!t) return;
    const factura = t.factura ? htmlFactura(t.factura, await dibujarQR(t.factura.qr, 240)) : '';
    const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const filas = t.lineas.map((l) => `<tr><td>${esc(l.rep.nombre)}<br><small>${l.pesable ? kilos(l.cantidad) + ' kg' : l.cantidad + ' u.'} x ${formatCurrency(l.precio_unitario)}</small></td><td style="text-align:right">${formatCurrency(l.precio_unitario * l.cantidad)}</td></tr>`).join('') + (t.promos?.length ? `<tr><td colspan="2"><hr></td></tr><tr><td>Subtotal</td><td style="text-align:right">${formatCurrency(t.bruto)}</td></tr>` + t.promos.map((x) => `<tr><td>Promo ${esc(x.nombre)}${x.veces > 1 ? ` (x${x.veces})` : ''}</td><td style="text-align:right">−${formatCurrency(x.monto)}</td></tr>`).join('') : '');
    imprimirHTML(`
      <h2>${esc(comercio?.empresa_nombre || 'Ticket')}</h2>${comercio?.direccion || comercio?.cuit ? `<p style="text-align:center;margin:0">${esc(comercio?.direccion || '')}${comercio?.cuit ? `<br>CUIT ${esc(comercio.cuit)}` : ''}</p>` : ''}<p>${t.fecha.toLocaleString('es-AR')}<br>Atendió: ${esc(t.cajero)}${t.cliente ? `<br>Cliente: ${esc(t.cliente)}` : ''}</p><table width="100%">${filas}</table><hr>
      <p class="t">TOTAL ${formatCurrency(t.total)}</p><p>Pago: ${t.pago}${t.pagaCon != null ? `<br>Pagó con ${formatCurrency(t.pagaCon)} · Vuelto ${formatCurrency(t.vuelto)}` : ''}</p>${t.puntos && (t.puntos.ganados || t.puntos.usados) ? `<p>Puntos: ${t.puntos.usados ? `usó ${t.puntos.usados} · ` : ''}${t.puntos.ganados ? `sumó ${t.puntos.ganados} · ` : ''}tiene ${t.puntos.total}</p>` : ''}
      ${factura}${t.sinConexion ? '<p style="text-align:center">Venta registrada sin conexión</p>' : ''}${factura ? '' : '<p style="text-align:center">Comprobante no válido como factura</p>'}`);
  };

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Caja</h1>
          <p className="text-sm text-muted-foreground">Escaneá los productos. Para varios iguales: 6*código. Enter sin código = cobrar.</p>
        </div>
        <button onClick={() => setVerBalanza(true)} className="text-xs text-muted-foreground flex items-center gap-1"><Scale className="h-4 w-4" /> Balanza</button>
      </div>

      {!off.enLinea && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 flex gap-3">
          <WifiOff className="h-5 w-5 shrink-0 mt-0.5" />
          <span><b>Sin internet:</b> la caja sigue cobrando con los precios guardados en este equipo{copiaHora ? ` (copia del ${new Date(copiaHora).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})` : ''}. Las ventas se suben solas cuando vuelva la conexión. No se puede fiar ni usar puntos.</span>
        </div>
      )}
      {off.pendientes.length > 0 && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
          <CloudUpload className="h-5 w-5 text-sky-400 shrink-0" />
          <span className="flex-1 min-w-0">{off.pendientes.length === 1 ? '1 venta hecha sin internet espera para subirse' : `${off.pendientes.length} ventas hechas sin internet esperan para subirse`} ({formatCurrency(off.pendientes.reduce((a, v) => a + (v.total || 0), 0))}).
            {off.pendientes.some((v) => v.error) && <span className="block text-rose-300 mt-1">{off.pendientes.filter((v) => v.error).length} con problema: {off.pendientes.find((v) => v.error).error}. Avisale al dueño.</span>}
          </span>
          <Button size="sm" variant="outline" onClick={() => subirPendientes()}>Subir ahora</Button>
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); procesar(codigo); }} className="flex gap-2">
        <Input ref={entrada} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Código de barras o nombre"
          className="h-14 text-lg" inputMode="search" autoComplete="off" />
        <Button type="submit" className="h-14 px-5" disabled={buscando}>{buscando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}</Button>
      </form>
      <EscanerCamara onCodigo={procesar} continuo pausado={!!alta || resultados.length > 0} texto="Escanear con la cámara" />

      {aviso && (
        <div className={`rounded-xl px-4 py-3 text-sm font-medium ${aviso.tipo === 'error' ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40' : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'}`}>{aviso.texto}</div>
      )}

      {resultados.length > 0 && (
        <div className="rounded-xl border border-border bg-card divide-y divide-border">
          {resultados.map((r) => (
            <button key={r.id} onClick={() => { sumarLinea(r); setResultados([]); avisar(r.nombre); enfocar(); }}
              className="w-full text-left px-4 py-3 flex justify-between gap-3 hover:bg-muted/40">
              <span className="text-sm">{r.nombre}<br /><small className="text-muted-foreground">{r.marca} · Stock {r.cantidad}</small></span>
              <b className="text-sm whitespace-nowrap">{formatCurrency(r.precio_venta)}</b>
            </button>
          ))}
        </div>
      )}

      {lineas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-muted-foreground">
          <ShoppingCart className="h-10 w-10 mx-auto mb-2 opacity-50" /> Todavía no hay productos en el ticket
        </div>
      ) : (
        <div className="space-y-2">
          {lineas.map((l, idx) => (
            <div key={l.key} className="rounded-xl border border-border bg-card p-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                <p className="text-sm font-medium break-words">{l.rep.nombre}</p>
                <p className="text-xs text-muted-foreground">{formatCurrency(l.precio_kg || l.precio_unitario)} {l.pesable ? 'el kg' : 'c/u'}</p>
              </div>
              <div className="flex-1 sm:hidden" />
              {l.pesable ? (
                <span className="text-sm font-semibold w-20 text-center">{kilos(l.cantidad)} kg</span>
              ) : (
                <div className="flex items-center gap-1">
                  <button onClick={() => (l.cantidad > 1 ? cambiar(l.key, { cantidad: l.cantidad - 1 }) : quitar(l.key))} className="h-9 w-9 rounded-lg border border-border flex items-center justify-center"><Minus className="h-4 w-4" /></button>
                  <button onClick={() => editarCantidad(l)} className="w-10 text-center font-semibold underline decoration-dotted" title="Tocá para escribir la cantidad">{l.cantidad}</button>
                  <button onClick={() => cambiar(l.key, { cantidad: l.cantidad + 1 })} className="h-9 w-9 rounded-lg border border-border flex items-center justify-center"><Plus className="h-4 w-4" /></button>
                </div>
              )}
              <div className="w-24 text-right">
                <b className={`text-sm ${promo.por_linea[idx] ? 'line-through text-muted-foreground font-normal' : ''}`}>{formatCurrency(l.precio_unitario * l.cantidad)}</b>
                {promo.por_linea[idx] > 0 && <p className="text-sm font-bold text-emerald-400">{formatCurrency(l.precio_unitario * l.cantidad - promo.por_linea[idx])}</p>}
              </div>
              <button onClick={() => quitar(l.key)} className="text-muted-foreground hover:text-rose-400"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}

      {promo.detalle.length > 0 && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-1">
          {promo.detalle.map((x) => (
            <p key={x.promo_id} className="text-sm flex justify-between gap-3"><span className="flex items-center gap-1.5 min-w-0"><Tag className="h-4 w-4 text-emerald-400 shrink-0" /><span className="break-words">{x.nombre}{x.veces > 1 ? ` (x${x.veces})` : ''}</span></span><b className="text-emerald-400 whitespace-nowrap">−{formatCurrency(x.monto)}</b></p>
          ))}
        </div>
      )}

      {/* Barra fija con el total */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 lg:left-64 z-40 bg-background/95 backdrop-blur border-t border-border px-4 py-3">
        <div className="max-w-6xl mx-auto flex items-center gap-3">
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">{unidades} {unidades === 1 ? 'producto' : 'productos'}</p>
            <p className="text-2xl font-bold">{formatCurrency(total)}</p>
            {promo.descuento > 0 && <p className="text-xs text-emerald-400 font-semibold">Ahorra {formatCurrency(promo.descuento)} con promos</p>}
          </div>
          {lineas.length > 0 && <Button variant="outline" onClick={() => setLineas([])}>Vaciar</Button>}
          <Button onClick={abrirCobro} disabled={!lineas.length} className="h-12 px-8 text-lg bg-emerald-600 hover:bg-emerald-500">Cobrar</Button>
        </div>
      </div>

      {/* Producto que no está en el stock */}
      <Dialog open={!!alta} onOpenChange={(o) => { if (!o) { setAlta(null); enfocar(); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Producto nuevo en tu comercio</DialogTitle></DialogHeader>
          {alta && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">Código {alta.ean}{alta.deBase ? ' · encontrado en la base de productos' : ' · no está en la base, completalo una vez'}</p>
              <div><Label>Nombre</Label><Input value={alta.nombre} onChange={(e) => setAlta({ ...alta, nombre: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Marca</Label><Input value={alta.marca} onChange={(e) => setAlta({ ...alta, marca: e.target.value })} /></div>
                <div><Label>Categoría</Label>
                  <select value={alta.categoria} onChange={(e) => setAlta({ ...alta, categoria: e.target.value })} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                    {Object.entries(categoriasDelRubro()).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div><Label>Precio de venta</Label><Input inputMode="decimal" autoFocus value={alta.precio} onChange={(e) => setAlta({ ...alta, precio: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') darDeAlta(); }} placeholder="$" className="text-lg" /></div>
            </div>
          )}
          <DialogFooter><Button onClick={darDeAlta} className="w-full">Dar de alta y agregar al ticket</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cobro */}
      <Dialog open={cobrar} onOpenChange={setCobrar}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cobrar {formatCurrency(aPagar)}{descPuntos > 0 && <span className="block text-sm font-normal text-amber-500">Total {formatCurrency(total)} − {formatCurrency(descPuntos)} con puntos</span>}</DialogTitle></DialogHeader>
          <div className="space-y-1">
            <Label>{conFiado ? 'Cliente al que se le fía *' : `Cliente (opcional${ptsConf?.activo ? ': suma puntos' : ''})`}</Label>
            <Input value={clienteFiado} onChange={(e) => { setClienteFiado(e.target.value); setUsarPuntos(false); }} list="caja-clientes" placeholder="Nombre y apellido o DNI" autoFocus={conFiado} />
            <datalist id="caja-clientes">{cuentas.map((c) => <option key={c.id} value={c.nombre}>{c.dni ? `DNI ${c.dni}` : ''}</option>)}</datalist>
            {cuentaSel && (
              <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                {cuentaSel.saldo > 0 && <span className="px-2 py-1 rounded-md bg-rose-500/10 text-rose-500">Debe {formatCurrency(cuentaSel.saldo)}{cuentaSel.limite > 0 ? ` · límite ${formatCurrency(cuentaSel.limite)}` : ''}</span>}
                {ptsConf?.activo && <span className="px-2 py-1 rounded-md bg-amber-500/10 text-amber-600">{cuentaSel.puntos} puntos</span>}
                {puedeCanjear && (
                  <button type="button" onClick={() => setUsarPuntos(!usarPuntos)} className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${usarPuntos ? 'border-amber-500 bg-amber-500 text-white' : 'border-amber-500 text-amber-600'}`}>
                    {usarPuntos ? `Usando ${puntosUsar} puntos (−${formatCurrency(descPuntos)})` : `Usar puntos (−${formatCurrency(Math.min(cuentaSel.puntos * ptsConf.valor, total))})`}
                  </button>
                )}
              </div>
            )}
            {!cuentaSel && clienteFiado.trim().length >= 3 && <p className="text-[11px] text-muted-foreground">Cliente nuevo: se le abre la cuenta{conFiado ? ' con este fiado' : ''}.</p>}
          </div>
          {aPagar > 0 && <MedioPago total={aPagar} value={pago} onChange={setPago} />}
          {arca?.activa && (
            <div className="rounded-lg border border-border p-2 space-y-2">
              <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={fact.pedir} onChange={(e) => setFact({ ...fact, pedir: e.target.checked })} /> Factura electrónica{arca.condicion === 'MONO' ? ' C' : ''}</label>
              {fact.pedir && (
                <div className="grid grid-cols-2 gap-2">
                  <Input value={fact.doc} onChange={(e) => setFact({ ...fact, doc: e.target.value.replace(/\D/g, '') })} placeholder="CUIT o DNI (opcional)" inputMode="numeric" />
                  <select value={fact.cond} onChange={(e) => setFact({ ...fact, cond: Number(e.target.value) })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                    <option value={5}>Consumidor final</option>
                    <option value={1}>Resp. inscripto{arca.condicion === 'RI' ? ' (Factura A)' : ''}</option>
                    <option value={6}>Monotributo{arca.condicion === 'RI' ? ' (Factura A)' : ''}</option>
                    <option value={4}>Exento</option>
                  </select>
                </div>
              )}
            </div>
          )}
          {pago.modo === 'uno' && pago.medio === 'efectivo' && (
            <div className="space-y-2">
              <Label>Paga con</Label>
              <Input inputMode="decimal" value={pagaCon} onChange={(e) => setPagaCon(e.target.value)} placeholder="$" className="text-lg"
                onKeyDown={(e) => { if (e.key === 'Enter') confirmarCobro(); }} />
              <div className="flex gap-2 flex-wrap">
                {[1000, 2000, 5000, 10000, 20000].filter((b) => b >= total).slice(0, 4).map((b) => (
                  <button key={b} type="button" onClick={() => setPagaCon(String(b))} className="px-3 py-1.5 rounded-lg border border-border text-sm">{formatCurrency(b)}</button>
                ))}
              </div>
              {vuelto != null && <p className={`text-xl font-bold ${vuelto < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>{vuelto < 0 ? `Faltan ${formatCurrency(-vuelto)}` : `Vuelto: ${formatCurrency(vuelto)}`}</p>}
            </div>
          )}
          <DialogFooter>
            <Button onClick={confirmarCobro} disabled={guardando} className="w-full h-12 text-lg bg-emerald-600 hover:bg-emerald-500">
              {guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Confirmar cobro'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ticket */}
      <Dialog open={!!ticket} onOpenChange={(o) => { if (!o) { setTicket(null); enfocar(); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Venta registrada</DialogTitle></DialogHeader>
          {ticket && (
            <div className="space-y-2 text-center">
              <p className="text-3xl font-bold">{formatCurrency(ticket.total)}</p>
              <p className="text-sm text-muted-foreground">{ticket.pago}</p>
              {ticket.puntos?.ganados > 0 && <p className="text-sm font-semibold text-amber-500">{ticket.puntos.nombre}: sumó {ticket.puntos.ganados} puntos · tiene {ticket.puntos.total}</p>}
              {ticket.puntos?.usados > 0 && !ticket.puntos?.ganados && <p className="text-sm font-semibold text-amber-500">{ticket.puntos.nombre} usó {ticket.puntos.usados} puntos · le quedan {ticket.puntos.total}</p>}
              {ticket.vuelto != null && <p className="text-2xl font-bold text-emerald-400">Vuelto {formatCurrency(ticket.vuelto)}</p>}
              {ticket.sinConexion && <p className="text-sm text-amber-300 flex items-center justify-center gap-1.5"><WifiOff className="h-4 w-4" /> Guardada en este equipo: se sube sola cuando vuelva internet.</p>}
              {ticket.facturaEstado === 'pidiendo' && <p className="text-sm text-muted-foreground flex items-center justify-center gap-1.5"><Loader2 className="h-4 w-4 animate-spin" /> Pidiendo la factura a ARCA…</p>}
              {ticket.factura && <p className="text-sm text-emerald-400">Factura {ticket.factura.letra} {String(ticket.factura.pv).padStart(5, '0')}-{String(ticket.factura.numero).padStart(8, '0')} · CAE {ticket.factura.cae}</p>}
              {ticket.facturaEstado === 'pendiente' && <p className="text-sm text-amber-300">ARCA no respondió: la factura queda pendiente y se hace sola en unos minutos.</p>}
              {ticket.facturaEstado === 'rechazada' && <p className="text-sm text-rose-300">ARCA rechazó la factura: {ticket.facturaError}</p>}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={imprimir} className="gap-2"><Printer className="h-4 w-4" /> Imprimir ticket</Button>
            <Button onClick={() => { setTicket(null); enfocar(); }}>Nueva venta</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Configuración de balanza */}
      <Dialog open={verBalanza} onOpenChange={setVerBalanza}>
        <DialogContent>
          <DialogHeader><DialogTitle>Códigos de balanza</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Las etiquetas de la balanza empiezan con 2. Cargá cada producto pesable en Productos con su número de PLU como código (ej. 01234). Indicá qué trae la etiqueta:</p>
          <div className="grid grid-cols-2 gap-2">
            {[['precio', 'El importe ($)'], ['peso', 'El peso (gramos)']].map(([k, t]) => (
              <button key={k} onClick={() => setBalanza({ ...balanza, modo: k })}
                className={`p-3 rounded-xl border text-sm ${balanza.modo === k ? 'border-primary bg-primary/10' : 'border-border'}`}>{t}</button>
            ))}
          </div>
          {balanza.modo === 'precio' && (
            <div><Label>Decimales del importe</Label>
              <select value={balanza.decimales} onChange={(e) => setBalanza({ ...balanza, decimales: Number(e.target.value) })} className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value={0}>Sin decimales (12345 = $12.345)</option><option value={1}>1 decimal (12345 = $1.234,5)</option><option value={2}>2 decimales (12345 = $123,45)</option>
              </select>
            </div>
          )}
          <DialogFooter><Button onClick={async () => { try { await guardarBalanzaServidor(balanza); setVerBalanza(false); avisar('Balanza guardada para todas las cajas'); } catch (e) { avisar('Solo se guardó en este equipo: ' + e.message, 'error'); setVerBalanza(false); } }}>Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
