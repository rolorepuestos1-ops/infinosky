// Ícono de vaca (cabeza), con el mismo estilo de trazo que el resto de los íconos
export default function IconoVaca({ className = 'h-4 w-4', strokeWidth = 2, ...props }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M6 3.5c0 2.3 1.4 4 3.5 4h5c2.1 0 3.5-1.7 3.5-4" />
      <path d="M8.5 8.5 7 10H4.5L3 8.5" /><path d="M15.5 8.5 17 10h2.5L21 8.5" />
      <path d="M8 8v6" /><path d="M16 8v6" />
      <rect x="7" y="13.5" width="10" height="7" rx="3.5" />
      <path d="M10.5 17h.01" /><path d="M13.5 17h.01" /><path d="M10 11h.01" /><path d="M14 11h.01" />
    </svg>
  );
}
