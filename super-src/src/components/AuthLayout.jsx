import { logoOnError } from '@/lib/logo';
import React from "react";
import { marca, nombreSistema } from '@/lib/rubro';
import { BotonInstalar } from '@/components/BarraAvisos';

export default function AuthLayout({ icon: Icon, title, subtitle, footer, children, logoSrc, logoClassName }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          {logoSrc ? (
            <div className="flex items-center justify-center gap-3 mb-4">
              <img src={logoSrc} onError={logoOnError} alt={marca()} className={`w-auto object-contain ${logoClassName || "h-16"}`} />
              {nombreSistema() && <span className="text-3xl font-bold tracking-tight text-foreground">{nombreSistema()}</span>}
              <BotonInstalar />
            </div>
          ) : (
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary mb-4">
              <Icon className="w-7 h-7 text-primary-foreground" aria-hidden="true" />
            </div>
          )}
          {title && <h1 className="text-3xl font-bold tracking-tight text-foreground">{title}</h1>}
          {subtitle && <p className="text-muted-foreground mt-2">{subtitle}</p>}
        </div>
        <div className="bg-card rounded-2xl shadow-sm border border-border p-8">
          {children}
        </div>
        {footer && (
          <p className="text-center text-sm text-muted-foreground mt-6">{footer}</p>
        )}
      </div>
    </div>
  );
}