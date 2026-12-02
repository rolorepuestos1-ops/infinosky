import { Delete } from 'lucide-react';

// Teclado en pantalla para el autocobro (monitores táctiles sin teclado físico). Teclas grandes.
const FILAS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKLÑ', 'ZXCVBNM'];

export default function TecladoPantalla({ onTecla, numerico = false }) {
  const Tecla = ({ v, label, ancho = '' }) => (
    <button type="button" onPointerDown={(e) => { e.preventDefault(); onTecla(v); }}
      className={`h-14 sm:h-16 rounded-xl bg-card border border-border text-xl sm:text-2xl font-semibold active:bg-primary active:text-primary-foreground select-none ${ancho || 'flex-1'}`}>
      {label ?? v}
    </button>
  );
  if (numerico) {
    return (
      <div className="grid grid-cols-3 gap-2 max-w-sm mx-auto w-full">
        {'123456789'.split('').map((n) => <Tecla key={n} v={n} />)}
        <Tecla v="borrar_todo" label="Borrar" />
        <Tecla v="0" />
        <Tecla v="borrar" label={<Delete className="h-6 w-6 mx-auto" />} />
      </div>
    );
  }
  return (
    <div className="space-y-2 w-full max-w-4xl mx-auto">
      {FILAS.map((f) => (
        <div key={f} className="flex gap-1.5 sm:gap-2 justify-center">
          {f.split('').map((c) => <Tecla key={c} v={c.toLowerCase()} label={c} />)}
          {f === 'ZXCVBNM' && <Tecla v="borrar" label={<Delete className="h-6 w-6 mx-auto" />} ancho="flex-[1.6]" />}
        </div>
      ))}
      <div className="flex gap-2">
        <Tecla v="borrar_todo" label="Borrar todo" ancho="flex-[1.5] text-base sm:text-lg" />
        <Tecla v=" " label="Espacio" ancho="flex-[4] text-base sm:text-lg" />
      </div>
    </div>
  );
}

export const aplicarTecla = (texto, v) => (v === 'borrar' ? texto.slice(0, -1) : v === 'borrar_todo' ? '' : texto + v);
