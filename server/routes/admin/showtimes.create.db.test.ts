import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createShowtimeImpl } from './showtimes';

// Adding a showtime on a real in-memory SQLite database, so the branch and movie checks really run their SQL.

const S: any = schema;
const tables: any = { showtimes: S.showtimes, movies: S.movies, branches: S.branches, auditLogs: S.auditLogs };
const NOW = '2026-11-20T03:00:00.000Z';

let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['showtimes', 'movies', 'movie_branches', 'branches', 'auditLogs']));
  insertRows(raw, 'branches', [
    { id: 1, name: 'Open', is_active: 1, created_at: NOW, updated_at: NOW },
    { id: 2, name: 'Hidden', is_active: 0, created_at: NOW, updated_at: NOW },
    { id: 3, name: 'Deleted', is_active: 0, deleted_at: NOW, created_at: NOW, updated_at: NOW }
  ]);
  // A movie of every branch, active
  insertRows(raw, 'movies', [{ id: 10, title: 'Movie', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW }]);
});

const slot = (branchId: number) => ({ branch_id: branchId, movie_id: 10, start_time: '10:00', end_time: '11:30' });
const showtimeCount = () => Number((raw.prepare('SELECT COUNT(*) AS count FROM showtimes').get() as any).count);

describe('createShowtimeImpl: the branch', () => {
  it('refuses a deleted branch with 400 and adds nothing', async () => {
    const result: any = await createShowtimeImpl(db, tables, slot(3), null);
    expect(result).toMatchObject({ status: 'error', statusCode: 400 });
    expect(result.message).toContain('đã bị xóa');
    expect(showtimeCount()).toBe(0);
  });

  it('answers 404 for a branch that does not exist', async () => {
    const result: any = await createShowtimeImpl(db, tables, slot(99), null);
    expect(result).toMatchObject({ status: 'error', statusCode: 404 });
    expect(showtimeCount()).toBe(0);
  });

  it('adds a showtime at an open branch and at a hidden one (its schedule is prepared before it is shown)', async () => {
    expect(await createShowtimeImpl(db, tables, slot(1), null)).toMatchObject({ status: 'success' });
    expect(await createShowtimeImpl(db, tables, slot(2), null)).toMatchObject({ status: 'success' });
    expect(showtimeCount()).toBe(2);
  });
});
