import { Link } from 'react-router-dom';

export default function QuickLink({ to, icon: Icon, label }) {
  return (
    <Link
      to={to}
      className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-4 hover:border-primary/40 hover:shadow-sm transition-all"
    >
      <div className="h-10 w-10 rounded-xl bg-primary flex items-center justify-center">
        <Icon className="h-5 w-5 text-white" />
      </div>
      <span className="text-xs font-medium text-foreground">{label}</span>
    </Link>
  );
}