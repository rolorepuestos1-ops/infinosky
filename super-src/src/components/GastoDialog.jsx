import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import MoneyInput from '@/components/MoneyInput';
import VoiceCaptureButton from '@/components/VoiceCaptureButton';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CheckCircle2, Loader2 } from 'lucide-react';

export const GASTO_CATEGORIAS = [
  ['pago_proveedor', 'Pago a proveedor'],
  ['sueldos', 'Sueldos'],
  ['alquiler', 'Alquiler'],
  ['impuestos', 'Impuestos y servicios (luz, gas, internet)'],
  ['fletes', 'Fletes'],
  ['mantenimiento', 'Mantenimiento (heladeras, equipos)'],
  ['gastos_varios', 'Consumo del local (bolsas, limpieza, librería…)'],
  ['comisiones', 'Comisiones bancarias y de tarjetas'],
  ['otros', 'Otros'],
];
export const gastoCatNombre = (c) => ({ ...Object.fromEntries(GASTO_CATEGORIAS), gastos_varios: 'Consumo del local' }[c] || (c ? c.replace(/_/g, ' ') : 'Otros'));
const MEDIOS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['debito', 'Débito'], ['credito', 'Crédito'], ['cheque', 'Cheque']];
const NEG = { agencia: 'el comercio', repuestos: 'el comercio' };
const vacio = () => ({ concepto: '', monto: '', fecha: todayISO(), categoria: '', medio_pago: 'efectivo', comisionista: '' });

// Cargar un gasto: lo que salga de la caja (comisionista, yerba, nafta, lo que sea). Queda en Gastos y en la Caja del día.
export default function GastoDialog({ open, onOpenChange, negocio = 'agencia', onGuardado }) {
  const [f, setF] = useState(vacio());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [hecho, setHecho] = useState(null);
  const [comisionistas, setComisionistas] = useState([]);

  useEffect(() => {
    if (!open) return;
    setF(vacio()); setError(''); setHecho(null);
    base44.entities.Movimiento.filter({ categoria: 'comisionista' }, '-fecha', 2000)
      .then((l) => setComisionistas([...new Set(l.map((m) => (m.comisionista || '').trim()).filter(Boolean))]))
      .catch(() => {});
  }, [open]);

  const guardar = async () => {
    setError('');
    const monto = Math.round(Number(f.monto) || 0);
    if (!f.categoria) { setError('Elegí qué tipo de gasto es'); return; }
    if (f.categoria === 'comisionista' && !f.comisionista.trim()) { setError('Escribí el nombre del comisionista'); return; }
    if (!f.concepto.trim() && f.categoria !== 'comisionista') { setError('Escribí el detalle (ej: bolsas de nylon)'); return; }
    if (!(monto > 0)) { setError('Poné el monto'); return; }
    setGuardando(true);
    try {
      const concepto = f.concepto.trim() || `Comisionista ${f.comisionista.trim()}`;
      const m = await base44.entities.Movimiento.create({
        tipo: 'egreso', concepto, monto, fecha: f.fecha || todayISO(), categoria: f.categoria, medio_pago: f.medio_pago, negocio,
        ...(f.categoria === 'comisionista' ? { comisionista: f.comisionista.trim() } : {}),
      });
      if (!m?.id) throw new Error('El servidor no confirmó el guardado. Probá de nuevo.');
      setHecho({ ...m, concepto, monto });
      onGuardado?.(m);
    } catch (e) { setError('No se pudo guardar: ' + (e?.message || e)); }
    finally { setGuardando(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !guardando && onOpenChange(o)}>
      <DialogContent className="max-w-md max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Cargar gasto</DialogTitle></DialogHeader>
        {hecho ? (
          <div className="py-4 flex flex-col items-center gap-3 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-400" />
            <p className="font-semibold text-emerald-400">Gasto guardado</p>
            <p className="text-sm">{hecho.concepto} · <b>{formatCurrency(hecho.monto)}</b></p>
            <p className="text-xs text-muted-foreground">{gastoCatNombre(hecho.categoria)} · {formatDate(hecho.fecha)} · {hecho.medio_pago}. Ya está en Gastos y sale de la caja de ese día de {NEG[negocio] || negocio}.</p>
            <div className="flex flex-wrap gap-2 justify-center w-full pt-1">
              <Button onClick={() => { setF(vacio()); setHecho(null); }} className="flex-1">Cargar otro</Button>
              <Link to="/gastos" onClick={() => onOpenChange(false)} className="flex-1"><Button variant="outline" className="w-full">Ver los gastos</Button></Link>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <VoiceCaptureButton functionName="escanearGastoVoz" label="Dictarlo por voz" hint='Ej: "flete de la distribuidora 12 mil" o "bolsas y artículos de limpieza 6500"'
              onResult={(d) => setF((x) => ({
                ...x,
                monto: d.monto || x.monto,
                concepto: d.concepto || x.concepto,
                categoria: GASTO_CATEGORIAS.some(([k]) => k === d.categoria) ? d.categoria : x.categoria,
                comisionista: d.comisionista || x.comisionista,
                medio_pago: MEDIOS.some(([k]) => k === d.medio_pago) ? d.medio_pago : x.medio_pago,
              }))} />
            <div>
              <Label className="block mb-1.5">¿Qué es? *</Label>
              <div className="flex flex-wrap gap-1.5">
                {GASTO_CATEGORIAS.map(([k, t]) => (
                  <button key={k} type="button" onClick={() => setF({ ...f, categoria: k })}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border ${f.categoria === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{t}</button>
                ))}
              </div>
            </div>
            {f.categoria === 'comisionista' && (
              <div>
                <Label>Nombre del comisionista *</Label>
                <Input value={f.comisionista} onChange={(e) => setF({ ...f, comisionista: e.target.value })} placeholder="Ej: Raúl" list="gasto-comisionistas" />
                <datalist id="gasto-comisionistas">{comisionistas.map((c) => <option key={c} value={c} />)}</datalist>
                {comisionistas.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {comisionistas.slice(0, 8).map((c) => <button key={c} type="button" onClick={() => setF({ ...f, comisionista: c })} className="px-2 py-0.5 rounded-full border border-border text-[11px] text-muted-foreground">{c}</button>)}
                  </div>
                )}
              </div>
            )}
            <div>
              <Label>Detalle {f.categoria === 'comisionista' ? '(qué trajo o llevó)' : '*'}</Label>
              <Input value={f.concepto} onChange={(e) => setF({ ...f, concepto: e.target.value })} placeholder={f.categoria === 'comisionista' ? 'Ej: flete de mercadería' : 'Ej: bolsas de nylon'} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Monto *</Label><MoneyInput value={f.monto} onChange={(v) => setF({ ...f, monto: v })} /></div>
              <div><Label>Fecha</Label><Input type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></div>
            </div>
            <div>
              <Label className="block mb-1.5">Cómo se pagó</Label>
              <div className="flex flex-wrap gap-1.5">
                {MEDIOS.map(([k, t]) => (
                  <button key={k} type="button" onClick={() => setF({ ...f, medio_pago: k })}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border ${f.medio_pago === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{t}</button>
                ))}
              </div>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex gap-2 pt-1">
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={guardando}>Cancelar</Button>
              <Button onClick={guardar} disabled={guardando} className="flex-1 bg-rose-600 hover:bg-rose-700 text-white">{guardando ? <><Loader2 className="h-4 w-4 animate-spin mr-1" /> Guardando…</> : 'Guardar gasto'}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
