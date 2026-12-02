import { FilterX } from 'lucide-react';
import { ADMIN_BTN_OUTLINE } from './adminTokens';

// "Bỏ lọc": the action of an EmptyState shown when a filter or search hides every row.
// The screen passes the function that puts all its filters back to "show everything".
export function ClearFiltersButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`${ADMIN_BTN_OUTLINE} mt-2 inline-flex items-center gap-2`}>
      <FilterX className="h-4 w-4" /> Bỏ lọc
    </button>
  );
}
