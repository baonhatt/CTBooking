import { describe, it, expect } from 'vitest';
import { listed_branches_scope, default_branch_scope } from './branch-scope';

// Movies, packages and vouchers are never "every branch" (03/12/2026): a new one made by a Super Admin starts with the
// explicit list of the branches the picker shows, so what the form shows ticked is what is saved (the server refuses
// { all_branches: true } for these three).

describe('listed_branches_scope', () => {
  it('lists every branch the picker shows, never "all branches"', () => {
    expect(listed_branches_scope([{ id: 2 }, { id: '3' }, { id: 1 }])).toEqual({ all_branches: false, branch_ids: [2, 3, 1] });
  });

  it('an empty list gives no branch, still not "all branches"', () => {
    expect(listed_branches_scope([])).toEqual({ all_branches: false, branch_ids: [] });
  });

  it('a staff member still starts with their own branches', () => {
    expect(default_branch_scope(false, [4])).toEqual({ all_branches: false, branch_ids: [4] });
  });
});
