import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Search, Trash2, TrendingDown, Wallet } from 'lucide-react';
import GastoVoiceAssistant from '@/components/GastoVoiceAssistant';
import ExportButton from '@/components/ExportButton';
import { useNegocio } from '@/lib/negocioContext';
import { moverAEliminados } from '@/lib/papelera';
import GastoDialog, { gastoCatNombre } from '@/components/GastoDialog';

const unidades = {
  agencia: { label: 'Agencia de Autos', cls: 'bg-primary/15 text-primary' },
  repuestos: { label: 'Casa de Repuestos', cls: 'bg-amber-500/15 text-amber-400' },
  taller: { label: 'Taller Mecánico', cls: 'bg-violet-500/15 text-violet-400' },
  varios: { label: 'Gastos Varios', cls: 'bg-muted text-muted-foreground' },
};

const catNombre = (c) => ({ compra_repuesto: 'Compra de repuestos', compra_vehiculo: 'Compra de auto' }[c] || gastoCatNombre(c));

export default function Gastos() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { negocio } = useNegocio();
  const [movs, setMovs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  // Los gastos se ven por mes (así nunca quedan afuera gastos viejos ni se mezclan meses)
  const [mesResumen, setMesResumen] = useState(todayISO().slice(0, 7));
  const load = async () => {
    setLoading(true);
    try {
      const data = await base44.entities.Movimiento.filter({ tipo: 'egreso', fecha: { $gte: `${mesResumen}-01`, $lte: `${mesResumen}-31` } }, '-fecha', 10000);
      setMovs(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [mesResumen]);
  // Auto-abrir asistente de voz si viene desde el Inicio (?voz=1)
  const [autoVoz, setAutoVoz] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('voz') === '1') {
      setAutoVoz(true);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Aislamiento estricto: mostrar ÚNICAMENTE los gastos de la unidad de negocio activa
  const movsAislados = movs.filter((m) => (m.negocio || 'agencia') === negocio);

  const filtered = movsAislados.filter((m) => {
    const t = `${m.concepto || ''} ${m.comisionista || ''} ${catNombre(m.categoria)} ${m.medio_pago || ''} ${m.created_by || ''} ${m.monto || ''}`.toLowerCase();
    const matchS = !search || search.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w));
    return matchS;
  });

  const totalGeneral = movsAislados.reduce((s, m) => s + Number(m.monto || 0), 0);

  // Resumen del mes: en qué se gasta y cuánto se le pagó a cada comisionista
  const delMes = movsAislados;
  const porCat = {}; delMes.forEach((m) => { const k = m.categoria || 'otros'; porCat[k] = (porCat[k] || 0) + Number(m.monto || 0); });
  const porComi = {}; delMes.filter((m) => m.categoria === 'comisionista').forEach((m) => { const k = (m.comisionista || '').trim() || 'Sin nombre'; porComi[k] = porComi[k] || { total: 0, veces: 0 }; porComi[k].total += Number(m.monto || 0); porComi[k].veces++; });
  const totalMes = delMes.reduce((s, m) => s + Number(m.monto || 0), 0);

  const remove = async (m) => {
    if (!confirm(`¿Eliminar el gasto "${m.concepto}"? Se moverá a la papelera.`)) return;
    try { await moverAEliminados('gasto', m, user); await load(); }
    catch (e) { alert('No se pudo eliminar: ' + e.message); }
  };

  const gastosColumns = [
    { label: 'Fecha', key: 'fecha' },
    { label: 'Detalle', key: 'concepto' },
    { label: 'Unidad', value: (m) => unidades[m.negocio]?.label || m.negocio },
    { label: 'Categoría', key: 'categoria' },
    { label: 'Medio', key: 'medio_pago' },
    { label: 'Monto', key: 'monto' },
  ];

  return (
    <div>
      <PageHeader
        title={`Gastos — ${unidades[negocio]?.label || negocio}`}
        subtitle={`Egresos imputados a ${unidades[negocio]?.label || negocio}`}
        action={
          <Button onClick={() => setOpen(true)} className="gap-2 bg-rose-600 hover:bg-rose-700 text-white">
            <Plus className="h-4 w-4" /> Cargar gasto
          </Button>
        }
      />

      {/* Total general de la unidad activa */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[11px] font-medium text-muted-foreground uppercase">Gastos del mes</p>
          <p className="text-lg font-bold text-foreground mt-1">{filtered.length} registros</p>
        </div>
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
          <p className="text-[11px] font-medium text-rose-400 uppercase flex items-center gap-1">
            <TrendingDown className="h-3 w-3" /> Total del mes
          </p>
          <p className="text-lg font-bold text-rose-300 mt-1">{formatCurrency(totalGeneral)}</p>
        </div>
      </div>

      {/* Resumen del mes */}
      <div className="rounded-2xl border border-border bg-card p-4 mb-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Resumen del mes</p>
          <Input type="month" value={mesResumen} onChange={(e) => setMesResumen(e.target.value)} className="w-40 h-8 text-xs" />
        </div>
        {delMes.length === 0 ? <p className="text-xs text-muted-foreground">Sin gastos en este mes.</p> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase text-muted-foreground">En qué se gastó · {formatCurrency(totalMes)}</p>
              {Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <div key={k}>
                  <div className="flex justify-between text-xs"><span>{catNombre(k)}</span><span className="font-semibold">{formatCurrency(v)}</span></div>
                  <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-rose-400" style={{ width: `${(v / totalMes) * 100}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] uppercase text-muted-foreground">Comisionistas</p>
              {Object.keys(porComi).length === 0 ? <p className="text-xs text-muted-foreground">Ningún pago a comisionistas este mes.</p> :
                Object.entries(porComi).sort((a, b) => b[1].total - a[1].total).map(([k, v]) => (
                  <div key={k} className="flex justify-between text-xs border-b border-border/40 py-1"><span>{k} <span className="text-muted-foreground">({v.veces} {v.veces === 1 ? 'viaje' : 'viajes'})</span></span><span className="font-semibold">{formatCurrency(v.total)}</span></div>
                ))}
            </div>
          </div>
        )}
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
          <Input placeholder="Buscar gasto (detalle, comisionista, tipo, monto)" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <ExportButton filename={`gastos-${negocio}`} columns={gastosColumns} rows={filtered} />
      </div>

      {/* Lista */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <Wallet className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay gastos para mostrar</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((m) => {
            const u = unidades[m.negocio || 'agencia'] || unidades.varios;
            return (
              <div key={m.id} className="flex items-center justify-between gap-2 py-3 px-4 rounded-xl bg-card border border-border">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{m.concepto}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
                    {formatDate(m.fecha)}
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${u.cls}`}>{u.label}</span>
                    <span>{catNombre(m.categoria)}{m.comisionista ? ` · ${m.comisionista}` : ''}</span>
                    {m.medio_pago && <span>· {m.medio_pago}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold text-rose-400">-{formatCurrency(m.monto)}</span>
                  {isAdmin && (
                    <button onClick={() => remove(m)} className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <GastoDialog open={open} onOpenChange={setOpen} negocio={negocio} onGuardado={load} />

      <GastoVoiceAssistant autoOpen={autoVoz} onSaved={load} negocio={negocio} />
    </div>
  );
}