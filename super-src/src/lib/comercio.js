import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';

// Nombre del súper cargado en Configuración (se pide una sola vez)
let pedido = null;
export function nombreComercio() {
  if (!pedido) pedido = base44.entities.Config.list('-created_date', 1).then((r) => r?.[0]?.empresa_nombre || 'el súper').catch(() => { pedido = null; return 'el súper'; });
  return pedido;
}
export function useComercio() {
  const [n, setN] = useState('el súper');
  useEffect(() => { let vivo = true; nombreComercio().then((x) => { if (vivo) setN(x); }); return () => { vivo = false; }; }, []);
  return n;
}
