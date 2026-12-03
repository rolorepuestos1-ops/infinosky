export const formatCurrency = (value) => {
  const num = Number(value || 0);
  return num.toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
};

export const formatCurrencyDec = (value) => {
  const num = Number(value || 0);
  return num.toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

export const formatDate = (value) => {
  if (!value) return '-';
  try {
    // Las fechas guardadas como "YYYY-MM-DD" (sin hora) se interpretan como UTC,
    // lo que retrocede un día al convertir a zona horaria argentina (GMT-3).
    // Añadimos T00:00:00 para que se interpreten como hora local.
    const v = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? `${value}T00:00:00`
      : value;
    return new Date(v).toLocaleDateString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return value;
  }
};

// Fecha actual (YYYY-MM-DD) en zona horaria de Argentina (America/Argentina/Buenos_Aires, GMT-3).
// No usar toISOString() porque devuelve UTC y adelanta el día después de las 21:00 hs local.
export const todayISO = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export const monthLabel = (periodo) => {
  if (!periodo) return '-';
  const [y, m] = periodo.split('-');
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${meses[Number(m) - 1] || m} ${y}`;
};

// Parsea "AAAA-MM-DD" como fecha local. new Date("AAAA-MM-DD") la interpreta
// como UTC y en Argentina (GMT-3) retrocede un día.
export const parseLocalDate = (value) => {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
};

// Vencimiento de una cuota dentro de su período (AAAA-MM).
// Si el día no existe en ese mes (29, 30 o 31), usa el último día del mes.
export const vencimientoCuota = (periodo, dia) => {
  if (!periodo) return null;
  const [y, m] = String(periodo).split('-').map(Number);
  if (!y || !m) return null;
  const ultimoDia = new Date(y, m, 0).getDate();
  const d = Math.min(Math.max(Number(dia) || 10, 1), ultimoDia);
  return new Date(y, m - 1, d);
};

export const formatVencimiento = (periodo, dia) => {
  const d = vencimientoCuota(periodo, dia);
  if (!d) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
// Kilos con coma decimal: 1.28 -> "1,280" (con punto se leería mil doscientos ochenta)
export const kilos = (n) => Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
