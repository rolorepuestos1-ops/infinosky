import { createContext, useContext } from 'react';

// Infinosky Super: un solo negocio (stock de productos). Se mantiene la misma interfaz
// para que las pantallas heredadas funcionen sin cambios.
const NegocioContext = createContext(null);

export function NegocioProvider({ children }) {
  const valor = { negocio: 'repuestos', setNegocio: () => {}, toggle: () => {} };
  return <NegocioContext.Provider value={valor}>{children}</NegocioContext.Provider>;
}

export const useNegocio = () => useContext(NegocioContext);
