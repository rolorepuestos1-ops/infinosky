import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { exportToCSV } from '@/lib/export';

export default function ExportButton({ filename, columns, rows, label = 'Exportar a Excel' }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-2"
      onClick={() => exportToCSV(filename, columns, rows)}
      disabled={!rows || rows.length === 0}
    >
      <Download className="h-4 w-4" /> {label}
    </Button>
  );
}