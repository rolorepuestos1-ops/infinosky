import { Link, useLocation, Outlet, useNavigate } from 'react-router-dom';
import IconoVaca from '@/components/IconoVaca';
import { useAuth } from '@/lib/AuthContext';
import {
  LayoutDashboard, Users, ShoppingCart,
  ReceiptText, Calculator, Settings, LogOut, Menu, X, Package, History, Landmark, NotebookPen,
  BookText, FileSpreadsheet, TrendingDown, Trash2, ScanLine, QrCode, ScanFace, ShieldCheck, Beef, CalendarClock, Truck, Tag, ClipboardCheck, ShoppingBag, UtensilsCrossed, ChefHat, BookOpen, FlaskConical, FileOutput, Boxes, PackagePlus, Recycle, ScanSearch, FileStack, Sprout, CloudRain, Warehouse, Wallet, Map as MapIcon, PlusCircle, ListTodo, Handshake, Home, ClipboardList } from 'lucide-react';
import { useEffect, useState } from 'react';
import ChatAssistant from '@/components/ChatAssistant';
import SelectorSucursal from '@/components/SelectorSucursal';

import { LOGO, logoOnError } from '@/lib/logo';
import { marca, nombreSistema } from '@/lib/rubro';
import { BotonInstalar, Campana } from '@/components/BarraAvisos';

// Menú del supermercado: lo del día a día arriba, lo administrativo (solo el dueño) abajo
const navItems = [
  { to: '/', label: 'Panel', icon: LayoutDashboard, roles: ['admin', 'user'] },
  { to: '/caja-rapida', label: 'Caja', icon: ScanLine, roles: ['admin', 'user'] },
  { to: '/pedidos', label: 'Pedidos online', icon: ShoppingBag, roles: ['admin', 'user'] },
  { to: '/productos', label: 'Productos y stock', corto: 'Productos', icon: Package, roles: ['admin', 'user'] },
  { to: '/vencimientos', label: 'Vencimientos', icon: CalendarClock, roles: ['admin', 'user'] },
  { to: '/control-stock', label: 'Control de stock', icon: ClipboardCheck, roles: ['admin', 'user'] },
  { to: '/cuentas-corrientes', label: 'Fiado y puntos', corto: 'Fiado', icon: NotebookPen, roles: ['admin', 'user'] },
  { to: '/ventas', label: 'Ventas', icon: ShoppingCart, roles: ['admin', 'user'] },
  { to: '/carniceria', label: 'Carnicería', icon: Beef, roles: ['admin', 'user'] },
  { to: '/caja', label: 'Cierre de caja', icon: Calculator, roles: ['admin', 'user'] },
  { to: '/gastos', label: 'Gastos', icon: TrendingDown, roles: ['admin', 'user'] },
  { to: '/proveedores', label: 'Proveedores y compras', icon: Truck, roles: ['admin'] },
  { to: '/promociones', label: 'Promociones', icon: Tag, roles: ['admin'] },
  { to: '/autocobro', label: 'Autocobro', icon: QrCode, roles: ['admin', 'user'] },
  { to: '/clientes-autocobro', label: 'Clientes autocobro', icon: ScanFace, roles: ['admin', 'user'] },
  { to: '/seguridad-autocobro', label: 'Seguridad autocobro', icon: ShieldCheck, roles: ['admin'] },
  { to: '/cheques', label: 'Cheques', icon: Landmark, roles: ['admin'] },
  { to: '/libro-compras', label: 'Libro de Compras', icon: BookText, roles: ['admin'] },
  { to: '/comprobantes', label: 'Comprobantes', icon: ReceiptText, roles: ['admin'] },
  { to: '/libro-iva', label: 'Libro de IVA', icon: FileSpreadsheet, roles: ['admin'] },
  { to: '/auditoria', label: 'Auditoría', icon: History, roles: ['admin'] },
  { to: '/eliminados', label: 'Eliminados', icon: Trash2, roles: ['admin'] },
  { to: '/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'] },
];
// Barra de abajo en el celular: lo de todos los días
const BARRA = ['/caja-rapida', '/productos', '/vencimientos', '/cuentas-corrientes', '/'];
// Bar / restaurante: mesas, cocina y carta arriba; lo propio del súper (autocobro, carnicería…) no se muestra
const NAV_GASTRO = [
  { to: '/mesas', label: 'Mesas', icon: UtensilsCrossed, roles: ['admin', 'user'] },
  { to: '/cocina', label: 'Cocina y barra', corto: 'Cocina', icon: ChefHat, roles: ['admin', 'user'] },
  { to: '/carta-recetas', label: 'Carta y recetas', corto: 'Carta', icon: BookOpen, roles: ['admin', 'user'] },
];
const OCULTO_GASTRO = ['/autocobro', '/clientes-autocobro', '/seguridad-autocobro', '/carniceria', '/vencimientos'];
const BARRA_GASTRO = ['/mesas', '/cocina', '/caja-rapida', '/carta-recetas', '/'];
// Depósito de agroquímicos: solo lo del depósito, más usuarios y auditoría
const NAV_AGRO = [
  { to: '/agro', label: 'Panel', icon: FlaskConical, roles: ['admin', 'user'] },
  { to: '/agro/remito', label: 'Nuevo remito', corto: 'Remito', icon: FileOutput, roles: ['admin', 'user'] },
  { to: '/agro/remitos', label: 'Remitos emitidos', corto: 'Remitos', icon: FileStack, roles: ['admin', 'user'] },
  { to: '/agro/stock', label: 'Stock por lote', corto: 'Stock', icon: Boxes, roles: ['admin', 'user'] },
  { to: '/agro/ingreso', label: 'Ingreso de mercadería', corto: 'Ingreso', icon: PackagePlus, roles: ['admin', 'user'] },
  { to: '/agro/productos', label: 'Productos', icon: Package, roles: ['admin', 'user'] },
  { to: '/agro/envases', label: 'Envases vacíos', icon: Recycle, roles: ['admin', 'user'] },
  { to: '/agro/trazabilidad', label: 'Buscar un lote', icon: ScanSearch, roles: ['admin', 'user'] },
  { to: '/auditoria', label: 'Auditoría', icon: History, roles: ['admin'] },
  { to: '/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'] },
];
const BARRA_AGRO = ['/agro', '/agro/remito', '/agro/stock', '/agro/remitos', '/agro/ingreso'];
// Libreta de campo (productor)
const NAV_CAMPO = [
  { to: '/campo', label: 'Inicio', icon: Sprout, roles: ['admin', 'user'] },
  { to: '/campo/nuevo', label: 'Anotar', icon: PlusCircle, roles: ['admin', 'user'] },
  { to: '/campo/lotes', label: 'Campos y lotes', corto: 'Lotes', icon: MapIcon, roles: ['admin', 'user'] },
  { to: '/campo/hacienda', label: 'Hacienda', icon: IconoVaca, roles: ['admin', 'user'] },
  { to: '/campo/lluvias', label: 'Lluvias', icon: CloudRain, roles: ['admin', 'user'] },
  { to: '/campo/tareas', label: 'Para hacer', icon: ListTodo, roles: ['admin', 'user'] },
  { to: '/campo/clientes', label: 'Clientes', icon: Handshake, roles: ['admin'] },
  { to: '/campo/galpon', label: 'Galpón', icon: Warehouse, roles: ['admin', 'user'] },
  { to: '/campo/plata', label: 'Plata', icon: Wallet, roles: ['admin'] },
  { to: '/auditoria', label: 'Auditoría', icon: History, roles: ['admin'] },
  { to: '/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'] },
];
const BARRA_CAMPO = ['/campo', '/campo/nuevo', '/campo/lotes', '/campo/hacienda', '/campo/lluvias'];
// Compras y coordinación (empresas de cualquier rubro)
const NAV_COMPRAS = [
  { to: '/compras', label: 'Inicio', icon: Home, roles: ['admin', 'user'] },
  { to: '/compras/pedidos', label: 'Pedidos', icon: ClipboardList, roles: ['admin', 'user'] },
  { to: '/compras/compras', label: 'Compras', icon: ShoppingCart, roles: ['admin', 'user'] },
  { to: '/auditoria', label: 'Auditoría', icon: History, roles: ['admin'] },
  { to: '/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'] },
];
const BARRA_COMPRAS = ['/compras', '/compras/pedidos', '/compras/compras'];


export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const role = user?.role || 'user';
  // El usuario "Pantalla de autocobro" solo puede estar en el autocobro
  useEffect(() => { if (role === 'kiosco') navigate('/autocobro', { replace: true }); }, [role, location.pathname]);
  // Instalación de agroquímicos: solo sus pantallas (más configuración y auditoría)
  const raizRubro = { agro: '/agro', campo: '/campo', compras: '/compras' }[user?.rubro];
  const soloAgro = !!raizRubro && !location.pathname.startsWith(raizRubro) && !['/configuracion', '/auditoria'].includes(location.pathname);
  useEffect(() => { if (soloAgro) navigate(raizRubro, { replace: true }); }, [soloAgro]);
  // Si un empleado entra por link a una pantalla del dueño, vuelve al panel (el servidor igual le niega los datos)
  const itRuta = navItems.find((i) => i.to !== '/' && location.pathname.startsWith(i.to));
  const prohibida = !!(itRuta && role !== 'kiosco' && !itRuta.roles.includes(role));
  useEffect(() => { if (prohibida) navigate('/', { replace: true }); }, [prohibida]);
  if (role === 'kiosco') return null;
  const isAdmin = role === 'admin';
  const gastro = user?.rubro === 'gastro';
  const agro = user?.rubro === 'agro';
  const campo = user?.rubro === 'campo';
  const compras = user?.rubro === 'compras';
  const todos = compras ? NAV_COMPRAS : campo ? NAV_CAMPO : agro ? NAV_AGRO : gastro ? [navItems[0], ...NAV_GASTRO, ...navItems.slice(1).filter((i) => !OCULTO_GASTRO.includes(i.to))] : navItems;
  const items = todos.filter((i) => i.roles.includes(role));
  const barra = compras ? BARRA_COMPRAS : campo ? BARRA_CAMPO : agro ? BARRA_AGRO : gastro ? BARRA_GASTRO : BARRA;

  const handleLogout = () => {
    logout(false);
    navigate('/login');
  };

  const NavList = ({ onNavigate }) => (
    <nav className="flex flex-col gap-1 px-3">
      {items.map((item) => {
        const active = location.pathname === item.to;
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 flex-col border-r border-border bg-card">
        <div className="flex items-center px-5 h-20 border-b border-border">
          <img src={LOGO} onError={logoOnError} alt={marca()} className="h-14 w-auto object-contain" />
          {nombreSistema() && <span className="ml-3 text-xl font-bold tracking-tight text-foreground">{nombreSistema()}</span>}
          <div className="ml-auto flex items-center gap-1"><BotonInstalar /><Campana /></div>
        </div>
        <div className="px-4 pt-3 empty:hidden"><SelectorSucursal esAdmin={isAdmin} /></div>
        <div className="flex-1 overflow-y-auto py-4">
          <NavList />
        </div>
        <div className="border-t border-border p-3">
          <div className="flex items-center gap-3 px-3 py-2 mb-1">
            <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary">
              {(user?.full_name || user?.email || '?').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">{user?.full_name || user?.email}</p>
              <p className="text-[11px] text-muted-foreground capitalize">{isAdmin ? 'Dueño / Admin' : 'Empleado'}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground w-full transition-colors"
          >
            <LogOut className="h-5 w-5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-16 border-b border-border bg-card">
        <div className="flex items-center">
          <img src={LOGO} onError={logoOnError} alt={marca()} className="h-11 w-auto object-contain" />
          {nombreSistema() && <span className="ml-3 text-lg font-bold tracking-tight text-foreground">{nombreSistema()}</span>}
        </div>
        <div className="flex-1 flex justify-end items-center gap-1 px-1 min-w-0"><BotonInstalar /><SelectorSucursal esAdmin={isAdmin} compacto /><Campana /></div>
        <button
          onClick={() => setMobileOpen(true)}
          className="p-2 rounded-lg hover:bg-muted"
        >
          <Menu className="h-5 w-5 text-foreground" />
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[80%] bg-card h-full flex flex-col animate-in slide-in-from-left">
            <div className="flex items-center justify-between px-5 h-14 border-b border-border">
              <span className="font-bold text-foreground">Menú</span>
              <button onClick={() => setMobileOpen(false)} className="p-2 rounded-lg hover:bg-muted">
                <X className="h-5 w-5 text-foreground" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-4">
              <NavList onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="border-t border-border p-3">
              <button
                onClick={handleLogout}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground w-full"
              >
                <LogOut className="h-5 w-5" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile bottom nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card border-t border-border flex justify-around px-1 py-1.5">
        {barra.map((to) => items.find((i) => i.to === to)).filter(Boolean).map((item) => {
          const active = location.pathname === item.to;
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
                active ? 'text-primary' : 'text-muted-foreground'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.corto || item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Main content */}
      <main className="lg:pl-64 pb-28 lg:pb-0 min-h-screen">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {user?.soporte_vence && (
            <div className="mb-4 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-sm text-sky-300">
              Estás con el acceso temporal de soporte técnico hasta el {new Date(user.soporte_vence).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}. Todo queda registrado para el dueño.
            </div>
          )}
          {user?.soporte_activo_hasta && new Date(user.soporte_activo_hasta) > new Date() && location.pathname !== '/configuracion' && (
            <Link to="/configuracion" className="mb-4 block rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
              El soporte técnico tiene acceso hasta el {new Date(user.soporte_activo_hasta).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}. Tocá acá para ver qué hizo o cortarlo.
            </Link>
          )}
          <div>
            {prohibida || soloAgro ? null : <Outlet />}
          </div>
        </div>
      </main>

      {/* En la caja el asistente no va: taparía el total a cobrar */}
      {!['/caja-rapida', '/mesas', '/cocina'].includes(location.pathname) && !['agro', 'campo', 'compras'].includes(user?.rubro) && <ChatAssistant />}
    </div>
  );
}