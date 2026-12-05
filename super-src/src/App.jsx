import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import Layout from '@/components/Layout';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import Home from '@/pages/Home';
import AgroPanel from '@/pages/agro/AgroPanel';
import CampoInicio from '@/pages/campo/CampoInicio';
import CampoRegistrar from '@/pages/campo/CampoRegistrar';
import CampoTareas from '@/pages/campo/CampoTareas';
import CampoClientes from '@/pages/campo/CampoClientes';
import ComprasInicio from '@/pages/compras/ComprasInicio';
import ComprasPedidos from '@/pages/compras/ComprasPedidos';
import ComprasCompras from '@/pages/compras/ComprasCompras';
import { CampoLotes, CampoHacienda, CampoLluvias, CampoGalpon, CampoPlata } from '@/pages/campo/CampoPaginas';
import AgroRemitoNuevo from '@/pages/agro/AgroRemitoNuevo';
import { AgroStock, AgroRemitos, AgroIngreso, AgroProductos, AgroEnvases, AgroTraza } from '@/pages/agro/AgroPaginas';
import VentasRepuestos from '@/pages/VentasRepuestos';
import Comprobantes from '@/pages/Comprobantes';
import Repuestos from '@/pages/Repuestos';
import Caja from '@/pages/Caja';
import CajaRapida from '@/pages/CajaRapida';
import ClientesAutocobro from '@/pages/ClientesAutocobro';
import SeguridadAutocobro from '@/pages/SeguridadAutocobro';
import Carniceria from '@/pages/Carniceria';
import MiCuenta from '@/pages/MiCuenta';
import Vencimientos from '@/pages/Vencimientos';
import Proveedores from '@/pages/Proveedores';
import Promociones from '@/pages/Promociones';
import ControlStock from '@/pages/ControlStock';
import PantallaOfertas from '@/pages/PantallaOfertas';
import Mesas from '@/pages/Mesas';
import Cocina from '@/pages/Cocina';
import CartaRecetas from '@/pages/CartaRecetas';
import CartaPublica from '@/pages/CartaPublica';
import Tienda from '@/pages/Tienda';
import TiendaPedido from '@/pages/TiendaPedido';
import PedidosOnline from '@/pages/PedidosOnline';
import Autocobro from '@/pages/Autocobro';
import Auditoria from '@/pages/Auditoria';
import Configuracion from '@/pages/Configuracion';
import Cheques from '@/pages/Cheques';
import CuentasCorrientes from '@/pages/CuentasCorrientes';
import LibroCompras from '@/pages/LibroCompras';
import LibroIVA from '@/pages/LibroIVA';
import Gastos from '@/pages/Gastos';
import Eliminados from '@/pages/Eliminados';
import RegistroInvitado from '@/pages/RegistroInvitado';
import { NegocioProvider } from '@/lib/negocioContext';

// Sin sesión: al login, y después de entrar vuelve a la pantalla que se abrió (ej: /foto)
const IrAlLogin = () => {
  const l = useLocation();
  const destino = l.pathname + l.search;
  return <Navigate to={destino !== '/' ? `/login?returnTo=${encodeURIComponent(destino)}` : '/login'} replace />;
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      // Redirect to login automatically
      navigateToLogin();
      return null;
    }
  }

  // Render the main app
  return (
    <NegocioProvider>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/registro-invitado" element={<RegistroInvitado />} />
      <Route path="/mi-cuenta" element={<MiCuenta />} />
      <Route path="/tv" element={<PantallaOfertas />} />
      <Route path="/carta" element={<CartaPublica />} />
      <Route path="/tienda" element={<Tienda />} />
      <Route path="/tienda/pedido" element={<TiendaPedido />} />
      <Route element={<ProtectedRoute unauthenticatedElement={<IrAlLogin />} />}>
        <Route path="/autocobro" element={<Autocobro />} />
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/ventas-repuestos" element={<Navigate to="/ventas" replace />} />
          <Route path="/repuestos" element={<Navigate to="/productos" replace />} />
          <Route path="/clientes" element={<Navigate to="/cuentas-corrientes" replace />} />
          <Route path="/ventas" element={<VentasRepuestos />} />
          <Route path="/comprobantes" element={<Comprobantes />} />
          <Route path="/cheques" element={<Cheques />} />
          <Route path="/cuentas-corrientes" element={<CuentasCorrientes />} />
          <Route path="/libro-compras" element={<LibroCompras />} />
          <Route path="/libro-iva" element={<LibroIVA />} />
          <Route path="/productos" element={<Repuestos />} />
          <Route path="/caja" element={<Caja />} />
          <Route path="/caja-rapida" element={<CajaRapida />} />
          <Route path="/clientes-autocobro" element={<ClientesAutocobro />} />
          <Route path="/seguridad-autocobro" element={<SeguridadAutocobro />} />
          <Route path="/carniceria" element={<Carniceria />} />
          <Route path="/vencimientos" element={<Vencimientos />} />
          <Route path="/proveedores" element={<Proveedores />} />
          <Route path="/promociones" element={<Promociones />} />
          <Route path="/control-stock" element={<ControlStock />} />
          <Route path="/pedidos" element={<PedidosOnline />} />
          <Route path="/gastos" element={<Gastos />} />
          <Route path="/eliminados" element={<Eliminados />} />
          <Route path="/auditoria" element={<Auditoria />} />
          <Route path="/campo" element={<CampoInicio />} />
          <Route path="/campo/nuevo" element={<CampoRegistrar />} />
          <Route path="/campo/lotes" element={<CampoLotes />} />
          <Route path="/campo/hacienda" element={<CampoHacienda />} />
          <Route path="/campo/lluvias" element={<CampoLluvias />} />
          <Route path="/campo/galpon" element={<CampoGalpon />} />
          <Route path="/campo/plata" element={<CampoPlata />} />
          <Route path="/campo/tareas" element={<CampoTareas />} />
          <Route path="/campo/clientes" element={<CampoClientes />} />
          <Route path="/compras" element={<ComprasInicio />} />
          <Route path="/compras/pedidos" element={<ComprasPedidos />} />
          <Route path="/compras/compras" element={<ComprasCompras />} />
          <Route path="/agro" element={<AgroPanel />} />
          <Route path="/agro/remito" element={<AgroRemitoNuevo />} />
          <Route path="/agro/remitos" element={<AgroRemitos />} />
          <Route path="/agro/stock" element={<AgroStock />} />
          <Route path="/agro/ingreso" element={<AgroIngreso />} />
          <Route path="/agro/productos" element={<AgroProductos />} />
          <Route path="/agro/envases" element={<AgroEnvases />} />
          <Route path="/agro/trazabilidad" element={<AgroTraza />} />
          <Route path="/mesas" element={<Mesas />} />
          <Route path="/cocina" element={<Cocina />} />
          <Route path="/carta-recetas" element={<CartaRecetas />} />
          <Route path="/configuracion" element={<Configuracion />} />
        </Route>
      </Route>
      <Route path="*" element={<PageNotFound />} />
    </Routes>
    </NegocioProvider>
  );
};


function App() {

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <ScrollToTop />
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App