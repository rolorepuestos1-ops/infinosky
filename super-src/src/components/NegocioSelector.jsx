import { useNegocio } from '@/lib/negocioContext';
import { Car, Wrench } from 'lucide-react';

export default function NegocioSelector() {
  const { negocio, setNegocio } = useNegocio();

  const base = 'flex items-center justify-center gap-2.5 py-3 rounded-xl text-sm sm:text-base font-bold tracking-wide transition-colors';
  const active = 'bg-primary text-primary-foreground shadow-md shadow-primary/30';
  const inactive = 'text-muted-foreground hover:bg-muted hover:text-foreground';

  return (
    <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-card border border-border">
      <button
        onClick={() => setNegocio('agencia')}
        className={`${base} ${negocio === 'agencia' ? active : inactive}`}
      >
        <Car className="h-5 w-5" />
        <span>AGENCIA DE AUTOS</span>
      </button>
      <button
        onClick={() => setNegocio('repuestos')}
        className={`${base} ${negocio === 'repuestos' ? active : inactive}`}
      >
        <Wrench className="h-5 w-5" />
        <span>CASA DE REPUESTOS</span>
      </button>
    </div>
  );
}