import type { ReactNode } from 'react';
import { EmptyState } from './EmptyState';

export interface Column<T> {
  header: string;
  accessor?: keyof T;
  render?: (row: T, index: number) => ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  keyExtractor: (row: T, index: number) => string | number;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
  label?: string;
}

export function DataTable<T>({
  columns,
  rows,
  keyExtractor,
  emptyTitle = 'No data',
  emptyDescription = 'Nothing to display here yet.',
  className = '',
  label = 'Data table',
}: DataTableProps<T>) {
  return (
    <div className={`table-wrap ${className}`}>
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.header} scope="col" className={col.className}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={keyExtractor(row, i)}>
              {columns.map((col) => (
                <td key={col.header} className={col.className}>
                  {col.render
                    ? col.render(row, i)
                    : col.accessor
                    ? String(row[col.accessor] ?? '—')
                    : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <div className="px-4 py-12">
          <EmptyState title={emptyTitle} description={emptyDescription} />
        </div>
      )}
    </div>
  );
}
