import { describe, it, expect } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { replaceShowtimesImpl } from './showtimes';

const tables: any = {
  showtimes: (schema as any).showtimes,
  branches: (schema as any).branches,
  movies: (schema as any).movies,
  auditLogs: (schema as any).auditLogs
};
const staff = { id: 5, email: 'staff@example.com', fullname: 'Staff' };
const NOW = '2026-12-14T03:00:00.000Z';

/**
 * A real in-memory database: branch 1 (open), branch 2 (deleted); movies 1 (every branch), 2 (only branch 2),
 * 3 (every branch, turned off, already in branch 1's schedule), 4 (deleted). Branch 1 has two slots.
 */
function makeDb() {
  const { db, raw } = makeSqliteDb(['branches', 'showtimes', 'movies', 'movie_branches', 'auditLogs']);
  insertRows(raw, 'branches', [
    { id: 1, name: 'Branch 1', code: 'B1', created_at: NOW, updated_at: NOW },
    { id: 2, name: 'Branch 2', code: 'B2', created_at: NOW, updated_at: NOW, deleted_at: NOW }
  ]);
  const movie = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    title: `Movie ${id}`,
    is_active: 1,
    all_branches: 1,
    created_at: NOW,
    updated_at: NOW,
    ...overrides
  });
  insertRows(raw, 'movies', [movie(1), movie(2, { all_branches: 0 }), movie(3, { is_active: 0 }), movie(4, { deleted_at: NOW })]);
  insertRows(raw, 'movie_branches', [{ movie_id: 2, branch_id: 2 }]);
  insertRows(raw, 'showtimes', [
    { id: 1, branch_id: 1, movie_id: 1, start_time: '10:00', end_time: '10:30', created_at: NOW, updated_at: NOW },
    { id: 2, branch_id: 1, movie_id: 3, start_time: '11:00', end_time: '11:30', created_at: NOW, updated_at: NOW }
  ]);
  const scheduleOf = (branchId: number) =>
    raw.prepare('SELECT movie_id, start_time, end_time FROM showtimes WHERE branch_id = ? ORDER BY start_time').all(branchId) as any[];
  const auditRows = () => raw.prepare('SELECT action, old_values, new_values FROM audit_logs').all() as any[];
  return { db, scheduleOf, auditRows };
}

const slot = (row_no: number, movie_id: number, start_time: string, end_time: string) => ({ row_no, movie_id, start_time, end_time });

describe('replaceShowtimesImpl', () => {
  it('replaces the schedule with the slots sent, in time order, and keeps a slot of a movie turned off', async () => {
    const { db, scheduleOf, auditRows } = makeDb();

    const result: any = await replaceShowtimesImpl(
      db,
      tables,
      { branch_id: 1, slots: [slot(2, 1, '12:00', '12:30'), slot(3, 3, '9:00', '09:30:00'), slot(4, 1, '10:00', '10:45')] },
      null,
      staff
    );

    expect(result).toMatchObject({ status: 'success', imported: 3, replaced: 2 });
    expect(scheduleOf(1)).toEqual([
      { movie_id: 3, start_time: '09:00', end_time: '09:30' },
      { movie_id: 1, start_time: '10:00', end_time: '10:45' },
      { movie_id: 1, start_time: '12:00', end_time: '12:30' }
    ]);
    const [audit] = auditRows();
    expect(audit.action).toBe('import');
    expect(JSON.parse(audit.old_values)).toHaveLength(2);
    expect(JSON.parse(audit.new_values)).toHaveLength(3);
  });

  it('changes nothing and lists every problem with its row: times, clash, missing and foreign movies', async () => {
    const { db, scheduleOf } = makeDb();

    const result: any = await replaceShowtimesImpl(
      db,
      tables,
      {
        branch_id: 1,
        slots: [
          slot(2, 1, '10:00', '10:30'),
          slot(3, 1, '10:15', '10:45'), // clashes with row 2
          slot(4, 1, '25:00', '25:30'), // not a time
          slot(5, 1, '14:00', '13:00'), // ends before it starts
          slot(6, 0, '15:00', '15:30'), // no movie
          slot(7, 2, '16:00', '16:30'), // only shown at branch 2
          slot(8, 4, '17:00', '17:30') // deleted
        ]
      },
      null,
      staff
    );

    expect(result.status).toBe('error');
    expect(result.statusCode).toBe(400);
    expect(result.errors.map((problem: any) => problem.row_no)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(result.errors[0].message).toContain('10:00 – 10:30 (dòng 2)');
    expect(scheduleOf(1)).toHaveLength(2);
  });

  it('refuses an empty schedule, a deleted branch and a branch outside the staff scope', async () => {
    const { db, scheduleOf } = makeDb();

    expect(((await replaceShowtimesImpl(db, tables, { branch_id: 1, slots: [] }, null, staff)) as any).statusCode).toBe(400);
    expect(
      ((await replaceShowtimesImpl(db, tables, { branch_id: 2, slots: [slot(2, 1, '10:00', '10:30')] }, null, staff)) as any)
        .statusCode
    ).toBe(400);
    await expect(
      replaceShowtimesImpl(db, tables, { branch_id: 1, slots: [slot(2, 1, '10:00', '10:30')] }, [2], staff)
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(scheduleOf(1)).toHaveLength(2);
  });
});
