import { useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FileSpreadsheet, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatCurrency } from '@/lib/format';

// Revisa la lista de un proveedor: sube su Excel y lo compara renglón por renglón con lo cargado
export default function AuditoriaListaDialog({ proveedor, onClose, onCorregido }) {
  const ref = useRef(null);
  const [estado, setEstado] = useState('');
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [col, setCol] = useState(null);
  const [sinIva, setSinIva] = useState(Number(proveedor?.iva) > 0);
  const [completa, setCompleta] = useState(true);
  const [hecho, setHecho] = useState(null);

  const auditar = async (file_url, colPrecio = null) => {
    setError(''); setEstado('Revisando…'); setHecho(null);
    try {
      const r = await base44.functions.invoke('stockAuditarLista', { file_url, proveedor: proveedor.nombre, col_precio: colPrecio ?? '' }, { onEstado: (t) => t && setEstado(t) });
      setRes(r.data);
      const usada = (r.data.candidatos || []).find((c) => c.usada);
      setCol(colPrecio ?? usada?.indice ?? null);
    } catch (e) { setError(e.message); } finally { setEstado(''); }
  };
  const subir = async (file) => {
    if (!file) return;
    setEstado('Subiendo el Excel…'); setRes(null);
    try { const { file_url } = await base44.integrations.Core.UploadFile({ file }); await auditar(file_url); }
    catch (e) { setError(e.message); setEstado(''); } finally { if (ref.current) ref.current.value = ''; }
  };
  const corregir = async () => {
    const c = (res.candidatos || []).find((x) => x.indice === col);
    if (!confirm(`¿Volver a cargar la lista de ${proveedor.nombre} usando la columna "${c?.titulo || 'precio'}" ${sinIva ? 'SIN IVA (se le suma 21%)' : 'que YA INCLUYE IVA'}?${completa ? '\n\nLos artículos que ya no están en el Excel quedan sin precio de este proveedor.' : ''}`)) return;
    setEstado('Corrigiendo los precios…');
    try {
      const r = await base44.functions.invoke('stockAplicarLista', { file_url: res.file_url, proveedor: proveedor.nombre, col_precio: col ?? '', iva: sinIva ? 21 : 0, actualizar_venta: true, lista_completa: completa });
      setHecho(r.data);
      onCorregido?.();
      await auditar(res.file_url, col);
    } catch (e) { setError(e.message); setEstado(''); }
  };

  const R = res?.resumen;
  const pct = R ? Math.round((100 * R.iguales) / Math.max(1, R.iguales + R.distintos)) : 0;

  return (
    <Dialog open={!!proveedor} onOpenChange={(o) => !o && !estado && onClose()}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>🔎 Revisar la lista de {proveedor?.nombre}</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          {!res && (
            <>
              <p className="text-xs text-muted-foreground">Subí el Excel que te mandó {proveedor?.nombre} (el mismo que importaste, o uno más nuevo). Lo comparo renglón por renglón con lo que quedó cargado y te digo qué no coincide y por qué.</p>
              <Button onClick={() => ref.current?.click()} disabled={!!estado} className="w-full gap-2">
                {estado ? <><Loader2 className="h-4 w-4 animate-spin" /> {estado}</> : <><FileSpreadsheet className="h-4 w-4" /> Subir el Excel del proveedor</>}
              </Button>
              <input ref={ref} type="file" accept=".xlsx,.csv,.txt,.dbf" className="hidden" onChange={(e) => subir(e.target.files?.[0])} />
            </>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}

          {res && (
            <>
              <div className={`rounded-xl border-2 p-3 ${pct >= 98 ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-rose-500/60 bg-rose-500/5'}`}>
                <p className="text-sm font-bold flex items-center gap-2">{pct >= 98 ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <AlertTriangle className="h-4 w-4 text-rose-400" />} {pct}% de los precios coinciden con el Excel</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mt-2 text-[11px]">
                  <span className="text-emerald-400">✓ Iguales: <b>{R.iguales.toLocaleString('es-AR')}</b></span>
                  <span className="text-rose-400">✗ Distintos: <b>{R.distintos.toLocaleString('es-AR')}</b></span>
                  <span className="text-amber-400">No cargados: <b>{R.no_cargados.toLocaleString('es-AR')}</b></span>
                  <span className="text-amber-400">Sin precio de este proveedor: <b>{R.sin_precio_proveedor.toLocaleString('es-AR')}</b></span>
                  <span className="text-muted-foreground">Repetidos en el Excel: {R.repetidos}</span>
                  <span className="text-muted-foreground">Sin precio en el Excel: {R.sin_precio_en_archivo}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Se compara el precio de lista del Excel con el precio de lista cargado (antes de sumar IVA). Este proveedor está configurado {Number(res.iva_proveedor) > 0 ? `SIN IVA (+${res.iva_proveedor}%)` : 'con IVA incluido'}.</p>
              </div>

              {res.diagnostico?.length > 0 && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-500/5 p-3 space-y-1">
                  <p className="text-xs font-semibold text-amber-300">Qué encontré</p>
                  {res.diagnostico.map((d, i) => <p key={i} className="text-xs">• {d}</p>)}
                </div>
              )}

              {res.candidatos?.length > 0 && (
                <div className="rounded-xl border border-border p-3 space-y-1.5">
                  <p className="text-xs font-semibold">Columnas con precios del Excel — elegí cuál es TU costo</p>
                  {res.candidatos.map((c) => (
                    <label key={c.indice} className={`flex items-start gap-2 rounded-lg border p-2 text-[11px] cursor-pointer ${col === c.indice ? 'border-primary bg-primary/5' : 'border-border'}`}>
                      <input type="radio" checked={col === c.indice} onChange={() => setCol(c.indice)} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <b className="text-xs">{c.titulo}</b>{c.usada && <span className="ml-1 text-sky-400">(la que se usó)</span>}{c.parece && <span className={`ml-1 ${c.parece.startsWith('precio al público') ? 'text-rose-400' : 'text-emerald-400'}`}>· {c.parece}</span>}
                        <br /><span className="text-muted-foreground">Ej: {c.ejemplos.map((x) => formatCurrency(x)).join(' · ')}</span>
                        {c.coincide != null && <><br /><span>Coincide con lo cargado: <b>{c.coincide}%</b></span></>}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {res.ejemplos?.distintos?.length > 0 && (
                <div className="rounded-xl border border-border p-3 space-y-1">
                  <p className="text-xs font-semibold">Ejemplos que no coinciden</p>
                  <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 text-[11px] font-semibold text-muted-foreground border-b border-border pb-1"><span>Artículo</span><span className="text-right">Excel</span><span className="text-right">Cargado</span></div>
                  {res.ejemplos.distintos.map((e, i) => (
                    <div key={i} className="grid grid-cols-[1fr_auto_auto] gap-x-3 text-[11px] border-b border-border/40 py-1 min-w-0">
                      <span className="break-words min-w-0">{e.codigo} · {e.marca}<br /><span className="text-muted-foreground">{e.descripcion}</span></span>
                      <span className="text-right font-semibold">{formatCurrency(e.en_archivo)}</span>
                      <span className="text-right text-rose-300">{formatCurrency(e.cargado_lista)}<br /><span className="text-[10px] text-muted-foreground">{e.fecha_carga}</span></span>
                    </div>
                  ))}
                </div>
              )}
              {res.ejemplos?.sin_precio_proveedor?.length > 0 && (
                <details className="text-[11px]"><summary className="cursor-pointer text-muted-foreground">Artículos que están pero sin precio de {proveedor.nombre}</summary>
                  {res.ejemplos.sin_precio_proveedor.map((e, i) => <p key={i}>{e.codigo} · {e.marca} — {formatCurrency(e.precio)} {e.otros ? `(tiene precio de: ${e.otros})` : ''}</p>)}
                </details>
              )}

              {hecho && <p className="text-xs text-emerald-400">✓ Corregido: {hecho.actualizados?.toLocaleString('es-AR')} actualizados, {hecho.nuevos?.toLocaleString('es-AR')} nuevos{hecho.quitados ? `, ${hecho.quitados} sin precio de este proveedor` : ''}.</p>}

              <div className="rounded-xl border border-emerald-500/50 p-3 space-y-2">
                <p className="text-xs font-semibold">Corregir</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => setSinIva(true)} className={`rounded-lg py-1.5 text-[11px] font-medium ${sinIva ? 'bg-emerald-600 text-white' : 'bg-muted text-muted-foreground'}`}>Esa columna es SIN IVA (+21%)</button>
                  <button type="button" onClick={() => setSinIva(false)} className={`rounded-lg py-1.5 text-[11px] font-medium ${!sinIva ? 'bg-emerald-600 text-white' : 'bg-muted text-muted-foreground'}`}>Ya INCLUYE IVA</button>
                </div>
                <label className="text-[11px] flex items-center gap-2"><input type="checkbox" checked={completa} onChange={(e) => setCompleta(e.target.checked)} /> Es la lista completa (lo que no está en el Excel queda sin precio de este proveedor)</label>
                <Button onClick={corregir} disabled={!!estado || col == null} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white">
                  {estado ? <><Loader2 className="h-4 w-4 animate-spin" /> {estado}</> : 'Volver a cargar la lista con esta columna'}
                </Button>
                <p className="text-[10px] text-muted-foreground">También recalcula el precio de venta con tu margen. Si algo no te convence, se puede volver atrás con la copia de seguridad del día (Configuración → Copias de seguridad).</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => { setRes(null); setHecho(null); }} className="w-full text-xs">Revisar otro Excel</Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
