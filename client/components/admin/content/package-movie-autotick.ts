import { branch_scope_of } from '@/lib/branch-scope';

/*
 * Movie package form, "Phim áp dụng" = "Chọn phim": ticking a branch in "Bán ở chi nhánh" ticks the movies shown there,
 * unticking it unticks the movies no other ticked branch shows. Only the pure rule lives here (the form fetches the
 * movies of each branch and calls it), so it can be tested without React.
 *
 * In this file, in order:
 *   types
 *   branch_change               - which branches a tick / untick added and removed
 *   movie_shown_at              - is a movie shown at one of these branches
 *   movie_ids_after_branch_change - THE RULE: the package's movie ids after the change
 *   auto_tick_message           - the toast after an automatic change ('' when nothing changed)
 */

/** A movie as the rule needs it: where it is shown. */
export type ScopedMovie = { id: number; title: string; all_branches: boolean; branch_ids: number[] };

export type BranchChange = { added: number[]; removed: number[] };

export type AutoTickResult = { movie_ids: number[]; added: number[]; removed: number[] };

/** A movie of the admin list in the shape of the rule. */
export function scoped_movie_of(movie: any): ScopedMovie {
  return { id: Number(movie?.id), title: String(movie?.title || ''), ...branch_scope_of(movie) };
}

export function branch_change(before: number[], after: number[]): BranchChange {
  return {
    added: after.filter((id) => !before.includes(id)),
    removed: before.filter((id) => !after.includes(id))
  };
}

/** A movie of every branch is shown at any ticked branch, but at none when no branch is ticked. */
export function movie_shown_at(movie: ScopedMovie, branch_ids: number[]): boolean {
  if (branch_ids.length === 0) return false;
  return movie.all_branches || movie.branch_ids.some((id) => branch_ids.includes(id));
}

/**
 * THE RULE (movies_by_branch holds the active movies the server says each branch shows):
 *   tick a branch   -> add every movie shown at that branch; movies already chosen stay.
 *   untick a branch -> remove a chosen movie shown at that branch unless a branch that is still ticked shows it
 *                      (a movie of every branch stays while any branch is ticked). With no branch left, every chosen
 *                      movie of the unticked branches goes, so untick undoes tick.
 * Chosen movies not shown at the unticked branches (picked by hand elsewhere, or no longer active) are never touched.
 */
export function movie_ids_after_branch_change(args: {
  movie_ids: number[];
  ticked_branch_ids: number[];
  change: BranchChange;
  movies_by_branch: Map<number, ScopedMovie[]>;
}): AutoTickResult {
  const { movie_ids, ticked_branch_ids, change, movies_by_branch } = args;
  const added: number[] = [];
  change.added.forEach((branchId) => {
    (movies_by_branch.get(branchId) || []).forEach((movie) => {
      if (!movie_ids.includes(movie.id) && !added.includes(movie.id)) added.push(movie.id);
    });
  });
  const removed: number[] = [];
  change.removed.forEach((branchId) => {
    (movies_by_branch.get(branchId) || []).forEach((movie) => {
      const chosen = movie_ids.includes(movie.id) && !removed.includes(movie.id);
      if (chosen && !movie_shown_at(movie, ticked_branch_ids)) removed.push(movie.id);
    });
  });
  return { movie_ids: [...movie_ids.filter((id) => !removed.includes(id)), ...added], added, removed };
}

/** "Đã chọn thêm 6 phim của CN Vạn Hạnh Mall" / "Đã bỏ 3 phim chỉ chiếu ở ..."; '' when nothing changed. */
export function auto_tick_message(result: AutoTickResult, change: BranchChange, branch_name: (id: number) => string): string {
  const place = (ids: number[], many: string) => (ids.length === 1 ? branch_name(ids[0]) : `${ids.length} ${many}`);
  const parts: string[] = [];
  if (result.added.length > 0) parts.push(`Đã chọn thêm ${result.added.length} phim của ${place(change.added, 'chi nhánh')}`);
  if (result.removed.length > 0) {
    parts.push(`Đã bỏ ${result.removed.length} phim chỉ chiếu ở ${place(change.removed, 'chi nhánh vừa bỏ')}`);
  }
  return parts.join('. ');
}
