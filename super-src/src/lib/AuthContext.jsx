import { fijarRubro } from '@/lib/rubro';
import React, { createContext, useState, useContext, useEffect } from 'react';
import { base44 } from '@/api/base44Client';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const checkUserAuth = async () => {
    setIsLoadingAuth(true);
    setAuthError(null);
    try {
      const currentUser = await base44.auth.me();
      fijarRubro(currentUser?.rubro); setUser(currentUser);
      setIsAuthenticated(true);
      try { localStorage.setItem('nf_usuario', JSON.stringify(currentUser)); } catch { /* */ }
    } catch (error) {
      // Sin internet: se sigue con el último usuario que entró en este equipo (la caja puede cobrar igual)
      let guardado = null;
      if (!error.status) { try { guardado = JSON.parse(localStorage.getItem('nf_usuario') || 'null'); } catch { /* */ } }
      if (guardado) { fijarRubro(guardado.rubro); setUser(guardado); setIsAuthenticated(true); return; }
      setUser(null);
      setIsAuthenticated(false);
      if (error.status && error.status !== 401) {
        setAuthError({ type: 'unknown', message: error.message });
      }
    } finally {
      setIsLoadingAuth(false);
      setAuthChecked(true);
    }
  };

  useEffect(() => { checkUserAuth(); }, []);

  const logout = (shouldRedirect = true) => {
    try { localStorage.removeItem('nf_usuario'); } catch { /* */ }
    setUser(null);
    setIsAuthenticated(false);
    base44.auth.logout(shouldRedirect ? '/login' : undefined);
  };

  const navigateToLogin = () => base44.auth.redirectToLogin();

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings: false,
      authError,
      appPublicSettings: null,
      authChecked,
      logout,
      navigateToLogin,
      checkUserAuth,
      actualizarUsuario: (cambios) => { if (cambios.rubro) fijarRubro(cambios.rubro); setUser((u) => (u ? { ...u, ...cambios } : u)); },
      checkAppState: checkUserAuth,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
