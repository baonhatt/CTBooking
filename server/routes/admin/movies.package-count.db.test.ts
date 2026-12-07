import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { getMovieByIdImpl, listAdminMoviesImpl } from './movies';

// "Gói đang bán" on the movie list: package_count counts the packages that sell each movie, by the same rule as the
// packages listed in the movie detail (applicable_packages).

const S: any = schema;
const NOW = '2026-12-07T03:00:00.000Z';
let db: any;
let raw: any;

function movie(id: number, overrides: Record<string, unknown> = {}) {
  return { id, title: `Movie ${id}`, all_branches: 1, is_active: 1, created_at: NOW, updated_at: NOW, ...overrides };
}

function ticketPackage(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Gói ${id}`,
    code: `P${id}`,
    price: 1000 * id,
    movie_scope: 'selected',
    is_active: 1,
    all_branches: 1,
    created_at: NOW,
    updated_at: NOW,
    ...overrides
  };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb([
    'movies',
    'movie_branches',
    'ticket_packages',
    'package_branches',
    'package_movies',
    'genres',
    'movie_genres',
    'auditLogs'
  ]));
  insertRows(raw, 'movies', [movie(1), movie(2, { all_branches: 0 }), movie(3, { all_branches: 0 })]);
  insertRows(raw, 'movie_branches', [
    { movie_id: 2, branch_id: 1 },
    { movie_id: 3, branch_id: 2 }
  ]);
  insertRows(raw, 'ticket_packages', [
    // selects movies 1 and 2
    ticketPackage(10),
    // every movie of branch 1
    ticketPackage(11, { movie_scope: 'all_at_branch', all_branches: 0 }),
    // not counted: hidden, deleted, VR
    ticketPackage(12, { is_active: 0 }),
    ticketPackage(13, { deleted_at: NOW }),
    ticketPackage(14, { type: 'vr' })
  ]);
  insertRows(raw, 'package_branches', [{ package_id: 11, branch_id: 1 }]);
  insertRows(raw, 'package_movies', [
    { package_id: 10, movie_id: 1 },
    { package_id: 10, movie_id: 2 },
    { package_id: 12, movie_id: 1 },
    { package_id: 13, movie_id: 1 },
    { package_id: 14, movie_id: 1 }
  ]);
});

const list = (options: Record<string, unknown> = {}) =>
  listAdminMoviesImpl(db, { movies: S.movies }, { page: 1, pageSize: 50, sort: 'title', dir: 'asc', ...options });

describe('movie list package_count', () => {
  it('counts the active movie packages that select the movie or sell every movie of one of its branches', async () => {
    const countOf = Object.fromEntries((await list()).items.map((row: any) => [row.id, row.package_count]));
    // movie 1 (every branch): package 10 selects it, package 11 sells every movie at branch 1
    // movie 2 (branch 1): the same two; movie 3 (branch 2): none
    expect(countOf).toEqual({ 1: 2, 2: 2, 3: 0 });
  });

  it('gives the same number as the packages of the movie detail', async () => {
    const tables = { movies: S.movies, ticket_packages: S.ticket_packages, auditLogs: S.auditLogs };
    for (const row of (await list()).items as any[]) {
      const detail: any = await getMovieByIdImpl(db, tables, row.id);
      expect(row.package_count).toBe(detail.applicable_packages.length);
    }
  });

  it('counts only the packages of the staff member branches', async () => {
    const countOf = Object.fromEntries(
      (await list({ restrictToBranchIds: [2] })).items.map((row: any) => [row.id, row.package_count])
    );
    // package 10 is for every branch, package 11 for branch 1 only
    expect(countOf).toEqual({ 1: 1, 3: 0 });
  });
});
