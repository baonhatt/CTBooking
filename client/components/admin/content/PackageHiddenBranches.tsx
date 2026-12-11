import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, EyeOff } from 'lucide-react';
import { previewHiddenBranches, type HiddenAtBranch } from '@/lib/api/tickets';
import { branch_scope_of } from '@/lib/branch-scope';
import { short_branch_name } from '@/components/admin/BranchTag';
import { useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useStaffStore } from '@/store/staffStore';

/*
 * Branches where a MOVIE package is offered but none of its movies is shown there: customers don't see the package
 * at such a branch. The server decides it (it knows which movies each branch shows); these parts only show it.
 *
 * In this file, in order:
 *   use_hidden_branches_preview - asks the server for the form draft, debounced, while the package form is open
 *   HiddenBranchesWarning       - the warning per branch under the branch field of the form (saving stays allowed)
 *   HiddenBranchesLabel         - "Khách không thấy gói ở: ..." under the branches of a package in the list and detail
 */

/** Wait after the last change of branches or movies before asking the server, so ticking several boxes asks once. */
const PREVIEW_DEBOUNCE_MS = 400;

type PackageDraft = {
  type?: string;
  all_branches?: unknown;
  branch_ids?: unknown;
  movie_scope?: string;
  movie_ids?: unknown;
} | null;

function movie_ids_of(draft: PackageDraft): number[] {
  const list = Array.isArray(draft?.movie_ids) ? draft.movie_ids : [];
  return [...new Set(list.map(Number).filter((movie_id) => Number.isInteger(movie_id) && movie_id > 0))].sort(
    (first, second) => first - second
  );
}

/**
 * The branches where the package being edited would be hidden. VR packages are never hidden this way, and a draft
 * without any branch is not asked (the server answers 400 then; the form's own check already asks for a branch).
 */
export function use_hidden_branches_preview(draft: PackageDraft, is_open: boolean): HiddenAtBranch[] {
  const [hidden_branches, set_hidden_branches] = useState<HiddenAtBranch[]>([]);
  const is_movie_package = draft?.type !== 'vr';
  const scope = branch_scope_of(draft);
  const movie_scope = draft?.movie_scope === 'all_at_branch' ? 'all_at_branch' : 'selected';
  const movie_ids = movie_ids_of(draft);
  // One text for every input of the preview, so the effect runs only when one of them really changes
  const draft_key = JSON.stringify([is_movie_package, scope.all_branches, scope.branch_ids, movie_scope, movie_ids]);
  // False until the first ask after the form opens: that one goes out at once (nothing to debounce yet), so the
  // warning of a saved package shows with the form instead of ~400 ms later
  const asked_since_open = useRef(false);

  useEffect(() => {
    const has_branch = scope.all_branches || scope.branch_ids.length > 0;
    if (!is_open) {
      asked_since_open.current = false;
      set_hidden_branches([]);
      return;
    }
    // Only the first run after opening skips the wait; later changes (ticking boxes) are debounced
    const delay_ms = asked_since_open.current ? PREVIEW_DEBOUNCE_MS : 0;
    asked_since_open.current = true;
    if (!is_movie_package || !has_branch) {
      set_hidden_branches([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      previewHiddenBranches(
        { type: 'movie', all_branches: scope.all_branches, branch_ids: scope.branch_ids, movie_scope, movie_ids },
        controller.signal
      )
        .then((result) => set_hidden_branches(Array.isArray(result?.hidden_at_branches) ? result.hidden_at_branches : []))
        .catch(() => {
          // A failed preview only hides the warning: it must never block editing or saving the package
          if (!controller.signal.aborted) set_hidden_branches([]);
        });
    }, delay_ms);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // draft_key holds every input read above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [is_open, draft_key]);

  return hidden_branches;
}

/** One line per branch where the package would be hidden; saving is still allowed. */
export function HiddenBranchesWarning({ branches }: { branches: HiddenAtBranch[] }) {
  if (branches.length === 0) return null;
  return (
    <div className="mt-2 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      {branches.map((branch) => (
        <p key={branch.id} className="flex items-start gap-1.5">
          <AlertTriangle className="mt-[1px] h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>
            <span className="font-semibold">{branch.name}</span>: không có phim nào trong gói chiếu ở đây, gói sẽ bị ẩn
          </span>
        </p>
      ))}
    </div>
  );
}

/**
 * "Khách không thấy gói ở: Vạn Hạnh Mall" + why, under the branches of a package: short names, wraps, never wider than
 * the branch column. A branch staff member sees only their own branches here (the others are not theirs to fix).
 */
export function HiddenBranchesLabel({ branches }: { branches?: HiddenAtBranch[] | null }) {
  const is_super_admin = useIsSuperAdmin();
  const staff_branch_ids = useStaffStore((state) => state.branchIds);
  const shown = (branches || []).filter((branch) => is_super_admin || (staff_branch_ids || []).includes(Number(branch.id)));
  if (shown.length === 0) return null;
  const names = shown.map((branch) => short_branch_name(branch.name)).join(', ');
  const full_names = shown.map((branch) => branch.name).join(', ');
  return (
    <span
      className="mt-1 inline-flex w-fit max-w-[260px] items-start gap-1 whitespace-normal rounded border border-amber-200 bg-amber-50 px-1.5 py-[1px] text-[11px] leading-snug text-amber-700"
      title={`Gói có bán ở ${full_names} nhưng ở đó không chiếu phim nào của gói, nên khách không thấy gói. Thêm vào gói một phim chiếu ở đó để khách thấy.`}
    >
      <EyeOff className="mt-[2px] h-3 w-3 shrink-0" />
      <span>
        <span className="font-semibold">Khách không thấy gói ở: {names}</span>
        <span className="block font-normal text-amber-600">Ở đó không chiếu phim nào của gói</span>
      </span>
    </span>
  );
}
