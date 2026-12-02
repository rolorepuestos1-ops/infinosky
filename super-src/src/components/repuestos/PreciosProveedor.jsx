import { formatCurrency, formatDate } from '@/lib/format';

// Lista de precios del mismo repuesto en cada proveedor, el más barato primero (solo el dueño la ve)
export function listaProveedores(r) {
  const pp = r?.precios_proveedor;
  const l = (Array.isArray(pp) ? pp : Object.values(pp || {})).filter((x) => x && Number(x.costo) > 0);
  return l.sort((a, b) => Number(a.costo) - Number(b.costo));
}

// Un recuadro por proveedor, uno al lado del otro, para comparar
export default function PreciosProveedor({ repuesto, destacar }) {
  const l = listaProveedores(repuesto);
  if (!l.length) return null;
  const barato = Number(l[0].costo);
  const todosIguales = l.length > 1 && l.every((x) => Math.abs(Number(x.costo) - barato) < 0.01);
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-medium text-muted-foreground">
        {l.length > 1 ? (todosIguales ? `Precio por proveedor · los ${l.length} tienen el mismo precio` : `Precio por proveedor · ${l.length} proveedores`) : 'Proveedor'}
      </p>
      <div className={`grid gap-2 ${l.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {l.map((x, i) => {
          const dif = Number(x.costo) - barato;
          const gana = l.length > 1 && i === 0 && !todosIguales;
          const marcado = destacar && x.proveedor?.toLowerCase() === destacar.toLowerCase();
          return (
            <div key={x.proveedor + i}
              className={`rounded-lg border p-2 min-w-0 ${gana ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-border bg-muted/30'} ${marcado ? 'ring-2 ring-primary' : ''}`}>
              <p className="text-xs font-semibold text-foreground break-words leading-tight">{x.proveedor}</p>
              <p className={`text-base font-bold mt-1 ${gana ? 'text-emerald-400' : 'text-foreground'}`}>{formatCurrency(x.costo)}</p>
              {gana && <p className="text-[10px] font-semibold text-emerald-400">MÁS BARATO</p>}
              {!gana && l.length > 1 && dif > 0.01 && <p className="text-[10px] font-semibold text-rose-400">+{formatCurrency(dif)} ({Math.round((dif / barato) * 100)}% más)</p>}
              {x.lista ? <p className="text-[10px] text-muted-foreground">Lista {formatCurrency(x.lista)}{x.bonif ? ` − ${x.bonif}%` : ''}{x.iva ? ` + IVA ${String(x.iva).replace('.', ',')}%` : ''}</p> : null}
              {x.codigo ? <p className="text-[10px] text-muted-foreground break-words">Su código: {x.codigo}</p> : null}
              {x.descripcion ? <p className="text-[10px] text-muted-foreground break-words">{x.descripcion}</p> : null}
              {x.fecha ? <p className="text-[10px] text-muted-foreground">Lista del {formatDate(x.fecha)}</p> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Lo que se le pagó a cada proveedor en las compras (súper): el más barato primero
export function ComprasProveedor({ repuesto }) {
  const l = Object.values(repuesto?.compras_prov || {}).filter((x) => x && Number(x.costo) > 0).sort((a, b) => Number(a.costo) - Number(b.costo));
  if (!l.length) return null;
  const barato = Number(l[0].costo);
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-medium text-muted-foreground">{l.length > 1 ? `Lo que pagaste en cada proveedor (${l.length})` : 'Última compra'}</p>
      {l.map((x, i) => {
        const dif = Number(x.costo) - barato;
        const sube = Number(x.anterior) > 0 && Number(x.costo) > Number(x.anterior);
        return (
          <div key={x.proveedor_id || x.proveedor} className="flex justify-between gap-2 text-[11px]">
            <span className="min-w-0 break-words text-muted-foreground">{x.proveedor} · {formatDate(x.fecha)}{sube ? <span className="text-rose-400"> · subió {Math.round((x.costo / x.anterior - 1) * 100)}%</span> : null}</span>
            <span className={`shrink-0 font-medium ${l.length > 1 && i === 0 ? 'text-emerald-500' : l.length > 1 && dif > 0.01 ? 'text-rose-400' : 'text-foreground'}`}>
              {formatCurrency(x.costo)}{l.length > 1 && i === 0 ? ' ✓' : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}
