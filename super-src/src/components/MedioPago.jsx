import { Input } from '@/components/ui/input';
import { Plus, X } from 'lucide-react';
import { formatCurrency } from '@/lib/format';

export const MEDIOS = [
  ['efectivo', 'Efectivo'], ['debito', 'Débito'], ['credito', 'Crédito'], ['mercadopago', 'QR / Mercado Pago'], ['transferencia', 'Transferencia'], ['cuenta_corriente', 'Fiado (cuenta corriente)'], ['cheque', 'Cheque'],
];
export const nombreMedio = (m) => (Object.fromEntries(MEDIOS)[m] || ({ mixto: 'Mixto', tarjeta: 'Tarjeta' })[m] || m || '');
const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;

export const pagoInicial = () => ({ modo: 'uno', medio: 'efectivo', partes: [{ medio: 'efectivo', monto: '' }, { medio: 'transferencia', monto: '' }] });

// Lo que se manda al servidor: [{ medio, monto }]
export function pagosDe(v, total) {
  if (!v || v.modo === 'uno') return total > 0 ? [{ medio: v?.medio || 'efectivo', monto: Math.round(total * 100) / 100 }] : [];
  return v.partes.map((p) => ({ medio: p.medio, monto: num(p.monto) })).filter((p) => p.monto > 0);
}
// null si está bien; si no, el problema
export function errorPago(v, total) {
  if (!v || v.modo === 'uno') return null;
  const suma = pagosDe(v, total).reduce((a, p) => a + p.monto, 0);
  if (Math.abs(suma - total) >= 1) return suma < total ? `Faltan ${formatCurrency(total - suma)} por asignar` : `Sobran ${formatCurrency(suma - total)}`;
  return null;
}

// Forma de pago: un solo medio (un toque) o mixto (repartir el total entre varios medios)
export default function MedioPago({ total, value, onChange, sinCuentaCorriente = false }) {
  const v = value || pagoInicial();
  const medios = MEDIOS.filter(([k]) => !(sinCuentaCorriente && k === 'cuenta_corriente'));
  const set = (c) => onChange({ ...v, ...c });
  const partes = v.partes || [];
  const suma = partes.reduce((a, p) => a + num(p.monto), 0);
  const falta = total - suma;
  const setParte = (i, c) => set({ partes: partes.map((p, j) => (j === i ? { ...p, ...c } : p)) });

  return (
    <div className="space-y-2 min-w-0">
      <div className="grid grid-cols-2 gap-1.5">
        {[['uno', 'Un solo medio'], ['mixto', 'Mixto (varios medios)']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => set({ modo: k })}
            className={`rounded-lg py-1.5 text-xs font-semibold ${v.modo === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{l}</button>
        ))}
      </div>

      {v.modo === 'uno' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {medios.map(([k, l]) => (
            <button key={k} type="button" onClick={() => set({ medio: k })}
              className={`rounded-lg py-2 text-xs font-medium border ${v.medio === k ? 'bg-emerald-600 text-white border-emerald-600' : 'border-border text-muted-foreground'}`}>{l}</button>
          ))}
        </div>
      ) : (
        <div className="space-y-1.5">
          {partes.map((p, i) => (
            <div key={i} className="flex gap-1.5 items-center min-w-0">
              <select value={p.medio} onChange={(e) => setParte(i, { medio: e.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-xs flex-1 min-w-0">
                {medios.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <Input value={p.monto} onChange={(e) => setParte(i, { monto: e.target.value })} inputMode="decimal" placeholder="$" className="h-9 w-32 text-sm" />
              {num(p.monto) === 0 && falta > 0 && (
                <button type="button" onClick={() => setParte(i, { monto: String(Math.round(falta)) })} className="text-[10px] text-sky-400 underline shrink-0">el resto</button>
              )}
              {partes.length > 2 && <button type="button" onClick={() => set({ partes: partes.filter((_, j) => j !== i) })} className="p-1 text-muted-foreground shrink-0"><X className="h-4 w-4" /></button>}
            </div>
          ))}
          <div className="flex items-center justify-between gap-2">
            {partes.length < 5 && (
              <button type="button" onClick={() => set({ partes: [...partes, { medio: 'efectivo', monto: '' }] })} className="text-[11px] text-sky-400 flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Otro medio</button>
            )}
            <p className={`text-xs font-semibold ml-auto ${Math.abs(falta) < 1 ? 'text-emerald-400' : 'text-amber-400'}`}>
              {Math.abs(falta) < 1 ? `✓ Completo: ${formatCurrency(total)}` : falta > 0 ? `Faltan ${formatCurrency(falta)}` : `Sobran ${formatCurrency(-falta)}`}
            </p>
          </div>
        </div>
      )}
      {((v.modo === 'uno' && v.medio === 'cuenta_corriente') || (v.modo === 'mixto' && partes.some((p) => p.medio === 'cuenta_corriente' && num(p.monto) > 0))) && (
        <p className="text-[10px] text-muted-foreground">Lo que va a cuenta corriente se suma al saldo del cliente (si no tiene cuenta, se le abre una).</p>
      )}
    </div>
  );
}
