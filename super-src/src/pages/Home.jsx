import { useAuth } from '@/lib/AuthContext';
import { useNegocio } from '@/lib/negocioContext';
import PageHeader from '@/components/PageHeader';
import AgenciaPanel from '@/components/home/AgenciaPanel';
import RepuestosPanel from '@/components/home/RepuestosPanel';
import VoiceAssistant from '@/components/VoiceAssistant';

export default function Home() {
  const { user } = useAuth();
  const { negocio } = useNegocio();
  const isRepuestos = negocio === 'repuestos';

  return (
    <div>
      <PageHeader
        title="Hola"
        subtitle={isRepuestos ? 'Panel de la Casa de Repuestos' : 'Panel de la Agencia de Autos'}
      />

      {isRepuestos ? <RepuestosPanel /> : <AgenciaPanel />}

      {!isRepuestos && <VoiceAssistant />}
    </div>
  );
}