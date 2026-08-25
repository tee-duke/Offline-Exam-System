import { SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';

interface FilterBarProps {
  children: ReactNode;
  label?: string;
}

export function FilterBar({ children, label = 'Filters' }: FilterBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3" role="group" aria-label={label}>
      <SlidersHorizontal size={16} className="flex-shrink-0 text-slate-400" aria-hidden="true" />
      {children}
    </div>
  );
}
