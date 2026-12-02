import { useEffect, useState, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { exportCombinedCSV } from '@/lib/export';
import { FileSpreadsheet, ArrowDownCircle, ArrowUpCircle, Download } from 'lucide-react';
import SearchBar from '@/components/SearchBar';

export default function LibroIVA() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [comprobantes, setComprobantes] = useState([]);
  const [salidas, setSalidas] = useState([]);
  const [ivaProd, setIvaProd] = useState({}); // IVA de cada producto (21 %, 10,5 % o exento)
  const [ventas, setVentas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [negocio, setNegocio] = useState('repuestos');
  const [mes, setMes] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  });
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [comps, sals, vnts] = await Promise.all([
        base44.entities.Comprobante.list('-created_date', 20000),
        base44.entities.SalidaRepuesto.list('-created_date', 20000),
        base44.entities.Venta.list('-created_date', 20000).catch(() => []),
      ]);
      base44.entities.Repuesto.filter({ stock_minimo: { $gt: -1 } }, '-created_date', 20000)
        .then((l) => setIvaProd(Object.fromEntries((l || []).map((x) => [x.id, x.iva ?? 21])))).catch(() => {});
      setComprobantes(comps);
      setSalidas(sals);
      setVentas(vnts);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const credito = useMemo(() => {
    const q = search.toLowerCase();
    return comprobantes
      .filter((c) => c.tipo_movimiento === 'egreso')
      .filter((c) => (c.negocio || 'agencia') === negocio)
      .filter((c) => (c.fecha || '').slice(0, 7) === mes)
      .filter((c) => !q || `${c.proveedor || ''} ${c.numero_factura || ''} ${c.cuit || ''}`.toLowerCase().includes(q))
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  }, [comprobantes, mes, negocio, search]);

  const debito = useMemo(() => {
    const monthMatch = (f) => (f || '').slice(0, 7) === mes;
    const base = negocio === 'repuestos'
      ? salidas.filter((s) => s.tipo === 'venta_mostrador' && monthMatch(s.fecha))
      : ventas.filter((v) => monthMatch(v.fecha));
    return base.map((r) => {
      const total = Number(r.monto_total || r.precio_venta || 0);
      const alic = Number(ivaProd[r.repuesto_id] ?? 21);
      const neto = Math.round((total / (1 + alic / 100)) * 100) / 100;
      const iva = Math.round((total - neto) * 100) / 100;
      return {
        id: r.id,
        fecha: r.fecha,
        cliente: r.repuesto_nombre || r.cliente_nombre || 'Venta',
        neto, iva, total,
      };
    }).filter((r) => {
      const q = search.toLowerCase();
      return !q || (r.cliente || '').toLowerCase().includes(q);
    }).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  }, [salidas, ventas, mes, negocio, search, ivaProd]);

  const totCredito = useMemo(() => credito.reduce((acc, c) => ({
    neto: acc.neto + Number(c.neto || 0),
    iva: acc.iva + Number(c.iva_credito || 0),
    total: acc.total + Number(c.monto_total || 0),
  }), { neto: 0, iva: 0, total: 0 }), [credito]);

  const totDebito = useMemo(() => debito.reduce((acc, r) => ({
    neto: acc.neto + r.neto,
    iva: acc.iva + r.iva,
    total: acc.total + r.total,
  }), { neto: 0, iva: 0, total: 0 }), [debito]);

  const saldoIVA = (totDebito.iva - totCredito.iva) || 0;

  const exportar = () => {
    exportCombinedCSV(`libro-iva-${negocio}-${mes}`, [
      {
        title: `IVA Crédito Fiscal (Compras) - ${negocio} - ${mes}`,
        columns: [
          { label: 'Fecha', key: 'fecha' },
          { label: 'Proveedor', key: 'proveedor' },
          { label: 'CUIT', key: 'cuit' },
          { label: 'N° Factura', key: 'numero_factura' },
          { label: 'Neto', value: (c) => c.neto },
          { label: 'IVA crédito', value: (c) => c.iva_credito },
          { label: 'Total', value: (c) => c.monto_total },
        ],
        rows: credito,
      },
      {
        title: `IVA Débito Fiscal (Ventas) - ${mes} - según el IVA de cada producto`,
        columns: [
          { label: 'Fecha', key: 'fecha' },
          { label: 'Cliente / Detalle', key: 'cliente' },
          { label: 'Neto', key: 'neto' },
          { label: 'IVA débito', key: 'iva' },
          { label: 'Total', key: 'total' },
        ],
        rows: debito,
      },
    ]);
  };

  return (
    <div>
      <PageHeader
        title="Libro de IVA"
        subtitle="Crédito fiscal (compras) y débito fiscal (ventas)"
        action={
          <Button onClick={exportar} className="gap-2" disabled={loading || (credito.length === 0 && debito.length === 0)}>
            <Download className="h-4 w-4" /> Exportar Libro
          </Button>
        }
      />

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="sm:w-56 hidden">
          <Label className="text-xs text-muted-foreground">Negocio</Label>
          <Select value={negocio} onValueChange={setNegocio}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="repuestos">Comercio</SelectItem>
              <SelectItem value="agencia">Agencia</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="sm:w-44">
          <Label className="text-xs text-muted-foreground">Mes</Label>
          <Input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </div>
        <div className="flex-1">
          <Label className="text-xs text-muted-foreground">Buscar</Label>
          <SearchBar value={search} onChange={setSearch} placeholder="Buscar en el libro..." />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-3 gap-3 mb-6">
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 mb-1">
                <ArrowDownCircle className="h-4 w-4 text-emerald-400" />
                <span className="text-xs text-muted-foreground">IVA Débito (ventas)</span>
              </div>
              <p className="text-lg font-bold text-emerald-400">{formatCurrency(totDebito.iva)}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center gap-2 mb-1">
                <ArrowUpCircle className="h-4 w-4 text-rose-400" />
                <span className="text-xs text-muted-foreground">IVA Crédito (compras)</span>
              </div>
              <p className="text-lg font-bold text-rose-400">{formatCurrency(totCredito.iva)}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4">
              <span className="text-xs text-muted-foreground">Saldo IVA a pagar</span>
              <p className={`text-lg font-bold ${saldoIVA >= 0 ? 'text-amber-400' : 'text-emerald-400'}`}>{formatCurrency(saldoIVA)}</p>
            </div>
          </div>

          {/* Crédito fiscal */}
          <div className="rounded-2xl border border-border bg-card p-4 mb-6">
            <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
              <ArrowUpCircle className="h-4 w-4 text-rose-400" /> IVA Crédito Fiscal — Compras ({credito.length})
            </h3>
            {credito.length === 0 ? (
              <p className="text-sm text-muted-foreground/70 text-center py-6">Sin comprobantes de compra en el mes</p>
            ) : (
              <div className="space-y-2">
                {credito.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 py-2 border-b border-border/60 last:border-0">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{c.proveedor || 'Sin proveedor'}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(c.fecha)}{c.numero_factura ? ` · ${c.numero_factura}` : ''}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-foreground">{formatCurrency(c.monto_total)}</p>
                      <p className="text-[11px] text-muted-foreground">IVA: {formatCurrency(c.iva_credito)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Débito fiscal */}
          <div className="rounded-2xl border border-border bg-card p-4">
            <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
              <ArrowDownCircle className="h-4 w-4 text-emerald-400" /> IVA Débito Fiscal — Ventas ({debito.length})
              <span className="text-[11px] font-normal text-muted-foreground">(con el IVA de cada producto)</span>
            </h3>
            {debito.length === 0 ? (
              <p className="text-sm text-muted-foreground/70 text-center py-6">Sin ventas en el mes</p>
            ) : (
              <div className="space-y-2">
                {debito.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 py-2 border-b border-border/60 last:border-0">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{r.cliente}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(r.fecha)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-foreground">{formatCurrency(r.total)}</p>
                      <p className="text-[11px] text-muted-foreground">IVA: {formatCurrency(r.iva)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}