import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  iconClassName?: string;
}

export function StatCard({ icon: Icon, label, value, iconClassName = 'text-primary-700' }: StatCardProps) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary-50">
        <Icon size={19} className={iconClassName} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {label}
        </p>
        <p className="mt-0.5 truncate text-lg font-semibold tabular-nums text-slate-900">
          {value}
        </p>
      </div>
    </div>
  );
}
