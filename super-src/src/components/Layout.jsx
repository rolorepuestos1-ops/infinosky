import { Link, useLocation, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import {
  LayoutDashboard, Users, Car, ShoppingCart, Wallet,
  ReceiptText, Calculator, Settings, LogOut, Menu, X, Package, History, Landmark, NotebookPen,
  BookText, FileSpreadsheet, TrendingDown, Trash2, Video, ScanLine, QrCode } from 'lucide-react';
import { useState } from 'react';
import ChatAssistant from '@/components/ChatAssistant';
import { useNegocio } from '@/lib/negocioContext';

import { LOGO, logoOnError } from '@/lib/logo';

const navItems = [
  { to: '/caja-rapida', label: 'Caja', icon: ScanLine, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/autocobro', label: 'Autocobro', icon: QrCode, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/', label: 'Panel', icon: LayoutDashboard, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/clientes', label: 'Clientes', icon: Users, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/vehiculos', label: 'Stock', icon: Car, roles: ['admin', 'user'], negocio: 'agencia' },
  { to: '/foto', label: 'Videos', icon: Video, roles: ['admin', 'user'], negocio: 'agencia' },
  { to: '/repuestos', label: 'Productos', icon: Package, roles: ['admin', 'user'], negocio: 'repuestos' },
  { to: '/ventas-repuestos', label: 'Ventas', icon: ShoppingCart, roles: ['admin', 'user'], negocio: 'repuestos' },
  { to: '/cuentas-corrientes', label: 'Cuentas Corrientes', icon: NotebookPen, roles: ['admin', 'user'], negocio: 'repuestos' },
  { to: '/libro-compras', label: 'Libro de Compras', icon: BookText, roles: ['admin'], negocio: 'repuestos' },
  { to: '/ventas', label: 'Ventas', icon: ShoppingCart, roles: ['admin', 'user'], negocio: 'agencia' },
  { to: '/cuotas', label: 'Cuotas', icon: Wallet, roles: ['admin', 'user'], negocio: 'agencia' },
  { to: '/comprobantes', label: 'Comprobantes', icon: ReceiptText, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/libro-iva', label: 'Libro de IVA', icon: FileSpreadsheet, roles: ['admin'], negocio: 'ambos' },
  { to: '/cheques', label: 'Cheques', icon: Landmark, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/caja', label: 'Cierre de caja', icon: Calculator, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/gastos', label: 'Gastos', icon: TrendingDown, roles: ['admin', 'user'], negocio: 'ambos' },
  { to: '/auditoria', label: 'Auditoría', icon: History, roles: ['admin'], negocio: 'ambos' },
  { to: '/eliminados', label: 'Eliminados', icon: Trash2, roles: ['admin'], negocio: 'ambos' },
  { to: '/configuracion', label: 'Configuración', icon: Settings, roles: ['admin'], negocio: 'ambos' },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const role = user?.role || 'user';
  const isAdmin = role === 'admin';
  const { negocio } = useNegocio();
  const items = navItems.filter((i) => i.roles.includes(role) && (i.negocio === 'ambos' || i.negocio === negocio));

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
          <img src={LOGO} onError={logoOnError} alt="Infinosky Super" className="h-14 w-auto object-contain" />
        </div>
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
          <img src={LOGO} onError={logoOnError} alt="Infinosky Super" className="h-11 w-auto object-contain" />
        </div>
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
        {items.slice(0, 5).map((item) => {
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
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Main content */}
      <main className="lg:pl-64 pb-20 lg:pb-0 min-h-screen">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div>
            <Outlet />
          </div>
        </div>
      </main>

      <ChatAssistant />
    </div>
  );
}