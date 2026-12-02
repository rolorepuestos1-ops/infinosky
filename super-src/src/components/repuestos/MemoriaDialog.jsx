import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, Trash2, X } from 'lucide-react';

// Memoria de la casa: consultas que ya averiguó el asesor, lo que eligió el mostrador y notas del equipo.
export default function MemoriaDialog({ open, onOpenChange, esDueno }) {
  const [lista, setLista] = useState(null);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');

  const pedir = async (extra = {}) => {
    setError('');
    try {
      const r = await base44.functions.invoke('stockMemoria', { q, ...extra });
      setLista(r.data.memoria || []); setTotal(r.data.total || 0);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { if (!open) return; const t = setTimeout(() => pedir(), 300); return () => clearTimeout(t); }, [open, q]);

  const guardarNota = async () => { await pedir({ accion: 'nota', texto: nota }); setNota(''); };
  const borrar = (m) => { if (confirm('¿Borrar esto de la memoria?')) pedir({ accion: 'borrar', id: m.id }); };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg w-[calc(100vw-1rem)] max-h-[90vh] overflow-y-auto overflow-x-hidden px-3 sm:px-6">
        <DialogHeader><DialogTitle>🧠 Memoria de la casa</DialogTitle></DialogHeader>
        <div className="space-y-3 min-w-0">
          <p className="text-[11px] text-muted-foreground">
            Cada consulta del asesor queda guardada con lo que se averiguó. Cuando tocás un artículo del resultado, la casa aprende que ese es el que va.
            Si alguien vuelve a preguntar lo mismo, sale al instante. También podés dejar notas (o escribir en el chat del asistente "Recordá que…").
          </p>
          <div className="rounded-xl border border-border p-2.5 space-y-1.5">
            <Textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} placeholder='Ej: El Gol 1999 con ABS lleva el rodamiento SKF VKBA 3450, el de RSF viene sin anillo' />
            <Button size="sm" onClick={guardarNota} disabled={nota.trim().length < 5} className="w-full">Guardar nota</Button>
          </div>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la memoria (auto, repuesto…)" />
          {error && <p className="text-xs text-destructive">{error}</p>}
          {lista === null ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
            <div className="space-y-2">
              <p className="text-[10px] text-muted-foreground">{q ? `${lista.length} parecidos` : `${total} guardados en total`}</p>
              {lista.length === 0 && <p className="text-xs text-muted-foreground">Todavía no hay nada guardado{q ? ' para esa búsqueda' : ''}.</p>}
              {lista.map((m) => (
                <div key={m.id} className={`rounded-lg border p-2 text-[11px] min-w-0 ${m.tipo === 'nota' ? 'border-amber-500/40' : 'border-border'}`}>
                  <div className="flex justify-between gap-2 min-w-0">
                    <p className="font-medium break-words min-w-0">{m.tipo === 'nota' ? '📝 ' : '🔎 '}{m.texto}</p>
                    {esDueno && <button type="button" onClick={() => borrar(m)} className="p-1 text-muted-foreground hover:text-destructive shrink-0"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </div>
                  {m.repuesto && <p className="text-muted-foreground break-words">{m.repuesto}</p>}
                  {m.elegidos?.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {m.elegidos.map((x) => (
                        <span key={x.id} className="inline-flex items-center gap-1 rounded bg-sky-500/10 text-sky-300 px-1.5 py-0.5">
                          {x.codigo} {x.marca} ×{x.veces}
                          {esDueno && <button type="button" title="Quitar (estaba mal)" onClick={() => pedir({ accion: 'olvidar_elegido', id: m.id, repuesto_id: x.id })}><X className="h-3 w-3" /></button>}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-muted-foreground mt-0.5">{m.fecha}{m.por ? ` · ${m.por}` : ''}{m.tipo !== 'nota' && m.veces ? ` · consultado ${m.veces} ${m.veces === 1 ? 'vez' : 'veces'}` : ''}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
