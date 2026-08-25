import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from './IconButton';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;

  const pages: (number | 'ellipsis')[] = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || (i >= page - 1 && i <= page + 1)) {
      pages.push(i);
    } else if (i === page - 2 || i === page + 2) {
      pages.push('ellipsis');
    }
  }
  // Deduplicate consecutive ellipses
  const deduplicated = pages.filter(
    (p, i) => !(p === 'ellipsis' && pages[i - 1] === 'ellipsis'),
  );

  return (
    <nav
      aria-label="Pagination"
      className="flex items-center justify-center gap-1 pt-4"
    >
      <IconButton
        icon={ChevronLeft}
        variant="outline"
        size="sm"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
        title="Previous page"
      />

      {deduplicated.map((p, i) =>
        p === 'ellipsis' ? (
          <span key={`ellipsis-${i}`} className="px-2 text-slate-400">
            …
          </span>
        ) : (
          <button
            key={p}
            onClick={() => onPageChange(p)}
            aria-label={`Page ${p}`}
            aria-current={p === page ? 'page' : undefined}
            className={`btn-sm rounded-md px-3 font-medium
              ${p === page
                ? 'bg-primary-700 text-white'
                : 'btn-secondary text-slate-700'}`}
          >
            {p}
          </button>
        ),
      )}

      <IconButton
        icon={ChevronRight}
        variant="outline"
        size="sm"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
        aria-label="Next page"
        title="Next page"
      />
    </nav>
  );
}
