import { useEffect, useMemo, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import MedioPago, { pagoInicial, pagosDe, errorPago, nombreMedio } from '@/components/MedioPago';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { formatCurrency, todayISO } from '@/lib/format';
import { buscarEnBase, leerBalanza, leerConfigBalanza, guardarConfigBalanza, normalizarEAN, eanValido, CATEGORIAS_SUPER } from '@/lib/super';
import { Minus, Plus, Trash2, ShoppingCart, Loader2, Printer, Scale, Search } from 'lucide-react';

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
  const [guardando, setGuardando] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [balanza, setBalanza] = useState(leerConfigBalanza());
  const [verBalanza, setVerBalanza] = useState(false);
  const entrada = useRef(null);

  const total = useMemo(() => redondear(lineas.reduce((a, l) => a + l.precio_unitario * l.cantidad, 0)), [lineas]);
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

  const buscarStock = async (q) => {
    const r = await base44.functions.invoke('stockBuscar', { q, limite: 12 });
    return r.data || {};
  };

  const procesar = async (valor) => {
    const texto = String(valor || '').trim();
    setCodigo('');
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
        if (rep) { sumarLinea(rep); avisar(rep.nombre); return; }
        const b = await buscarEnBase(ean);
        setAlta({ ean, nombre: b?.nombre || '', marca: b?.marca || '', categoria: b?.categoria || 'otros', precio: '', deBase: !!b });
        return;
      }
      // 3) Texto: buscar por nombre
      const r = await buscarStock(texto);
      const lista = r.exacto ? [r.exacto] : (r.resultados || []);
      if (!lista.length) avisar('No encontré productos con ese nombre', 'error');
      else if (lista.length === 1) { sumarLinea(lista[0]); avisar(lista[0].nombre); }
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

  const abrirCobro = () => { if (!lineas.length) return; setPago(pagoInicial()); setPagaCon(''); setCobrar(true); };
  const vuelto = pago.modo === 'uno' && pago.medio === 'efectivo' && num(pagaCon) > 0 ? redondear(num(pagaCon) - total) : null;

  const confirmarCobro = async () => {
    const ep = errorPago(pago, total); if (ep) { avisar('Forma de pago: ' + ep, 'error'); return; }
    if (vuelto != null && vuelto < 0) { avisar('El pago no alcanza', 'error'); return; }
    setGuardando(true);
    try {
      const items = lineas.map((l) => ({ repuesto_id: l.rep.id, cantidad: l.cantidad, precio_unitario: l.precio_unitario }));
      await base44.functions.invoke('stockSalida', {
        items, tipo: 'venta_mostrador', fecha: todayISO(), caja: true,
        cliente_nombre: 'Consumidor final', cliente_dni: '',
        medio_pago: pago.modo === 'uno' ? pago.medio : 'mixto', pagos: pagosDe(pago, total),
      });
      setTicket({
        fecha: new Date(), cajero: user?.full_name || user?.email || '', lineas, total,
        pago: pago.modo === 'uno' ? nombreMedio(pago.medio) : pagosDe(pago, total).map((x) => `${formatCurrency(x.monto)} ${nombreMedio(x.medio)}`).join(' + '),
        pagaCon: vuelto != null ? num(pagaCon) : null, vuelto,
      });
      setLineas([]); setCobrar(false);
    } catch (e) { avisar(e.message || 'No se pudo cobrar', 'error'); }
    finally { setGuardando(false); }
  };

  const imprimir = () => {
    const t = ticket; if (!t) return;
    const w = window.open('', '_blank', 'width=360,height=640');
    if (!w) return;
    const filas = t.lineas.map((l) => `<tr><td>${l.rep.nombre}<br><small>${l.pesable ? l.cantidad.toFixed(3) + ' kg' : l.cantidad + ' u.'} x ${formatCurrency(l.precio_unitario)}</small></td><td style="text-align:right">${formatCurrency(l.precio_unitario * l.cantidad)}</td></tr>`).join('');
    w.document.write(`<html><head><title>Ticket</title><style>body{font-family:monospace;width:280px;margin:0 auto;font-size:13px}td{padding:3px 0;vertical-align:top}h2{text-align:center;margin:8px 0}.t{font-size:18px;font-weight:bold}</style></head><body>
      <h2>Ticket</h2><p>${t.fecha.toLocaleString('es-AR')}<br>Atendió: ${t.cajero}</p><table width="100%">${filas}</table><hr>
      <p class="t">TOTAL ${formatCurrency(t.total)}</p><p>Pago: ${t.pago}${t.pagaCon != null ? `<br>Pagó con ${formatCurrency(t.pagaCon)} · Vuelto ${formatCurrency(t.vuelto)}` : ''}</p>
      <p style="text-align:center">Comprobante no válido como factura</p><script>window.print()</script></body></html>`);
    w.document.close();
  };

  return (
    <div className="space-y-4 pb-28">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Caja</h1>
          <p className="text-sm text-muted-foreground">Escaneá los productos. Enter sin código = cobrar.</p>
        </div>
        <button onClick={() => setVerBalanza(true)} className="text-xs text-muted-foreground flex items-center gap-1"><Scale className="h-4 w-4" /> Balanza</button>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); procesar(codigo); }} className="flex gap-2">
        <Input ref={entrada} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Código de barras o nombre"
          className="h-14 text-lg" inputMode="search" autoComplete="off" />
        <Button type="submit" className="h-14 px-5" disabled={buscando}>{buscando ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />}</Button>
      </form>
      <EscanerCamara onCodigo={procesar} continuo texto="Escanear con la cámara" />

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
          {lineas.map((l) => (
            <div key={l.key} className="rounded-xl border border-border bg-card p-3 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{l.rep.nombre}</p>
                <p className="text-xs text-muted-foreground">{formatCurrency(l.precio_kg || l.precio_unitario)} {l.pesable ? 'el kg' : 'c/u'}</p>
              </div>
              {l.pesable ? (
                <span className="text-sm font-semibold w-20 text-center">{l.cantidad.toFixed(3)} kg</span>
              ) : (
                <div className="flex items-center gap-1">
                  <button onClick={() => (l.cantidad > 1 ? cambiar(l.key, { cantidad: l.cantidad - 1 }) : quitar(l.key))} className="h-9 w-9 rounded-lg border border-border flex items-center justify-center"><Minus className="h-4 w-4" /></button>
                  <span className="w-8 text-center font-semibold">{l.cantidad}</span>
                  <button onClick={() => cambiar(l.key, { cantidad: l.cantidad + 1 })} className="h-9 w-9 rounded-lg border border-border flex items-center justify-center"><Plus className="h-4 w-4" /></button>
                </div>
              )}
              <b className="w-24 text-right text-sm">{formatCurrency(l.precio_unitario * l.cantidad)}</b>
              <button onClick={() => quitar(l.key)} className="text-muted-foreground hover:text-rose-400"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}

      {/* Barra fija con el total */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 lg:left-64 z-40 bg-background/95 backdrop-blur border-t border-border px-4 py-3">
        <div className="max-w-6xl mx-auto flex items-center gap-3">
          <div className="flex-1">
            <p className="text-xs text-muted-foreground">{unidades} {unidades === 1 ? 'producto' : 'productos'}</p>
            <p className="text-2xl font-bold">{formatCurrency(total)}</p>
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
                    {Object.entries(CATEGORIAS_SUPER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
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
          <DialogHeader><DialogTitle>Cobrar {formatCurrency(total)}</DialogTitle></DialogHeader>
          <MedioPago total={total} value={pago} onChange={setPago} sinCuentaCorriente />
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
              {ticket.vuelto != null && <p className="text-2xl font-bold text-emerald-400">Vuelto {formatCurrency(ticket.vuelto)}</p>}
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
          <DialogFooter><Button onClick={() => { guardarConfigBalanza(balanza); setVerBalanza(false); }}>Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
