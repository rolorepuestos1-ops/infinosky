import { useEffect, useRef, useState } from 'react';
import MedioPago, { pagoInicial, pagosDe, errorPago } from '@/components/MedioPago';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { sacarCuadros, juntarLecturas } from '@/lib/videoCuadros';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Camera, Mic, Square, Loader2, Trash2, PackagePlus, PackageMinus, Plus, Link2, Sparkles, Video, Images } from 'lucide-react';
import MoneyInput from '@/components/MoneyInput';
import BuscadorRepuesto from '@/components/repuestos/BuscadorRepuesto';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import { buscarEnBase, contenidoDesde, ivaPorCategoria } from '@/lib/super';
import { Dictado, dictadoSoportado } from '@/lib/dictado';
import { formatCurrency, todayISO } from '@/lib/format';
import LeerVencimiento from '@/components/vencimientos/LeerVencimiento';

let sec = 0;
const nuevoId = () => `r${Date.now()}${sec++}`;

// Un renglón puede venir ya emparejado con un repuesto del catálogo, o traer
// candidatos para elegir, o ser un artículo nuevo (solo en ingresos).
const renglonDesde = (it, modo) => ({
  key: nuevoId(),
  repuesto: it.repuesto || null,
  candidatos: it.candidatos || [],
  descripcion: it.descripcion || '',
  codigo: it.codigo || '',
  marca: it.marca || '',
  codigo_barras: it.codigo_barras || '',
  cantidad: it.cantidad || 1,
  precio: modo === 'entrada'
    ? (it.precio_unitario ?? it.repuesto?.precio_costo ?? '')
    : (it.repuesto?.precio_venta ?? ''),
  vence: '', // vencimiento del lote que entra (opcional)
  nuevo: null, // { nombre, codigo, codigo_barras } si se crea
  buscando: false,
  corregido: !!it.corregido,
  web: null, // búsqueda en internet: { cargando, datos, error, enCatalogo }
  ref: it.ref ?? null, // renglón de la factura leída (el servidor tiene el precio)
  bulto: it.bulto || '', // ej: "2 × 12"
});

const cabeceraVacia = {
  proveedor: '', numero: '', fecha: todayISO(), factura: null, guardarFactura: true, lectura: '',
  cliente: '', dni: '', medio: 'efectivo', tipoSalida: 'merma', motivo: 'vencido', nota: '', vehiculo: '', pago: pagoInicial(),
};

// Ingreso y salida de repuestos pensado para el mostrador:
// foto de la factura, voz, lector de códigos o búsqueda, todo revisable antes de confirmar.
export default function MovimientoStockDialog({ open, onOpenChange, modoInicial = 'entrada', vehiculos = [], verGanancias, isAdmin, onSaved }) {
  const [modo, setModo] = useState(modoInicial);
  const [renglones, setRenglones] = useState([]);
  const [cab, setCab] = useState(cabeceraVacia);
  const [actualizarVenta, setActualizarVenta] = useState(false); // apagado: el precio de góndola no cambia solo
  const [trabajando, setTrabajando] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const videoRef = useRef(null);
  const estanteRef = useRef(null);
  const [grabando, setGrabando] = useState(false);
  const [parcial, setParcial] = useState('');
  const [codigoSinAsociar, setCodigoSinAsociar] = useState('');
  const dictado = useRef(null);
  const fotoRef = useRef(null);
  // Vencimiento con la cámara: después de escanear un producto que vence, se pide la fecha (se puede saltear)
  const [vtoCfg, setVtoCfg] = useState(null);
  const [leerVto, setLeerVto] = useState(null); // { key, nombre }
  useEffect(() => { if (open) base44.functions.invoke('vencConfig', {}).then((r) => setVtoCfg(r.data.categorias)).catch(() => setVtoCfg(null)); }, [open]);
  const pideVto = (cat) => !!(vtoCfg && (vtoCfg[cat] || vtoCfg.otros)?.pedir);
  const [provs, setProvs] = useState([]);
  useEffect(() => { if (open) base44.functions.invoke('compraNombres', {}).then((r) => setProvs(r.data.proveedores || [])).catch(() => setProvs([])); }, [open]);

  useEffect(() => {
    if (open) { setModo(modoInicial); setRenglones([]); setCab(cabeceraVacia); setError(''); setAviso(''); setCodigoSinAsociar(''); setParcial(''); }
    else if (dictado.current) { dictado.current.onstop = null; dictado.current.stop(); setGrabando(false); }
  }, [open, modoInicial]);

  const set = (key, cambios) => setRenglones((rs) => rs.map((r) => (r.key === key ? { ...r, ...cambios } : r)));
  const quitar = (key) => setRenglones((rs) => rs.filter((r) => r.key !== key));

  // Agrega un repuesto elegido (si ya está en la lista, suma 1)
  const agregar = (rep, cantidad = 1) => {
    const ya = renglones.find((r) => r.repuesto?.id === rep.id);
    const nuevo = ya ? null : renglonDesde({ repuesto: rep, cantidad }, modo);
    setRenglones((rs) => {
      const y = rs.find((r) => r.repuesto?.id === rep.id);
      if (y) return rs.map((r) => (r === y ? { ...r, cantidad: Number(r.cantidad || 0) + cantidad } : r));
      return [...rs, nuevo || renglonDesde({ repuesto: rep, cantidad }, modo)];
    });
    setError('');
    if (nuevo && modo === 'entrada' && pideVto(rep.categoria || 'otros')) setLeerVto({ key: nuevo.key, nombre: rep.nombre });
  };

  const elegirRepuesto = (key, rep) => {
    const ren = renglones.find((r) => r.key === key);
    set(key, {
      repuesto: rep, candidatos: [], nuevo: null, buscando: false,
      precio: modo === 'entrada' ? (ren?.precio || rep.precio_costo || '') : rep.precio_venta,
    });
    if (ren?.codigo_barras && !rep.codigo_barras) {
      base44.functions.invoke('stockAsociarCodigo', { repuesto_id: rep.id, codigo_barras: ren.codigo_barras }).catch(() => {});
    }
  };

  // Repuestos que no están en ningún catálogo: se busca en internet qué son (una vez por renglón)
  useEffect(() => {
    if (modo !== 'entrada') return;
    renglones.forEach((r) => {
      if (r.repuesto || r.nuevo || r.web || r.candidatos.length || !(r.codigo || r.marca)) return;
      set(r.key, { web: { cargando: true } });
      base44.functions.invoke('stockBuscarWeb', { codigo: r.codigo, marca: r.marca, descripcion: r.descripcion })
        .then((res) => set(r.key, { web: { datos: res.data.web, enCatalogo: res.data.en_catalogo || [] } }))
        .catch((e) => set(r.key, { web: { error: e.message } }));
    });
  }, [renglones, modo]);

  // --- Lector / cámara
  const onCodigo = async (codigo) => {
    try {
      const r = await base44.functions.invoke('stockBuscar', { q: codigo });
      if (r.data?.exacto) { agregar(r.data.exacto); return; }
      // No está en el stock: se busca en la base Infinosky (58 mil productos) y se da de alta solo
      const b = modo === 'entrada' ? await buscarEnBase(codigo) : null;
      if (b) {
        const rg = renglonDesde({ descripcion: b.nombre, marca: b.marca, codigo_barras: b.ean, cantidad: 1 }, 'entrada');
        rg.nuevo = { nombre: b.nombre, codigo: '', codigo_barras: b.ean, marca: b.marca, categoria: b.categoria, ...contenidoDesde(b.presentacion, b.nombre), iva: ivaPorCategoria(b.categoria) };
        setRenglones((rs) => [...rs, rg]);
        setAviso(`Producto nuevo encontrado en la base: "${b.nombre}". Se da de alta al guardar.`);
        if (pideVto(b.categoria || 'otros')) setLeerVto({ key: rg.key, nombre: b.nombre });
      } else setCodigoSinAsociar(codigo);
    } catch (e) { setError(e.message); }
  };
  const asociar = async (rep) => {
    try {
      await base44.functions.invoke('stockAsociarCodigo', { repuesto_id: rep.id, codigo_barras: codigoSinAsociar });
      setAviso(`Listo: el código ${codigoSinAsociar} quedó asociado a "${rep.nombre}". La próxima vez se reconoce solo.`);
      setCodigoSinAsociar('');
      agregar(rep);
    } catch (e) { setError(e.message); }
  };

  // --- Foto de la factura del proveedor
  // El nombre leído de la factura ("DISTRIBUIDORA NORTE S.A.") se cambia por el proveedor ya cargado si es el mismo
  const provConocido = (n) => {
    const t = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const k = t(n); if (!k) return '';
    const y = provs.find((x) => t(x.nombre) === k) || provs.find((x) => t(x.nombre).length >= 4 && (k.includes(t(x.nombre)) || t(x.nombre).includes(k)));
    return y ? y.nombre : String(n || '').trim();
  };
  const leerFactura = async (file) => {
    if (!file) return;
    setError(''); setTrabajando('Leyendo la foto…');
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const r = await base44.functions.invoke('stockLeerFactura', { file_url });
      const { factura, items, lectura_id } = r.data;
      setModo('entrada');
      setRenglones((rs) => [...rs, ...items.map((it) => renglonDesde(it, 'entrada'))]);
      items.forEach((it) => {
        if (it.repuesto && it.codigo_barras && !it.repuesto.codigo_barras) base44.functions.invoke('stockAsociarCodigo', { repuesto_id: it.repuesto.id, codigo_barras: it.codigo_barras }).catch(() => {});
      });
      setCab((c) => ({ ...c, proveedor: provConocido(factura.proveedor) || c.proveedor, numero: factura.numero || c.numero, fecha: factura.fecha || c.fecha, factura, lectura: lectura_id || '' }));
      const faltan = items.filter((i) => !i.repuesto).length;
      if (factura.tipo_foto === 'etiqueta') {
        const it = items[0];
        setAviso(it?.repuesto
          ? `Caja leída: ${it.codigo} ${it.marca}. Poné cantidad y costo.`
          : `Caja leída: ${it?.codigo || ''} ${it?.marca || ''}. ${it?.candidatos?.length ? 'Elegí cuál es.' : 'No está en el catálogo: crealo nuevo.'}`);
      } else {
        setAviso(`Leí ${items.length} ${items.length === 1 ? 'renglón' : 'renglones'}${factura.papel === 'remito' && !factura.con_precios ? ' (remito sin precios)' : ''}.${faltan ? ` Revisá ${faltan} en amarillo.` : ''}`);
      }
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); if (fotoRef.current) fotoRef.current.value = ''; }
  };

  // --- Fotos de una estantería (lo más preciso): cada foto se lee entera y en 4 partes ampliadas
  const leerEstante = async (files) => {
    const fotos = [...(files || [])].slice(0, 10);
    if (!fotos.length) return;
    setError(''); setAviso('');
    try {
      const lecturas = new Array(fotos.length); let hechas = 0; let descartados = 0;
      setTrabajando(`Leyendo la estantería con IA… 0 de ${fotos.length} fotos (cada una tarda unos 30 segundos)`);
      let sig = 0;
      const trabajador = async () => {
        while (sig < fotos.length) {
          const i = sig++;
          const { file_url } = await base44.integrations.Core.UploadFile({ file: fotos[i] });
          const r = await base44.functions.invoke('stockLeerEstante', { file_url });
          lecturas[i] = r.data.items || []; descartados += r.data.descartados || 0;
          hechas += 1;
          setTrabajando(`Leyendo la estantería con IA… ${hechas} de ${fotos.length} fotos`);
        }
      };
      await Promise.all([trabajador(), trabajador(), trabajador()]);
      // fotos distintas = partes distintas de la estantería: se suman
      const acc = new Map();
      lecturas.flat().forEach((it) => {
        const k = `${String(it.marca || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)}|${String(it.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
        const ya = acc.get(k);
        if (ya) ya.cantidad += it.cantidad; else acc.set(k, { ...it });
      });
      const leidos = [...acc.values()];
      if (!leidos.length) throw new Error('No pude leer ninguna etiqueta con seguridad. Sacá la foto más cerca, de frente y con buena luz.');
      setTrabajando('Buscando en el catálogo…');
      const r = await base44.functions.invoke('stockEmparejar', { items: leidos });
      const items = r.data.items || [];
      setModo('entrada');
      setRenglones((rs) => [...rs, ...items.map((it) => renglonDesde(it, 'entrada'))]);
      const faltan = items.filter((i) => !i.repuesto).length;
      const unidades = items.reduce((a, i) => a + (Number(i.cantidad) || 0), 0);
      setAviso(`Estantería leída: ${items.length} productos, ${unidades} unidades. Revisá las cantidades${faltan ? ` y los ${faltan} en amarillo` : ''}.${descartados ? ` (${descartados} etiquetas dudosas no se cargaron)` : ''}`);
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); if (estanteRef.current) estanteRef.current.value = ''; }
  };

  // --- Video de una estantería: se sacan cuadros en el teléfono y se leen de a tandas
  const leerVideo = async (file) => {
    if (!file) return;
    setError(''); setAviso('');
    try {
      setTrabajando('Preparando el video…');
      const cuadros = await sacarCuadros(file, { onAvance: (i, n, que) => setTrabajando(`${que}… ${i} de ${n}`) });
      // de a 3 cuadros por lectura, 3 lecturas a la vez
      const grupos = [];
      for (let i = 0; i < cuadros.length; i += 3) grupos.push(cuadros.slice(i, i + 3));
      const tandas = new Array(grupos.length); let descartadosV = 0;
      let hechas = 0;
      setTrabajando(`Leyendo las etiquetas con IA… 0 de ${grupos.length} (puede tardar 1 o 2 minutos)`);
      const leerGrupo = async (g) => {
        const urls = [];
        for (const c of grupos[g]) urls.push((await base44.integrations.Core.UploadFile({ file: c })).file_url);
        const r = await base44.functions.invoke('stockLeerVideo', { cuadros: urls });
        tandas[g] = r.data.items || []; descartadosV += r.data.descartados || 0;
        hechas += 1;
        setTrabajando(`Leyendo las etiquetas con IA… ${hechas} de ${grupos.length} (puede tardar 1 o 2 minutos)`);
      };
      let sig = 0;
      const trabajador = async () => { while (sig < grupos.length) { const g = sig++; await leerGrupo(g); } };
      await Promise.all([trabajador(), trabajador(), trabajador()]);
      const leidos = juntarLecturas(tandas);
      if (!leidos.length) throw new Error('No pude leer ninguna etiqueta con seguridad. Probá con "Fotos estantería": salen mucho más nítidas que el video.');
      setTrabajando('Buscando en el catálogo…');
      const r = await base44.functions.invoke('stockEmparejar', { items: leidos });
      const items = r.data.items || [];
      setModo('entrada');
      setRenglones((rs) => [...rs, ...items.map((it) => renglonDesde(it, 'entrada'))]);
      const faltan = items.filter((i) => !i.repuesto).length;
      const unidades = items.reduce((a, i) => a + (Number(i.cantidad) || 0), 0);
      setAviso(`Video leído: ${items.length} productos, ${unidades} unidades. Revisá las cantidades${faltan ? ` y los ${faltan} en amarillo` : ''}.${descartadosV ? ` (${descartadosV} etiquetas dudosas no se cargaron)` : ''} Con fotos de la estantería la lectura es más exacta.`);
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); if (videoRef.current) videoRef.current.value = ''; }
  };

  // --- Voz
  const empezarVoz = () => {
    setError(''); setParcial('');
    try {
      const d = new Dictado();
      d.onparcial = setParcial;
      d.onstop = () => procesarVoz(d);
      d.start();
      dictado.current = d;
      setGrabando(true);
    } catch (e) { setError(e.message); }
  };
  const pararVoz = () => { dictado.current?.stop(); setGrabando(false); };
  const procesarVoz = async (d) => {
    setGrabando(false);
    const texto = (d.texto || '').trim();
    if (!texto) { setError(d.error || 'No se escuchó nada. Probá de nuevo.'); return; }
    setTrabajando('Entendiendo lo que dijiste…');
    try {
      const r = await base44.functions.invoke('stockInterpretarVoz', { texto });
      const { accion, items, cliente, medio_pago } = r.data;
      if (accion === 'consulta') {
        const txt = items.map((i) => i.repuesto
          ? `${i.repuesto.nombre}: ${i.repuesto.cantidad} en stock, ${formatCurrency(i.repuesto.precio_venta)}`
          : `"${i.descripcion}": no lo encontré${i.candidatos.length ? ` (¿${i.candidatos[0].nombre}?)` : ''}`).join(' · ');
        setAviso(txt || 'No encontré ese producto.');
        return;
      }
      setModo(accion);
      setRenglones((rs) => [...rs, ...items.map((it) => renglonDesde(it, accion))]);
      if (accion === 'salida') setCab((c) => ({ ...c, cliente: cliente || c.cliente, medio: medio_pago || c.medio, pago: { ...(c.pago || pagoInicial()), modo: 'uno', medio: medio_pago || c.medio } }));
      setAviso(`"${texto}"`);
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); }
  };

  // --- Confirmar
  const total = renglones.reduce((s, r) => s + (Number(r.precio) || 0) * (Number(r.cantidad) || 0), 0);
  const confirmar = async () => {
    setError('');
    if (!renglones.length) { setError('Agregá al menos un producto.'); return; }
    const sinElegir = renglones.find((r) => !r.repuesto && !r.nuevo);
    if (sinElegir) { setError(`Elegí qué producto es "${sinElegir.descripcion || sinElegir.codigo}" (o crealo como nuevo).`); return; }
    const malCant = renglones.find((r) => !(Number(r.cantidad) > 0));
    if (malCant) { setError('Hay una cantidad vacía o en cero.'); return; }
    if (modo === 'entrada' && !cab.proveedor.trim()) { setError('Poné de qué proveedor es la mercadería (así se comparan los precios).'); return; }
    setTrabajando('Guardando…');
    try {
      if (modo === 'entrada') {
        const f = cab.factura;
        const res = await base44.functions.invoke('stockIngresar', {
          items: renglones.map((r) => ({
            repuesto_id: r.repuesto?.id || '', nuevo: r.repuesto ? null : r.nuevo,
            cantidad: Number(r.cantidad), precio_costo: verGanancias ? (Number(r.precio) || 0) : 0, vence: r.vence || '', ref: r.ref,
          })),
          proveedor: cab.proveedor.trim(), numero: cab.numero, fecha: cab.fecha, actualizar_venta: actualizarVenta, lectura_id: cab.lectura || '',
          comprobante: f && cab.guardarFactura ? { ...f, fecha: cab.fecha } : null,
        });
        const au = res.data?.aumentos || [];
        if (verGanancias && au.length) {
          alert(`Subieron ${au.length} ${au.length === 1 ? 'producto' : 'productos'} en ${cab.proveedor.trim()}:\n\n${au.slice(0, 8).map((a) => `• ${a.nombre}: ${formatCurrency(a.antes)} → ${formatCurrency(a.ahora)} (+${String(a.pct).replace('.', ',')}%)`).join('\n')}${au.length > 8 ? `\n… y ${au.length - 8} más` : ''}\n\nEl precio de venta no cambió. Revisalo en Proveedores → Aumentos.`);
        } else if (verGanancias && res.data?.sin_precio > 0) {
          alert(`Mercadería ingresada. ${res.data.sin_precio} ${res.data.sin_precio === 1 ? 'producto quedó' : 'productos quedaron'} sin precio de compra: completalo en Proveedores → Compras.`);
        }
      } else {
        const sinStock = renglones.find((r) => Number(r.cantidad) > Number(r.repuesto?.cantidad || 0));
        if (sinStock) { setError(`No hay stock suficiente de "${sinStock.repuesto.nombre}" (hay ${sinStock.repuesto.cantidad}).`); setTrabajando(''); return; }
        const ep = cab.tipoSalida === 'venta_mostrador' ? errorPago(cab.pago, total) : null;
        if (ep) { setError('Forma de pago: ' + ep); setTrabajando(''); return; }
        await base44.functions.invoke('stockSalida', {
          motivo: cab.motivo, nota: cab.nota,
          items: renglones.map((r) => (cab.tipoSalida !== 'venta_mostrador'
            ? { repuesto_id: r.repuesto.id, cantidad: Number(r.cantidad) }
            : { repuesto_id: r.repuesto.id, cantidad: Number(r.cantidad), precio_unitario: Number(r.precio) || 0 })),
          tipo: cab.tipoSalida, vehiculo_id: cab.vehiculo, cliente_nombre: cab.cliente, cliente_dni: cab.dni,
          medio_pago: cab.pago?.modo === 'mixto' ? 'mixto' : (cab.pago?.medio || cab.medio), pagos: cab.tipoSalida === 'venta_mostrador' ? pagosDe(cab.pago, total) : [], fecha: todayISO(),
        });
      }
      onSaved?.();
      onOpenChange(false);
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); }
  };

  const esEntrada = modo === 'entrada';
  // Al cambiar entre entrada y salida, el precio pasa a ser costo o precio de venta
  const cambiarModo = (m) => {
    if (m === modo) return;
    setModo(m);
    setRenglones((rs) => rs.map((r) => ({ ...r, precio: m === 'entrada' ? (r.repuesto?.precio_costo ?? '') : (r.repuesto?.precio_venta ?? '') })));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader>
          <DialogTitle>{esEntrada ? 'Ingreso de mercadería' : 'Baja de mercadería'}</DialogTitle>
        </DialogHeader>

        {/* Entrada o salida */}
        <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
          <button type="button" onClick={() => cambiarModo('entrada')} className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 text-sm font-medium ${esEntrada ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400' : 'border-border text-muted-foreground'}`}>
            <PackagePlus className="h-4 w-4" /> Entrada
          </button>
          <button type="button" onClick={() => cambiarModo('salida')} className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 text-sm font-medium ${!esEntrada ? 'border-amber-500 bg-amber-500/10 text-amber-400' : 'border-border text-muted-foreground'}`}>
            <PackageMinus className="h-4 w-4" /> Salida / venta
          </button>
        </div>

        {/* Formas rápidas de cargar */}
        <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
          {esEntrada && (
            <Button type="button" variant="secondary" onClick={() => fotoRef.current?.click()} disabled={!!trabajando} className="gap-2 h-auto min-h-10 py-2 whitespace-normal leading-tight">
              <Camera className="h-4 w-4 shrink-0" /> Foto factura o caja
            </Button>
          )}
          {dictadoSoportado() && (grabando ? (
            <Button type="button" variant="destructive" onClick={pararVoz} className={`gap-2 ${esEntrada ? '' : 'col-span-2'}`}>
              <Square className="h-4 w-4" /> Listo, procesar
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={empezarVoz} disabled={!!trabajando} className={`gap-2 h-auto min-h-10 py-2 whitespace-normal ${esEntrada ? '' : 'col-span-2'}`}>
              <Mic className="h-4 w-4" /> Por voz
            </Button>
          ))}
          <input ref={estanteRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => leerEstante(e.target.files)} />
          <input ref={videoRef} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => leerVideo(e.target.files?.[0])} />
          <input ref={fotoRef} type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => leerFactura(e.target.files?.[0])} />
        </div>
        {grabando && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-sm">
            <p className="text-rose-400 font-medium flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" /> Escuchando…</p>
            <p className="text-foreground mt-1">{parcial || (esEntrada ? 'Ej: "entraron 12 yogures Ser de frutilla y 6 leches La Serenísima"' : 'Ej: "vendí 2 yerbas Playadito a Juan por transferencia"')}</p>
          </div>
        )}
        {trabajando && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {trabajando}</p>}
        {aviso && !trabajando && <p className="text-xs text-sky-400 flex items-start gap-1.5 min-w-0 break-words [overflow-wrap:anywhere]"><Sparkles className="h-3.5 w-3.5 mt-0.5 shrink-0" /> <span className="min-w-0">{aviso}</span></p>}

        {/* Lector / búsqueda */}
        <div className="space-y-2">
          <Label className="text-xs">Lector de códigos o búsqueda</Label>
          <BuscadorRepuesto onSelect={(r) => agregar(r)} onNoEncontrado={setCodigoSinAsociar} autoFocus />
          <EscanerCamara onCodigo={onCodigo} />
        </div>

        {codigoSinAsociar && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p className="text-xs text-amber-300 flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" /> El código <b>{codigoSinAsociar}</b> no está cargado. Buscá a qué producto corresponde y queda asociado:</p>
            <BuscadorRepuesto onSelect={asociar} placeholder="Buscar el producto por nombre…" />
            <button type="button" onClick={() => setCodigoSinAsociar('')} className="text-[11px] text-muted-foreground underline">Cancelar</button>
          </div>
        )}

        {/* Renglones */}
        {renglones.length > 0 && (
          <div className="space-y-2">
            {renglones.map((r) => {
              const pendiente = !r.repuesto && !r.nuevo;
              return (
                <div key={r.key} className={`rounded-xl border p-3 space-y-2 ${pendiente ? 'border-amber-500/60 bg-amber-500/5' : 'border-border bg-card'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {r.repuesto ? (
                        <>
                          <p className="text-sm font-medium text-foreground break-words">{r.repuesto.nombre}</p>
                          <p className="text-[11px] text-muted-foreground">{r.repuesto.codigo_barras || r.repuesto.codigo || 'Sin código'}{r.repuesto.marca ? ` · ${r.repuesto.marca}` : ''} · Stock actual {r.repuesto.cantidad}</p>
                          {r.bulto && <p className="text-[11px] text-sky-400">Vino {r.bulto} = {r.cantidad} unidades</p>}
                          {r.corregido && r.codigo && <p className="text-[11px] text-emerald-400">✓ Corregido: se leyó "{r.codigo}{r.marca ? ` ${r.marca}` : ''}" y es este producto</p>}
                        </>
                      ) : r.nuevo ? (
                        <p className="text-sm font-medium text-emerald-400">Nuevo: {r.nuevo.nombre}</p>
                      ) : (
                        <p className="text-sm font-medium text-amber-300 break-words">¿Cuál es? {r.codigo ? <b>{r.codigo}</b> : null}{r.marca ? ` · ${r.marca}` : ''}{r.descripcion ? ` — ${r.descripcion}` : ''}</p>
                      )}
                    </div>
                    <button type="button" onClick={() => quitar(r.key)} className="p-1 text-rose-400 shrink-0"><Trash2 className="h-4 w-4" /></button>
                  </div>

                  {pendiente && (
                    <div className="space-y-1.5">
                      {r.candidatos.length === 0 && !r.buscando && (
                        <p className="text-[11px] text-muted-foreground">{r.codigo ? `El código ${r.codigo} no está en el catálogo.` : 'No lo encontré en el catálogo.'}</p>
                      )}
                      {r.web?.cargando && <p className="text-[11px] text-sky-400 flex items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> Buscando en internet qué producto es…</p>}
                      {r.web?.error && <p className="text-[11px] text-muted-foreground">No pude buscar en internet: {r.web.error}</p>}
                      {r.web?.datos && (r.web.datos.encontrado ? (
                        <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-2 space-y-1">
                          <p className="text-[11px] text-sky-400 font-medium">Encontrado en internet</p>
                          <p className="text-xs text-foreground font-medium break-words">{r.web.datos.nombre}</p>
                          {r.web.datos.aplicaciones && <p className="text-[11px] text-muted-foreground break-words">{r.web.datos.aplicaciones}</p>}
                          {r.web.datos.fuente && <p className="text-[10px] text-muted-foreground break-words">Fuente: {r.web.datos.fuente}</p>}
                          {r.web.enCatalogo?.length > 0 ? r.web.enCatalogo.map((c) => (
                            <button key={c.id} type="button" onClick={() => elegirRepuesto(r.key, c)} className="w-full text-left rounded-lg border border-emerald-500/50 px-2.5 py-1.5 hover:bg-muted/60">
                              <p className="text-[11px] text-emerald-400">Está en tu catálogo con el código {c.codigo}: tocá para usarlo</p>
                              <p className="text-xs text-foreground break-words">{c.nombre}</p>
                            </button>
                          )) : (
                            <Button type="button" size="sm" className="w-full text-xs h-auto py-2 whitespace-normal"
                              onClick={() => set(r.key, { nuevo: { nombre: r.web.datos.nombre || r.codigo, codigo: r.web.datos.codigo || r.codigo, marca: r.web.datos.marca || r.marca, codigo_barras: r.codigo_barras || '' } })}>
                              <Plus className="h-3 w-3" /> Crear con estos datos
                            </Button>
                          )}
                        </div>
                      ) : <p className="text-[11px] text-muted-foreground">Tampoco lo encontré en internet. Revisá el código o crealo a mano.</p>)}
                      {r.candidatos.map((c) => (
                        <button key={c.id} type="button" onClick={() => elegirRepuesto(r.key, c)} className="w-full text-left rounded-lg border border-border px-2.5 py-1.5 hover:bg-muted/60">
                          <p className="text-xs text-foreground">{c.nombre}</p>
                          <p className="text-[10px] text-muted-foreground">{c.codigo}{c.marca ? ` · ${c.marca}` : ''} · stock {c.cantidad}</p>
                        </button>
                      ))}
                      {r.buscando
                        ? <BuscadorRepuesto onSelect={(rep) => elegirRepuesto(r.key, rep)} placeholder="Buscar el producto…" autoFocus />
                        : (
                          <div className="flex gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => set(r.key, { buscando: true })} className="flex-1 text-xs">Buscar otro</Button>
                            {esEntrada && (
                              <Button type="button" size="sm" variant="outline" className="flex-1 text-xs gap-1"
                                onClick={() => set(r.key, { nuevo: { nombre: [r.descripcion, r.marca, r.codigo].filter(Boolean).join(' ') || r.codigo, codigo: r.codigo, marca: r.marca, codigo_barras: r.codigo_barras || '' } })}>
                                <Plus className="h-3 w-3" /> Crear nuevo
                              </Button>
                            )}
                          </div>
                        )}
                    </div>
                  )}

                  {r.nuevo && (
                    <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                      <Input value={r.nuevo.nombre} onChange={(e) => set(r.key, { nuevo: { ...r.nuevo, nombre: e.target.value } })} placeholder="Nombre" className="col-span-2 h-9 text-sm" />
                      <Input value={r.nuevo.codigo} onChange={(e) => set(r.key, { nuevo: { ...r.nuevo, codigo: e.target.value } })} placeholder="Código" className="h-9 text-sm" />
                      <Input value={r.nuevo.codigo_barras} onChange={(e) => set(r.key, { nuevo: { ...r.nuevo, codigo_barras: e.target.value } })} placeholder="Cód. barras (opcional)" className="h-9 text-sm" />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                    <div>
                      <Label className="text-[10px]">Cantidad</Label>
                      <Input type="number" inputMode="decimal" min="0" value={r.cantidad} onChange={(e) => set(r.key, { cantidad: e.target.value })} className="h-9" />
                    </div>
                    {((esEntrada && verGanancias) || (!esEntrada && cab.tipoSalida === 'venta_mostrador')) && (
                      <div>
                        <Label className="text-[10px]">{esEntrada ? `Costo por unidad${r.bulto ? ` (vino ${r.bulto})` : ''}` : 'Precio unitario'}</Label>
                        <MoneyInput value={r.precio} onChange={(v) => set(r.key, { precio: v })} />
                      </div>
                    )}
                    {esEntrada && (
                      <div className="col-span-2">
                        <Label className="text-[10px]">Vence (opcional, para el aviso de vencimientos)</Label>
                        <div className="flex gap-2">
                          <Input type="date" value={r.vence || ''} onChange={(e) => set(r.key, { vence: e.target.value })} className="h-9 flex-1" />
                          <Button type="button" size="sm" variant="outline" className="h-9 gap-1 shrink-0" onClick={() => setLeerVto({ key: r.key, nombre: r.repuesto?.nombre || r.nuevo?.nombre || r.descripcion })}><Camera className="h-4 w-4" /> Cámara</Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Datos de la operación */}
        {renglones.length > 0 && (esEntrada ? (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
              <div className="col-span-2"><Label className="text-[11px]">Proveedor</Label>
                <Input value={cab.proveedor} onChange={(e) => setCab({ ...cab, proveedor: e.target.value })} list="lista-proveedores" placeholder="Ej: Distribuidora Norte" className="h-9" />
                <datalist id="lista-proveedores">{provs.map((x) => <option key={x.id} value={x.nombre} />)}</datalist>
              </div>
              <div><Label className="text-[11px]">N° factura / remito</Label><Input value={cab.numero} onChange={(e) => setCab({ ...cab, numero: e.target.value })} className="h-9" /></div>
              <div><Label className="text-[11px]">Fecha</Label><Input type="date" value={cab.fecha} onChange={(e) => setCab({ ...cab, fecha: e.target.value })} className="h-9" /></div>
            </div>
            {isAdmin && (
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                Actualizar el precio de venta con el margen
                <Switch checked={actualizarVenta} onCheckedChange={setActualizarVenta} />
              </label>
            )}
            {!verGanancias && <p className="text-[11px] text-muted-foreground">Los precios de compra los ve el dueño{cab.factura?.con_precios ? ': quedan guardados de la foto' : ''}.</p>}
            {cab.factura && verGanancias && (
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                Guardar la factura en el libro de compras ({formatCurrency(cab.factura.total)})
                <Switch checked={cab.guardarFactura} onCheckedChange={(v) => setCab({ ...cab, guardarFactura: v })} />
              </label>
            )}
          </div>
        ) : (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <Select value={cab.tipoSalida} onValueChange={(v) => setCab({ ...cab, tipoSalida: v })}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="merma">Baja de mercadería (no se cobra)</SelectItem>
                <SelectItem value="venta_mostrador">Venta sin pasar por la caja</SelectItem>
              </SelectContent>
            </Select>
            {cab.tipoSalida === 'merma' ? (
              <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                <Select value={cab.motivo} onValueChange={(v) => setCab({ ...cab, motivo: v })}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vencido">Vencido</SelectItem>
                    <SelectItem value="roto">Roto / dañado</SelectItem>
                    <SelectItem value="faltante">Faltante / robo</SelectItem>
                    <SelectItem value="consumo">Consumo interno</SelectItem>
                    <SelectItem value="devolucion">Devolución al proveedor</SelectItem>
                    <SelectItem value="otro">Otro</SelectItem>
                  </SelectContent>
                </Select>
                <Input value={cab.nota} onChange={(e) => setCab({ ...cab, nota: e.target.value })} placeholder="Nota (opcional)" className="h-9" />
                <p className="col-span-2 text-[11px] text-muted-foreground">Sale del stock al costo y queda registrada como pérdida. No toca la caja.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                <Input value={cab.cliente} onChange={(e) => setCab({ ...cab, cliente: e.target.value })} placeholder="Cliente (opcional)" className="h-9" />
                <Input value={cab.dni} onChange={(e) => setCab({ ...cab, dni: e.target.value })} placeholder="DNI/CUIT (opcional)" className="h-9" />
                <div className="col-span-2"><MedioPago total={total} value={cab.pago} onChange={(pg) => setCab({ ...cab, pago: pg })} /></div>
              </div>
            )}
          </div>
        ))}

        {error && <div className="rounded-lg bg-destructive/10 text-destructive text-sm p-3">{error}</div>}

        <div className="flex gap-2 pt-1">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="flex-1">Cancelar</Button>
          <Button onClick={confirmar} disabled={!!trabajando || !renglones.length} className="flex-1">
            {esEntrada
              ? `Ingresar ${renglones.length || ''} ${renglones.length === 1 ? 'renglón' : 'renglones'}`
              : `Confirmar${cab.tipoSalida === 'venta_mostrador' && total ? ` · ${formatCurrency(total)}` : ''}`}
          </Button>
        </div>
        {!verGanancias && esEntrada && actualizarVenta && <p className="text-[10px] text-muted-foreground text-center">El precio de venta se calcula solo con el margen que definió el dueño.</p>}
        <LeerVencimiento open={!!leerVto} producto={leerVto?.nombre} valor={leerVto ? renglones.find((x) => x.key === leerVto.key)?.vence : ''}
          onListo={(f) => { if (leerVto) set(leerVto.key, { vence: f }); setLeerVto(null); }} onClose={() => setLeerVto(null)} />
      </DialogContent>
    </Dialog>
  );
}
