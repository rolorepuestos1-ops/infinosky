import { useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Download, Upload, ShieldCheck, Loader2 } from 'lucide-react';

const ENTIDADES = [
  'Cliente', 'Vehiculo', 'Venta', 'Cuota', 'Comprobante', 'Movimiento', 'Cheque',
  'CuentaCorriente', 'Repuesto', 'SalidaRepuesto', 'Config', 'Eliminado',
];

// Copia de seguridad completa (solo el dueño):
//  - Descargar: baja TODOS los datos en un archivo .json para guardar en el mail o un pendrive.
//  - Restaurar: vuelve a cargar una copia, o trae los datos exportados desde Base44.
//    Conserva los códigos internos, así las cuotas siguen vinculadas a su venta y cliente.
export default function CopiaSeguridadCard() {
  const [trabajando, setTrabajando] = useState('');
  const fileRef = useRef(null);

  const descargar = async () => {
    setTrabajando('Preparando copia...');
    try {
      const datos = {};
      for (const e of ENTIDADES) {
        datos[e] = await base44.entities[e].list('created_date', 100000);
      }
      const doc = { app: 'Infinosky Super', version: 1, generado: new Date().toISOString(), datos };
      const blob = new Blob([JSON.stringify(doc)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `copia-nf-automotores-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      alert('Error al generar la copia: ' + e.message);
    } finally {
      setTrabajando('');
    }
  };

  const restaurar = async (file) => {
    if (!file) return;
    let doc;
    try {
      doc = JSON.parse(await file.text());
    } catch (e) {
      alert('El archivo no es una copia válida (.json).');
      return;
    }
    const datos = doc?.datos || doc;
    const encontradas = ENTIDADES.filter((e) => Array.isArray(datos?.[e]) && datos[e].length);
    if (!encontradas.length) { alert('El archivo no tiene datos para cargar.'); return; }
    const resumen = encontradas.map((e) => `• ${e}: ${datos[e].length}`).join('\n');
    if (!confirm(`Se van a cargar estos datos:\n\n${resumen}\n\nLos registros que ya existan se actualizan; no se borra nada. ¿Continuar?`)) return;

    let nuevos = 0; let actualizados = 0;
    try {
      for (const e of encontradas) {
        const items = datos[e];
        for (let i = 0; i < items.length; i += 200) {
          setTrabajando(`Cargando ${e} (${Math.min(i + 200, items.length)}/${items.length})...`);
          const r = await base44.importar(e, items.slice(i, i + 200));
          nuevos += r.nuevos || 0;
          actualizados += r.actualizados || 0;
        }
      }
      alert(`✅ Listo. ${nuevos} registros nuevos y ${actualizados} actualizados.`);
      window.location.reload();
    } catch (e) {
      alert('Error al restaurar: ' + e.message);
    } finally {
      setTrabajando('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <h3 className="font-semibold text-foreground flex items-center gap-2 mb-1">
        <ShieldCheck className="h-4 w-4 text-emerald-500" /> Copia de seguridad
      </h3>
      <p className="text-xs text-muted-foreground mb-4">
        Descargá una copia de todos los datos una vez por semana y guardala en tu mail o un pendrive.
        Con "Restaurar" también podés traer los datos que exportaste de Base44.
      </p>
      <div className="flex flex-col sm:flex-row gap-2">
        <Button onClick={descargar} disabled={!!trabajando} className="gap-2 flex-1">
          <Download className="h-4 w-4" /> Descargar copia
        </Button>
        <Button onClick={() => fileRef.current?.click()} disabled={!!trabajando} variant="outline" className="gap-2 flex-1">
          <Upload className="h-4 w-4" /> Restaurar copia
        </Button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => restaurar(e.target.files?.[0])} />
      </div>
      {trabajando && (
        <p className="text-xs text-muted-foreground mt-3 flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {trabajando}
        </p>
      )}
    </div>
  );
}
