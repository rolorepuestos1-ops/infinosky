import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Clock, XCircle, LogOut } from 'lucide-react';

// Pantalla de espera para usuarios con estado 'pendiente' o 'rechazado'.
// Bloquea el acceso a los módulos operativos hasta que el admin apruebe.
export default function PendingApproval({ variant = 'pendiente' }) {
  const { logout } = useAuth();
  const pendiente = variant !== 'rechazado';

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-8 text-center">
        <div className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center mb-4 ${pendiente ? 'bg-amber-500/15' : 'bg-rose-500/15'}`}>
          {pendiente
            ? <Clock className="h-8 w-8 text-amber-500" />
            : <XCircle className="h-8 w-8 text-rose-500" />}
        </div>
        {pendiente ? (
          <>
            <h2 className="text-xl font-bold text-foreground mb-2">Solicitud en revisión</h2>
            <p className="text-sm text-muted-foreground mb-6">
              Tu solicitud de registro ha sido recibida. El administrador debe aprobar tu acceso para ingresar a la plataforma.
            </p>
          </>
        ) : (
          <>
            <h2 className="text-xl font-bold text-foreground mb-2">Acceso rechazado</h2>
            <p className="text-sm text-muted-foreground mb-6">
              Tu solicitud de acceso fue rechazada por el administrador. Comunicate con el responsable de la plataforma para más información.
            </p>
          </>
        )}
        <Button variant="outline" onClick={() => logout(true)} className="gap-2">
          <LogOut className="h-4 w-4" /> Cerrar sesión
        </Button>
      </div>
    </div>
  );
}