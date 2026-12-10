import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ADMIN_BTN_OUTLINE, ADMIN_TEXT } from './adminTokens';

// "Làm mới" for PageHeader actions: same look on every page, the icon turns while the list loads.
export function RefreshButton({ onClick, loading, className }: { onClick: () => void; loading?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={cn(ADMIN_BTN_OUTLINE, 'inline-flex items-center gap-2 disabled:opacity-70', className)}
    >
      <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
      {ADMIN_TEXT.refresh}
    </button>
  );
}
