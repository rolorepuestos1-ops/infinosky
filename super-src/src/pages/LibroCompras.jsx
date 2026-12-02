import { useEffect, useState, useMemo } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useNegocio } from '@/lib/negocioContext';
import PageHeader from '@/components/PageHeader';
import { formatCurrency, formatDate } from '@/lib/format';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import ExportButton from '@/components/ExportButton';
import { Search, BookText } from 'lucide-react';

export default function LibroCompras() {
  const { user } = useAuth();
  const { negocio } = useNegocio();
  const [comprobantes, setComprobantes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [mes, setMes] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await base44.entities.Comprobante.list('-created_date', 20000);
      setComprobantes(data);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const compras = useMemo(() => {
    return comprobantes
      .filter((c) => c.tipo_movimiento === 'egreso')
      .filter((c) => (c.negocio || 'agencia') === negocio)
      .filter((c) => (c.fecha || '').slice(0, 7) === mes)
      .filter((c) => {
        const q = search.toLowerCase();
        return !q || `${c.proveedor || ''} ${c.cuit || ''} ${c.numero_factura || ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  }, [comprobantes, mes, search, negocio]);

  const totales = useMemo(() => compras.reduce((acc, c) => ({
    neto: acc.neto + Number(c.neto || 0),
    iva: acc.iva + Number(c.iva_credito || 0),
    total: acc.total + Number(c.monto_total || 0),
  }), { neto: 0, iva: 0, total: 0 }), [compras]);

  const columns = [
    { label: 'Fecha', key: 'fecha' },
    { label: 'Proveedor', key: 'proveedor' },
    { label: 'CUIT', key: 'cuit' },
    { label: 'N° Factura', key: 'numero_factura' },
    { label: 'Neto', value: (c) => c.neto },
    { label: 'IVA crédito', value: (c) => c.iva_credito },
    { label: 'Total', value: (c) => c.monto_total },
  ];

  return (
    <div>
      <PageHeader
        title="Registro / Libro de Compras"
        subtitle={negocio === 'repuestos' ? 'Casa de repuestos' : 'Agencia'}
        action={<ExportButton filename={`libro-compras-${mes}`} columns={columns} rows={compras} />}
      />

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
          <Input placeholder="Buscar por proveedor, CUIT o N°..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <div className="sm:w-44">
          <Label className="text-xs text-muted-foreground">Mes</Label>
          <Input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : compras.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground/70">
          <BookText className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay comprobantes de compra cargados para este mes</p>
          <p className="text-xs mt-1">Cargá comprobantes desde la sección Comprobantes</p>
        </div>
      ) : (
        <>
          <div className="space-y-2 mb-4">
            {compras.map((c) => (
              <div key={c.id} className="rounded-xl border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{c.proveedor || 'Sin proveedor'}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(c.fecha)}{c.numero_factura ? ` · N° ${c.numero_factura}` : ''}{c.cuit ? ` · CUIT ${c.cuit}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-bold text-foreground shrink-0">{formatCurrency(c.monto_total)}</span>
                </div>
                <div className="flex gap-4 mt-2 text-[11px] text-muted-foreground">
                  <span>Neto: <b className="text-foreground">{formatCurrency(c.neto)}</b></span>
                  <span>IVA crédito: <b className="text-foreground">{formatCurrency(c.iva_credito)}</b></span>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground mb-2">Totales del mes</p>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-[11px] text-muted-foreground">Neto</p>
                <p className="text-sm font-semibold text-foreground">{formatCurrency(totales.neto)}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">IVA crédito</p>
                <p className="text-sm font-semibold text-primary">{formatCurrency(totales.iva)}</p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Total</p>
                <p className="text-sm font-semibold text-foreground">{formatCurrency(totales.total)}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}