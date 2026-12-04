import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import MoneyInput from '@/components/MoneyInput';
import EscanerCamara from '@/components/repuestos/EscanerCamara';
import LeerVencimiento, { achicar } from '@/components/vencimientos/LeerVencimiento';
import { categoriasDelRubro, nombreCategoria, buscarEnBase, categoriaDesde, categoriaAlRubro, contenidoDesde, ivaPorCategoria, precioPorMedida } from '@/lib/super';
import { formatCurrency, todayISO } from '@/lib/format';
import { Loader2, CheckCircle2, Camera, CalendarDays, ChevronDown, PackagePlus, Pencil, ScanBarcode, ImageOff } from 'lucide-react';

// Cargar un producto nuevo, en dos pasos:
//   1) Escanear el código.  2) Ver el producto ya armado y poner cantidad y precio.
// La categoría, el IVA y el contenido se completan solos (base de productos, nombre o foto del envase).
const fichaVacia = { codigo_barras: '', nombre: '', marca: '', categoria: 'otros', contenido: '', unidad: 'g', iva: 21, codigo: '', stock_minimo: '5' };
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
const fechaCorta = (f) => { const [a, m, d] = f.split('-'); return `${d}/${m}/${a}`; };

export default function CargarProducto({ open, onClose, onGuardado, onIngresar, onEditar, isAdmin }) {
  const [paso, setPaso] = useState('escanear'); // escanear | ficha
  const [codigo, setCodigo] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [ya, setYa] = useState(null);          // el código ya es un producto del súper
  const [origen, setOrigen] = useState('');    // base | foto | manual
  const [ficha, setFicha] = useState(fichaVacia);
  const [catManual, setCatManual] = useState(false);
  const [cant, setCant] = useState(''); const [venta, setVenta] = useState(''); const [costo, setCosto] = useState('');
  const [vence, setVence] = useState(''); const [leerVto, setLeerVto] = useState(false);
  const [mas, setMas] = useState(false);
  const [leyendoFoto, setLeyendoFoto] = useState(false);
  const [error, setError] = useState(''); const [hecho, setHecho] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [vtoCfg, setVtoCfg] = useState(null);
  const fotoRef = useRef(null); const entrada = useRef(null); const imgRef = useRef(null);
  // Foto del producto (para el catálogo): se busca sola al escanear; si no hay, se saca con el celular
  const [foto, setFoto] = useState(null); const [buscandoFoto, setBuscandoFoto] = useState(false);
  const [fotoPend, setFotoPend] = useState(''); // producto sin código: la foto se sube después de crearlo
  const buscarFoto = (ean) => {
    setFoto(null); if (!ean) return;
    setBuscandoFoto(true);
    base44.functions.invoke('fotoBuscar', { ean }).then((r) => setFoto(r.data.foto || null)).catch(() => {}).finally(() => setBuscandoFoto(false));
  };
  const sacarFotoProducto = async (file) => {
    if (!file) return;
    setError('');
    try {
      const imagen = await achicar(file, 1000);
      if (ficha.codigo_barras) { setBuscandoFoto(true); const r = await base44.functions.invoke('fotoSubir', { ean: ficha.codigo_barras, imagen }); setFoto(r.data.foto); }
      else { setFotoPend(imagen); setFoto({ url: imagen, fuente: 'propia' }); }
    } catch (e) { setError(e.message); } finally { setBuscandoFoto(false); if (imgRef.current) imgRef.current.value = ''; }
  };

  const empezar = (msg = '') => {
    setPaso('escanear'); setCodigo(''); setYa(null); setOrigen(''); setFicha(fichaVacia); setCatManual(false);
    setCant(''); setVenta(''); setCosto(''); setVence(''); setMas(false); setError(''); setHecho(msg); setFoto(null); setFotoPend('');
    setTimeout(() => entrada.current?.focus(), 50);
  };
  useEffect(() => {
    if (!open) return;
    empezar();
    base44.functions.invoke('vencConfig', {}).then((r) => setVtoCfg(r.data.categorias)).catch(() => setVtoCfg(null));
  }, [open]);

  const pideVto = !!(vtoCfg && (vtoCfg[ficha.categoria] || vtoCfg.otros)?.pedir);
  const cambiar = (c) => setFicha((f) => ({ ...f, ...c, ...(c.categoria ? { iva: ivaPorCategoria(c.categoria) } : {}) }));

  // 1) Código escaneado o escrito
  const buscar = async (valor) => {
    const c = String(valor || '').replace(/\D/g, '');
    if (c.length < 8) { setError('Escaneá el código de barras (o escribilo completo)'); return; }
    setError(''); setHecho(''); setBuscando(true); setCodigo(c);
    try {
      const ex = await base44.functions.invoke('stockBuscar', { q: c }).then((r) => r.data?.exacto).catch(() => null);
      if (ex) { setYa(ex); return; }
      const b = await buscarEnBase(c);
      if (b) {
        const ct = contenidoDesde(b.presentacion, b.nombre);
        setFicha({ ...fichaVacia, codigo_barras: b.ean || c, nombre: b.nombre, marca: b.marca, categoria: b.categoria, iva: ivaPorCategoria(b.categoria), contenido: ct.contenido || '', unidad: ct.unidad || 'g' });
        setOrigen('base');
      } else { setFicha({ ...fichaVacia, codigo_barras: c }); setOrigen('manual'); }
      setPaso('ficha');
      buscarFoto(b?.ean || c);
    } finally { setBuscando(false); }
  };
  const sinCodigo = () => { setFicha(fichaVacia); setOrigen('manual'); setPaso('ficha'); };

  // Producto que no está en la base: foto del envase → la IA arma la ficha
  const porFoto = async (file) => {
    if (!file) return;
    setError(''); setLeyendoFoto(true);
    try {
      const r = (await base44.functions.invoke('fichaLeerFoto', { imagen: await achicar(file, 1280), ean: ficha.codigo_barras })).data;
      if (r.foto) setFoto(r.foto);
      setFicha((f) => ({ ...f, nombre: r.nombre, marca: r.marca || f.marca, categoria: categoriaAlRubro(r.categoria, r.nombre), iva: ivaPorCategoria(r.categoria),
        contenido: r.contenido || f.contenido, unidad: r.unidad || f.unidad }));
      setCatManual(false); setOrigen('foto');
    } catch (e) { setError(e.message || 'No se pudo leer la foto'); }
    finally { setLeyendoFoto(false); if (fotoRef.current) fotoRef.current.value = ''; }
  };

  // Escribiendo el nombre a mano, la categoría se elige sola (hasta que la cambien a mano)
  const ponerNombre = (nombre) => {
    if (catManual || origen === 'base') { cambiar({ nombre }); return; }
    const cat = categoriaDesde('', nombre);
    cambiar({ nombre, ...(cat !== 'otros' || ficha.categoria === 'otros' ? { categoria: cat } : {}) });
  };

  const guardar = async () => {
    if (!ficha.nombre.trim()) { setError('Falta el nombre del producto'); return; }
    if (isAdmin && !(num(venta) > 0)) { setError('Poné el precio de venta'); return; }
    setError(''); setGuardando(true);
    try {
      const cantidad = num(cant);
      const datos = {
        ...ficha, nombre: ficha.nombre.trim(), cantidad, stock_minimo: num(ficha.stock_minimo),
        precio_venta: num(venta), precio_costo: num(costo), contenido: num(ficha.contenido) || null,
        unidad: ['g', 'ml', 'u'].includes(ficha.unidad) ? ficha.unidad : null, iva: Number(ficha.iva),
      };
      if (vence && cantidad > 0) { datos.vencimientos = [{ fecha: vence, cantidad, ingreso: todayISO() }]; datos.proximo_vence = vence; }
      if (foto?.url && !fotoPend) { datos.foto = foto.url; datos.foto_fuente = foto.fuente; }
      const creado = await base44.entities.Repuesto.create(datos);
      if (fotoPend && creado?.id) await base44.functions.invoke('fotoSubir', { repuesto_id: creado.id, imagen: fotoPend }).catch(() => {});
      onGuardado?.();
      empezar(`✓ ${datos.nombre} guardado. Escaneá el próximo.`);
    } catch (e) { setError(e.message); }
    finally { setGuardando(false); }
  };

  const pm = precioPorMedida(venta, String(ficha.contenido).replace(',', '.'), ficha.unidad);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Cargar producto</DialogTitle></DialogHeader>

        {/* Paso 1: escanear */}
        {paso === 'escanear' && !ya && (
          <div className="space-y-4">
            {hecho && <p className="rounded-lg bg-emerald-500/10 text-emerald-500 text-sm px-3 py-2 flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" /> {hecho}</p>}
            <div className="rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 p-5 text-center space-y-3">
              <ScanBarcode className="h-10 w-10 mx-auto text-primary" />
              <p className="font-semibold text-lg">Escaneá el código de barras</p>
              <EscanerCamara onCodigo={buscar} texto="Abrir la cámara" />
              <div className="flex gap-2">
                <Input ref={entrada} inputMode="numeric" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="o escribí el código / lector"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(codigo); } }} className="h-11 text-base" />
                <Button className="h-11" onClick={() => buscar(codigo)} disabled={buscando}>{buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buscar'}</Button>
              </div>
            </div>
            {error && <p className="text-sm text-rose-500">{error}</p>}
            <button type="button" onClick={sinCodigo} className="w-full text-sm text-muted-foreground underline">El producto no tiene código de barras</button>
          </div>
        )}

        {/* Ya existe: no se duplica */}
        {paso === 'escanear' && ya && (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
              <p className="text-sm text-amber-600 font-medium">Este producto ya está cargado</p>
              <p className="text-lg font-semibold mt-1">{ya.nombre}</p>
              <p className="text-sm text-muted-foreground">Stock {ya.cantidad} · {formatCurrency(ya.precio_venta || 0)}</p>
            </div>
            <Button className="w-full h-12 gap-2 bg-emerald-600 hover:bg-emerald-500" onClick={() => onIngresar?.()}><PackagePlus className="h-5 w-5" /> Sumar mercadería</Button>
            <Button variant="outline" className="w-full gap-2" onClick={() => onEditar?.(ya)}><Pencil className="h-4 w-4" /> Editar el producto</Button>
            <Button variant="ghost" className="w-full" onClick={() => empezar()}>Escanear otro</Button>
          </div>
        )}

        {/* Paso 2: el producto armado; solo falta cantidad y precio */}
        {paso === 'ficha' && (
          <div className="space-y-4">
            {origen === 'manual' && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 space-y-2">
                <p className="text-sm">{ficha.codigo_barras ? 'Este código no está en la base de productos.' : 'Producto sin código de barras.'} Sacale una foto de frente y lo completo:</p>
                <input ref={fotoRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => porFoto(e.target.files?.[0])} />
                <Button className="w-full h-11 gap-2" onClick={() => fotoRef.current?.click()} disabled={leyendoFoto}>
                  {leyendoFoto ? <><Loader2 className="h-4 w-4 animate-spin" /> Reconociendo el producto…</> : <><Camera className="h-4 w-4" /> Foto del producto</>}
                </Button>
              </div>
            )}

            <div className="rounded-xl border border-border p-3 space-y-2">
              {origen === 'base' && <p className="text-xs text-emerald-500 flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" /> Encontrado en la base de productos</p>}
              {origen === 'foto' && <p className="text-xs text-emerald-500 flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" /> Completado con la foto: revisá el nombre</p>}
              <div className="flex gap-3 items-start">
                <input ref={imgRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => sacarFotoProducto(e.target.files?.[0])} />
                <button type="button" onClick={() => imgRef.current?.click()} title="Foto del producto para el catálogo"
                  className="h-16 w-16 shrink-0 rounded-lg border border-border bg-white overflow-hidden flex items-center justify-center">
                  {buscandoFoto ? <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
                    : foto?.url ? <img src={foto.url} alt="" className="h-full w-full object-contain" />
                      : <span className="flex flex-col items-center text-[10px] text-neutral-500"><Camera className="h-5 w-5" />Foto</span>}
                </button>
                <Input value={ficha.nombre} onChange={(e) => ponerNombre(e.target.value)} placeholder="Nombre del producto (ej: Yerba Playadito 1 kg)" className="h-16 text-base font-semibold" />
              </div>
              {!buscandoFoto && !foto && origen !== 'manual' && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><ImageOff className="h-3 w-3" /> Sin foto en las bases: tocá el cuadro para sacarle una (opcional, es para el catálogo)</p>}
              {foto?.fuente && foto.fuente !== 'propia' && <p className="text-[10px] text-muted-foreground">Foto: {foto.fuente}{foto.licencia ? ` (${foto.licencia})` : ''}</p>}
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground shrink-0">Categoría</span>
                <select value={ficha.categoria} onChange={(e) => { setCatManual(true); cambiar({ categoria: e.target.value }); }}
                  className="flex-1 h-9 rounded-md border border-input bg-background px-2 text-sm font-medium">
                  {Object.entries(categoriasDelRubro()).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              {ficha.codigo_barras && <p className="text-xs text-muted-foreground">Código {ficha.codigo_barras}{ficha.marca ? ` · ${ficha.marca}` : ''}</p>}
            </div>

            <div className={`grid gap-3 ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {isAdmin && <div><Label>Cantidad que hay</Label><Input inputMode="decimal" value={cant} onChange={(e) => setCant(e.target.value)} placeholder="0" className="h-12 text-lg" /></div>}
              <div><Label>Precio de venta</Label><MoneyInput value={venta} onChange={setVenta} className="h-12 text-lg" /></div>
            </div>
            {!isAdmin && <p className="text-[11px] text-muted-foreground -mt-2">El stock entra con "Ingresar mercadería".</p>}
            {pm && <p className="text-[11px] text-muted-foreground -mt-2">Precio por {pm.por}: {formatCurrency(pm.valor)}</p>}

            {isAdmin && <button type="button" onClick={() => setLeerVto(true)}
              className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-3 text-sm ${pideVto && !vence ? 'border-amber-500/60 bg-amber-500/10' : 'border-border'}`}>
              <span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" /> {vence ? `Vence el ${fechaCorta(vence)}` : pideVto ? 'Vencimiento: sacar foto de la fecha' : 'Vencimiento (opcional)'}</span>
              <Camera className="h-4 w-4 text-muted-foreground" />
            </button>}
            {vence && !(num(cant) > 0) && <p className="text-[11px] text-amber-500 -mt-2">Poné la cantidad para que quede el aviso de vencimiento.</p>}

            <button type="button" onClick={() => setMas(!mas)} className="text-sm text-muted-foreground flex items-center gap-1">
              <ChevronDown className={`h-4 w-4 transition ${mas ? 'rotate-180' : ''}`} /> Más datos (costo, marca, contenido, IVA…)
            </button>
            {mas && (
              <div className="grid grid-cols-2 gap-3">
                {isAdmin && <div><Label className="text-xs">Precio de costo</Label><MoneyInput value={costo} onChange={setCosto} /></div>}
                <div><Label className="text-xs">Marca</Label><Input value={ficha.marca} onChange={(e) => cambiar({ marca: e.target.value })} /></div>
                <div>
                  <Label className="text-xs">Contenido</Label>
                  <div className="flex gap-1">
                    <Input inputMode="decimal" value={ficha.contenido} onChange={(e) => cambiar({ contenido: e.target.value })} placeholder="500" />
                    <select value={ficha.unidad} onChange={(e) => cambiar({ unidad: e.target.value })} className="h-10 rounded-md border border-input bg-background px-1 text-sm">
                      <option value="g">g</option><option value="ml">ml</option><option value="u">u.</option>
                    </select>
                  </div>
                </div>
                <div>
                  <Label className="text-xs">IVA</Label>
                  <select value={String(ficha.iva)} onChange={(e) => cambiar({ iva: Number(e.target.value) })} className="w-full h-10 rounded-md border border-input bg-background px-2 text-sm">
                    <option value="21">21 %</option><option value="10.5">10,5 %</option><option value="0">Exento</option>
                  </select>
                </div>
                <div><Label className="text-xs">Avisar con poco stock</Label><Input inputMode="numeric" value={ficha.stock_minimo} onChange={(e) => cambiar({ stock_minimo: e.target.value })} /></div>
                <div><Label className="text-xs">Código interno</Label><Input value={ficha.codigo} onChange={(e) => cambiar({ codigo: e.target.value })} placeholder="opcional" /></div>
              </div>
            )}

            {error && <p className="text-sm text-rose-500">{error}</p>}
            <Button className="w-full h-12 text-lg" onClick={guardar} disabled={guardando || leyendoFoto}>{guardando ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Guardar'}</Button>
            <Button variant="ghost" className="w-full" onClick={() => empezar()}>Cancelar y escanear otro</Button>
          </div>
        )}

        <LeerVencimiento open={leerVto} producto={ficha.nombre} valor={vence} onListo={(f) => { setVence(f); setLeerVto(false); }} onClose={() => setLeerVto(false)} />
      </DialogContent>
    </Dialog>
  );
}
