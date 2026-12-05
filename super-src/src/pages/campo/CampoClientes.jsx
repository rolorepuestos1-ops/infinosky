import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { c, useCampo, describir, plataM, fecha } from '@/lib/campo';
import { Loader2, Plus, ChevronDown, ChevronUp, MessageCircle, Pencil, Trash2, Mic } from 'lucide-react';

const lbl = 'text-xs text-muted-foreground mb-1 block';

const saldoTxt = (s = {}) => {
  const p = Object.entries(s).filter(([, v]) => Math.abs(v) >= 0.01);
  if (!p.length) return 'Al día';
  return p.map(([m, v]) => (v > 0 ? `Debe ${plataM(v, m)}` : `A favor ${plataM(-v, m)}`)).join(' · ');
};

// Clientes: trabajos hechos para otros (siembra, fumigación…), cobros y lo que debe cada uno
export default function CampoClientes() {
  const { d, error, cargar } = useCampo();
  const [regs, setRegs] = useState([]);
  const [abierto, setAbierto] = useState('');
  const [nuevo, setNuevo] = useState(null);
  const [msg, setMsg] = useState('');
  const leer = () => c('campoRegistros', { tipo: ['servicio', 'cobro'] }).then((r) => setRegs(r.registros.filter((x) => !x.anulado))).catch(() => {});
  useEffect(() => { leer(); }, [d]);
  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const saldos = d.saldos.clientes || {};
  const guardar = async () => {
    try { await c('campoClienteGuardar', nuevo); setNuevo(null); setMsg(''); cargar?.(); leer(); } catch (e) { setMsg('❌ ' + e.message); }
  };
  const borrar = async (cl) => { if (!window.confirm(`¿Borrar el cliente ${cl.nombre}?`)) return; try { await c('campoClienteBorrar', { id: cl.id }); cargar?.(); } catch (e) { setMsg('❌ ' + e.message); } };
  const resumen = (cl) => {
    const mov = regs.filter((r) => r.cliente_id === cl.id).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const lineas = mov.map((r) => `${fecha(r.fecha)} · ${r.tipo === 'cobro' ? `Pago recibido ${plataM(r.monto, r.moneda)}` : describir(r).replace(` para ${cl.nombre}`, '')}${r.receta ? ` · receta ${r.receta}` : ''}`);
    const txt = `Hola ${cl.nombre}! Te paso el resumen de los trabajos:\n\n${lineas.join('\n')}\n\nSaldo: ${saldoTxt(saldos[cl.id])}\n\n${d.conf?.productor || ''}`.trim();
    const tel = (cl.telefono || '').replace(/\D/g, '');
    return `https://wa.me/${tel}?text=${encodeURIComponent(txt)}`;
  };
  return (
    <div className="space-y-4 pb-24 max-w-2xl">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Clientes</h1>
        <div className="flex gap-2"><Button size="sm" variant="outline" asChild><Link to="/campo/nuevo?tipo=cobro">Cobro</Link></Button><Button size="sm" asChild><Link to="/campo/nuevo?tipo=servicio">Trabajo</Link></Button></div>
      </div>
      <p className="text-sm text-muted-foreground flex items-start gap-2"><Mic className="h-4 w-4 mt-0.5 shrink-0" /> Dictalo en el inicio: "fumigué 80 hectáreas a Martínez a 9 dólares la hectárea con 2 litros de glifosato" o "cobré 500 dólares a Martínez".</p>
      {msg && <p className="text-sm text-rose-400">{msg}</p>}
      <div className="rounded-2xl border border-border bg-card divide-y divide-border">
        {(d.clientes || []).map((cl) => {
          const mov = regs.filter((r) => r.cliente_id === cl.id);
          const s = saldos[cl.id] || {};
          const debe = Object.values(s).some((v) => v > 0.01);
          return (
            <div key={cl.id}>
              <button className="w-full px-3 py-3 flex items-center gap-2 text-left" onClick={() => setAbierto(abierto === cl.id ? '' : cl.id)}>
                <div className="flex-1 min-w-0"><p className="font-medium">{cl.nombre}</p><p className={`text-xs ${debe ? 'text-amber-300' : 'text-muted-foreground'}`}>{saldoTxt(s)} · {mov.filter((r) => r.tipo === 'servicio').length} trabajos</p></div>
                {abierto === cl.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {abierto === cl.id && (
                <div className="px-3 pb-3 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" asChild><Link to="/campo/nuevo" state={{ propuesta: { tipo: 'cobro', cliente_id: cl.id } }}>Anotar cobro</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link to="/campo/nuevo" state={{ propuesta: { tipo: 'servicio', cliente_id: cl.id } }}>Anotar trabajo</Link></Button>
                    <Button size="sm" variant="outline" asChild><a href={resumen(cl)} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4" /> Resumen por WhatsApp</a></Button>
                    <Button size="sm" variant="ghost" onClick={() => setNuevo({ id: cl.id, nombre: cl.nombre, cuit: cl.cuit || '', telefono: cl.telefono || '' })}><Pencil className="h-4 w-4" /></Button>
                    {!mov.length && <Button size="sm" variant="ghost" onClick={() => borrar(cl)}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                  {(cl.cuit || cl.telefono) && <p className="text-xs text-muted-foreground">{cl.cuit ? `CUIT ${cl.cuit}` : ''}{cl.cuit && cl.telefono ? ' · ' : ''}{cl.telefono ? `Tel. ${cl.telefono}` : ''}</p>}
                  <div className="rounded-xl border border-border divide-y divide-border text-sm">
                    {mov.map((r) => <div key={r.id} className="px-3 py-2 flex justify-between gap-2"><span><span className="text-muted-foreground">{fecha(r.fecha)}</span> · {r.tipo === 'cobro' ? `Pagó${r.forma ? ` (${r.forma})` : ''}` : describir(r).replace(` para ${cl.nombre}`, '')}</span><b className={r.tipo === 'cobro' ? 'text-emerald-400 shrink-0' : 'shrink-0'}>{r.tipo === 'cobro' ? '−' : '+'}{plataM(r.monto + (r.tipo === 'servicio' && r.moneda !== 'USD' ? r.monto_productos || 0 : 0), r.moneda)}</b></div>)}
                    {!mov.length && <p className="px-3 py-2 text-muted-foreground">Sin trabajos anotados</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!(d.clientes || []).length && <p className="px-3 py-3 text-sm text-muted-foreground">Todavía no hay clientes. Se crean solos cuando dictás un trabajo ("sembré 100 hectáreas para Gómez…") o cargalos acá.</p>}
      </div>
      {nuevo ? (
        <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
          <div><label className={lbl}>Nombre</label><Input value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} className="h-11" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={lbl}>CUIT</label><Input value={nuevo.cuit} onChange={(e) => setNuevo({ ...nuevo, cuit: e.target.value })} className="h-11" /></div>
            <div><label className={lbl}>WhatsApp (con código de área)</label><Input value={nuevo.telefono} onChange={(e) => setNuevo({ ...nuevo, telefono: e.target.value })} inputMode="tel" placeholder="549…" className="h-11" /></div>
          </div>
          <div className="flex gap-2"><Button onClick={guardar}>Guardar</Button><Button variant="ghost" onClick={() => setNuevo(null)}>Cancelar</Button></div>
        </div>
      ) : <Button variant="outline" onClick={() => setNuevo({ nombre: '', cuit: '', telefono: '' })}><Plus className="h-4 w-4" /> Cliente</Button>}
    </div>
  );
}
