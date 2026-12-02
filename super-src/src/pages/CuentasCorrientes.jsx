import PageHeader from '@/components/PageHeader';
import CuentaCorrienteSection from '@/components/CuentaCorrienteSection';

export default function CuentasCorrientes() {
  return (
    <div>
      <PageHeader title="Fiado y puntos" subtitle="Lo que deben los clientes, sus puntos y el link para que vean su cuenta" />
      <CuentaCorrienteSection />
    </div>
  );
}