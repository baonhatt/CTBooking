import { useEffect, useState } from 'react';
import { getAdminBranchNames } from '@/lib/api/branches';

/*
 * The name of every branch, also those the signed-in staff member does not manage. A branch manager's branch list
 * holds only their branches, so a package or movie also sold elsewhere showed "Chi nhánh #3". Loaded once per page
 * load and shared by every badge; until it arrives (or if it fails) the badges keep their own list.
 *
 * In this file, in order:
 *   use_branch_names_state - the id -> name lookup plus whether it is still loading
 *   use_branch_names    - the id -> name lookup, loaded once
 *   with_branch_names   - a branch list completed with the names it lacks
 */

type BranchNameItem = { id: number; name: string };

let loaded_names: Record<number, string> | null = null;
let loading: Promise<Record<number, string>> | null = null;

function load_branch_names(): Promise<Record<number, string>> {
  if (loaded_names) return Promise.resolve(loaded_names);
  if (!loading) {
    loading = getAdminBranchNames()
      .then((response) => {
        const lookup: Record<number, string> = {};
        (response?.items || []).forEach((branch) => {
          lookup[Number(branch.id)] = String(branch.name);
        });
        loaded_names = lookup;
        return lookup;
      })
      .catch(() => {
        // Try again on the next screen; the badges keep their own list meanwhile
        loading = null;
        return {} as Record<number, string>;
      });
  }
  return loading;
}

export function use_branch_names_state(): { names: Record<number, string>; is_loading: boolean } {
  const [names, set_names] = useState<Record<number, string>>(() => loaded_names || {});
  // True until the first answer (a failed load ends it too, so a badge never waits forever)
  const [is_loading, set_is_loading] = useState(() => !loaded_names);
  useEffect(() => {
    if (loaded_names) return;
    let alive = true;
    load_branch_names().then((lookup) => {
      if (!alive) return;
      set_names(lookup);
      set_is_loading(false);
    });
    return () => {
      alive = false;
    };
  }, []);
  return { names, is_loading };
}

export function use_branch_names(): Record<number, string> {
  return use_branch_names_state().names;
}

/** The given list plus every branch of `names` it lacks, so a lookup by id finds the name. */
export function with_branch_names<T extends BranchNameItem>(branches: T[], names: Record<number, string>): BranchNameItem[] {
  const known = new Set(branches.map((branch) => Number(branch.id)));
  const missing = Object.entries(names)
    .filter(([id]) => !known.has(Number(id)))
    .map(([id, name]) => ({ id: Number(id), name }));
  return missing.length ? [...branches, ...missing] : branches;
}
