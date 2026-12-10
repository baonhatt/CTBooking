import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { getShowtimesTodayImpl } from './dashboard-daily';

// "Lịch chiếu hôm nay" on the dashboard, run on a real in-memory SQLite database so the WHERE clauses are really
// exercised. The schedule repeats every day: today's showtimes are the schedule itself.

const TABLES = ['branches', 'movies', 'movie_branches', 'showtimes'];

const tables = { showtimes: schema.showtimes, movies: schema.movies, branches: schema.branches };

// 10/12/2026 14:00 in Vietnam
const NOW = new Date('2026-12-10T07:00:00.000Z');
const STAMP = '2026-12-01T00:00:00.000Z';

let db: any;
let raw: any;
let nextShowtimeId = 1;

function branch(id: number, overrides: Record<string, unknown> = {}) {
  return { id, name: `CN ${id}`, code: `B${id}`, is_active: true, is_open: true, created_at: STAMP, updated_at: STAMP, ...overrides };
}

function movie(id: number, overrides: Record<string, unknown> = {}) {
  return { id, title: `Phim ${id}`, all_branches: true, is_active: true, created_at: STAMP, updated_at: STAMP, ...overrides };
}

function showtime(branchId: number, movieId: number, start: string, end: string) {
  return { id: nextShowtimeId++, branch_id: branchId, movie_id: movieId, start_time: start, end_time: end, created_at: STAMP, updated_at: STAMP };
}

const showtimesToday = (restrict: number[] | null = null) => getShowtimesTodayImpl(db, tables, restrict, { now: NOW });

beforeEach(() => {
  nextShowtimeId = 1;
  ({ db, raw } = makeSqliteDb(TABLES));
  insertRows(raw, 'branches', [
    branch(1),
    branch(2),
    branch(3, { is_open: false }), // closed: listed, not counted
    branch(4, { deleted_at: STAMP }) // deleted: left out
  ]);
  insertRows(raw, 'movies', [
    movie(10), // every branch
    movie(11, { all_branches: false }), // only branch 1
    movie(12, { is_active: false }), // turned off
    movie(13, { deleted_at: STAMP }) // deleted
  ]);
  insertRows(raw, 'movie_branches', [{ movie_id: 11, branch_id: 1, created_at: STAMP, updated_at: STAMP }]);
  insertRows(raw, 'showtimes', [
    showtime(1, 10, '09:00', '10:30'),
    showtime(1, 11, '13:30', '15:00'), // started before 14:00
    showtime(1, 10, '14:00', '15:30'), // starts now: already started
    showtime(1, 10, '19:00', '20:45'),
    showtime(1, 12, '21:00', '22:30'), // movie turned off
    showtime(2, 11, '10:00', '11:30'), // movie no longer shown at branch 2
    showtime(2, 13, '16:00', '17:30'), // movie deleted
    showtime(2, 10, '18:00', '19:30'),
    showtime(3, 10, '18:00', '19:30'),
    showtime(4, 10, '18:00', '19:30')
  ]);
});

describe('getShowtimesTodayImpl', () => {
  it('counts per branch the showtimes customers see, and those not started yet', async () => {
    const result = await showtimesToday();
    expect(result.date).toBe('2026-12-10');
    expect(result.now_time).toBe('14:00');
    expect(result.branches.map((item) => item.branch_id)).toEqual([1, 2, 3]);
    expect(result.branches[0]).toEqual({
      branch_id: 1,
      branch_name: 'CN 1',
      is_active: true,
      is_open: true,
      slots: 4,
      remaining: 1,
      not_shown: 1,
      first_start: '09:00',
      last_end: '20:45'
    });
    expect(result.branches[1]).toMatchObject({ slots: 1, remaining: 1, not_shown: 2, first_start: '18:00', last_end: '19:30' });
  });

  it('a closed branch is listed with its state but adds nothing to the totals', async () => {
    const result = await showtimesToday();
    expect(result.branches[2]).toMatchObject({ branch_id: 3, is_open: false, slots: 1 });
    expect(result.total).toEqual({ slots: 5, remaining: 2 });
  });

  it('only the branches asked for (the branch filter, the staff branches)', async () => {
    const result = await showtimesToday([2, 4]);
    expect(result.branches.map((item) => item.branch_id)).toEqual([2]);
    expect(result.total).toEqual({ slots: 1, remaining: 1 });
    const nothing = await showtimesToday([]);
    expect(nothing.branches).toEqual([]);
    expect(nothing.total).toEqual({ slots: 0, remaining: 0 });
  });

  it('a branch without a schedule is listed with no showtimes', async () => {
    insertRows(raw, 'branches', [branch(5)]);
    const result = await showtimesToday([5]);
    expect(result.branches).toEqual([
      expect.objectContaining({ branch_id: 5, slots: 0, remaining: 0, not_shown: 0, first_start: null, last_end: null })
    ]);
  });
});
