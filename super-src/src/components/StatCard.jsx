export default function StatCard({ label, value, hint, tone = 'default' }) {
  const tones = {
    default: 'text-foreground',
    positive: 'text-emerald-400',
    negative: 'text-rose-400',
    accent: 'text-primary',
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</p>
      <p className={`text-2xl font-bold mt-1.5 ${tones[tone]}`}>{value}</p>
      {hint && <p className="text-xs text-muted-foreground/70 mt-1">{hint}</p>}
    </div>
  );
}