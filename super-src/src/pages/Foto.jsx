import { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import PageHeader from '@/components/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Video, Car, Bike, ChevronRight, Globe } from 'lucide-react';
import VideoVehiculoDialog from '@/components/VideoVehiculoDialog';
import { kmTexto } from '@/lib/videoAuto';

const RAPIDO = {}; // video rápido: sin vehículo cargado (los datos se completan si querés)

// super.infinosky.com/foto — acceso directo para filmar y publicar el video de cada vehículo
export default function Foto() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [vehiculos, setVehiculos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [buscar, setBuscar] = useState('');
  const [elegido, setElegido] = useState(null); // 'rapido' | id de vehículo | null

  const cargar = async () => {
    try {
      const l = await base44.entities.Vehiculo.list('-created_date', 20000);
      setVehiculos(l.filter((v) => v.estado !== 'vendido'));
    } catch (e) { console.error(e); }
    finally { setCargando(false); }
  };
  useEffect(() => { cargar(); }, []);

  const q = buscar.trim().toLowerCase();
  const lista = vehiculos
    .filter((v) => !q || `${v.marca} ${v.modelo} ${v.patente} ${v.anio}`.toLowerCase().includes(q))
    // primero los que todavía no tienen video
    .sort((a, b) => Number(!!(a.video_url && a.video_publicado)) - Number(!!(b.video_url && b.video_publicado)));
  const conVideo = vehiculos.filter((v) => v.video_url && v.video_publicado).length;
  const vehiculo = elegido === 'rapido' ? RAPIDO : elegido ? vehiculos.find((v) => v.id === elegido) : null;

  return (
    <div>
      <PageHeader
        title="Video de vehículos"
        subtitle={`${conVideo} de ${vehiculos.length} con video publicado`}
        action={
          <a href="/autos/" target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary px-3 py-2 rounded-lg border border-primary/40 hover:bg-primary/10">
            <Globe className="h-4 w-4" /> Ver página
          </a>
        }
      />

      <Button onClick={() => setElegido('rapido')} className="w-full h-14 text-base gap-2 mb-1">
        <Video className="h-5 w-5" /> Hacer un video
      </Button>
      <p className="text-xs text-muted-foreground text-center mb-4">No hace falta cargar el vehículo: los datos los ponés después si querés.</p>

      {(vehiculos.length > 0 || cargando) && (
        <>
          <p className="text-sm font-medium text-foreground mb-2">O elegí uno del stock</p>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/70" />
            <Input placeholder="Buscar por marca, modelo o patente..." value={buscar} onChange={(e) => setBuscar(e.target.value)} className="pl-9 h-11" />
          </div>
        </>
      )}

      {cargando ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-primary rounded-full animate-spin" />
        </div>
      ) : vehiculos.length > 0 && lista.length === 0 ? (
        <div className="text-center py-10 text-muted-foreground/70">
          <Car className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p className="text-sm">No hay vehículos con esa búsqueda</p>
        </div>
      ) : (
        <div className="space-y-2">
          {lista.map((v) => {
            const publicado = v.video_url && v.video_publicado;
            const Icono = v.tipo === 'moto' ? Bike : Car;
            const nombre = `${v.marca || ''} ${v.modelo || ''}`.trim();
            return (
              <button
                key={v.id}
                onClick={() => setElegido(v.id)}
                className="w-full text-left rounded-2xl border border-border bg-card p-3 flex items-center gap-3 active:scale-[0.99] transition"
              >
                {v.video_portada ? (
                  <img src={v.video_portada} alt="" className="w-12 h-16 rounded-lg object-cover shrink-0 bg-muted" />
                ) : (
                  <span className="w-12 h-16 rounded-lg bg-muted flex items-center justify-center shrink-0"><Icono className="h-6 w-6 text-muted-foreground" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <p className={`font-semibold truncate ${nombre ? 'text-foreground' : 'text-amber-400'}`}>{nombre || 'Sin datos · tocá para completar'}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {[v.anio, v.patente, kmTexto(v.kilometros)].filter(Boolean).join(' · ')}
                  </p>
                  <p className={`text-xs mt-1 font-medium flex items-center gap-1 ${publicado ? 'text-emerald-400' : 'text-amber-400'}`}>
                    <Video className="h-3.5 w-3.5" /> {publicado ? 'Video publicado' : 'Sin video'}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      <VideoVehiculoDialog
        vehiculo={vehiculo}
        open={!!vehiculo}
        onOpenChange={(o) => { if (!o) setElegido(null); }}
        isAdmin={isAdmin}
        onGuardado={async (id) => { await cargar(); if (id) setElegido(id); }}
      />
    </div>
  );
}
