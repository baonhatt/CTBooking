import { describe, it, expect, vi } from 'vitest';
import * as schema from '../../../shared/schema';
import { deletePostImpl, createPostImpl, updatePostImpl, loadPostStaffNames } from './posts';

const tables: any = { posts: (schema as any).posts, auditLogs: (schema as any).auditLogs };
const postBranches = (schema as any).post_branches;
const staff = { id: 5, email: 'staff@example.com', fullname: 'Staff' };

function postRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    title: 'Bài viết',
    slug: 'bai-viet',
    content: '<p>x</p>',
    status: 'draft',
    featured_image: null,
    published_at: null,
    ...overrides
  };
}

/** Fake database: one post row; records what is deleted, updated and inserted. */
function makeDb(row: any) {
  const writes: Array<{ kind: 'delete' | 'update' | 'insert'; table: any; values?: any }> = [];
  const db: any = {
    query: { posts: { findFirst: vi.fn(async () => row) } },
    delete: (table: any) => ({
      where: async () => {
        writes.push({ kind: 'delete', table });
      }
    }),
    update: (table: any) => ({
      set: (values: any) => ({
        where: () => {
          writes.push({ kind: 'update', table, values });
          const rows = [{ ...row, ...values }];
          return { returning: async () => rows, then: (resolve: any) => Promise.resolve(rows).then(resolve) };
        }
      })
    }),
    insert: (table: any) => ({
      values: (values: any) => {
        writes.push({ kind: 'insert', table, values });
        const rows = [{ id: 99, ...values }];
        return { returning: async () => rows, then: (resolve: any) => Promise.resolve(rows).then(resolve) };
      }
    }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [], orderBy: async () => [] }) }) }),
    // The statements were recorded when they were built; the batch only runs them
    batch: async (statements: any[]) => Promise.all(statements)
  };
  return { db, writes };
}

type Write = { kind: 'delete' | 'update' | 'insert'; table: any; values?: any };
const postWrites = (writes: Write[]) => writes.filter((entry) => entry.table === tables.posts);

describe('deletePostImpl: "Lưu trữ" is a soft delete', () => {
  it('the Super Admin archiving (no hardDelete) keeps the post with status archived', async () => {
    const { db, writes } = makeDb(postRow({ status: 'draft' }));

    await deletePostImpl(db, tables, 7, undefined, staff, true, false);

    expect(postWrites(writes).some((entry) => entry.kind === 'delete')).toBe(false);
    const update = postWrites(writes).find((entry) => entry.kind === 'update');
    expect(update?.values.status).toBe('archived');
    expect(update?.values.published_at).toBeNull();
  });

  it('the Super Admin archiving when hardDelete is left out also keeps the post', async () => {
    const { db, writes } = makeDb(postRow());
    await deletePostImpl(db, tables, 7, undefined, staff, true);
    expect(postWrites(writes).some((entry) => entry.kind === 'delete')).toBe(false);
  });

  it('only the Super Admin with hardDelete = true deletes for good', async () => {
    const { db, writes } = makeDb(postRow({ status: 'archived' }));

    await deletePostImpl(db, tables, 7, undefined, staff, true, true);

    expect(postWrites(writes).some((entry) => entry.kind === 'delete')).toBe(true);
  });

  it('staff cannot delete for good, even with hardDelete = true: the post is archived', async () => {
    const { db, writes } = makeDb(postRow());

    await deletePostImpl(db, tables, 7, undefined, staff, false, true);

    expect(postWrites(writes).some((entry) => entry.kind === 'delete')).toBe(false);
    expect(postWrites(writes).find((entry) => entry.kind === 'update')?.values.status).toBe('archived');
  });

  it('a hardDelete that is not exactly true is not a permanent delete', async () => {
    for (const value of [undefined, false, 'true', 1] as any[]) {
      const { db, writes } = makeDb(postRow());
      await deletePostImpl(db, tables, 7, undefined, staff, true, value);
      expect(postWrites(writes).some((entry) => entry.kind === 'delete')).toBe(false);
    }
  });

  it('a published post: staff must unpublish first, the Super Admin can archive but not delete it for good', async () => {
    const staffAttempt = makeDb(postRow({ status: 'published' }));
    await expect(deletePostImpl(staffAttempt.db, tables, 7, undefined, staff, false, false)).rejects.toThrow(/xuất bản/);
    expect(postWrites(staffAttempt.writes)).toHaveLength(0);

    const adminArchive = makeDb(postRow({ status: 'published' }));
    await deletePostImpl(adminArchive.db, tables, 7, undefined, staff, true, false);
    expect(postWrites(adminArchive.writes).find((entry) => entry.kind === 'update')?.values.status).toBe('archived');

    const adminHard = makeDb(postRow({ status: 'published' }));
    await expect(deletePostImpl(adminHard.db, tables, 7, undefined, staff, true, true)).rejects.toThrow(/xuất bản/);
    expect(postWrites(adminHard.writes)).toHaveLength(0);
  });

  it('writes "archive" or "delete" in the audit log to match what happened', async () => {
    const archived = makeDb(postRow());
    await deletePostImpl(archived.db, tables, 7, undefined, staff, true, false);
    expect(archived.writes.find((entry) => entry.table === tables.auditLogs)?.values.action).toBe('archive');

    const deleted = makeDb(postRow({ status: 'archived' }));
    await deletePostImpl(deleted.db, tables, 7, undefined, staff, true, true);
    expect(deleted.writes.find((entry) => entry.table === tables.auditLogs)?.values.action).toBe('delete');
  });

  it('answers null for a post that does not exist', async () => {
    const { db } = makeDb(undefined);
    expect(await deletePostImpl(db, tables, 7, undefined, staff, true, true)).toBeNull();
  });
});

describe('post content is cleaned when it is saved', () => {
  const EVIL = '<p style="text-align:center;">ok</p><script>alert(1)</script><img src=x onerror=alert(1)>';

  it('create: scripts and event handlers are removed, the rest stays', async () => {
    const { db, writes } = makeDb(undefined);

    await createPostImpl(db, tables, { title: 'T', content: EVIL, all_branches: true } as any, undefined, undefined, staff);

    const saved = postWrites(writes).find((entry) => entry.kind === 'insert')!.values.content;
    expect(saved).toContain('text-align:center');
    expect(saved).toContain('ok');
    expect(saved).not.toMatch(/<script|onerror/i);
  });

  it('update: the same cleaning', async () => {
    const { db, writes } = makeDb(postRow());

    await updatePostImpl(db, tables, 7, { content: EVIL } as any, undefined, undefined, undefined, staff);

    const saved = postWrites(writes).find((entry) => entry.kind === 'update')!.values.content;
    expect(saved).not.toMatch(/<script|onerror/i);
    expect(saved).toContain('ok');
  });

  it('update without content leaves the content alone', async () => {
    const { db, writes } = makeDb(postRow());

    await updatePostImpl(db, tables, 7, { title: 'New' } as any, undefined, undefined, undefined, staff);

    expect(postWrites(writes).find((entry) => entry.kind === 'update')!.values).not.toHaveProperty('content');
  });
});

describe('post branches', () => {
  const linkWrites = (writes: Write[]) => writes.filter((entry) => entry.table === postBranches);

  it('create: all_branches = 1 for every branch, a list becomes post_branches rows', async () => {
    const all = makeDb(undefined);
    await createPostImpl(all.db, tables, { title: 'T', content: '<p>x</p>', all_branches: true } as any, undefined, undefined, staff);
    expect(postWrites(all.writes).find((entry) => entry.kind === 'insert')!.values.all_branches).toBe(true);
    expect(linkWrites(all.writes)).toHaveLength(0);

    const some = makeDb(undefined);
    await createPostImpl(
      some.db,
      tables,
      { title: 'T', content: '<p>x</p>', all_branches: false, branch_ids: [2, 1, 2] } as any,
      undefined,
      undefined,
      staff
    );
    expect(postWrites(some.writes).find((entry) => entry.kind === 'insert')!.values.all_branches).toBe(false);
    expect(linkWrites(some.writes).find((entry) => entry.kind === 'insert')!.values).toEqual([
      expect.objectContaining({ post_id: 99, branch_id: 2, created_at: expect.any(String), updated_at: expect.any(String) }),
      expect.objectContaining({ post_id: 99, branch_id: 1, created_at: expect.any(String), updated_at: expect.any(String) })
    ]);
  });

  it('create: an empty list is saved as "no branch yet" (not every branch, no link rows)', async () => {
    const none = makeDb(undefined);
    await createPostImpl(none.db, tables, { title: 'T', content: '<p>x</p>', all_branches: false, branch_ids: [] } as any, undefined, undefined, staff);
    expect(postWrites(none.writes).find((entry) => entry.kind === 'insert')!.values.all_branches).toBe(false);
    expect(linkWrites(none.writes).some((entry) => entry.kind === 'insert')).toBe(false);
  });

  it('create: a missing branch choice is refused with a 400 and writes nothing', async () => {
    const created = makeDb(undefined);
    await expect(createPostImpl(created.db, tables, { title: 'T', content: '<p>x</p>' } as any, undefined, undefined, staff)).rejects.toMatchObject({
      statusCode: 400
    });
    expect(postWrites(created.writes)).toHaveLength(0);
  });

  it('update: not sent leaves the branches alone, all_branches means all, a list replaces them', async () => {
    const untouched = makeDb(postRow());
    await updatePostImpl(untouched.db, tables, 7, { title: 'New' } as any, undefined, undefined, undefined, staff);
    expect(postWrites(untouched.writes).every((entry) => !('all_branches' in (entry.values || {})))).toBe(true);
    expect(linkWrites(untouched.writes)).toHaveLength(0);

    const everyBranch = makeDb(postRow({ all_branches: false }));
    await updatePostImpl(everyBranch.db, tables, 7, { all_branches: true } as any, undefined, undefined, undefined, staff);
    expect(postWrites(everyBranch.writes).some((entry) => entry.kind === 'update' && entry.values.all_branches === true)).toBe(true);
    expect(linkWrites(everyBranch.writes).some((entry) => entry.kind === 'insert')).toBe(false);

    const chosen = makeDb(postRow());
    await updatePostImpl(chosen.db, tables, 7, { all_branches: false, branch_ids: [3] } as any, undefined, undefined, undefined, staff);
    expect(postWrites(chosen.writes).some((entry) => entry.kind === 'update' && entry.values.all_branches === false)).toBe(true);
    expect(linkWrites(chosen.writes).find((entry) => entry.kind === 'insert')!.values).toEqual([
      expect.objectContaining({ post_id: 7, branch_id: 3 })
    ]);
  });

  const expectRefused = async (scope: Record<string, unknown>) => {
    const created = makeDb(undefined);
    await expect(
      createPostImpl(created.db, tables, { title: 'T', content: '<p>x</p>', ...scope } as any, undefined, undefined, staff)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(postWrites(created.writes)).toHaveLength(0);

    const updated = makeDb(postRow());
    await expect(
      updatePostImpl(updated.db, tables, 7, scope as any, undefined, undefined, undefined, staff)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(postWrites(updated.writes)).toHaveLength(0);
  };

  it.each([
    ['a list without all_branches', { branch_ids: [1] }],
    ['all_branches false without a list', { all_branches: false }],
    ['a text', { all_branches: false, branch_ids: 'abc' }],
    ['a negative branch', { all_branches: false, branch_ids: [-1] }],
    ['a branch that is not a number', { all_branches: false, branch_ids: [1, 'x'] }]
  ])('refuses %s with a 400 and writes nothing', async (_label, scope) => {
    await expectRefused(scope);
  });
});

describe('loadPostStaffNames', () => {
  it('first create is the author, last update is the editor; posts without a log have no names', async () => {
    const logs = [
      { entityId: '7', action: 'create', staffFullname: 'An' },
      { entityId: '7', action: 'update', staffFullname: 'Binh' },
      { entityId: '7', action: 'update', staffFullname: 'Chi' },
      { entityId: '8', action: 'create', staffFullname: 'Dung' }
    ];
    // The first select builds the "first create / last update per post" subquery, the second reads those rows
    const db: any = {
      select: () => ({ from: () => ({ where: () => ({ groupBy: () => ({}), orderBy: async () => logs }) }) })
    };

    const names = await loadPostStaffNames(db, tables, [7, 8, 9]);

    expect(names.get(7)).toEqual({ created_by_staff_name: 'An', updated_by_staff_name: 'Chi' });
    expect(names.get(8)).toEqual({ created_by_staff_name: 'Dung', updated_by_staff_name: null });
    expect(names.has(9)).toBe(false);
  });

  it('reads only the first create and the last update of each post', async () => {
    const { SQLiteSyncDialect } = await import('drizzle-orm/sqlite-core');
    let subquery: any = null;
    let outerWhere: any = null;
    const db: any = {
      select: () => ({
        from: () => ({
          where: (condition: any) => ({
            groupBy: () => {
              subquery = condition;
              return { getSQL: () => condition };
            },
            orderBy: async () => {
              outerWhere = condition;
              return [];
            }
          })
        })
      })
    };

    await loadPostStaffNames(db, tables, [7]);

    expect(subquery).not.toBeNull();
    const outerSql = new SQLiteSyncDialect().sqlToQuery(outerWhere).sql;
    expect(outerSql).toMatch(/"id" in/i);
  });

  it('does not query when there are no posts', async () => {
    const db: any = { select: () => { throw new Error('should not run'); } };
    expect((await loadPostStaffNames(db, tables, [])).size).toBe(0);
  });
});

describe('a failed image upload stops the save', () => {
  const failingUploader = vi.fn(async () => {
    throw Object.assign(new Error('Tải ảnh lên thất bại, vui lòng thử lại'), { statusCode: 502 });
  });
  const IMAGE = 'data:image/png;base64,iVBORw0KGgo=';

  it('create: the error reaches the caller and no post is written', async () => {
    const { db, writes } = makeDb(undefined);
    await expect(
      createPostImpl(
        db,
        tables,
        { title: 'T', content: '<p>x</p>', all_branches: true, image_base64: IMAGE } as any,
        undefined,
        failingUploader,
        staff
      )
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(postWrites(writes)).toHaveLength(0);
  });

  it('update: the error reaches the caller, the post is not changed and the old image is not deleted', async () => {
    const { db, writes } = makeDb(postRow({ featured_image: 'https://res.cloudinary.com/c/image/upload/v1/old.webp' }));
    const deleter = vi.fn(async () => undefined);
    await expect(
      updatePostImpl(db, tables, 7, { title: 'New', image_base64: IMAGE } as any, undefined, failingUploader, deleter, staff)
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(postWrites(writes)).toHaveLength(0);
    expect(deleter).not.toHaveBeenCalled();
  });
});

describe('the publish date typed by staff', () => {
  const TYPED = '2026-10-01T02:30:00.000Z';
  const STORED = '2026-09-15T01:00:00.000Z';
  const created = async (args: Record<string, unknown>) => {
    const { db, writes } = makeDb(undefined);
    await createPostImpl(db, tables, { title: 'T', content: '<p>x</p>', all_branches: true, ...args } as any, undefined, undefined, staff);
    return postWrites(writes).find((entry) => entry.kind === 'insert')!.values;
  };
  const updated = async (row: Record<string, unknown>, args: Record<string, unknown>) => {
    const { db, writes } = makeDb(postRow(row));
    await updatePostImpl(db, tables, 7, args as any, undefined, undefined, undefined, staff);
    return postWrites(writes).find((entry) => entry.kind === 'update')!.values;
  };
  const isRecent = (value: string) => Math.abs(Date.now() - new Date(value).getTime()) < 60_000;

  it('create: a draft keeps the date typed; no date stays empty', async () => {
    expect((await created({ status: 'draft', published_at: TYPED })).published_at).toBe(TYPED);
    expect((await created({ status: 'draft', published_at: null })).published_at).toBeNull();
    expect((await created({ status: 'draft' })).published_at).toBeNull();
  });

  it('create: a published post takes the date typed, or now', async () => {
    expect((await created({ status: 'published', published_at: TYPED })).published_at).toBe(TYPED);
    expect(isRecent((await created({ status: 'published', published_at: null })).published_at)).toBe(true);
  });

  it('update: saving a draft keeps the date typed; a status-only change (unpublish) clears it', async () => {
    expect((await updated({ status: 'draft' }, { status: 'draft', published_at: TYPED })).published_at).toBe(TYPED);
    expect((await updated({ status: 'published', published_at: STORED }, { status: 'draft' })).published_at).toBeNull();
    expect((await updated({ status: 'draft', published_at: STORED }, { status: 'draft', published_at: null })).published_at).toBeNull();
  });

  it('update: publishing a draft uses the date kept on it; a cleared date means now', async () => {
    // The publish button sending only the status: the date kept on the draft is not changed
    expect(await updated({ status: 'draft', published_at: STORED }, { status: 'published' })).not.toHaveProperty('published_at');
    expect((await updated({ status: 'draft', published_at: STORED }, { status: 'published', published_at: STORED })).published_at).toBe(STORED);
    expect(isRecent((await updated({ status: 'draft', published_at: STORED }, { status: 'published', published_at: null })).published_at)).toBe(true);
    expect(isRecent((await updated({ status: 'draft', published_at: null }, { status: 'published' })).published_at)).toBe(true);
  });
});

describe('post images left on the cloud', () => {
  const OLD = 'https://res.cloudinary.com/demo/image/upload/v1/ctbooking/images/posts/old.jpg';
  const OG = 'https://res.cloudinary.com/demo/image/upload/v1/ctbooking/images/posts/og.jpg';
  const NEW = 'https://res.cloudinary.com/demo/image/upload/v2/ctbooking/images/posts/new.jpg';
  const save = async (row: Record<string, unknown>, args: Record<string, unknown>, deleter: any = vi.fn(async () => {})) => {
    const { db, writes } = makeDb(postRow(row));
    const result = await updatePostImpl(db, tables, 7, args as any, undefined, undefined, deleter, staff);
    // The deletes run without being awaited
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { deleter, writes, result };
  };

  it('a cleared featured image or OG image is deleted', async () => {
    const featured = await save({ featured_image: OLD }, { featured_image: '' });
    expect(featured.deleter.mock.calls).toEqual([[OLD]]);
    expect(postWrites(featured.writes).find((entry) => entry.kind === 'update')!.values.featured_image).toBe('');

    const og = await save({ og_image: OG }, { og_image: null });
    expect(og.deleter.mock.calls).toEqual([[OG]]);
  });

  it('a replaced image is deleted, an unchanged or unsent one is not', async () => {
    expect((await save({ featured_image: OLD, og_image: OG }, { featured_image: NEW })).deleter.mock.calls).toEqual([[OLD]]);
    expect((await save({ featured_image: OLD, og_image: OG }, { featured_image: OLD, og_image: OG })).deleter).not.toHaveBeenCalled();
    expect((await save({ featured_image: OLD, og_image: OG }, { title: 'New' })).deleter).not.toHaveBeenCalled();
  });

  it('a file the post still uses in the other image field stays, and is deleted once when both are cleared', async () => {
    expect((await save({ featured_image: OLD, og_image: OLD }, { featured_image: '' })).deleter).not.toHaveBeenCalled();
    expect((await save({ featured_image: OLD, og_image: OG }, { featured_image: '', og_image: OLD })).deleter.mock.calls).toEqual([[OG]]);
    expect((await save({ featured_image: OLD, og_image: OLD }, { featured_image: '', og_image: '' })).deleter.mock.calls).toEqual([[OLD]]);
  });

  it('a failing delete never fails the save, also when the deleter throws at once', async () => {
    const rejecting = vi.fn(async () => {
      throw new Error('cloud down');
    });
    const throwing = vi.fn(() => {
      throw new Error('bad config');
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await save({ featured_image: OLD }, { featured_image: '' }, rejecting)).result).not.toBeNull();
      expect((await save({ featured_image: OLD }, { featured_image: '' }, throwing)).result).not.toBeNull();
      expect(rejecting).toHaveBeenCalledWith(OLD);
      expect(throwing).toHaveBeenCalledWith(OLD);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
