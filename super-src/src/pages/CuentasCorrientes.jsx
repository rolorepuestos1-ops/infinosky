import PageHeader from '@/components/PageHeader';
import CuentaCorrienteSection from '@/components/CuentaCorrienteSection';

export default function CuentasCorrientes() {
  return (
    <div>
      <PageHeader title="Cuentas Corrientes" subtitle="Fiados de la Casa de Repuestos" />
      <CuentaCorrienteSection />
    </div>
  );
}