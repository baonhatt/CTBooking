import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { updateMovieImpl } from './movies';

// A movie that an active package selects cannot be hidden. The edit form always sends is_active, so the check runs only
// when the save takes the movie from shown to hidden; saving a movie that is already hidden is allowed.

const S: any = schema;
const tables = { movies: S.movies, ticket_packages: S.ticket_packages, auditLogs: S.auditLogs };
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
    'package_movies',
    'showtimes',
    'auditLogs'
  ]));
  insertRows(raw, 'movies', [
    { id: 1, title: 'Phim đang chiếu', all_branches: 1, is_active: 1, created_at: 'x', updated_at: 'x' },
    { id: 2, title: 'Phim đã ẩn', all_branches: 1, is_active: 0, created_at: 'x', updated_at: 'x' }
  ]);
  insertRows(raw, 'ticket_packages', [
    { id: 5, name: 'Gói chọn phim', price: 100000, movie_scope: 'selected', all_branches: 1, is_active: 1, created_at: 'x', updated_at: 'x' }
  ]);
  insertRows(raw, 'package_movies', [
    { package_id: 5, movie_id: 1, created_at: 'x', updated_at: 'x' },
    { package_id: 5, movie_id: 2, created_at: 'x', updated_at: 'x' }
  ]);
});

const movieRow = (id: number) => raw.prepare('SELECT title, is_active FROM movies WHERE id = ?').get(id) as any;

describe('updateMovieImpl: hiding a movie a package selects', () => {
  it('a shown movie being hidden is refused with 400 and stays shown', async () => {
    await expect(updateMovieImpl(db, tables, 1, { title: 'Phim đang chiếu', is_active: false })).rejects.toMatchObject({
      statusCode: 400
    });
    expect(movieRow(1)).toMatchObject({ is_active: 1 });
  });

  it('a movie already hidden saves with is_active false (no change of state)', async () => {
    await updateMovieImpl(db, tables, 2, { title: 'Phim đã ẩn (sửa)', is_active: false });
    expect(movieRow(2)).toEqual({ title: 'Phim đã ẩn (sửa)', is_active: 0 });
  });

  it('a shown movie saved as shown is not checked', async () => {
    await updateMovieImpl(db, tables, 1, { title: 'Tên mới', is_active: true });
    expect(movieRow(1)).toEqual({ title: 'Tên mới', is_active: 1 });
  });
});
