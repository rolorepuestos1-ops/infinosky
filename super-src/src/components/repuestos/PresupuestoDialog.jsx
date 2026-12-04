import SearchBar from '@/components/SearchBar';
import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Search, Trash2, Plus, MessageCircle, Copy, Printer, CheckCircle2, XCircle } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { linkWhatsApp } from '@/lib/whatsapp';
import ClienteCampos from '@/components/repuestos/ClienteCampos';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { FileDown, Settings2, Eye } from 'lucide-react';
import { marca } from '@/lib/rubro';

const num = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0;
const pesos = (n) => '$ ' + Math.round(n).toLocaleString('es-AR');
const vacio = { cliente: '', telefono: '', vehiculo: '', descuento: '', validez: '3', nota: '', cliente_id: '', vehiculo_cliente_id: '', patente: '', chasis: '', motor: '', auto_marca: '', auto_modelo: '', auto_anio: '' };

// Arma el texto del presupuesto para WhatsApp
export function textoPresupuesto(p, comercio = '') {
  const items = p.items || [];
  const sub = items.reduce((a, i) => a + num(i.cantidad) * num(i.precio_unitario), 0);
  const desc = sub * (num(p.descuento) / 100);
  const l = [];
  l.push(`*${comercio ? comercio + ' — ' : ''}Presupuesto${p.numero ? ' N° ' + p.numero : ''}*`);
  l.push(`Fecha: ${new Date(p.created_date || Date.now()).toLocaleDateString('es-AR')}`);
  if (p.cliente) l.push(`Cliente: ${p.cliente}`);
  if (p.vehiculo) l.push(`Vehículo: ${p.vehiculo}`);
  l.push('');
  items.forEach((i) => {
    const c = num(i.cantidad);
    l.push(`• ${c !== 1 ? c + ' × ' : ''}${[i.descripcion, [i.marca, i.codigo].filter(Boolean).join(' ')].filter(Boolean).join(' — ')}`);
    l.push(`   ${c !== 1 ? pesos(num(i.precio_unitario)) + ' c/u = ' : ''}*${pesos(c * num(i.precio_unitario))}*${i.disponible === false ? ' (a pedir)' : ''}`);
  });
  l.push('');
  if (desc > 0) { l.push(`Subtotal: ${pesos(sub)}`); l.push(`Descuento ${num(p.descuento)}%: -${pesos(desc)}`); }
  l.push(`*TOTAL: ${pesos(sub - desc)}*`);
  if (p.nota) { l.push(''); l.push(p.nota); }
  l.push('');
  l.push(`Precios válidos por ${num(p.validez) || 3} días, sujetos a disponibilidad de stock.`);
  l.push('¡Gracias por consultarnos!');
  return l.join('\n');
}

// Presupuesto mandado hace 2 días o más, sin respuesta, y sin volver a escribirle en los últimos 3 días
export const sinRespuesta = (p) => {
  if ((p.estado || 'enviado') !== 'enviado' || !(Number(p.total) > 0)) return false;
  const dias = (Date.now() - new Date(p.created_date).getTime()) / 86400000;
  if (dias < 2 || dias > 30) return false;
  return !p.seguimiento_fecha || (Date.now() - new Date(p.seguimiento_fecha).getTime()) / 86400000 >= 3;
};
const mensajeSeguimiento = (p, empresa) => {
  const l = linkPresupuesto(p);
  return `Hola${p.cliente ? ' ' + p.cliente.split(' ')[0] : ''}, ¿cómo estás? Te escribimos de ${empresa} por el presupuesto N° ${String(p.numero || 0).padStart(6, '0')}${p.vehiculo ? ` para tu ${p.vehiculo}` : ''}. ¿Pudiste verlo? Si querés lo reservamos o te hacemos alguna variante.${l ? `\n\n${l}` : ''}\n\nQuedamos a disposición. ¡Gracias!`;
};

export const linkPresupuesto = (p) => (p?.token ? `${window.location.origin}/api/presupuesto.php?t=${p.token}` : '');
const nro = (n) => String(n || 0).padStart(6, '0');

// Mensaje corto y prolijo para WhatsApp, con el link al presupuesto con membrete
export function mensajePresupuesto(p, empresa = marca()) {
  const link = linkPresupuesto(p);
  if (!link) return textoPresupuesto(p, empresa);
  const items = p.items || [];
  const total = items.reduce((a, i) => a + num(i.cantidad) * num(i.precio_unitario), 0) * (1 - num(p.descuento) / 100);
  const l = [`Hola${p.cliente ? ' ' + p.cliente.split(' ')[0] : ''}, ¿cómo estás? Te enviamos el *presupuesto N° ${nro(p.numero)}* de *${empresa}*${p.vehiculo ? ` para tu ${p.vehiculo}` : ''}:`, ''];
  items.slice(0, 6).forEach((i) => l.push(`• ${num(i.cantidad) !== 1 ? num(i.cantidad) + ' × ' : ''}${i.descripcion}`));
  if (items.length > 6) l.push(`• y ${items.length - 6} artículos más`);
  l.push('', `*Total: ${pesos(total)}*`, `Válido por ${num(p.validez) || 3} días.`, '', `📄 Presupuesto completo (para ver o descargar en PDF):`, link, '', 'Cualquier consulta, estamos a disposición. ¡Gracias!');
  return l.join('\n');
}

// PDF del presupuesto con membrete (se arma desde la misma hoja que ve el cliente)
async function pdfPresupuesto(p) {
  const marco = document.createElement('iframe');
  marco.style.cssText = 'position:fixed;left:-10000px;top:0;width:820px;height:1200px;border:0';
  document.body.appendChild(marco);
  try {
    await new Promise((ok, mal) => { marco.onload = ok; marco.onerror = mal; marco.src = linkPresupuesto(p); });
    const doc = marco.contentDocument;
    await Promise.all([...doc.images].map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = ok; im.onerror = ok; }))));
    doc.querySelector('.barra')?.remove();
    const hoja = doc.getElementById('hoja');
    hoja.style.margin = '0'; hoja.style.boxShadow = 'none';
    const canvas = await html2canvas(hoja, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: 820 });
    const pdf = new jsPDF('p', 'mm', 'a4');
    const W = pdf.internal.pageSize.getWidth(); const H = pdf.internal.pageSize.getHeight();
    const pxPorMm = canvas.width / W; const altoPag = Math.floor(H * pxPorMm);
    for (let y = 0, pag = 0; y < canvas.height; y += altoPag, pag++) {
      const c = document.createElement('canvas'); c.width = canvas.width; c.height = Math.min(altoPag, canvas.height - y);
      c.getContext('2d').drawImage(canvas, 0, y, canvas.width, c.height, 0, 0, canvas.width, c.height);
      if (pag) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, c.height / pxPorMm);
    }
    return new File([pdf.output('blob')], `Presupuesto-${nro(p.numero)}.pdf`, { type: 'application/pdf' });
  } finally { marco.remove(); }
}

export default function PresupuestoDialog({ open, onOpenChange, inicial, verPendientes, onCambio }) {
  const { user } = useAuth();
  const esDueno = user?.role === 'admin';
  const [hq, setHq] = useState('');
  const coincideP = (p) => { const t = `${nro(p.numero)} ${p.numero || ''} ${p.cliente || ''} ${p.telefono || ''} ${p.vehiculo || ''} ${p.hecho_por || ''} ${(p.items || []).map((i) => i.descripcion || '').join(' ')}`.toLowerCase(); return hq.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };
  const [tab, setTab] = useState('nuevo');
  const [f, setF] = useState(vacio);
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [busq, setBusq] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [hechos, setHechos] = useState(null);
  const [ultimo, setUltimo] = useState(null);
  const [cfg, setCfg] = useState(null);
  const [mem, setMem] = useState({});
  const [pdfHaciendo, setPdfHaciendo] = useState('');
  const [editando, setEditando] = useState(null); // presupuesto guardado que se está modificando
  const [todos, setTodos] = useState(false);       // ver resultados de todos los autos
  const [vehAplicado, setVehAplicado] = useState('');

  useEffect(() => {
    if (!open) return;
    setError(''); setUltimo(null);
    if (verPendientes) setTab('historial');
    if (inicial) { const { items: its, ...resto } = inicial; setF({ ...vacio, ...resto }); setItems(its || []); setEditando(null); setTab('nuevo'); }
    else if (!items.length) {
      // lo que se estaba armando y no se guardó (por ejemplo, se cerró sin querer)
      try { const b = JSON.parse(localStorage.getItem('nf_presupuesto_en_curso') || 'null'); if (b?.items?.length) { setF({ ...vacio, ...b.f }); setItems(b.items); setEditando(b.editando || null); } } catch (e) { /* sin borrador */ }
    }
  }, [open]);
  // se va guardando en este equipo mientras se arma
  useEffect(() => {
    try { if (items.length || editando) localStorage.setItem('nf_presupuesto_en_curso', JSON.stringify({ f, items, editando })); else localStorage.removeItem('nf_presupuesto_en_curso'); } catch (e) { /* sin almacenamiento */ }
  }, [f, items, editando]);
  const limpiar = () => { setItems([]); setF(vacio); setEditando(null); setQ(''); try { localStorage.removeItem('nf_presupuesto_en_curso'); } catch (e) { /* nada */ } };
  const editar = (p, duplicar = false) => {
    setF({ ...vacio, cliente: p.cliente || '', telefono: p.telefono || '', vehiculo: p.vehiculo || '', cliente_id: p.cliente_id || '', vehiculo_cliente_id: p.vehiculo_cliente_id || '', patente: p.patente || '', chasis: p.chasis || '', descuento: String(p.descuento || ''), validez: String(p.validez || 3), nota: p.nota || '' });
    setItems((p.items || []).map((i) => ({ ...i, cantidad: String(i.cantidad), precio_unitario: String(i.precio_unitario) })));
    setEditando(duplicar ? null : { id: p.id, numero: p.numero, estado: p.estado, token: p.token });
    setUltimo(null); setTab('nuevo');
  };

  useEffect(() => {
    if (!open) return;
    base44.entities.Config.list('-created_date', 1).then((r) => { const c = r?.[0] || null; setCfg(c); setMem(c || {}); }).catch(() => {});
  }, [open]);
  const empresa = cfg?.empresa_nombre || marca();

  useEffect(() => {
    if (!open || tab !== 'historial') return;
    base44.entities.Presupuesto.list('-created_date', 100).then((r) => setHechos(r || [])).catch(() => setHechos([]));
  }, [open, tab]);

  // buscar en el catálogo (mismo buscador que la pantalla de repuestos)
  useEffect(() => {
    if (!open || q.trim().length < 2) { setBusq([]); return; }
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await base44.functions.invoke('stockBuscar', { q, limite: 25, vehiculo: todos ? '' : (f.vehiculo || [f.auto_marca, f.auto_modelo, f.auto_anio].filter(Boolean).join(' ')) });
        setBusq(r.data.exacto ? [r.data.exacto] : r.data.resultados || []);
        setVehAplicado(r.data.vehiculo_aplicado || '');
      } catch (e) { setBusq([]); } finally { setBuscando(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [q, open, todos, f.vehiculo]);

  const agregar = (r) => {
    setItems((l) => [...l, { repuesto_id: r.id, codigo: r.codigo || '', marca: r.marca || '', descripcion: r.nombre || '', cantidad: '1', precio_unitario: String(Math.round(Number(r.precio_venta) || 0)), disponible: Number(r.cantidad) > 0 }]);
    setQ(''); setBusq([]); setTodos(false);
  };
  const manual = () => { setItems((l) => [...l, { repuesto_id: '', codigo: '', marca: '', descripcion: q.trim(), cantidad: '1', precio_unitario: '', disponible: true }]); setQ(''); setBusq([]); };
  const cambiar = (i, k, v) => setItems((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const sub = items.reduce((a, i) => a + num(i.cantidad) * num(i.precio_unitario), 0);
  const total = sub - sub * (num(f.descuento) / 100);

  const guardar = async (enviando = true) => {
    if (enviando && !items.length) { setError('Agregá al menos un artículo.'); return null; }
    if (!enviando && !items.length && !(f.cliente || '').trim() && !(f.vehiculo || '').trim()) { setError('Poné al menos el cliente o el auto para poder encontrarlo después.'); return null; }
    if (enviando && items.some((i) => !String(i.descripcion).trim() || num(i.precio_unitario) <= 0)) { setError('Para enviarlo, cada renglón necesita descripción y precio.'); return null; }
    setGuardando(true); setError('');
    try {
      const datos = {
        ...f, descuento: num(f.descuento), validez: num(f.validez) || 3, telefono: (f.telefono || '').trim(), cliente: (f.cliente || '').trim(), vehiculo: (f.vehiculo || '').trim(),
        items: items.map((i) => ({ ...i, cantidad: num(i.cantidad), precio_unitario: num(i.precio_unitario) })),
        subtotal: sub, total, estado: enviando ? 'enviado' : (editando?.estado && editando.estado !== 'borrador' ? editando.estado : 'borrador'),
      };
      const p = editando?.id
        ? await base44.entities.Presupuesto.update(editando.id, { ...datos, modificado_por: user?.full_name || user?.email || '', modificado_fecha: new Date().toISOString() })
        : await base44.entities.Presupuesto.create({ ...datos, hecho_por: user?.full_name || user?.email || '' });
      return p;
    } catch (e) { setError(e.message); return null; } finally { setGuardando(false); }
  };
  const guardarSinEnviar = async () => {
    const p = await guardar(false);
    if (!p) return;
    setEditando({ id: p.id, numero: p.numero, estado: p.estado, token: p.token });
    alert(`Presupuesto N° ${nro(p.numero)} guardado. Lo encontrás en "Guardados" → "Sin terminar" para completarlo y enviarlo cuando quieras.`);
    limpiar(); // queda libre para armar otro
  };

  // guarda y abre WhatsApp con el presupuesto listo para mandar
  const enviar = async () => {
    const ventana = window.open('', '_blank'); // se abre ya (si no, el celular bloquea la ventana)
    const p = await guardar();
    if (!p) { ventana?.close(); return; }
    const link = linkWhatsApp(p.telefono, mensajePresupuesto(p, empresa));
    if (ventana) ventana.location.href = link; else window.location.href = link;
    setUltimo(p); limpiar();
  };
  const copiar = async (p) => { try { await navigator.clipboard.writeText(mensajePresupuesto(p, empresa)); alert('Presupuesto copiado'); } catch (e) { alert('No se pudo copiar'); } };
  // Manda el PDF con membrete: en el celular abre "Compartir" (elegís WhatsApp y el contacto); si no se puede, lo descarga
  const enviarPDF = async (p) => {
    if (!p.token) { imprimir(p); return; }
    setPdfHaciendo(p.id);
    try {
      const archivo = await pdfPresupuesto(p);
      if (navigator.canShare?.({ files: [archivo] })) {
        try { await navigator.share({ files: [archivo], title: `Presupuesto N° ${nro(p.numero)}`, text: `Presupuesto N° ${nro(p.numero)} — ${empresa}` }); return; }
        catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(archivo); a.download = archivo.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { alert('No se pudo armar el PDF: ' + e.message); } finally { setPdfHaciendo(''); }
  };
  const verHoja = (p) => { const l = linkPresupuesto(p); if (l) window.open(l, '_blank'); else imprimir(p); };
  const guardarMembrete = async () => {
    try {
      const datos = Object.fromEntries(['empresa_nombre', 'empresa_rubro', 'direccion', 'telefono', 'whatsapp', 'email', 'web', 'horario', 'cuit', 'iva_condicion', 'iibb', 'logo_url', 'color', 'presupuesto_condiciones'].map((k) => [k, (mem[k] || '').trim()]));
      const c = cfg?.id ? await base44.entities.Config.update(cfg.id, datos) : await base44.entities.Config.create(datos);
      setCfg(c); setMem(c); alert('Membrete guardado');
    } catch (e) { alert(e.message); }
  };
  const subirLogo = async (file) => {
    if (!file) return;
    try { const { file_url } = await base44.integrations.Core.UploadFile({ file }); setMem((m) => ({ ...m, logo_url: file_url })); } catch (e) { alert(e.message); }
  };
  const imprimir = (p) => {
    const w = window.open('', '_blank'); if (!w) return;
    const filas = (p.items || []).map((i) => `<tr><td>${num(i.cantidad)}</td><td>${[i.descripcion, [i.marca, i.codigo].filter(Boolean).join(' ')].filter(Boolean).join('<br><small>')}</small></td><td style="text-align:right">${pesos(num(i.precio_unitario))}</td><td style="text-align:right">${pesos(num(i.cantidad) * num(i.precio_unitario))}</td></tr>`).join('');
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Presupuesto ${p.numero || ''}</title><style>body{font-family:Arial,sans-serif;max-width:720px;margin:24px auto;color:#111}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border-bottom:1px solid #ddd;padding:6px;font-size:13px;text-align:left}small{color:#666}.t{font-size:18px;font-weight:bold;text-align:right;margin-top:12px}</style>
<h1>${marca()}</h1><p>Presupuesto N° ${p.numero || ''} · ${new Date(p.created_date || Date.now()).toLocaleDateString('es-AR')}</p>
<p>${p.cliente ? 'Cliente: ' + p.cliente + '<br>' : ''}${p.vehiculo ? 'Vehículo: ' + p.vehiculo : ''}</p>
<table><tr><th>Cant.</th><th>Artículo</th><th style="text-align:right">Precio</th><th style="text-align:right">Importe</th></tr>${filas}</table>
${num(p.descuento) > 0 ? `<p style="text-align:right">Subtotal ${pesos(p.subtotal)} · Descuento ${num(p.descuento)}%</p>` : ''}<p class="t">TOTAL ${pesos(p.total)}</p>
${p.nota ? `<p>${p.nota}</p>` : ''}<p><small>Precios válidos por ${num(p.validez) || 3} días, sujetos a disponibilidad de stock.</small></p><script>print()</script>`);
    w.document.close();
  };
  const recordar = async (p) => {
    window.open(linkWhatsApp(p.telefono, mensajeSeguimiento(p, empresa)), '_blank');
    const ahora = new Date().toISOString();
    try { await base44.entities.Presupuesto.update(p.id, { seguimiento_fecha: ahora, seguimientos: (Number(p.seguimientos) || 0) + 1 }); setHechos((l) => l.map((x) => (x.id === p.id ? { ...x, seguimiento_fecha: ahora, seguimientos: (Number(x.seguimientos) || 0) + 1 } : x))); onCambio?.(); } catch (e) { /* igual se mandó */ }
  };
  const marcar = async (p, estado) => {
    try {
      if (estado === 'aceptado') {
        // aceptado: pasa solo a Encargues con todos sus artículos
        const r = await base44.functions.invoke('stockPresupuestoAceptar', { id: p.id });
        setHechos((l) => l.map((x) => (x.id === p.id ? { ...x, estado, encargue_id: r.data.encargue_id } : x)));
        alert(r.data.ya_estaba ? 'Ya estaba en Encargues.' : `✓ Aceptado: pasó a Encargues.${r.data.faltan ? ` Hay que pedir ${r.data.faltan} ${r.data.faltan === 1 ? 'artículo' : 'artículos'}.` : ' Todo está en stock.'}`);
      } else {
        await base44.entities.Presupuesto.update(p.id, { estado });
        setHechos((l) => l.map((x) => (x.id === p.id ? { ...x, estado } : x)));
      }
      onCambio?.();
    } catch (e) { alert(e.message); }
  };
  const borrar = async (p) => { if (!confirm('¿Borrar este presupuesto?')) return; try { await base44.entities.Presupuesto.delete(p.id); setHechos((l) => l.filter((x) => x.id !== p.id)); } catch (e) { alert(e.message); } };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl w-[calc(100vw-1rem)] max-h-[92vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>💲 Presupuesto</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <div className={`grid gap-1.5 ${esDueno ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {[['nuevo', editando ? `Editando N° ${nro(editando.numero)}` : 'Nuevo'], ['historial', 'Guardados'], ...(esDueno ? [['membrete', 'Membrete']] : [])].map(([k, t]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-lg py-2 text-xs font-semibold ${tab === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{t}</button>
            ))}
          </div>

          {tab === 'nuevo' && (
            <>
              {ultimo && (
                <div className="rounded-xl border border-emerald-500/50 bg-emerald-500/5 p-3 text-xs space-y-2">
                  <p className="text-emerald-400 font-medium">✓ Presupuesto N° {nro(ultimo.numero)} guardado y abierto en WhatsApp, con el link a la hoja con membrete.</p>
                  <div className="flex flex-wrap gap-1.5">
                    <a href={linkWhatsApp(ultimo.telefono, mensajePresupuesto(ultimo, empresa))} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8 gap-1"><MessageCircle className="h-3.5 w-3.5" /> Abrir WhatsApp de nuevo</Button></a>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => enviarPDF(ultimo)} disabled={!!pdfHaciendo}>{pdfHaciendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />} Mandar el PDF</Button>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => verHoja(ultimo)}><Eye className="h-3.5 w-3.5" /> Ver / imprimir</Button>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => copiar(ultimo)}><Copy className="h-3.5 w-3.5" /> Copiar mensaje</Button>
                  </div>
                </div>
              )}
              {(editando || items.length > 0) && (
                <div className="flex items-center justify-between gap-2 text-[11px] rounded-lg bg-muted/40 px-2.5 py-1.5">
                  <span className="text-muted-foreground">{editando ? `Modificando el presupuesto N° ${nro(editando.numero)}${editando.estado === 'enviado' ? ' (ya enviado: el link del cliente se actualiza)' : ''}` : 'Se va guardando en este equipo mientras lo armás.'}</span>
                  <button type="button" onClick={() => { if (confirm('¿Empezar un presupuesto nuevo? Lo que no guardaste se pierde.')) limpiar(); }} className="text-sky-400 underline shrink-0">Empezar otro</button>
                </div>
              )}
              <ClienteCampos value={f} onChange={setF} />

              <div className="rounded-xl border border-border p-2.5 space-y-2">
                <p className="text-xs font-medium">Agregar artículos</p>
                <div className="relative">
                  <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en el catálogo: código o descripción" className="pl-8" />
                </div>
                {buscando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                {q.trim().length >= 2 && !buscando && (vehAplicado || todos) && (
                  <p className="text-[11px] text-muted-foreground">
                    {todos ? 'Mostrando de todos los autos. ' : <>Mostrando los que son para <b className="text-foreground">{vehAplicado}</b>. </>}
                    <button type="button" className="text-sky-400 underline" onClick={() => setTodos(!todos)}>{todos ? 'Ver solo los de este auto' : 'Ver de todos los autos'}</button>
                  </p>
                )}
                {busq.map((r) => (
                  <button key={r.id} type="button" onClick={() => agregar(r)} className="w-full text-left rounded-lg border border-border p-2 hover:bg-muted/50 min-w-0">
                    <div className="flex justify-between gap-2 min-w-0">
                      <p className="text-xs font-semibold break-words min-w-0">{r.codigo} · {r.marca}</p>
                      <p className="text-xs font-bold shrink-0">{formatCurrency(r.precio_venta)}</p>
                    </div>
                    <p className="text-[11px] text-muted-foreground break-words">{r.nombre}</p>
                    <p className={`text-[10px] ${Number(r.cantidad) > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{Number(r.cantidad) > 0 ? `${r.cantidad} en stock` : 'Sin stock (sale "a pedir")'}</p>
                  </button>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={manual} className="w-full h-8 text-xs gap-1">
                  <Plus className="h-3.5 w-3.5" /> {q.trim().length >= 2 ? `Agregar "${q.trim()}" a mano` : 'Agregar un renglón a mano (otro artículo, mano de obra…)'}
                </Button>
              </div>

              {items.length === 0 && ((f.cliente || '').trim() || (f.vehiculo || '').trim()) && (
                <Button onClick={guardarSinEnviar} disabled={guardando} variant="outline" className="w-full h-10">{editando ? 'Guardar cambios' : 'Guardar sin terminar (para seguir después)'}</Button>
              )}
              {items.length > 0 && (
                <div className="space-y-2">
                  {items.map((i, k) => (
                    <div key={k} className="rounded-lg border border-border p-2 space-y-1.5 min-w-0">
                      <div className="flex gap-2 min-w-0">
                        <Input value={i.descripcion} onChange={(e) => cambiar(k, 'descripcion', e.target.value)} placeholder="Descripción (ej: correa de distribución)" autoFocus={!i.descripcion && !i.repuesto_id} className="h-8 text-xs flex-1 min-w-0" />
                        <button type="button" onClick={() => setItems((l) => l.filter((_, j) => j !== k))} className="p-1 text-muted-foreground hover:text-destructive shrink-0"><Trash2 className="h-4 w-4" /></button>
                      </div>
                      {(i.codigo || i.marca) && <p className="text-[10px] text-muted-foreground">{i.marca} {i.codigo}{i.disponible === false ? ' · a pedir' : ''}</p>}
                      <div className="grid grid-cols-3 gap-2 items-center [&>*]:min-w-0">
                        <label className="text-[10px] text-muted-foreground">Cant.<Input value={i.cantidad} onChange={(e) => cambiar(k, 'cantidad', e.target.value)} className="h-8 text-xs" inputMode="decimal" /></label>
                        <label className="text-[10px] text-muted-foreground">Precio c/u<Input value={i.precio_unitario} onChange={(e) => cambiar(k, 'precio_unitario', e.target.value)} className="h-8 text-xs" inputMode="decimal" /></label>
                        <p className={`text-sm font-bold text-right ${num(i.precio_unitario) > 0 ? '' : 'text-amber-400'}`}>{num(i.precio_unitario) > 0 ? pesos(num(i.cantidad) * num(i.precio_unitario)) : 'Falta precio'}</p>
                      </div>
                    </div>
                  ))}
                  <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                    <label className="text-[10px] text-muted-foreground">Descuento %<Input value={f.descuento} onChange={(e) => setF({ ...f, descuento: e.target.value })} className="h-8 text-xs" inputMode="decimal" placeholder="0" /></label>
                    <label className="text-[10px] text-muted-foreground">Válido por (días)<Input value={f.validez} onChange={(e) => setF({ ...f, validez: e.target.value })} className="h-8 text-xs" inputMode="numeric" /></label>
                  </div>
                  <Input value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Nota para el cliente (opcional: demora, forma de pago…)" className="text-xs" />
                  <div className="rounded-xl bg-muted/50 p-3 flex justify-between items-center">
                    <span className="text-sm">Total{num(f.descuento) > 0 ? ` (con ${num(f.descuento)}% off)` : ''}</span>
                    <span className="text-xl font-bold">{pesos(total)}</span>
                  </div>
                  <details className="text-[11px]">
                    <summary className="cursor-pointer text-muted-foreground">Ver cómo le llega al cliente</summary>
                    <pre className="whitespace-pre-wrap break-words bg-muted/40 rounded-lg p-2 mt-1 font-sans">{mensajePresupuesto({ ...f, items, numero: 0, token: 'xxxxxxxxxxxxxxxx' }, empresa).replace(/t=x+/, 't=…')}</pre>
                    <p className="text-[10px] text-muted-foreground mt-1">El link abre la hoja con el membrete, el detalle y el total, lista para descargar en PDF.</p>
                  </details>
                  {error && <p className="text-xs text-destructive">{error}</p>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Button onClick={guardarSinEnviar} disabled={guardando} variant="outline" className="h-11">{editando ? 'Guardar cambios' : 'Guardar sin terminar'}</Button>
                    <Button onClick={enviar} disabled={guardando} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white h-11">
                      {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} {editando?.estado === 'enviado' ? 'Reenviar por WhatsApp' : 'Enviar por WhatsApp'}
                    </Button>
                  </div>
                  {!(f.telefono || '').trim() && <p className="text-[10px] text-muted-foreground text-center">Sin teléfono, WhatsApp se abre para que elijas el contacto.</p>}
                </div>
              )}
            </>
          )}

          {tab === 'membrete' && esDueno && (
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground">Estos datos salen arriba de cada presupuesto (y en el PDF). Completá los que quieras: los vacíos no aparecen.</p>
              <div className="flex items-center gap-3 rounded-xl border border-border p-2.5">
                <img src={mem.logo_url || '/logo.svg'} alt="" className="h-14 w-14 object-contain rounded bg-white" onError={(e) => { e.currentTarget.style.opacity = 0.2; }} />
                <label className="text-xs cursor-pointer text-sky-400 underline">Cambiar logo<input type="file" accept="image/*" className="hidden" onChange={(e) => subirLogo(e.target.files?.[0])} /></label>
                <label className="text-[10px] text-muted-foreground ml-auto flex items-center gap-1.5">Color<input type="color" value={mem.color || '#0f2a4a'} onChange={(e) => setMem({ ...mem, color: e.target.value })} className="h-8 w-10 rounded" /></label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 [&>*]:min-w-0">
                {[['empresa_nombre', 'Nombre del comercio'], ['empresa_rubro', 'Rubro (Venta de autos · Casa de repuestos)'], ['direccion', 'Dirección y localidad'], ['telefono', 'Teléfono'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['web', 'Web (super.infinosky.com)'], ['horario', 'Horario (Lun a Vie 8 a 18 · Sáb 8 a 13)'], ['cuit', 'CUIT'], ['iva_condicion', 'Condición IVA (Responsable Inscripto)'], ['iibb', 'Ingresos Brutos']].map(([k, ph]) => (
                  <Input key={k} value={mem[k] || ''} onChange={(e) => setMem({ ...mem, [k]: e.target.value })} placeholder={ph} className="text-xs" />
                ))}
              </div>
              <label className="text-[10px] text-muted-foreground block">Condiciones (una por renglón)
                <textarea value={mem.presupuesto_condiciones || ''} onChange={(e) => setMem({ ...mem, presupuesto_condiciones: e.target.value })} rows={3}
                  placeholder={'Precios en pesos argentinos, IVA incluido.\nLos artículos "a pedir" tienen una demora estimada de 24 a 72 hs hábiles.\nPrecios sujetos a disponibilidad de stock.'}
                  className="w-full mt-0.5 rounded-md border border-input bg-transparent p-2 text-xs" />
              </label>
              <Button onClick={guardarMembrete} className="w-full gap-2"><Settings2 className="h-4 w-4" /> Guardar membrete</Button>
            </div>
          )}

          {tab === 'historial' && (
            hechos === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : hechos.length === 0 ? <p className="text-sm text-muted-foreground text-center py-6">Todavía no se mandó ningún presupuesto.</p> : (
              <div className="space-y-2">
                {hechos.filter(sinRespuesta).length > 0 && (
                  <div className="rounded-xl border-2 border-amber-500/60 bg-amber-500/5 p-3 space-y-2">
                    <p className="text-sm font-semibold text-amber-300">⏰ Para volver a escribir ({hechos.filter(sinRespuesta).length})</p>
                    <p className="text-[11px] text-muted-foreground">Presupuestos de hace 2 días o más que el cliente no contestó.</p>
                    {hechos.filter(sinRespuesta).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 min-w-0">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold break-words">{p.cliente || 'Sin nombre'} · {pesos(p.total || 0)}</p>
                          <p className="text-[10px] text-muted-foreground">N° {nro(p.numero)} · hace {Math.floor((Date.now() - new Date(p.created_date).getTime()) / 86400000)} días{p.seguimientos ? ` · ya se le escribió ${p.seguimientos} ${p.seguimientos === 1 ? 'vez' : 'veces'}` : ''}</p>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <Button size="sm" className="h-8 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => recordar(p)}><MessageCircle className="h-3.5 w-3.5" /> Escribirle</Button>
                          <Button size="sm" variant="ghost" className="h-8 text-[11px]" onClick={() => marcar(p, 'rechazado')}>No aceptó</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {hechos.some((p) => p.estado === 'borrador') && (
                  <p className="text-sm font-semibold text-amber-300 pt-1">✎ Sin terminar ({hechos.filter((p) => p.estado === 'borrador').length}) — tocá "Modificar" para completarlos y enviarlos</p>
                )}
                <SearchBar value={hq} onChange={setHq} placeholder="Buscar presupuesto (cliente, teléfono, N°, artículo, vehículo)" />
                {hq.trim() && !hechos.some(coincideP) && <p className="text-xs text-muted-foreground">Ningún presupuesto coincide con «{hq}».</p>}
                {[...hechos.filter((p) => p.estado === 'borrador'), ...hechos.filter((p) => p.estado !== 'borrador')].filter(coincideP).map((p, idx, arr) => {
                  const faltan = (p.items || []).filter((i) => !(Number(i.precio_unitario) > 0)).length;
                  const primeroEnviado = p.estado !== 'borrador' && idx > 0 && arr[idx - 1].estado === 'borrador';
                  const col = p.estado === 'aceptado' ? 'border-emerald-500/60' : p.estado === 'rechazado' ? 'border-border opacity-70' : p.estado === 'borrador' ? 'border-amber-500/60 border-dashed' : 'border-sky-500/50';
                  return (
                    <div key={p.id}>
                    {primeroEnviado && <p className="text-sm font-semibold pt-2 pb-1">Enviados</p>}
                    <div className={`rounded-xl border-2 p-3 min-w-0 space-y-1 ${col}`}>
                      {p.estado === 'borrador' && (p.items || []).length === 0 && <p className="text-[11px] text-amber-400">Todavía sin artículos</p>}
                      {faltan > 0 && <p className="text-[11px] text-amber-400">Falta el precio de {faltan} {faltan === 1 ? 'artículo' : 'artículos'}</p>}
                      <div className="flex justify-between gap-2 min-w-0">
                        <p className="text-sm font-semibold break-words min-w-0">N° {nro(p.numero)} · {p.cliente || 'Sin nombre'}</p>
                        <p className="text-sm font-bold shrink-0">{pesos(p.total || 0)}</p>
                      </div>
                      <p className="text-[11px] text-muted-foreground break-words">{(p.items || []).map((i) => i.descripcion).join(' · ')}</p>
                      <p className="text-[10px] text-muted-foreground">{new Date(p.created_date).toLocaleDateString('es-AR')} · {p.hecho_por || p.created_by}{p.vehiculo ? ` · ${p.vehiculo}` : ''} · {p.estado === 'aceptado' ? (p.concretado ? '💰 Vendido' : '✓ Aceptado → en Encargues') : p.estado === 'rechazado' ? 'No aceptó' : p.estado === 'borrador' ? '✎ Sin enviar' : 'Enviado'}{p.modificado_fecha ? ` · modificado ${new Date(p.modificado_fecha).toLocaleDateString('es-AR')}` : ''}</p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {p.estado !== 'borrador' && <a href={linkWhatsApp(p.telefono, mensajePresupuesto(p, empresa))} target="_blank" rel="noreferrer"><Button size="sm" variant="outline" className="h-8 gap-1"><MessageCircle className="h-3.5 w-3.5" /> Reenviar</Button></a>}
                        <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => enviarPDF(p)} disabled={!!pdfHaciendo}>{pdfHaciendo === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />} PDF</Button>
                        <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => verHoja(p)}><Eye className="h-3.5 w-3.5" /> Ver</Button>
                        <Button size="sm" className="h-8 gap-1" onClick={() => editar(p)}>✎ Modificar</Button>
                        <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => editar(p, true)}>Duplicar</Button>
                        {p.estado !== 'aceptado' && <Button size="sm" variant="ghost" className="h-8 gap-1 text-emerald-400" onClick={() => marcar(p, 'aceptado')}><CheckCircle2 className="h-3.5 w-3.5" /> Aceptó</Button>}
                        {p.estado !== 'rechazado' && <Button size="sm" variant="ghost" className="h-8 gap-1 text-muted-foreground" onClick={() => marcar(p, 'rechazado')}><XCircle className="h-3.5 w-3.5" /> No aceptó</Button>}
                        {esDueno && <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => borrar(p)}><Trash2 className="h-3.5 w-3.5" /></Button>}
                      </div>
                    </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
