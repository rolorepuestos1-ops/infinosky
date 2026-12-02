import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Mic, CheckCircle2, AlertTriangle, Loader2, ExternalLink } from 'lucide-react';
import { dictadoSoportado } from '@/lib/dictado';

// Activa la carga por voz, el escaneo de cheques/comprobantes y el asistente de chat.
// La IA la provee Anthropic (Claude): el dueño pega su clave una sola vez.
export default function IACard() {
  const [estado, setEstado] = useState(null);
  const [clave, setClave] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState('');

  const cargar = async () => {
    try { setEstado(await base44.ia.estado()); } catch (e) { setEstado({ activa: false }); }
  };
  useEffect(() => { cargar(); }, []);

  const guardar = async () => {
    setMensaje('');
    setGuardando(true);
    try {
      await base44.ia.guardar(clave.trim());
      setClave('');
      setMensaje('✅ Listo, la carga por voz y el escaneo ya funcionan.');
      await cargar();
    } catch (e) {
      setMensaje('❌ ' + e.message);
    } finally {
      setGuardando(false);
    }
  };

  const desactivar = async () => {
    if (!confirm('¿Desactivar la inteligencia artificial? La voz y el escaneo dejan de funcionar.')) return;
    try { await base44.ia.guardar(''); await cargar(); setMensaje(''); } catch (e) { alert(e.message); }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1">
        <Mic className="h-4 w-4 text-primary" /> Inteligencia artificial (voz y escaneo)
      </h3>

      {estado === null ? (
        <div className="py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : estado.activa ? (
        <div className="mb-3">
          <p className="text-sm text-emerald-500 flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4" /> Activada
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Clave: {estado.clave}</p>
          {estado.modelo_en_uso && (
            <p className={`text-[11px] mt-1 ${/opus/.test(estado.modelo_en_uso) ? 'text-emerald-500' : 'text-amber-500'}`}>
              Modelo en uso: {estado.modelo_en_uso}{/opus/.test(estado.modelo_en_uso) ? ' (máxima potencia)' : ' (tu cuenta no tiene el más potente)'}{estado.modelo_fecha ? ` · ${estado.modelo_fecha}` : ''}
            </p>
          )}
          {estado.errores?.length > 0 && (
            <details className="mt-1 text-[10px] text-muted-foreground">
              <summary className="cursor-pointer">Últimos cortes del servidor (para soporte)</summary>
              {estado.errores.map((e, i) => <p key={i} className="break-all">{e}</p>)}
            </details>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground mb-3">
          Activala para cargar vehículos, clientes, cuotas y gastos hablando, cobrar cuotas por voz,
          leer cheques y comprobantes con una foto y usar el asistente de chat.
        </p>
      )}

      {!dictadoSoportado() && (
        <p className="text-xs text-amber-500 flex items-start gap-1.5 mb-3">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Este navegador no permite dictar. Para la voz usá Google Chrome (Android o computadora) o Safari (iPhone).
        </p>
      )}

      <div className="space-y-2">
        <Input
          type="password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          placeholder={estado?.activa ? 'Pegar una clave nueva para reemplazarla' : 'Pegá acá tu clave (empieza con sk-ant-)'}
          autoComplete="off"
        />
        <div className="flex gap-2">
          <Button onClick={guardar} disabled={guardando || !clave.trim()} className="flex-1 gap-2">
            {guardando ? <><Loader2 className="h-4 w-4 animate-spin" /> Probando…</> : 'Guardar y probar'}
          </Button>
          {estado?.activa && (
            <Button variant="outline" onClick={desactivar}>Desactivar</Button>
          )}
        </div>
        {mensaje && <p className="text-xs mt-1">{mensaje}</p>}
      </div>

      <details className="mt-4 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">¿Cómo consigo la clave?</summary>
        <ol className="list-decimal list-inside space-y-1 mt-2">
          <li>Entrá a <a href="https://console.anthropic.com" target="_blank" rel="noreferrer" className="text-primary underline inline-flex items-center gap-0.5">console.anthropic.com <ExternalLink className="h-3 w-3" /></a> y creá una cuenta.</li>
          <li>En "Billing" cargá crédito con tarjeta (con 5 dólares alcanza para miles de cargas).</li>
          <li>En "API Keys" tocá "Create Key", copiala y pegala acá arriba.</li>
        </ol>
        <p className="mt-2">La clave queda guardada solo en tu servidor. Los empleados no la ven.</p>
      </details>
    </div>
  );
}
