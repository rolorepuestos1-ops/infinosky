import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { LifeBuoy, Loader2, Copy, Check, ShieldCheck, Activity } from 'lucide-react';

const llamar = async (f, p = {}) => (await base44.functions.invoke(f, p)).data;
const hora = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

function Copiar({ texto, children }) {
  const [ok, setOk] = useState(false);
  return (
    <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 2000); } catch { window.prompt('Copiá esto:', texto); } }}>
      {ok ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {children}
    </Button>
  );
}

// El técnico no tiene usuario en el sistema. El dueño decide:
// · el link de control técnico (solo ve si el sistema anda, nada del negocio)
// · y, si hace falta que entre, un acceso temporal que vence solo y queda registrado.
export default function SoporteCard() {
  const conCobros = ['super', 'gastro'].includes(useAuth().user?.rubro || 'super');
  const [e, setE] = useState(null);
  const [clave, setClave] = useState('');
  const [horas, setHoras] = useState(2);
  const [trabajando, setTrabajando] = useState(false);
  const [msg, setMsg] = useState('');
  const { actualizarUsuario } = useAuth();

  const correr = async (f, p) => {
    setTrabajando(true); setMsg('');
    try { const r = await llamar(f, p); setE(r); actualizarUsuario?.({ soporte_activo_hasta: r.activo ? r.vence : null }); return r; } catch (x) { setMsg('❌ ' + x.message); } finally { setTrabajando(false); }
    return null;
  };
  useEffect(() => { llamar('soporteEstado').then(setE).catch((x) => setMsg('❌ ' + x.message)); }, []);

  const activar = async () => { const r = await correr('soporteActivar', { horas }); if (r?.clave) setClave(r.clave); };
  const cortar = async () => { if (!window.confirm('¿Cortar ahora el acceso del soporte técnico?')) return; setClave(''); await correr('soporteCortar'); };
  const codigoNuevo = async () => { if (!window.confirm('El link de control que tiene el técnico deja de andar. Después le podés mandar el nuevo. ¿Seguir?')) return; await correr('soporteCodigoNuevo'); setMsg('✅ Listo: el link anterior ya no sirve.'); };

  const entrada = `${window.location.origin}/login`;
  const textoAcceso = e?.activo && clave ? `Acceso de soporte a ${window.location.host} (vence ${hora(e.vence)})\nEntrar: ${entrada}\nEmail: ${e.email}\nContraseña: ${clave}` : '';

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1"><LifeBuoy className="h-4 w-4 text-primary" /> Soporte técnico</h3>
      <p className="text-sm text-muted-foreground mb-4">El técnico no tiene usuario en tu sistema y no ve tus ventas, productos ni clientes. Vos decidís qué le das.</p>
      {!e ? (msg ? <p className="text-sm">{msg}</p> : <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium flex items-center gap-1.5"><Activity className="h-4 w-4 text-emerald-400" /> Control técnico</p>
            <p className="text-xs text-muted-foreground">Con este link el técnico ve solo si el sistema anda: si está prendido, la versión, las copias de seguridad, los errores{conCobros ? ' y si ARCA y Mercado Pago están conectados' : ''}. Ningún dato de tu negocio.</p>
            <div className="flex flex-wrap gap-2">
              <Copiar texto={e.link_tecnico}>Copiar link</Copiar>
              <Button size="sm" variant="outline" asChild><a href={`https://wa.me/?text=${encodeURIComponent('Link de control técnico de ' + window.location.host + ':\n' + e.link_tecnico)}`} target="_blank" rel="noreferrer">Mandar por WhatsApp</a></Button>
              <Button size="sm" variant="ghost" onClick={codigoNuevo} disabled={trabajando}>Cambiar link</Button>
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-sky-400" /> Acceso de soporte</p>
            {e.activo ? (
              <>
                <p className="text-sm text-amber-400">El soporte puede entrar hasta el {hora(e.vence)} hs. Después se corta solo.</p>
                {clave ? (
                  <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1 break-all">
                    <p>Email: <b>{e.email}</b></p>
                    <p>Contraseña: <b>{clave}</b></p>
                    <p className="text-xs text-muted-foreground">La contraseña se muestra una sola vez. Mandásela al técnico.</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Copiar texto={textoAcceso}>Copiar datos</Copiar>
                      <Button size="sm" variant="outline" asChild><a href={`https://wa.me/?text=${encodeURIComponent(textoAcceso)}`} target="_blank" rel="noreferrer">Mandar por WhatsApp</a></Button>
                    </div>
                  </div>
                ) : <p className="text-xs text-muted-foreground">Usuario: {e.email}. Si perdiste la contraseña, cortalo y activalo de nuevo.</p>}
                <Button variant="destructive" className="w-full" onClick={cortar} disabled={trabajando}>{trabajando ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cortar el acceso ahora'}</Button>
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">Solo si el técnico tiene que entrar a revisar algo. Se crea un usuario temporal: no puede ver ni cambiar usuarios, ni bajar copias, y todo lo que hace queda anotado acá y en Auditoría.</p>
                <div className="flex gap-2">
                  {[1, 2, 8, 24].map((h) => (
                    <button key={h} type="button" onClick={() => setHoras(h)} className={`flex-1 rounded-lg border px-2 py-1.5 text-sm ${horas === h ? 'border-primary bg-primary/15 text-primary' : 'border-border'}`}>{h} h</button>
                  ))}
                </div>
                <Button className="w-full" onClick={activar} disabled={trabajando}>{trabajando ? <Loader2 className="h-4 w-4 animate-spin" /> : `Dar acceso por ${horas} ${horas === 1 ? 'hora' : 'horas'}`}</Button>
              </>
            )}
          </div>

          {e.registro?.length > 0 && (
            <div className="border-t border-border pt-4">
              <p className="text-sm font-medium mb-2">Registro del soporte</p>
              <ul className="space-y-1 max-h-56 overflow-y-auto">
                {e.registro.slice(0, 30).map((r, i) => (
                  <li key={i} className="text-xs"><span className="text-muted-foreground">{hora(r.fecha)}</span> · {r.que}{r.detalle ? `: ${r.detalle}` : ''}</li>
                ))}
              </ul>
            </div>
          )}
          {msg && <p className="text-sm">{msg}</p>}
        </div>
      )}
    </div>
  );
}
