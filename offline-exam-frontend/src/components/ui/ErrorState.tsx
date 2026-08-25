import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

interface ErrorStateProps {
  icon?: LucideIcon;
  title?: string;
  description?: string;
  action?: ReactNode;
}

export function ErrorState({
  icon: Icon = TriangleAlert,
  title = 'Something went wrong',
  description,
  action,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center py-12 text-center"
    >
      <Icon size={40} className="mb-3 text-danger-400" aria-hidden="true" />
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description && (
        <p className="mt-1 max-w-xs text-xs text-slate-500">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
