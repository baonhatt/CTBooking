import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { getMovieByIdImpl } from './movies';

// The movie detail dialog lists the packages in the order customers see them: display order, then price, then id.
// Without an order they came back in id order, so one branch showed its single tickets first and another its
// membership packages first (03/12).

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
    'package_branches',
    'package_movies',
    'auditLogs'
  ]));
  insertRows(raw, 'movies', [{ id: 1, title: 'Phim', all_branches: 1, is_active: 1, created_at: 'x', updated_at: 'x' }]);
  const pkg = (id: number, name: string, price: number, display_order: number) => ({
    id,
    name,
    price,
    display_order,
    movie_scope: 'all_at_branch',
    all_branches: 1,
    is_active: 1,
    created_at: 'x',
    updated_at: 'x'
  });
  insertRows(raw, 'ticket_packages', [
    pkg(1, 'Gói hội viên 8 vé', 1100000, 0),
    pkg(2, 'Vé 2 người', 350000, 0),
    pkg(3, 'Vé 1 người', 200000, 0),
    pkg(4, 'Gói đặt lên đầu', 900000, -1)
  ]);
});

describe('getMovieByIdImpl: order of the applicable packages', () => {
  it('display order first, then price, then id (as the customer site)', async () => {
    const movie: any = await getMovieByIdImpl(db, tables, 1);
    expect(movie.applicable_packages.map((item: any) => item.id)).toEqual([4, 3, 2, 1]);
  });
});
