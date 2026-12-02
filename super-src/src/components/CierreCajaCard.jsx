import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Lock, LockOpen, MessageCircle, Calculator } from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';

const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const BILLETES = [20000, 10000, 2000, 1000, 500, 200, 100];
const medioNombre = (m) => ({ efectivo: 'Efectivo', transferencia: 'Transferencia', cheque: 'Cheque', tarjeta: 'Tarjeta', debito: 'Débito', credito: 'Crédito', mercadopago: 'Mercado Pago', cuenta_corriente: 'Cuenta corriente' }[m] || m || 'Sin medio');

// Cierre de caja del día: lo que dice el sistema contra lo que se contó, quién cerró y con cuánto arranca mañana
export default function CierreCajaCard({ negocio, fecha, movimientos }) {
  const { user } = useAuth();
  const esDueno = user?.role === 'admin';
  const [cierres, setCierres] = useState(null);
  const [inicial, setInicial] = useState('');
  const [contado, setContado] = useState('');
  const [retiro, setRetiro] = useState('');
  const [nota, setNota] = useState('');
  const [billetes, setBilletes] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [owner, setOwner] = useState('');
  const [nombres, setNombres] = useState({}); // email → nombre, para "Cobró cada uno"
  useEffect(() => { base44.entities.User.list().then((l) => setNombres(Object.fromEntries((l || []).map((x) => [x.email, x.full_name || x.email])))).catch(() => {}); }, []);

  const cargar = async () => {
    try {
      const r = await base44.entities.CierreCaja.filter({ negocio }, '-fecha', 60);
      setCierres(r || []);
      const ant = (r || []).find((c) => c.fecha < fecha);
      setInicial(ant ? String(Math.round(Number(ant.queda) || 0)) : '0');
    } catch (e) { setCierres([]); }
  };
  useEffect(() => { cargar(); setContado(''); setRetiro(''); setNota(''); setBilletes(null); }, [negocio, fecha]);
  useEffect(() => { base44.entities.Config.list('-created_date', 1).then((r) => setOwner(r?.[0]?.owner_telefono || '')).catch(() => {}); }, []);

  const ing = movimientos.filter((m) => m.tipo === 'ingreso');
  const egr = movimientos.filter((m) => m.tipo === 'egreso');
  const suma = (l) => l.reduce((s, m) => s + Number(m.monto || 0), 0);
  const efIng = suma(ing.filter((m) => (m.medio_pago || 'efectivo') === 'efectivo'));
  const efEgr = suma(egr.filter((m) => (m.medio_pago || 'efectivo') === 'efectivo'));
  const esperado = num(inicial) + efIng - efEgr;
  const contadoN = billetes ? Object.entries(billetes).reduce((s, [b, c]) => s + Number(b) * num(c), 0) : num(contado);
  const diferencia = contadoN - esperado;
  const queda = contadoN - num(retiro);

  const porMedio = {};
  ing.forEach((m) => { const k = m.medio_pago || 'efectivo'; porMedio[k] = (porMedio[k] || 0) + Number(m.monto || 0); });
  const porUsuario = {};
  ing.forEach((m) => { const k = nombres[m.created_by] || m.created_by || '—'; porUsuario[k] = (porUsuario[k] || 0) + Number(m.monto || 0); });

  const hecho = (cierres || []).find((c) => c.fecha === fecha);

  const cerrar = async () => {
    if (contado === '' && !billetes) { alert('Contá el efectivo de la caja y escribí cuánto hay.'); return; }
    if (Math.abs(diferencia) >= 1 && !nota.trim() && !confirm(`Hay una diferencia de ${formatCurrency(diferencia)}. ¿Cerrar igual sin explicar el motivo?`)) return;
    setGuardando(true);
    try {
      await base44.entities.CierreCaja.create({
        negocio, fecha, inicial: num(inicial), ingresos_efectivo: efIng, egresos_efectivo: efEgr, esperado, contado: contadoN, diferencia,
        retiro: num(retiro), queda, nota: nota.trim(), por_medio: porMedio, por_usuario: porUsuario, total_ingresos: suma(ing), total_egresos: suma(egr),
        movimientos: movimientos.length, billetes: billetes || null, cerrado_por: user?.full_name || user?.email || '', hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      });
      await cargar();
    } catch (e) { alert(e.message); } finally { setGuardando(false); }
  };
  const reabrir = async () => {
    if (!confirm('¿Reabrir la caja de este día? Se borra el cierre y se puede volver a cerrar.')) return;
    try { await base44.entities.CierreCaja.delete(hecho.id); await cargar(); } catch (e) { alert(e.message); }
  };

  const resumen = (c) => [
    `*Cierre de caja*`,
    `${formatDate(c.fecha)} · cerró ${c.cerrado_por} a las ${c.hora}`, '',
    `Ingresos: ${formatCurrency(c.total_ingresos)} · Egresos: ${formatCurrency(c.total_egresos)}`,
    ...Object.entries(c.por_medio || {}).map(([k, v]) => `• ${medioNombre(k)}: ${formatCurrency(v)}`), '',
    `Efectivo esperado: ${formatCurrency(c.esperado)}`, `Efectivo contado: ${formatCurrency(c.contado)}`,
    `Diferencia: ${Math.abs(c.diferencia) < 1 ? 'sin diferencia ✅' : `${formatCurrency(c.diferencia)} ${c.diferencia > 0 ? '(sobrante)' : '(FALTANTE) ⚠️'}`}`,
    c.retiro ? `Retiro: ${formatCurrency(c.retiro)}` : '', `Queda en caja: ${formatCurrency(c.queda)}`, c.nota ? `Nota: ${c.nota}` : '',
  ].filter((x) => x !== '').join('\n');

  const colorDif = (d) => (Math.abs(d) < 1 ? 'text-emerald-400' : d > 0 ? 'text-amber-400' : 'text-rose-400');
  const textoDif = (d) => (Math.abs(d) < 1 ? 'Sin diferencia ✓' : `${d > 0 ? 'Sobran' : 'Faltan'} ${formatCurrency(Math.abs(d))}`);

  if (cierres === null) return null;

  return (
    <div className="rounded-2xl border-2 border-primary/40 bg-card p-4 mb-6 space-y-3">
      {hecho ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold flex items-center gap-2"><Lock className="h-4 w-4 text-emerald-400" /> Caja cerrada</p>
            <p className="text-xs text-muted-foreground">{hecho.cerrado_por} · {hecho.hora}</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg bg-muted/40 p-2">Inicial<br /><b className="text-sm">{formatCurrency(hecho.inicial)}</b></div>
            <div className="rounded-lg bg-muted/40 p-2">Esperado<br /><b className="text-sm">{formatCurrency(hecho.esperado)}</b></div>
            <div className="rounded-lg bg-muted/40 p-2">Contado<br /><b className="text-sm">{formatCurrency(hecho.contado)}</b></div>
            <div className="rounded-lg bg-muted/40 p-2">Queda en caja<br /><b className="text-sm">{formatCurrency(hecho.queda)}</b></div>
          </div>
          <p className={`text-sm font-bold ${colorDif(hecho.diferencia)}`}>{textoDif(hecho.diferencia)}{hecho.retiro ? <span className="text-muted-foreground font-normal"> · Retiro {formatCurrency(hecho.retiro)}</span> : ''}</p>
          {hecho.nota && <p className="text-xs text-muted-foreground">Nota: {hecho.nota}</p>}
          <div className="flex flex-wrap gap-2">
            <a href={linkWhatsApp(owner, resumen(hecho))} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="gap-1"><MessageCircle className="h-4 w-4" /> Mandar resumen por WhatsApp</Button></a>
            {esDueno && <Button size="sm" variant="ghost" className="gap-1" onClick={reabrir}><LockOpen className="h-4 w-4" /> Reabrir</Button>}
          </div>
        </>
      ) : (
        <>
          <p className="font-semibold flex items-center gap-2"><Calculator className="h-4 w-4 text-primary" /> Cerrar la caja del {formatDate(fecha)}</p>
          <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
            <label className="text-[11px] text-muted-foreground">Efectivo al abrir (quedó del cierre anterior)
              <Input value={inicial} onChange={(e) => setInicial(e.target.value)} inputMode="decimal" className="mt-0.5" />
            </label>
            <div className="text-[11px] text-muted-foreground">Según el sistema debería haber
              <p className="text-lg font-bold text-foreground mt-1">{formatCurrency(esperado)}</p>
              <p>+ {formatCurrency(efIng)} cobros · − {formatCurrency(efEgr)} pagos en efectivo</p>
            </div>
          </div>
          <div className="rounded-xl border border-border p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium">¿Cuánto efectivo hay en la caja?</p>
              <button type="button" className="text-[11px] text-sky-400 underline" onClick={() => setBilletes(billetes ? null : {})}>{billetes ? 'Escribir el total' : 'Contar por billetes'}</button>
            </div>
            {billetes ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {BILLETES.map((b) => (
                  <label key={b} className="text-[10px] text-muted-foreground">${b.toLocaleString('es-AR')} ×
                    <Input value={billetes[b] || ''} onChange={(e) => setBilletes({ ...billetes, [b]: e.target.value })} inputMode="numeric" className="h-8 mt-0.5" />
                  </label>
                ))}
                <label className="text-[10px] text-muted-foreground">Monedas $
                  <Input value={billetes[1] || ''} onChange={(e) => setBilletes({ ...billetes, 1: e.target.value })} inputMode="numeric" className="h-8 mt-0.5" />
                </label>
              </div>
            ) : (
              <Input value={contado} onChange={(e) => setContado(e.target.value)} inputMode="decimal" placeholder="Total contado" className="text-lg" />
            )}
            {(contado !== '' || billetes) && (
              <p className={`text-base font-bold ${colorDif(diferencia)}`}>Contado {formatCurrency(contadoN)} · {textoDif(diferencia)}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
            <label className="text-[11px] text-muted-foreground">Retiro (lo que se saca de la caja)
              <Input value={retiro} onChange={(e) => setRetiro(e.target.value)} inputMode="decimal" placeholder="0" className="mt-0.5" />
            </label>
            <div className="text-[11px] text-muted-foreground">Queda para mañana<p className="text-lg font-bold text-foreground mt-1">{formatCurrency(queda)}</p></div>
          </div>
          <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota (obligatoria si hay diferencia: por qué falta o sobra)" />
          {Object.keys(porMedio).length > 0 && (
            <div className="text-[11px] text-muted-foreground grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <div><b className="text-foreground">Cobros por medio de pago</b>{Object.entries(porMedio).map(([k, v]) => <p key={k}>{medioNombre(k)}: {formatCurrency(v)}</p>)}</div>
              <div><b className="text-foreground">Cobró cada uno</b>{Object.entries(porUsuario).map(([k, v]) => <p key={k} className="break-all">{k}: {formatCurrency(v)}</p>)}</div>
            </div>
          )}
          <Button onClick={cerrar} disabled={guardando} className="w-full gap-2"><Lock className="h-4 w-4" /> Cerrar la caja</Button>
        </>
      )}

      {cierres.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">Cierres anteriores</summary>
          <div className="mt-2 space-y-1">
            {cierres.filter((c) => c.fecha !== fecha).slice(0, 15).map((c) => (
              <div key={c.id} className="flex justify-between gap-2 border-b border-border/40 py-1">
                <span>{formatDate(c.fecha)} · {c.cerrado_por}</span>
                <span className={colorDif(c.diferencia)}>{textoDif(c.diferencia)}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
