import PageHeader from '@/components/PageHeader';
import RepuestosPanel from '@/components/home/RepuestosPanel';

export default function Home() {
  return (
    <div>
      <PageHeader title="Hola" subtitle="Cómo viene el negocio" />
      <RepuestosPanel />
    </div>
  );
}
