import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FileSpreadsheet, Upload, Loader2, CheckCircle2 } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import ProveedoresLista from '@/components/repuestos/ProveedoresLista';

const nombreCampo = { codigo: 'Código', descripcion: 'Descripción', precio: 'Precio', marca: 'Marca', rubro: 'Rubro', codigo_prov: 'Código del proveedor', precio_con_iva: 'Precio con IVA', codigo_oem: 'Código original' };

// Importa (o actualiza) el catálogo con la lista de precios del proveedor.
// Excel (.xlsx) o CSV: se leen completos. PDF o foto: los lee la IA (listas cortas).
// Si el código ya existe, actualiza el costo (y el precio de venta) sin tocar el stock.
export default function ImportarListaDialog({ open, onOpenChange, onSaved }) {
  const [paso, setPaso] = useState('elegir'); // elegir | revisar | listo
  const [trabajando, setTrabajando] = useState('');
  const [error, setError] = useState('');
  const [datos, setDatos] = useState(null);
  const [proveedor, setProveedor] = useState('');
  const [margen, setMargen] = useState(40);
  const [margenGeneral, setMargenGeneral] = useState(40);
  const [bonif, setBonif] = useState(0);
  const [sinIva, setSinIva] = useState(null); // null = todavía no se eligió
  const [ivaPct, setIvaPct] = useState(21);
  const [provs, setProvs] = useState([]);
  const [actualizarVenta, setActualizarVenta] = useState(true);
  const [completa, setCompleta] = useState(true);
  const [resultado, setResultado] = useState(null);
  const [colPrecio, setColPrecio] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setPaso('elegir'); setDatos(null); setError(''); setResultado(null); setProveedor(''); setBonif(0); setSinIva(null); setIvaPct(21);
    base44.functions.invoke('stockProveedores', {}).then((r) => setProvs(r.data.proveedores || [])).catch(() => {});
    base44.functions.invoke('stockConfig', {}).then((r) => { if (r.data?.margen != null) { setMargen(r.data.margen); setMargenGeneral(r.data.margen); } }).catch(() => {});
  }, [open]);

  const leer = async (file) => {
    if (!file) return;
    setError(''); setTrabajando(/\.(xlsx|csv|dbf|txt)$/i.test(file.name) ? 'Leyendo la lista…' : 'La IA está leyendo la lista (puede tardar un minuto)…');
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const r = await base44.functions.invoke('stockLeerArchivo', { file_url });
      if (!r.data.total) throw new Error('No encontré artículos en el archivo.');
      setDatos(r.data); setColPrecio(r.data.col_precio ?? null);
      if (r.data.sin_iva_col) { setSinIva(true); setIvaPct(21); }
      setPaso('revisar');
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); if (fileRef.current) fileRef.current.value = ''; }
  };

  // Un proveedor ya cargado trae guardado cómo vienen sus precios (con o sin IVA)
  const usarProveedor = (x) => {
    if (!x) { setSinIva(null); setBonif(0); setMargen(margenGeneral); return; }
    setMargen(x.margen != null ? x.margen : margenGeneral); // cada proveedor tiene su % de ganancia
    setBonif(x.bonif || 0);
    if (datos?.sin_iva_col) { setSinIva(true); return; } // la columna dice "+ IVA"
    if (x.iva_ok) { setSinIva(Number(x.iva) > 0); if (Number(x.iva) > 0) setIvaPct(Number(x.iva)); } else setSinIva(null);
  };

  const aplicar = async () => {
    setError('');
    if (!proveedor.trim()) { setError('Escribí de qué proveedor es esta lista (por ejemplo: RSF, Distribuidora X).'); return; }
    if (!conIvaCol && sinIva === null) { setError('Elegí si los precios de esta lista vienen SIN IVA o CON IVA.'); return; }
    const comunes = { margen: Number(margen) || 0, actualizar_venta: actualizarVenta, proveedor: proveedor.trim(), bonificacion: Number(bonif) || 0, iva: !conIvaCol && sinIva ? (Number(ivaPct) || 0) : 0, lista_completa: datos.origen !== 'ia' && completa };
    let nuevos = 0; let actualizados = 0; let sinCodigo = 0; let quitados = 0;
    try {
      if (datos.origen !== 'ia') {
        // Lista completa (Excel/CSV/DBF): la procesa el servidor de una sola vez
        setTrabajando(`Cargando ${datos.total.toLocaleString('es-AR')} artículos… (puede tardar uno o dos minutos, no cierres la pantalla)`);
        const r = await base44.functions.invoke('stockAplicarLista', { ...comunes, file_url: datos.file_url, col_precio: colPrecio ?? '' });
        ({ nuevos, actualizados, sin_codigo: sinCodigo, quitados = 0 } = r.data);
      } else {
        const filas = datos.filas;
        for (let i = 0; i < filas.length; i += 300) {
          setTrabajando(`Cargando ${Math.min(i + 300, filas.length)} de ${filas.length}…`);
          const r = await base44.functions.invoke('stockAplicarLista', { ...comunes, filas: filas.slice(i, i + 300) });
          nuevos += r.data.nuevos; actualizados += r.data.actualizados; sinCodigo += r.data.sin_codigo;
        }
      }
      setResultado({ nuevos, actualizados, sinCodigo, quitados });
      setPaso('listo');
      onSaved?.();
    } catch (e) { setError(e.message); }
    finally { setTrabajando(''); }
  };

  const ejemploCosto = 10000;
  const conIvaCol = !!datos?.columnas?.precio_con_iva;
  const ivaEj = sinIva && !conIvaCol ? (Number(ivaPct) || 0) : 0;
  const ejemploReal = Math.round(ejemploCosto * (1 + ivaEj / 100));
  const ejemploVenta = Math.ceil(ejemploReal * (1 + (Number(margen) || 0) / 100) / 10) * 10;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader><DialogTitle>Importar lista del proveedor</DialogTitle></DialogHeader>

        {paso === 'elegir' && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Subí la lista de precios del proveedor. Lo ideal es <b>Excel (.xlsx)</b>, <b>CSV</b> o <b>DBF</b> (en RSF: Exportar Precios → DBF): se lee completa aunque tenga miles de artículos.
              Si solo la tenés en <b>PDF o foto</b>, la lee la IA (sirve para listas cortas, hasta unos 150 artículos).
            </p>
            <Button onClick={() => fileRef.current?.click()} disabled={!!trabajando} className="w-full gap-2 h-12">
              <Upload className="h-4 w-4" /> Elegir archivo
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.csv,.xls,.dbf,.txt,.pdf,image/*" className="hidden" onChange={(e) => leer(e.target.files?.[0])} />
            <ProveedoresLista onCambio={() => { onSaved?.(); base44.functions.invoke('stockProveedores', {}).then((r) => setProvs(r.data.proveedores || [])).catch(() => {}); }} />
          </div>
        )}

        {paso === 'revisar' && datos && (
          <div className="space-y-3">
            <div className="rounded-xl border border-border p-3">
              <p className="text-sm font-medium text-foreground flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-emerald-500" /> {datos.total.toLocaleString('es-AR')} artículos encontrados</p>
              {datos.columnas && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  <span className="break-words">Columnas: </span>{Object.entries(datos.columnas).map(([k, v]) => `${nombreCampo[k]} = "${v}"`).join(' · ')}
                </p>
              )}
              {datos.columnas && !datos.columnas.precio && !datos.columnas.precio_con_iva && <p className="text-[11px] text-amber-400 mt-1">No encontré la columna de precio: se cargan sin costo.</p>}
              {datos.candidatos?.length > 1 && (
                <label className="text-[11px] text-muted-foreground block mt-2">⚠️ Esta lista tiene {datos.candidatos.length} columnas con precios. ¿Cuál es TU costo?
                  <select value={colPrecio ?? ''} onChange={async (e) => {
                      const v = e.target.value === '' ? null : Number(e.target.value); setColPrecio(v);
                      try { const r = await base44.functions.invoke('stockLeerArchivo', { file_url: datos.file_url, col_precio: v ?? '' }); setDatos({ ...r.data, col_precio: v }); } catch (x) { setError(x.message); }
                    }} className="w-full mt-1 h-9 rounded-md border border-input bg-background px-2 text-xs text-foreground">
                    {datos.candidatos.map((c) => <option key={c.indice} value={c.indice}>{c.titulo} (ej: {c.ejemplos.slice(0, 2).map((x) => '$ ' + Math.round(x).toLocaleString('es-AR')).join(', ')})</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="rounded-xl border border-border divide-y divide-border/60 text-xs">
              {datos.filas.slice(0, 8).map((f, i) => (
                <div key={i} className="flex justify-between gap-2 px-3 py-1.5 min-w-0">
                  <span className="truncate min-w-0"><span className="text-muted-foreground">{f.codigo || '—'}</span> · {f.descripcion}</span>
                  <span className="shrink-0 font-medium">{formatCurrency(f.precio)}</span>
                </div>
              ))}
              {datos.total > 8 && <p className="px-3 py-1.5 text-muted-foreground">… y {(datos.total - 8).toLocaleString('es-AR')} más</p>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2">
                <Label className="text-xs">¿De qué proveedor es esta lista? *</Label>
                <Input value={proveedor} list="proveedores-cargados" placeholder="Ej: RSF, Distribuidora Sur…"
                  onChange={(e) => {
                    const v = e.target.value; setProveedor(v);
                    const ya = provs.find((x) => x.nombre.toLowerCase() === v.trim().toLowerCase());
                    usarProveedor(ya);
                  }} />
                <datalist id="proveedores-cargados">{provs.map((x) => <option key={x.clave} value={x.nombre} />)}</datalist>
                {provs.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {provs.map((x) => (
                      <button key={x.clave} type="button" onClick={() => { setProveedor(x.nombre); usarProveedor(x); }}
                        className={`text-[11px] px-2 py-0.5 rounded-full border ${proveedor === x.nombre ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>{x.nombre}</button>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground mt-1">Si es una lista nueva de un proveedor que ya cargaste, elegí el mismo nombre así se actualizan sus precios.</p>
              </div>
              <div className="col-span-2 rounded-lg border border-border p-2 space-y-2">
                <p className="text-xs font-medium text-foreground">¿Los precios de esta lista vienen con IVA? *</p>
                {conIvaCol ? (
                  <p className="text-xs text-emerald-400">Esta lista trae una columna con IVA ("{datos.columnas.precio_con_iva}"): se usa esa, que es lo que realmente pagás.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setSinIva(true)}
                        className={`rounded-lg border p-2 text-xs text-left ${sinIva === true ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground'}`}>
                        <b className="block text-sm">Sin IVA</b>Le sumo el IVA (ej: RSF)
                      </button>
                      <button type="button" onClick={() => setSinIva(false)}
                        className={`rounded-lg border p-2 text-xs text-left ${sinIva === false ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground'}`}>
                        <b className="block text-sm">Ya incluye IVA</b>Se toma tal cual
                      </button>
                    </div>
                    {sinIva === true && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-muted-foreground">IVA a sumar:</span>
                        {[21, 10.5].map((v) => (
                          <button key={v} type="button" onClick={() => setIvaPct(v)}
                            className={`px-3 py-1 rounded-full border ${Number(ivaPct) === v ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>{String(v).replace('.', ',')}%</button>
                        ))}
                      </div>
                    )}
                    {datos.sin_iva_col && <p className="text-[11px] text-emerald-400">La columna de costo dice "{datos.columnas?.precio}": es SIN IVA, le sumo el 21%.</p>}
                    {sinIva === null && <p className="text-[11px] text-amber-400">Elegí una opción. Queda guardada para este proveedor.</p>}
                  </>
                )}
              </div>
              <div>
                <Label className="text-xs">% de ganancia{proveedor.trim() ? ` de ${proveedor.trim()}` : ''}</Label>
                <Input type="number" inputMode="decimal" value={margen} onChange={(e) => setMargen(e.target.value)} />
              </div>
              <p className="text-[11px] text-muted-foreground self-end pb-2">Ej: lista {formatCurrency(ejemploCosto)} → costo real {formatCurrency(ejemploReal)} → venta {formatCurrency(ejemploVenta)}</p>
            </div>
            {datos.origen !== 'ia' && (
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Es la lista <b>completa</b> de este proveedor (a los artículos que no figuran se les quita el precio de este proveedor)</span>
                <Switch checked={completa} onCheckedChange={setCompleta} />
              </label>
            )}
            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              Actualizar también el precio de venta de los productos que ya existen
              <Switch checked={actualizarVenta} onCheckedChange={setActualizarVenta} />
            </label>
            <p className="text-[11px] text-muted-foreground">Los productos se buscan por código de barras, código y marca. Si ya lo tenés de otro proveedor, no se duplica: se guarda el precio de cada proveedor y vas a ver los dos para comparar (el costo y el precio de venta se toman del más barato). El stock no se toca.</p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setPaso('elegir')} disabled={!!trabajando} className="flex-1">Otro archivo</Button>
              <Button onClick={aplicar} disabled={!!trabajando || !proveedor.trim() || (!conIvaCol && sinIva === null)} className="flex-1">Cargar {datos.total.toLocaleString('es-AR')} artículos</Button>
            </div>
          </div>
        )}

        {paso === 'listo' && resultado && (
          <div className="text-center space-y-2 py-4">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto" />
            <p className="font-semibold text-foreground">¡Lista cargada!</p>
            <p className="text-sm text-muted-foreground">{resultado.nuevos} productos nuevos · {resultado.actualizados} precios actualizados{resultado.sinCodigo ? ` · ${resultado.sinCodigo} renglones sin código (salteados)` : ''}{resultado.quitados ? ` · a ${resultado.quitados.toLocaleString('es-AR')} artículos que no están en esta lista se les quitó el precio de este proveedor` : ''}</p>
            <Button onClick={() => onOpenChange(false)} className="mt-2">Listo</Button>
          </div>
        )}

        {trabajando && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> {trabajando}</p>}
        {error && <div className="rounded-lg bg-destructive/10 text-destructive text-sm p-3">{error}</div>}
      </DialogContent>
    </Dialog>
  );
}
