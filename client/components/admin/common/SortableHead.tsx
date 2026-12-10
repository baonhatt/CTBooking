import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { TableHead } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { ADMIN_COL_TEXT, ADMIN_TH } from './adminTokens';

// The one way to sort an admin list: click a column title. Click again to reverse.
// The other sortable titles show a double arrow on hover, without taking any width.

export type SortDir = 'asc' | 'desc';

// Next sort after a click on `column`: same column -> reverse, new column -> its first direction
export function next_sort(current: { sort: string; dir: SortDir }, column: string, first_dir: SortDir = 'asc') {
  if (current.sort === column) return { sort: column, dir: (current.dir === 'asc' ? 'desc' : 'asc') as SortDir };
  return { sort: column, dir: first_dir };
}

interface SortableHeadProps {
  label: string;
  column: string;
  sort: string;
  dir: SortDir;
  onSort: (column: string) => void;
  // The same ADMIN_COL_* as the column's cells
  align?: string;
  className?: string;
}

export function SortableHead({ label, column, sort, dir, onSort, align = ADMIN_COL_TEXT, className }: SortableHeadProps) {
  const active = sort === column;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead
      className={cn(ADMIN_TH, 'py-3', align, className)}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sắp xếp theo ${label.toLowerCase()}`}
        className={cn(
          'group relative inline-flex items-center gap-1 uppercase transition-colors hover:text-slate-900',
          active && 'text-slate-900'
        )}
      >
        {label}
        {active ? (
          <Icon className="h-3 w-3 shrink-0 text-blue-600" />
        ) : (
          // Takes no width (a column never gets wider for it); shows on hover / keyboard focus
          <Icon className="pointer-events-none absolute -right-4 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
        )}
      </button>
    </TableHead>
  );
}
