import { useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Printer } from 'lucide-react';
import { categoriasDelRubro, nombreCategoria, precioPorMedida, precioSinImpuestos } from '@/lib/super';

// Etiquetas de góndola (Res. 4/2025 de Comercio): precio final grande, precio por kilo/litro y
// "precio sin impuestos nacionales" más chicos. Al imprimirlas se anota el precio que quedó en la góndola,
// así el sistema avisa cuáles hay que volver a imprimir cuando cambia un precio.
const pesos = (n) => '$ ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const precioCambiado = (r) => Number(r.precio_venta || 0) > 0 && Number(r.precio_etiqueta ?? -1) !== Number(r.precio_venta || 0);

function etiquetaHTML(r) {
  const pm = precioPorMedida(r.precio_venta, r.contenido, r.unidad);
  const sin = precioSinImpuestos(r.precio_venta, r.iva);
  const cont = r.contenido ? `${Number(r.contenido).toLocaleString('es-AR')} ${r.unidad === 'u' ? 'u.' : r.unidad}` : '';
  return `<div class="et">
    <div class="nom">${esc(r.nombre)}</div>
    <div class="sub">${esc([r.marca, cont].filter(Boolean).join(' · '))}</div>
    <div class="pre">${pesos(r.precio_venta)}</div>
    ${pm ? `<div class="med">Precio por ${pm.por}: ${pesos(pm.valor)}</div>` : ''}
    <div class="med">Precio sin impuestos nacionales: ${pesos(sin)}</div>
    <div class="pie"><span>${esc(r.codigo_barras || r.codigo || '')}</span><span>${new Date().toLocaleDateString('es-AR')}</span></div>
  </div>`;
}

export default function EtiquetasDialog({ open, onOpenChange, productos = [], onImpresas }) {
  const [modo, setModo] = useState('cambiados');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [elegidos, setElegidos] = useState({});
  const [trabajando, setTrabajando] = useState(false);

  const conPrecio = productos.filter((r) => Number(r.precio_venta || 0) > 0);
  const cambiados = conPrecio.filter(precioCambiado);
  const lista = useMemo(() => {
    if (modo === 'cambiados') return cambiados;
    if (modo === 'categoria') return cat ? conPrecio.filter((r) => r.categoria === cat) : [];
    return conPrecio.filter((r) => elegidos[r.id]);
  }, [modo, cat, elegidos, productos]);
  const busqueda = q.trim().length >= 2
    ? conPrecio.filter((r) => `${r.nombre} ${r.marca || ''} ${r.codigo_barras || ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 30) : [];

  const imprimir = async () => {
    if (!lista.length) return;
    const w = window.open('', '_blank');
    if (!w) { alert('El navegador bloqueó la ventana de impresión. Permití las ventanas emergentes para este sitio.'); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas de góndola</title><style>
      @page { size: A4; margin: 8mm; }
      body { font-family: Arial, Helvetica, sans-serif; margin: 0; }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; }
      .et { border: 1px dashed #999; padding: 2.5mm 3mm; height: 34mm; box-sizing: border-box; display: flex; flex-direction: column; break-inside: avoid; overflow: hidden; }
      .nom { font-size: 10.5pt; font-weight: bold; line-height: 1.15; max-height: 2.3em; overflow: hidden; }
      .sub { font-size: 8pt; color: #333; margin-top: .5mm; }
      .pre { font-size: 22pt; font-weight: 900; margin-top: auto; line-height: 1; }
      .med { font-size: 7pt; color: #222; margin-top: .6mm; }
      .pie { display: flex; justify-content: space-between; font-size: 6.5pt; color: #555; margin-top: .6mm; }
    </style></head><body><div class="grid">${lista.map(etiquetaHTML).join('')}</div>
    </body></html>`);
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* */ } }, 400);
    setTrabajando(true);
    try {
      await base44.functions.invoke('stockEtiquetasImpresas', { ids: lista.map((r) => r.id) });
      onImpresas?.();
    } catch { /* la impresión ya salió; si falla solo no se anota */ } finally { setTrabajando(false); }
  };

  const Opcion = ({ k, t }) => (
    <button type="button" onClick={() => setModo(k)}
      className={`text-xs px-3 py-2 rounded-lg border ${modo === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{t}</button>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Printer className="h-5 w-5" /> Etiquetas de góndola</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground">Precio final, precio por kilo o litro y precio sin impuestos nacionales, como pide la Resolución 4/2025. El precio de la góndola tiene que ser igual al de la caja: cuando cambiás precios, imprimí las que cambiaron.</p>
        <div className="flex flex-wrap gap-1.5">
          <Opcion k="cambiados" t={`Precio cambiado (${cambiados.length})`} />
          <Opcion k="categoria" t="Una categoría" />
          <Opcion k="elegir" t="Elegir productos" />
        </div>
        {modo === 'categoria' && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(categoriasDelRubro()).map(([k, v]) => (
              <button key={k} type="button" onClick={() => setCat(k)}
                className={`text-[11px] px-2.5 py-1 rounded-full border ${cat === k ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground'}`}>{v}</button>
            ))}
          </div>
        )}
        {modo === 'elegir' && (
          <div className="space-y-1">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, marca o código" />
            {busqueda.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-xs border-b border-border/40 py-1.5">
                <input type="checkbox" checked={!!elegidos[r.id]} onChange={(e) => setElegidos((x) => ({ ...x, [r.id]: e.target.checked }))} />
                <span className="flex-1 min-w-0 break-words">{r.nombre}</span><span className="shrink-0">{pesos(r.precio_venta)}</span>
              </label>
            ))}
          </div>
        )}
        <div className="rounded-lg border border-border p-2 max-h-48 overflow-y-auto">
          {lista.length === 0
            ? <p className="text-xs text-muted-foreground text-center py-3">{modo === 'cambiados' ? 'Todas las etiquetas están al día. 👍' : 'No hay productos elegidos.'}</p>
            : lista.slice(0, 200).map((r) => (
              <div key={r.id} className="flex justify-between gap-2 text-[11px] py-0.5 min-w-0">
                <span className="break-words min-w-0">{r.nombre}{!r.contenido ? <span className="text-amber-400"> · sin contenido neto (no sale el precio por kg/l)</span> : ''}</span>
                <span className="shrink-0">{r.precio_etiqueta != null && precioCambiado(r) ? <s className="text-muted-foreground mr-1">{pesos(r.precio_etiqueta)}</s> : null}{pesos(r.precio_venta)}</span>
              </div>
            ))}
        </div>
        <Button onClick={imprimir} disabled={!lista.length || trabajando} className="gap-2"><Printer className="h-4 w-4" /> Imprimir {lista.length} {lista.length === 1 ? 'etiqueta' : 'etiquetas'}</Button>
        <p className="text-[10px] text-muted-foreground text-center">Hoja A4, 24 etiquetas por hoja. Los pesables con etiqueta de la balanza no necesitan esta etiqueta.</p>
      </DialogContent>
    </Dialog>
  );
}
