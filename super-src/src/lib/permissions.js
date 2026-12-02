// Permisos de usuario. Por defecto solo el rol admin ve métricas financieras;
// un empleado puede verlas si se le habilita explícitamente `ver_ganancias`.
export const canSeeGanancias = (user) =>
  user?.role === 'admin' || user?.ver_ganancias === true;