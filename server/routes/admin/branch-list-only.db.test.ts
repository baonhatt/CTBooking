import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createMovieImpl, updateMovieImpl } from './movies';
import { createTicketPackageImpl, updateTicketPackageImpl } from './tickets';

// Movies and packages are never "every branch" (user, 03/12/2026): a branch opened later is added by hand, never gets
// them on its own. Sending { all_branches: true } is refused with 400 and nothing is written; a list of branches saves.

const S: any = schema;
const movieTables = { movies: S.movies, ticket_packages: S.ticket_packages, auditLogs: S.auditLogs };
const packageTables = { ticket_packages: S.ticket_packages, movies: S.movies, auditLogs: S.auditLogs };
const MESSAGE = /chi nhánh mở sau phải chọn thêm/;
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb([
    'branches',
    'movies',
    'movie_branches',
    'movie_genres',
    'genres',
    'ticket_packages',
    'package_branches',
    'package_movies',
    'package_features',
    'showtimes',
    'auditLogs'
  ]));
  insertRows(raw, 'branches', [{ id: 1, name: 'HCM | CN Một', code: 'B1', is_active: 1, created_at: 'x', updated_at: 'x' }]);
  insertRows(raw, 'movies', [{ id: 5, title: 'Phim cũ', all_branches: 0, is_active: 1, created_at: 'x', updated_at: 'x' }]);
  insertRows(raw, 'movie_branches', [{ movie_id: 5, branch_id: 1, created_at: 'x', updated_at: 'x' }]);
  insertRows(raw, 'ticket_packages', [
    { id: 9, name: 'Gói cũ', price: 100000, type: 'vr', all_branches: 0, is_active: 1, created_at: 'x', updated_at: 'x' }
  ]);
});

const count = (table: string) => (raw.prepare(`SELECT count(*) AS n FROM ${table}`).get() as any).n;
const scopeOf = (table: string, id: number) => (raw.prepare(`SELECT all_branches FROM ${table} WHERE id = ?`).get(id) as any).all_branches;

describe('movies: a list of branches only', () => {
  it('create with every branch is refused with 400, nothing saved', async () => {
    await expect(
      createMovieImpl(db, movieTables, { title: 'Phim mới', duration_min: 90, all_branches: true } as any)
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(MESSAGE) });
    expect(count('movies')).toBe(1);
  });

  it('moving a movie to every branch is refused with 400, the movie keeps its branch', async () => {
    await expect(updateMovieImpl(db, movieTables, 5, { all_branches: true } as any)).rejects.toMatchObject({ statusCode: 400 });
    expect(scopeOf('movies', 5)).toBe(0);
  });

  it('create with a list of branches saves', async () => {
    await createMovieImpl(db, movieTables, { title: 'Phim mới', duration_min: 90, all_branches: false, branch_ids: [1] } as any);
    expect(count('movies')).toBe(2);
  });
});

describe('packages: a list of branches only', () => {
  it('create with every branch is refused with 400, nothing saved', async () => {
    await expect(
      createTicketPackageImpl(db, packageTables, { name: 'VR mới', price: 90000, type: 'vr', all_branches: true }, {})
    ).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(MESSAGE) });
    expect(count('ticket_packages')).toBe(1);
  });

  it('moving a package to every branch is refused with 400', async () => {
    await expect(updateTicketPackageImpl(db, packageTables, 9, { all_branches: true }, {})).rejects.toMatchObject({ statusCode: 400 });
    expect(scopeOf('ticket_packages', 9)).toBe(0);
  });
});
