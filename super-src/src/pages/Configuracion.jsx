import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { UserPlus, Users, Shield, User as UserIcon, MessageCircle, Sparkles, Trash2, Car, UserCheck, Check, X, KeyRound } from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/format';
import { Switch } from '@/components/ui/switch';
import CopiaSeguridadCard from '@/components/CopiaSeguridadCard';
import IACard from '@/components/IACard';
import RespaldoCard from '@/components/RespaldoCard';
import PosnetPointCard from '@/components/PosnetPointCard';
import SucursalesCard from '@/components/SucursalesCard';
import ArcaCard from '@/components/ArcaCard';
import SoporteCard from '@/components/SoporteCard';
import GastroCard from '@/components/gastro/GastroCard';
import AgroCard from '@/components/AgroCard';
import CampoCard from '@/components/CampoCard';
import { marca } from '@/lib/rubro';

export default function Configuracion() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [usuarios, setUsuarios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [rol, setRol] = useState('user');
  const [inviting, setInviting] = useState(false);
  const [config, setConfig] = useState(null);
  const [configForm, setConfigForm] = useState({ owner_nombre: '', owner_telefono: '', pin_eliminados: '', empresa_nombre: '', direccion: '', cuit: '', iva_condicion: '' });
  const [savingConfig, setSavingConfig] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [limpiando, setLimpiando] = useState(false);
  const [capitalAutos, setCapitalAutos] = useState(null);
  const [rolesPend, setRolesPend] = useState({});
  const [procPend, setProcPend] = useState(null);
  const [cambiandoRol, setCambiandoRol] = useState(null);
  const [eliminando, setEliminando] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const [u, c] = await Promise.all([
        base44.entities.User.list(),
        base44.entities.Config.list('-created_date', 5),
      ]);
      setUsuarios(u);
      const cfg = c[0] || null;
      setConfig(cfg);
      setConfigForm({ owner_nombre: cfg?.owner_nombre || '', owner_telefono: cfg?.owner_telefono || '', pin_eliminados: cfg?.pin_eliminados || '', empresa_nombre: cfg?.empresa_nombre || '', direccion: cfg?.direccion || '', cuit: cfg?.cuit || '', iva_condicion: cfg?.iva_condicion || '' });
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // Capital invertido en autos: solo visible para el admin (reporte privado).
  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      try {
        const [vehiculos, comprobantes, salidas] = await Promise.all([
          base44.entities.Vehiculo.list('-created_date', 20000),
          base44.entities.Comprobante.list('-created_date', 20000),
          base44.entities.SalidaRepuesto.list('-created_date', 20000),
        ]);
        const reacond = {};
        comprobantes.forEach((c) => {
          if (c.vehiculo_id && c.tipo_movimiento === 'egreso') {
            reacond[c.vehiculo_id] = (reacond[c.vehiculo_id] || 0) + Number(c.monto_total || 0);
          }
        });
        salidas.forEach((s) => {
          if (s.vehiculo_id && s.tipo === 'uso_interno') {
            reacond[s.vehiculo_id] = (reacond[s.vehiculo_id] || 0) + Number(s.monto_total || 0);
          }
        });
        const total = vehiculos
          .filter((v) => v.estado !== 'vendido')
          .reduce((s, v) => s + Number(v.precio_compra || 0) + (reacond[v.id] || 0), 0);
        setCapitalAutos(total);
      } catch (e) { console.error(e); }
    })();
  }, [isAdmin]);

  const saveConfig = async () => {
    if (isAdmin && !/^\d{4}$/.test(configForm.pin_eliminados || '')) {
      alert('Configurá un PIN de 4 dígitos para la papelera de Eliminados antes de guardar.');
      return;
    }
    setSavingConfig(true);
    try {
      if (config) {
        await base44.entities.Config.update(config.id, configForm);
      } else {
        const created = await base44.entities.Config.create(configForm);
        setConfig(created);
      }
      alert('Configuración guardada');
    } catch (e) { alert('Error: ' + e.message); }
    finally { setSavingConfig(false); }
  };

  const limpiarDatosPrueba = async () => {
    if (!confirm('⚠️ Esto borrará PERMANENTEMENTE todos los registros de prueba (ventas, comprobantes, movimientos, gastos, clientes, cheques, productos) y vaciará la papelera. Los paneles volverán a $0. ¿Estás seguro?')) return;
    setLimpiando(true);
    try {
      await Promise.all([
        base44.entities.Cuota.deleteMany({}),
        base44.entities.Venta.deleteMany({}),
        base44.entities.SalidaRepuesto.deleteMany({}),
        base44.entities.Repuesto.deleteMany({}),
        base44.entities.Cheque.deleteMany({}),
        base44.entities.CuentaCorriente.deleteMany({}),
        base44.entities.Movimiento.deleteMany({}),
        base44.entities.Comprobante.deleteMany({}),
        base44.entities.Vehiculo.deleteMany({}),
        base44.entities.Cliente.deleteMany({}),
      ]);
      await base44.entities.Eliminado.deleteMany({});
      alert('✅ Datos de prueba eliminados y papelera vaciada. Los paneles vuelven a $0.');
    } catch (e) {
      alert('Error al limpiar: ' + e.message);
    } finally {
      setLimpiando(false);
    }
  };

  const cargarEjemplo = async () => {
    if (!confirm('Esto creará 1 auto en stock, 1 cliente con plan de 12 cuotas y 1 gasto de prueba. ¿Continuar?')) return;
    setSeeding(true);
    try {
      // 1. Vehículo en stock
      const veh = await base44.entities.Vehiculo.create({
        marca: 'Toyota',
        modelo: 'Corolla',
        anio: 2021,
        patente: 'AB123CD',
        precio_compra: 18000000,
        precio_venta: 22500000,
        estado: 'en_stock',
      });

      // 2. Cliente
      const cli = await base44.entities.Cliente.create({
        nombre: 'Juan',
        apellido: 'Pérez',
        dni_cuit: '20-12345678-9',
        telefono: '5491134567890',
        direccion: 'Av. Siempre Viva 742, Springfield',
      });

      // 3. Venta financiada en 12 cuotas
      const hoy = new Date();
      const fechaVenta = hoy.toISOString().slice(0, 10);
      const cantCuotas = 12;
      const montoCuota = 500000;
      const totalFinanciado = montoCuota * cantCuotas;
      const venta = await base44.entities.Venta.create({
        cliente_id: cli.id,
        cliente_nombre: 'Juan Pérez',
        vehiculo_id: veh.id,
        vehiculo_descripcion: 'Toyota Corolla 2021',
        fecha: fechaVenta,
        precio_venta: 22500000,
        cantidad_cuotas: cantCuotas,
        monto_cuota: montoCuota,
        vencimiento_dia: 10,
        monto_total: totalFinanciado,
        monto_pagado: 0,
      });

      // Marcar vehículo como vendido
      await base44.entities.Vehiculo.update(veh.id, { estado: 'vendido', cliente_id: cli.id });

      // 4. Generar 12 cuotas mensuales
      const cuotas = [];
      for (let i = 1; i <= cantCuotas; i++) {
        const f = new Date(hoy.getFullYear(), hoy.getMonth() + i, 10);
        const periodo = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}`;
        cuotas.push({
          venta_id: venta.id,
          numero: i,
          periodo,
          monto: montoCuota,
          estado: 'pendiente',
        });
      }
      await base44.entities.Cuota.bulkCreate(cuotas);

      // 5. Gasto de prueba (egreso)
      await base44.entities.Movimiento.create({
        tipo: 'egreso',
        concepto: 'Nafta y lubricantes — prueba',
        monto: 85000,
        fecha: fechaVenta,
        categoria: 'nafta',
        medio_pago: 'efectivo',
      });

      alert('✅ Datos de ejemplo cargados: auto, cliente con 12 cuotas y gasto.');
    } catch (e) {
      alert('Error al cargar datos: ' + e.message);
    } finally {
      setSeeding(false);
    }
  };

  const invite = async () => {
    if (!email) return;
    setInviting(true);
    try {
      const res = await base44.functions.invoke('enviarInvitacion', {
        email, role: rol, appUrl: window.location.origin
      });
      const link = res.data?.link;
      setEmail('');
      try { await navigator.clipboard.writeText(link); } catch (e) { /* sin portapapeles */ }
      const texto = `Hola! Te invito al sistema de ${marca()}. Entrá a este enlace para crear tu contraseña: ${link}`;
      if (confirm('✅ Invitación creada (el enlace ya quedó copiado).\n\n' + link + '\n\n¿Querés mandarlo por WhatsApp ahora?')) {
        window.open('https://wa.me/?text=' + encodeURIComponent(texto), '_blank');
      }
    } catch (e) { alert('Error: ' + (e.response?.data?.error || e.message)); }
    finally { setInviting(false); }
  };

  const toggleVerGanancias = async (u) => {
    try {
      await base44.entities.User.update(u.id, { ver_ganancias: !u.ver_ganancias });
      await load();
    } catch (e) { alert('Error: ' + e.message); }
  };

  const aprobar = async (u) => {
    const rolSel = rolesPend[u.id] || 'user';
    setProcPend(u.id);
    try {
      try {
        await base44.entities.User.update(u.id, { estado: 'activo', role: rolSel });
      } catch (e1) {
        await base44.entities.User.update(u.id, { estado: 'activo' });
      }
      await load();
    } catch (e) {
      alert('Error al aprobar: ' + e.message);
    } finally {
      setProcPend(null);
    }
  };

  const rechazar = async (u) => {
    if (!confirm(`¿Rechazar la solicitud de ${u.full_name || u.email}? Se eliminará su acceso a la plataforma.`)) return;
    setProcPend(u.id);
    try {
      try {
        await base44.entities.User.delete(u.id);
      } catch (e1) {
        await base44.entities.User.update(u.id, { estado: 'rechazado' });
      }
      await load();
    } catch (e) {
      alert('Error al rechazar: ' + e.message);
    } finally {
      setProcPend(null);
    }
  };

  const cambiarRol = async (u, nuevoRol) => {
    if (nuevoRol === u.role) return;
    setCambiandoRol(u.id);
    try {
      await base44.entities.User.update(u.id, { role: nuevoRol });
      await load();
    } catch (e) {
      alert('Error al cambiar rol: ' + e.message);
    } finally {
      setCambiandoRol(null);
    }
  };

  const eliminarUsuario = async (u) => {
    if (!confirm(`¿Estás seguro de eliminar este usuario?\n\n${u.full_name || u.email}\n\nSe revocará su acceso y se borrará la cuenta del sistema.`)) return;
    setEliminando(u.id);
    try {
      await base44.entities.User.delete(u.id);
      await load();
    } catch (e) {
      alert('Error al eliminar usuario: ' + e.message);
    } finally {
      setEliminando(null);
    }
  };

  const cambiarClave = async (u) => {
    const nueva = prompt(`Nueva contraseña para ${u.full_name || u.email} (mínimo 6 caracteres):`);
    if (!nueva) return;
    if (nueva.length < 8) { alert('La contraseña debe tener al menos 8 caracteres'); return; }
    try {
      await base44.entities.User.update(u.id, { password: nueva });
      alert('✅ Contraseña cambiada. Pasale la nueva contraseña a ' + (u.full_name || u.email) + '.');
    } catch (e) { alert('Error: ' + e.message); }
  };

  const pendientes = usuarios.filter((u) => !u.estado || u.estado === 'pendiente');

  return (
    <div>
      <PageHeader title="Configuración" subtitle="Gestión de usuarios y roles" />

      {isAdmin && pendientes.length > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5">
          <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1">
            <UserCheck className="h-4 w-4 text-amber-500" /> Solicitudes de acceso pendientes
          </h3>
          <p className="text-xs text-muted-foreground mb-4">
            {pendientes.length} {pendientes.length === 1 ? 'solicitud esperando' : 'solicitudes esperando'} aprobación.
          </p>
          <div className="space-y-3">
            {pendientes.map((u) => (
              <div key={u.id} className="rounded-xl border border-border bg-card p-4">
                <div className="flex flex-col gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">{u.full_name || u.email}</p>
                    <p className="text-xs text-muted-foreground truncate">{u.email}</p>
                    <p className="text-[11px] text-muted-foreground/70 mt-0.5">
                      Registrado el {formatDate((u.created_date || '').slice(0, 10))}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={rolesPend[u.id] || 'user'} onValueChange={(v) => setRolesPend({ ...rolesPend, [u.id]: v })}>
                      <SelectTrigger className="w-[170px] h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="user">Empleado</SelectItem>
                        <SelectItem value="kiosco">Pantalla de autocobro</SelectItem>
                        <SelectItem value="admin">Dueño / Admin</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      onClick={() => aprobar(u)}
                      disabled={procPend === u.id}
                      className="gap-1.5 bg-emerald-500 hover:bg-emerald-600 text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Aprobar acceso
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => rechazar(u)}
                      disabled={procPend === u.id}
                      className="gap-1.5"
                    >
                      <X className="h-3.5 w-3.5" /> Rechazar
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Config dueño / WhatsApp */}
        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold text-foreground flex items-center gap-2 mb-4">
            <MessageCircle className="h-4 w-4 text-emerald-500" /> Datos del comercio y del dueño
          </h3>
          <div className="space-y-3">
            <div>
              <Label>Nombre del comercio</Label>
              <Input value={configForm.empresa_nombre} onChange={(e) => setConfigForm({ ...configForm, empresa_nombre: e.target.value })} placeholder="Sale arriba del ticket" />
            </div>
            <div>
              <Label>Dirección y localidad</Label>
              <Input value={configForm.direccion} onChange={(e) => setConfigForm({ ...configForm, direccion: e.target.value })} placeholder="Ej: San Martín 100, Pellegrini" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>CUIT</Label><Input value={configForm.cuit} onChange={(e) => setConfigForm({ ...configForm, cuit: e.target.value })} placeholder="20-12345678-9" /></div>
              <div><Label>Condición de IVA</Label><Input value={configForm.iva_condicion} onChange={(e) => setConfigForm({ ...configForm, iva_condicion: e.target.value })} placeholder="Responsable Inscripto" /></div>
            </div>
            <div>
              <Label>Nombre del dueño</Label>
              <Input value={configForm.owner_nombre} onChange={(e) => setConfigForm({ ...configForm, owner_nombre: e.target.value })} placeholder="Ej: Carlos González" />
            </div>
            <div>
              <Label>Teléfono del dueño (WhatsApp)</Label>
              <Input value={configForm.owner_telefono} onChange={(e) => setConfigForm({ ...configForm, owner_telefono: e.target.value })} placeholder="Ej: 5491134567890" />
              <p className="text-[11px] text-muted-foreground/70 mt-1">Se usa para mandarte el resumen del día y el cierre de caja por WhatsApp.</p>
            </div>
            {isAdmin && (
              <div>
                <Label>PIN del dueño (obligatorio)</Label>
                <Input inputMode="numeric" maxLength={4} value={configForm.pin_eliminados} onChange={(e) => setConfigForm({ ...configForm, pin_eliminados: e.target.value.replace(/\D/g, '') })} placeholder="4 dígitos" />
                <p className="text-[11px] text-muted-foreground/70 mt-1">4 números. Se pide para salir del autocobro y para entrar a Eliminados. Solo el dueño puede verlo o cambiarlo.</p>
              </div>
            )}
            <Button onClick={saveConfig} disabled={savingConfig} className="w-full gap-2">
              {savingConfig ? 'Guardando...' : 'Guardar datos'}
            </Button>
          </div>
        </div>

        {/* Invitar usuario */}
        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold text-foreground flex items-center gap-2 mb-4">
            <UserPlus className="h-4 w-4" /> Invitar usuario
          </h3>
          <div className="space-y-3">
            <div>
              <Label>Email</Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@empresa.com" />
            </div>
            <div>
              <Label>Rol</Label>
              <Select value={rol} onValueChange={setRol}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="admin">Dueño / Admin — acceso total</SelectItem>
                  <SelectItem value="user">Empleado — acceso operativo</SelectItem>
                  <SelectItem value="kiosco">Pantalla de autocobro — solo el autocobro</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button onClick={invite} disabled={inviting} className="w-full gap-2">
              <UserPlus className="h-4 w-4" /> {inviting ? 'Creando...' : 'Crear enlace de invitación'}
            </Button>
          </div>
        </div>

        {/* Lista de usuarios */}
        <div className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold text-foreground flex items-center gap-2 mb-4">
            <Users className="h-4 w-4" /> Usuarios del sistema
          </h3>
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="w-7 h-7 border-4 border-border border-t-primary rounded-full animate-spin" />
            </div>
          ) : (
            <div className="space-y-3">
              {usuarios.map((u) => (
                <div key={u.id} className="p-4 rounded-xl border border-border/60 bg-card">
                  {/* Fila 1: Avatar + Nombre + Etiqueta de rol */}
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                      {u.role === 'admin'
                        ? <Shield className="h-4 w-4 text-foreground" />
                        : <UserIcon className="h-4 w-4 text-muted-foreground" />}
                    </div>
                    <p className="text-sm font-medium text-foreground break-words flex-1 min-w-0">
                      {u.full_name || u.email}
                      {u.id === user?.id && (
                        <span className="ml-2 text-[10px] font-medium text-primary align-middle">(vos)</span>
                      )}
                    </p>
                    {u.id === user?.id ? (
                      <span className={`text-[11px] font-medium px-2 py-1 rounded-full shrink-0 ${u.role === 'admin' ? 'bg-primary text-white' : 'bg-muted text-muted-foreground'}`}>
                        {u.role === 'admin' ? 'Admin' : 'Empleado'}
                      </span>
                    ) : (
                      <Select
                        value={u.role}
                        onValueChange={(v) => cambiarRol(u, v)}
                        disabled={cambiandoRol === u.id}
                      >
                        <SelectTrigger className="w-[130px] h-8 text-[11px] shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="admin">Admin</SelectItem>
                          <SelectItem value="user">Empleado</SelectItem>
                          <SelectItem value="kiosco">Autocobro</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  {/* Fila 2: Email completo */}
                  <p className="text-xs text-muted-foreground break-words mt-2 pl-12">{u.email}</p>
                  {/* Fila 3: Controles adicionales */}
                  <div className="mt-4 pt-3 border-t border-border/40 flex flex-wrap items-center justify-between gap-3">
                    {u.role !== 'admin' ? (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                        <Switch checked={!!u.ver_ganancias} onCheckedChange={() => toggleVerGanancias(u)} />
                        Ver ganancias
                      </label>
                    ) : <span />}
                    <Button size="sm" variant="outline" onClick={() => cambiarClave(u)} className="gap-1.5 h-8">
                      <KeyRound className="h-3.5 w-3.5" /> Cambiar contraseña
                    </Button>
                    {u.id !== user?.id && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => eliminarUsuario(u)}
                        disabled={eliminando === u.id}
                        className="gap-1.5 h-8"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {eliminando === u.id ? 'Eliminando...' : 'Eliminar'}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {isAdmin && user?.rubro === 'agro' && <AgroCard />}
        {isAdmin && user?.rubro === 'campo' && <CampoCard />}
        {isAdmin && !user?.rubro_fijo && <GastroCard />}
        {isAdmin && !['agro', 'campo'].includes(user?.rubro) && <IACard />}
        {isAdmin && !['agro', 'campo'].includes(user?.rubro) && <PosnetPointCard />}
        {isAdmin && !['agro', 'campo'].includes(user?.rubro) && <ArcaCard />}
        {isAdmin && !['agro', 'campo'].includes(user?.rubro) && <SucursalesCard />}
        {isAdmin && !user?.soporte_vence && <SoporteCard />}
        {isAdmin && !user?.soporte_vence && <RespaldoCard />}
        {isAdmin && !user?.soporte_vence && <CopiaSeguridadCard />}
      </div>

      {/* Datos de ejemplo */}
      {user?.role === 'admin' && (
        <div className="mt-6 rounded-2xl border border-dashed border-primary/40 bg-primary/10 p-5">
          <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1">
            <Sparkles className="h-4 w-4 text-primary" /> Datos de prueba
          </h3>
          <p className="text-xs text-muted-foreground mb-3">Si hiciste pruebas antes de empezar a usarlo de verdad, borralas acá.</p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Button onClick={limpiarDatosPrueba} disabled={limpiando} variant="destructive" className="gap-2">
              <Trash2 className="h-4 w-4" /> {limpiando ? 'Limpiando...' : 'Limpiar datos de prueba'}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground/70 mt-3">El botón de limpieza borra permanentemente todos los registros y vacía la papelera. Solo para el dueño.</p>
        </div>
      )}

      {/* Info de roles */}
      <div className="mt-6 rounded-2xl border border-border bg-muted/40 p-5">
        <h3 className="font-semibold text-foreground mb-3">Permisos por rol</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-1">
              <Shield className="h-4 w-4 text-foreground" /> Dueño / Admin
            </p>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Acceso total al sistema</li>
              <li>Reportes financieros y márgenes de ganancia</li>
              <li>Cargar productos, precios y listas de proveedores</li>
              <li>Gestión de usuarios y configuración</li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-1">
              <UserIcon className="h-4 w-4 text-muted-foreground" /> Empleado / Operador
            </p>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Cobrar en la caja y en el autocobro</li>
              <li>Ingresar mercadería y dar de baja vencidos</li>
              <li>Cargar gastos y cobrar fiados</li>
              <li>Ver clientes, ventas y stock</li>
              <li>Ver ganancias solo si el dueño lo habilita</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}