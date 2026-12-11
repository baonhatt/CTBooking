import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listAdminMoviesImpl, listDeletedMoviesImpl } from './movies';
import { listTicketPackagesImpl, listDeletedTicketPackagesImpl, exportTicketPackagesImpl } from './tickets';
import { listPostsImpl } from './posts';
import { listShowtimesForAllBranchesImpl } from './showtimes';

// The filters of the "Vận hành rạp" lists (movies, ticket packages, posts, showtimes) on a real in-memory SQLite
// database, so the new WHERE and ORDER BY clauses really run.

const TABLES = [
  'movies',
  'movie_branches',
  'ticket_packages',
  'package_branches',
  'package_movies',
  'genres',
  'movie_genres',
  'package_features',
  'branches',
  'staffs',
  'posts',
  'post_branches',
  'showtimes',
  'auditLogs'
];

const S: any = schema;
const NOW = '2026-12-10T03:00:00.000Z';
let db: any;
let raw: any;

function movie(id: number, overrides: Record<string, unknown> = {}) {
  return { id, title: `Movie ${id}`, description: 'desc', all_branches: 1, is_active: 1, created_at: NOW, updated_at: NOW, ...overrides };
}

function ticketPackage(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Gói ${id}`,
    code: `CODE${id}`,
    price: 100000,
    type: 'movie',
    movie_scope: 'selected',
    is_active: 1,
    all_branches: 1,
    display_order: 0,
    created_at: NOW,
    updated_at: NOW,
    ...overrides
  };
}

function link(tableName: string, keyColumn: string, pairs: Array<[number, number]>) {
  insertRows(
    raw,
    tableName,
    pairs.map(([recordId, branchId]) => ({ [keyColumn]: recordId, branch_id: branchId, created_at: NOW, updated_at: NOW }))
  );
}

const ids = (result: { items: any[] }) => result.items.map((item: any) => item.id);

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(TABLES));
  insertRows(raw, 'branches', [
    { id: 1, name: 'CN Hà Nội', is_active: 1, created_at: NOW, updated_at: NOW },
    { id: 2, name: 'CN Sài Gòn', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
});

describe('movie list: the "Gói vé" filter (packages)', () => {
  beforeEach(() => {
    // 1: every branch, selected by package 10 and sold by package 11 (every movie at branch 1). 2: branch 1 only, sold by the "every movie" package 11 of branch 1.
    // 3: branch 2 only, no package. 4: inactive, no branch yet, so no package.
    insertRows(raw, 'movies', [
      movie(1),
      movie(2, { all_branches: 0 }),
      movie(3, { all_branches: 0 }),
      movie(4, { is_active: 0, all_branches: 0 })
    ]);
    link('movie_branches', 'movie_id', [[2, 1], [3, 2]]);
    insertRows(raw, 'ticket_packages', [
      ticketPackage(10, { all_branches: 0 }),
      ticketPackage(11, { all_branches: 0, movie_scope: 'all_at_branch' }),
      // Turned off and deleted packages sell nothing
      ticketPackage(12, { is_active: 0 }),
      ticketPackage(13, { deleted_at: NOW })
    ]);
    link('package_branches', 'package_id', [[10, 1], [11, 1]]);
    insertRows(raw, 'package_movies', [
      { package_id: 10, movie_id: 1 },
      { package_id: 12, movie_id: 3 },
      { package_id: 13, movie_id: 4 }
    ]);
  });

  const list = (options: Record<string, unknown> = {}) =>
    listAdminMoviesImpl(db, { movies: S.movies }, { page: 1, pageSize: 10, sort: 'title', dir: 'asc', ...options });

  it('none: only the movies no active package sells, counted over every page', async () => {
    const result = await list({ packages: 'none' });
    expect(ids(result)).toEqual([3, 4]);
    expect(result.total).toBe(2);
    expect(result.items.every((item: any) => item.package_count === 0)).toBe(true);
  });

  it('some: only the movies a package sells, with their count, scope and genres', async () => {
    const result = await list({ packages: 'some' });
    expect(ids(result)).toEqual([1, 2]);
    expect(result.items.map((item: any) => item.package_count)).toEqual([2, 1]);
    expect(result.items[1]).toMatchObject({ all_branches: false, branch_ids: [1], genres: [] });
  });

  it('pages after the filter and keeps the other filters', async () => {
    const second = await list({ packages: 'none', pageSize: 1, page: 2 });
    expect(ids(second)).toEqual([4]);
    expect(second.total).toBe(2);
    expect(ids(await list({ packages: 'none', status: 'active' }))).toEqual([3]);
    expect(ids(await list({ packages: 'none', branch_id: 2 }))).toEqual([3]);
  });

  it('branch staff count only the packages of their branches', async () => {
    // Staff of branch 2 do not see packages 10 and 11 (branch 1), so movie 1 has no package for them
    expect(ids(await list({ packages: 'none', restrictToBranchIds: [2] }))).toEqual([1, 3]);
  });

  it('without the filter the list is unchanged', async () => {
    const result = await list();
    expect(ids(result)).toEqual([1, 2, 3, 4]);
    expect(result.total).toBe(4);
  });
});

describe('deleted movies: search', () => {
  it('ignores the spaces around the text', async () => {
    insertRows(raw, 'movies', [movie(1, { title: 'Avatar', deleted_at: NOW }), movie(2, { title: 'Dune', deleted_at: NOW })]);
    const result = await listDeletedMoviesImpl(db, { movies: S.movies, staffs: S.staffs }, { search: '  avat  ' });
    expect(ids(result)).toEqual([1]);
  });
});

describe('ticket package list: search, status, movie and order', () => {
  const tables = { ticket_packages: S.ticket_packages, movies: S.movies };
  const list = (options: Record<string, unknown> = {}) =>
    listTicketPackagesImpl(db, tables, { page: 1, pageSize: 10, q: '', status: 'all', ...options } as any);

  beforeEach(() => {
    insertRows(raw, 'movies', [movie(1, { all_branches: 0 }), movie(2), movie(3, { all_branches: 0 })]);
    link('movie_branches', 'movie_id', [[1, 1], [3, 2]]);
    insertRows(raw, 'ticket_packages', [
      // Selects movie 1
      ticketPackage(1, { name: 'Vé thường', code: 'STD', display_order: 2, price: 50000 }),
      // Every movie at branch 1 (movie 1 is shown there, movie 3 is not)
      ticketPackage(2, { name: 'Vé mọi phim', code: 'ALL1', movie_scope: 'all_at_branch', all_branches: 0, display_order: 1, price: 90000 }),
      // VR: never sells a movie
      ticketPackage(3, { name: 'VR Space', code: 'VR01', type: 'vr', display_order: 1, price: 30000 }),
      // Turned off, selects movie 3
      ticketPackage(4, { name: 'Vé cũ', code: 'OLD', is_active: 0, display_order: 0, price: 70000 }),
      // An old row without movie_scope reads as "selected"
      ticketPackage(5, { name: 'Vé lẻ', code: 'LE', movie_scope: null, display_order: 3, price: 10000 })
    ]);
    link('package_branches', 'package_id', [[2, 1]]);
    insertRows(raw, 'package_movies', [
      { package_id: 1, movie_id: 1 },
      { package_id: 4, movie_id: 3 },
      { package_id: 5, movie_id: 2 }
    ]);
  });

  it('finds a package by its code, spaces around the text ignored', async () => {
    expect(ids(await list({ q: '  all1 ' }))).toEqual([2]);
    expect(ids(await list({ q: 'vr01' }))).toEqual([3]);
  });

  it('finds an UPPER CASE Vietnamese name typed in lower case and back; % is a plain letter', async () => {
    insertRows(raw, 'ticket_packages', [ticketPackage(6, { name: 'VÉ XEM PHIM 1 NGƯỜI', code: '6X310', description: null, display_order: 4 })]);
    expect(ids(await list({ q: '1 người' }))).toEqual([6]);
    expect(ids(await list({ q: '  1 người  ' }))).toEqual([6]);
    expect(ids(await list({ q: 'vé xem phim' }))).toEqual([6]);
    // The other way round: lower case names found by an UPPER CASE search
    expect(ids(await list({ q: 'VÉ THƯỜNG' }))).toEqual([1]);
    expect(ids(await list({ q: '%' }))).toEqual([]);
  });

  it('finds names without accents or in mixed case, and part of a code; names as typed first by default', async () => {
    insertRows(raw, 'ticket_packages', [
      ticketPackage(6, { name: 'VÉ XEM PHIM 1 NGƯỜI', code: '6X310', description: null, display_order: 4 }),
      ticketPackage(7, { name: 'Vé 1 nguoi', code: 'NG1', description: null, display_order: 0 })
    ]);
    expect(ids(await list({ q: '6x31' }))).toEqual([6]);
    expect(ids(await list({ q: 've thuong' }))).toEqual([1]);
    // No accent typed: the default order (display order) stays
    expect(ids(await list({ q: 'nguoi' }))).toEqual([7, 6]);
    // Accents typed: the name written that way comes first, the other still matches
    expect(ids(await list({ q: 'người' }))).toEqual([6, 7]);
    expect(ids(await list({ q: 'NgƯời' }))).toEqual([6, 7]);
    // A clicked column keeps its own order
    expect(ids(await list({ q: 'người', sort: 'display_order', dir: 'asc' }))).toEqual([7, 6]);
  });

  it('status: active, inactive and all; includeInactive still works without a status', async () => {
    expect(ids(await list({ status: 'inactive' }))).toEqual([4]);
    expect(ids(await list({ status: 'active' }))).not.toContain(4);
    expect((await list({ status: 'all' })).total).toBe(5);
    expect((await list({ status: undefined, includeInactive: false })).total).toBe(4);
    expect((await list({ status: undefined, includeInactive: true })).total).toBe(5);
  });

  it('movie_id: the packages that select the movie, or sell every movie at one of its branches', async () => {
    expect(ids(await list({ movie_id: 1 }))).toEqual([2, 1]);
    // Movie 3 is shown at branch 2 only: the "every movie at branch 1" package does not sell it
    expect(ids(await list({ movie_id: 3 }))).toEqual([4]);
    // Movie 2 is for every branch, so every "every movie" package sells it; package 5 has no movie_scope
    expect(ids(await list({ movie_id: 2 }))).toEqual([2, 5]);
    expect(ids(await list({ movie_id: 1, type: 'vr' }))).toEqual([]);
  });

  it('no sort: the order customers see (display order, then price, then id)', async () => {
    expect(ids(await list())).toEqual([4, 3, 2, 1, 5]);
  });

  it('total is the real count over every page', async () => {
    const result = await list({ pageSize: 2 });
    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(5);
  });

  it('member_only: only the packages sold to members, with the other filters kept', async () => {
    raw.prepare('UPDATE ticket_packages SET is_member_only = 1 WHERE id IN (3, 5)').run();
    const result = await list({ member_only: true });
    expect(ids(result)).toEqual([3, 5]);
    expect(result.total).toBe(2);
    expect(ids(await list({ member_only: true, type: 'movie' }))).toEqual([5]);
    expect((await list({ member_only: false })).total).toBe(5);
  });

  // Package 1 (every branch) selects movie 1, shown at branch 1 only: hidden at branch 2.
  // Package 4 (every branch, turned off in the fixture) selects movie 3, shown at branch 2 only: hidden at branch 1 once
  // it is on sale (turnPackage4On). Package 2 sells every movie at branch 1, package 5 selects movie 2 (every branch),
  // package 3 is VR: never hidden.
  const turnPackage4On = () => raw.prepare('UPDATE ticket_packages SET is_active = 1 WHERE id = 4').run();

  it('hidden_only: a stopped package never counts, whatever the status filter says (stopped, not short of movies)', async () => {
    expect(ids(await list({ hidden_only: true, status: 'all' }))).toEqual([1]);
    expect(ids(await list({ hidden_only: true, status: 'active' }))).toEqual([1]);
    // "Ngừng bán" with it finds nothing (the screen resets the status to "Đang bán" when the filter is picked)
    expect(ids(await list({ hidden_only: true, status: 'inactive' }))).toEqual([]);
  });

  it('hidden_only: the movie packages customers cannot see at some branch, counted over every page', async () => {
    turnPackage4On();
    const result = await list({ hidden_only: true });
    expect(ids(result)).toEqual([4, 1]);
    expect(result.total).toBe(2);
    expect(result.items[1].hidden_at_branches).toEqual([{ id: 2, name: 'CN Sài Gòn' }]);

    const second = await list({ hidden_only: true, pageSize: 1, page: 2 });
    expect(ids(second)).toEqual([1]);
    expect(second.total).toBe(2);
    expect(second.totalPages).toBe(2);
  });

  it('hidden_only with a branch: hidden at that branch; other filters and sorting still apply', async () => {
    turnPackage4On();
    expect(ids(await list({ hidden_only: true, branch_id: 2 }))).toEqual([1]);
    expect(ids(await list({ hidden_only: true, branch_id: 1 }))).toEqual([4]);
    expect(ids(await list({ hidden_only: true, status: 'active' }))).toEqual([4, 1]);
    expect(ids(await list({ hidden_only: true, type: 'vr' }))).toEqual([]);
    // Package 1 costs 50 000, package 4 costs 70 000
    expect(ids(await list({ hidden_only: true, sort: 'price', dir: 'asc' }))).toEqual([1, 4]);
  });

  it('hidden_only for branch staff: only hidden at one of their branches (what their label shows)', async () => {
    turnPackage4On();
    // Package 1 is hidden at branch 2 only: not counted for the staff of branch 1
    expect(ids(await list({ hidden_only: true, restrictToBranchIds: [1] }))).toEqual([4]);
    expect(ids(await list({ hidden_only: true, restrictToBranchIds: [2] }))).toEqual([1]);
  });

  it('export: every page with the filters, plus the branch and movie names the file shows', async () => {
    const all = await exportTicketPackagesImpl(db, { ...tables, branches: S.branches }, { q: '', status: 'all' });
    expect(all.total).toBe(5);
    expect(all.truncated).toBe(false);
    expect(ids(all)).toEqual([4, 3, 2, 1, 5]);
    const byId = new Map(all.items.map((item: any) => [item.id, item]));
    expect(byId.get(1)).toMatchObject({ movie_titles: ['Movie 1'], branch_names: [] });
    expect(byId.get(2)).toMatchObject({ movie_titles: [], branch_names: ['CN Hà Nội'] });
    expect(byId.get(3)).toMatchObject({ movie_titles: [], branch_names: [] });

    // Package 4 is stopped: not "hidden for lack of a movie", even with every status asked
    const hidden = await exportTicketPackagesImpl(db, tables, { q: '', status: 'all', hidden_only: true });
    expect(ids(hidden)).toEqual([1]);
    expect(hidden.total).toBe(1);
  });

  it('deleted packages: found by name or code, spaces ignored', async () => {
    insertRows(raw, 'ticket_packages', [ticketPackage(20, { name: 'Gói Tết', code: 'TET26', deleted_at: NOW })]);
    const deleted = (search: string) =>
      listDeletedTicketPackagesImpl(db, { ticket_packages: S.ticket_packages, staffs: S.staffs, branches: S.branches }, { search });
    expect(ids(await deleted(' tet26 '))).toEqual([20]);
    expect(ids(await deleted('gói tết'))).toEqual([20]);
    expect(ids(await deleted(' GÓI TẾT '))).toEqual([20]);
  });
});

describe('post list: branch, featured, sort and search', () => {
  const tables = { posts: S.posts, auditLogs: S.auditLogs };
  const list = (options: Record<string, unknown> = {}) => listPostsImpl(db, tables, { page: 1, pageSize: 10, ...options });

  beforeEach(() => {
    insertRows(raw, 'posts', [
      { id: 1, title: 'Khai trương', slug: 'a', content: '<span>x</span>', excerpt: 'Rạp mới', status: 'published', all_branches: 1, is_featured: 1, view_count: 5, published_at: '2026-12-01', created_at: NOW, updated_at: '2026-12-01' },
      { id: 2, title: 'Ưu đãi', slug: 'b', content: '<p>giảm giá</p>', excerpt: 'Giảm 20%', status: 'draft', all_branches: 0, is_featured: 0, view_count: 50, created_at: NOW, updated_at: '2026-12-03' },
      { id: 3, title: 'Lịch nghỉ', slug: 'c', content: '<p>nghỉ</p>', excerpt: null, status: 'archived', all_branches: 0, is_featured: null, view_count: 9, created_at: NOW, updated_at: '2026-12-02' }
    ]);
    insertRows(raw, 'post_branches', [
      { post_id: 2, branch_id: 1, created_at: NOW, updated_at: NOW },
      { post_id: 3, branch_id: 2, created_at: NOW, updated_at: NOW }
    ]);
  });

  it('branch_id: the posts shown at that branch, posts for every branch included', async () => {
    expect(ids(await list({ branch_id: 1 }))).toEqual([1, 2]);
    expect((await list({ branch_id: 2 })).total).toBe(2);
  });

  it('featured: yes and no (a post without the flag is not featured)', async () => {
    expect(ids(await list({ featured: 'yes' }))).toEqual([1]);
    expect(ids(await list({ featured: 'no' }))).toEqual([2, 3]);
  });

  it('sorts by views and by last update, both directions', async () => {
    expect(ids(await list({ sort: 'view_count', dir: 'desc' }))).toEqual([2, 3, 1]);
    expect(ids(await list({ sort: 'updated_at', dir: 'asc' }))).toEqual([1, 3, 2]);
    // An unknown column keeps the default order (published, draft, archived)
    expect(ids(await list({ sort: 'content' }))).toEqual([1, 2, 3]);
  });

  it('searches the title only, not the summary or the article HTML, spaces ignored', async () => {
    expect(ids(await list({ q: ' 20% ' }))).toEqual([]);
    expect(ids(await list({ q: 'giảm' }))).toEqual([]);
    expect(ids(await list({ q: 'span' }))).toEqual([]);
    expect(ids(await list({ q: ' lịch ' }))).toEqual([3]);
  });

  it('finds a Vietnamese title in any letter case', async () => {
    expect(ids(await list({ q: 'ưu đãi' }))).toEqual([2]);
    expect(ids(await list({ q: '  ƯU ĐÃI ' }))).toEqual([2]);
    expect(ids(await list({ q: 'KHAI TRƯƠNG' }))).toEqual([1]);
    expect(ids(await list({ q: '_' }))).toEqual([]);
  });

  it('finds a Vietnamese title typed without accents', async () => {
    expect(ids(await list({ q: 'uu dai' }))).toEqual([2]);
    expect(ids(await list({ q: 'KHAI TRUONG' }))).toEqual([1]);
    expect(ids(await list({ q: 'RAP MOI' }))).toEqual([]);
    expect(ids(await list({ q: ' lich  nghi ' }))).toEqual([3]);
  });
});

describe('showtimes: movie state on each slot', () => {
  it('marks the slots of a turned-off movie, not those of a deleted one', async () => {
    insertRows(raw, 'movies', [movie(1), movie(2, { is_active: 0 }), movie(3, { is_active: 0, deleted_at: NOW })]);
    insertRows(raw, 'showtimes', [
      { id: 1, branch_id: 1, movie_id: 1, start_time: '10:00', end_time: '11:00', created_at: NOW, updated_at: NOW },
      { id: 2, branch_id: 1, movie_id: 2, start_time: '12:00', end_time: '13:00', created_at: NOW, updated_at: NOW },
      { id: 3, branch_id: 1, movie_id: 3, start_time: '14:00', end_time: '15:00', created_at: NOW, updated_at: NOW }
    ]);
    const { items } = await listShowtimesForAllBranchesImpl(db, { showtimes: S.showtimes, movies: S.movies }, null);
    expect(items.map((slot: any) => [slot.id, slot.movie_inactive, slot.movie_deleted])).toEqual([
      [1, false, false],
      [2, true, false],
      [3, false, true]
    ]);
  });
});
