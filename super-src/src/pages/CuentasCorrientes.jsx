import PageHeader from '@/components/PageHeader';
import CuentaCorrienteSection from '@/components/CuentaCorrienteSection';

export default function CuentasCorrientes() {
  return (
    <div>
      <PageHeader title="Cuentas Corrientes" subtitle="Lo que te deben los clientes (fiado)" />
      <CuentaCorrienteSection />
    </div>
  );
}