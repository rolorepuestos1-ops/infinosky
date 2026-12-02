import React from "react";
import { Link } from "react-router-dom";
import { KeyRound, ArrowLeft } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";

// En el hosting propio no se envían emails: el administrador cambia la contraseña
// desde Configuración → Usuarios.
export default function ForgotPassword() {
  return (
    <AuthLayout
      icon={KeyRound}
      title="¿Olvidaste tu contraseña?"
      subtitle="Te la cambia el administrador"
      footer={
        <Link to="/login" className="text-primary font-medium hover:underline">
          <ArrowLeft className="w-3 h-3 inline mr-1" />Volver a iniciar sesión
        </Link>
      }
    >
      <p className="text-sm text-foreground text-center leading-relaxed">
        Pedile al dueño de la cuenta que entre a <strong>Configuración → Usuarios</strong> y
        toque <strong>"Cambiar contraseña"</strong> al lado de tu nombre. Después ingresá con la nueva.
      </p>
    </AuthLayout>
  );
}
