import React, { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Lock, Mail, Loader2, UserCheck } from 'lucide-react';
import AuthLayout from '@/components/AuthLayout';

// Alta simplificada para usuarios invitados por el admin.
// El email viene pre-cargado y bloqueado; el usuario solo crea su contraseña.
// Al verificar el código, la cuenta queda Activa con el rol asignado.
export default function RegistroInvitado() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('token'));
  const [inv, setInv] = useState(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [error, setError] = useState('');
  const [nombre, setNombre] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      if (!token) { setError('Enlace inválido: falta el token de invitación.'); setLoadingInfo(false); return; }
      try {
        const resp = await base44.functions.invoke('completarInvitacion', { accion: 'obtener', token });
        setInv(resp.data);
      } catch (e) {
        setError(e.response?.data?.error || 'Enlace inválido o expirado.');
      } finally {
        setLoadingInfo(false);
      }
    })();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (inv.role !== 'kiosco' && nombre.trim().length < 2) { setError('Escribí tu nombre (así figura en las ventas y en la caja).'); return; }
    if (password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres.'); return; }
    if (password !== confirm) { setError('Las contraseñas no coinciden.'); return; }
    setLoading(true);
    try {
      await base44.auth.register({ email: inv.email, password, token, full_name: inv.role === 'kiosco' ? 'Pantalla de autocobro' : nombre.trim() });
      window.location.href = '/';
    } catch (err) {
      setError(err.message || 'No se pudo crear la cuenta. Es posible que ya exista.');
    } finally {
      setLoading(false);
    }
  };


  if (loadingInfo) {
    return (
      <AuthLayout icon={UserCheck} title="Cargando invitación..." subtitle="">
        <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      </AuthLayout>
    );
  }

  if (!inv) {
    return (
      <AuthLayout icon={UserCheck} title="Invitación inválida" subtitle="">
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm text-center">{error}</div>
      </AuthLayout>
    );
  }

  if (inv.estado === 'completada') {
    return (
      <AuthLayout icon={UserCheck} title="Invitación ya utilizada" subtitle="Esta invitación ya fue completada.">
        <p className="text-sm text-muted-foreground text-center">Si ya creaste tu cuenta, iniciá sesión normalmente.</p>
      </AuthLayout>
    );
  }


  return (
    <AuthLayout
      icon={UserCheck}
      title="Creá tu contraseña"
      subtitle={`Te invitaron como ${inv.role === 'admin' ? 'Dueño / Admin' : inv.role === 'kiosco' ? 'pantalla de autocobro' : 'Empleado'}`}
    >
      {error && <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label>Email</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={inv.email} readOnly disabled className="pl-10 h-12 bg-muted/40" />
          </div>
        </div>
        {inv.role !== 'kiosco' && (
          <div className="space-y-2">
            <Label>Tu nombre</Label>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Lucía Pérez" className="h-12" autoComplete="name" />
          </div>
        )}
        <div className="space-y-2">
          <Label>Contraseña</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="pl-10 h-12" required />
          </div>
        </div>
        <div className="space-y-2">
          <Label>Confirmar contraseña</Label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" className="pl-10 h-12" required />
          </div>
        </div>
        <Button type="submit" className="w-full h-12" disabled={loading}>
          {loading ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creando...</> : 'Crear contraseña'}
        </Button>
      </form>
    </AuthLayout>
  );
}