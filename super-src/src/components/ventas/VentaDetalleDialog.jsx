import { formatCurrency, formatDate, monthLabel } from '@/lib/format';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { FileText, Car, Wallet, Users, ReceiptText, ArrowDownToLine, ArrowUpFromLine, Phone, BadgeCheck } from 'lucide-react';

function Section({ icon: Icon, title, children }) {
  return (
    <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-2">
      <div className="flex items-center gap-2 text-foreground">
        <Icon className="h-4 w-4 text-primary" />
        <p className="text-sm font-semibold">{title}</p>
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}

function Row({ label, value, strong }) {
  return (
    <div className="flex justify-between gap-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right break-words ${strong ? 'font-semibold text-foreground' : 'text-foreground/90'}`}>{value}</span>
    </div>
  );
}

export default function VentaDetalleDialog({ open, onOpenChange, detalle, verGanancias, onGenerarRecibo }) {
  if (!detalle) return null;
  const { venta: v, cuotas = [], cliente = null, vehiculo = null } = detalle;

  const facturada = (v.condicion_venta || 'informal') === 'facturada';
  const tipoCompLabel = facturada
    ? (v.tipo_comprobante === 'factura_a' ? 'Factura A' : 'Factura B')
    : 'Recibo informal';

  const permutaValor = v.permuta ? Number(v.permuta_valor || 0) : 0;
  const precioBase = Number(v.precio_venta || 0);
  const efectivoMixto = v.forma_pago === 'mixto' ? (Number(v.mixto_efectivo || 0) + Number(v.mixto_transferencia || 0)) : 0;
  const entregaInicial = v.forma_pago === 'contado'
    ? Math.max(0, precioBase - permutaValor)
    : permutaValor + efectivoMixto;
  const financiado = (Number(v.cantidad_cuotas || 0)) * (Number(v.monto_cuota || 0));
  const totalOperacion = v.forma_pago === 'contado' ? precioBase : entregaInicial + financiado;
  const interes = Math.max(0, totalOperacion - precioBase);
  const cuotasCobradas = cuotas.filter((c) => c.estado === 'pagada').reduce((s, c) => s + Number(c.monto || 0), 0);
  const saldoPendiente = Math.max(0, financiado - cuotasCobradas);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <span className="truncate">Detalle de venta</span>
            <span className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full ${facturada ? 'bg-sky-500/15 text-sky-400' : 'bg-muted text-muted-foreground'}`}>
              {tipoCompLabel}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 -mx-1 px-1">
          {/* Vehículo entregado (salida) */}
          <Section icon={ArrowUpFromLine} title="Vehículo entregado (salida)">
            <Row label="Marca / Modelo" value={`${vehiculo?.marca || v.vehiculo_descripcion || '—'} ${vehiculo?.modelo || ''}`.trim()} />
            {vehiculo?.anio ? <Row label="Año" value={vehiculo.anio} /> : null}
            {vehiculo?.patente ? <Row label="Patente" value={vehiculo.patente} /> : null}
            <Row label="Precio de venta acordado" value={formatCurrency(v.precio_venta)} strong />
          </Section>

          {/* Estructura del negocio / forma de pago */}
          <Section icon={Wallet} title="Estructura del negocio">
            <Row label="Forma de pago" value={
              v.forma_pago === 'contado' ? 'Contado' :
              v.forma_pago === 'cuotas' ? 'Financiado en cuotas' : 'Mixto'
            } strong />
            <Row label="Precio del vehículo" value={formatCurrency(precioBase)} strong />
            {verGanancias ? (
              <>
                {interes > 0 && (
                  <Row label="Interés por financiación" value={`+ ${formatCurrency(interes)}`} />
                )}
                <Row label="Total de la operación" value={formatCurrency(totalOperacion)} strong />
                <div className="pt-1.5 mt-1.5 border-t border-border/40" />
                <Row label="Total entregado al cierre (usado + efectivo)" value={formatCurrency(entregaInicial)} />
                {v.permuta && (
                  <Row label="  · Toma de usado" value={formatCurrency(permutaValor)} />
                )}
              </>
            ) : (
              <>
                {v.permuta && <Row label="Entrega de vehículo usado" value="Sí (valor reservado al dueño)" />}
                {v.forma_pago === 'contado' && (
                  <Row label="Dinero recibido" value={formatCurrency(Math.max(0, Number(v.monto_pagado || 0)))} />
                )}
              </>
            )}
            {v.forma_pago === 'mixto' && Number(v.mixto_efectivo || 0) > 0 && (
              <Row label="  · Efectivo" value={formatCurrency(v.mixto_efectivo)} />
            )}
            {v.forma_pago === 'mixto' && Number(v.mixto_transferencia || 0) > 0 && (
              <Row label="  · Transferencia" value={formatCurrency(v.mixto_transferencia)} />
            )}
            {financiado > 0 && (
              <>
                <div className="pt-1.5 mt-1.5 border-t border-border/40" />
                <Row label={`Saldo a financiar en cuotas (${v.cantidad_cuotas} cuotas)`} value={formatCurrency(financiado)} />
                <Row label="Monto por cuota" value={formatCurrency(v.monto_cuota)} />
                {v.vencimiento_dia ? <Row label="Día de vencimiento mensual" value={`Día ${v.vencimiento_dia}`} /> : null}
                <Row label="Cuotas cobradas" value={formatCurrency(cuotasCobradas)} />
                <Row label="Saldo pendiente" value={formatCurrency(saldoPendiente)} strong />
              </>
            )}
            {verGanancias && (
              <>
                <div className="pt-1.5 mt-1.5 border-t border-border/40" />
                <Row label="Costo de compra" value={formatCurrency(Number(v.costo_compra ?? vehiculo?.precio_compra ?? 0))} />
                <Row label="Ganancia neta" value={formatCurrency(Number(v.ganancia_neta ?? (Number(v.precio_venta || 0) - Number(vehiculo?.precio_compra || 0))))} strong />
              </>
            )}
          </Section>

          {/* Vehículo recibido en permuta */}
          {v.permuta && (
            <Section icon={ArrowDownToLine} title="Vehículo recibido en permuta">
              <Row label="Marca / Modelo" value={`${v.permuta_marca || '—'} ${v.permuta_modelo || ''}`.trim()} />
              {v.permuta_anio ? <Row label="Año" value={v.permuta_anio} /> : null}
              {v.permuta_patente ? <Row label="Patente" value={v.permuta_patente} /> : null}
              {verGanancias && <Row label="Valor de toma asignado" value={formatCurrency(permutaValor)} strong />}
              {v.permuta_detalle ? <Row label="Detalle" value={v.permuta_detalle} /> : null}
              <p className="text-[11px] text-muted-foreground pt-1">Ingresó al stock en estado "Reacondicionamiento".</p>
            </Section>
          )}

          {/* Cliente */}
          <Section icon={Users} title="Cliente">
            <Row label="Nombre" value={v.cliente_nombre || '—'} strong />
            {cliente?.dni_cuit ? <Row label="DNI / CUIT" value={cliente.dni_cuit} /> : null}
            {cliente?.telefono ? (
              <a href={`https://wa.me/${(cliente.telefono || '').replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-xs text-emerald-400 hover:underline pt-0.5">
                <Phone className="h-3.5 w-3.5" /> {cliente.telefono}
              </a>
            ) : null}
            {cliente?.direccion ? <Row label="Dirección" value={cliente.direccion} /> : null}
            {facturada && (
              <>
                <div className="pt-1.5 mt-1.5 border-t border-border/40" />
                {v.razon_social ? <Row label="Razón social" value={v.razon_social} /> : null}
                {v.cuit ? <Row label="CUIT" value={v.cuit} /> : null}
              </>
            )}
          </Section>

          {/* Estado y comprobante */}
          <Section icon={ReceiptText} title="Estado y comprobante">
            <Row label="Fecha de venta" value={formatDate(v.fecha)} />
            <Row label="Condición" value={facturada ? `Facturada · ${tipoCompLabel}` : 'Informal / recibo'} />
            {facturada && (
              <>
                <Row label="Subtotal neto" value={formatCurrency(v.neto || 0)} />
                <Row label="IVA (21%)" value={formatCurrency(v.iva || 0)} />
              </>
            )}
            <Row label="Estado de cobro" value={saldoPendiente <= 0 ? 'Cobrado completo' : 'Con saldo pendiente'} strong />
          </Section>

          {/* Cuotas */}
          {cuotas.length > 0 && (
            <Section icon={BadgeCheck} title={`Plan de cuotas (${cuotas.length})`}>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {cuotas.map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-1.5 px-2.5 rounded-lg border border-border/50">
                    <div>
                      <p className="text-xs font-medium text-foreground">Cuota #{c.numero}</p>
                      <p className="text-[11px] text-muted-foreground">{monthLabel(c.periodo)} · {c.estado === 'pagada' ? `Pagada ${formatDate(c.fecha_pago)}` : 'Pendiente'}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-semibold text-foreground">{formatCurrency(c.monto)}</p>
                      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${c.estado === 'pagada' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
                        {c.estado === 'pagada' ? 'Pagada' : 'Pendiente'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cerrar</Button>
          <Button onClick={() => onGenerarRecibo(v)} className="gap-2">
            <FileText className="h-4 w-4" /> Ver comprobante
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}