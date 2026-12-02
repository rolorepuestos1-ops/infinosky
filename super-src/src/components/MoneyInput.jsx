import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Formatea un número entero con separadores de miles (puntos, formato ARS).
const formatInt = (n) => {
  const num = Math.trunc(Number(n) || 0);
  if (!num) return '';
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

// Input de moneda: muestra el número con separador de miles y prefijo "$"
// mientras se escribe, y devuelve el valor numérico (entero) al padre vía onChange.
// Fuerza teclado numérico en móviles con inputMode="numeric".
export default function MoneyInput({ value, onChange, ...props }) {
  const [display, setDisplay] = useState(() => formatInt(value));

  useEffect(() => {
    setDisplay(formatInt(value));
  }, [value]);

  const handle = (e) => {
    const digits = (e.target.value || '').replace(/[^\d]/g, '');
    const num = digits ? Number(digits) : 0;
    setDisplay(digits ? formatInt(num) : '');
    onChange(num);
  };

  return (
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none select-none">$</span>
      <Input {...props} inputMode="numeric" value={display} onChange={handle} className={cn('pl-7', props.className)} />
    </div>
  );
}