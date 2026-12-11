import { describe, it, expect, beforeEach } from 'vitest';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listAdminMoviesImpl, listDeletedMoviesImpl, getMovieByIdImpl } from './movies';
import { listDeletedTicketPackagesImpl, listTicketPackagesImpl, getTicketPackageImpl } from './tickets';
import { listVouchersImpl, listDeletedVouchersImpl, listVoucherPackageOptionsImpl, getVoucherImpl, restoreVoucherImpl } from './vouchers';
import {
  listBranchesImpl,
  listAdminBranchOptionsImpl,
  listBranchUnusedCodesImpl,
  listDeletedBranchesImpl,
  listBranchOptionsImpl
} from './branches';
import { listToysImpl } from './toys';
import { listSiteMediaImpl, isAllowedUploadFolder, staffCanModifySiteMedia, createSiteMediaImpl } from './site-media';

// The admin list queries run on a real in-memory SQLite database, so the WHERE clauses (deleted rows, branch scope,
// filters) are really exercised.

const TABLES = [
  'movies',
  'movie_branches',
  'ticket_packages',
  'package_branches',
  'package_movies',
  'bookings',
  'booking_items',
  'booking_item_movies',
  'branches',
  'branch_banners',
  'branch_payment_accounts',
  'genres',
  'movie_genres',
  'package_features',
  'staffs',
  'vouchers',
  'voucher_branches',
  'voucher_packages',
  'toys',
  'site_media',
  'site_media_branches',
  'auditLogs'
];

const S: any = schema;
let db: any;
let raw: any;

const NOW = '2026-11-20T03:00:00.000Z';

/** Link rows giving records of a kind their branches: [record id, branch id] pairs. */
function linkBranches(tableName: string, keyColumn: string, pairs: Array<[number, number]>) {
  insertRows(
    raw,
    tableName,
    pairs.map(([recordId, branchId]) => ({ [keyColumn]: recordId, branch_id: branchId }))
  );
}

/** Gives a movie these genres (in order), creating the genres that do not exist yet. */
function giveGenres(movieId: number, names: string[]) {
  names.forEach((name, position) => {
    const slug = name.toLowerCase();
    let genre = raw.prepare('SELECT id FROM genres WHERE slug = ?').get(slug) as any;
    if (!genre) {
      insertRows(raw, 'genres', [{ name, slug, created_at: NOW, updated_at: NOW }]);
      genre = raw.prepare('SELECT id FROM genres WHERE slug = ?').get(slug);
    }
    insertRows(raw, 'movie_genres', [{ movie_id: movieId, genre_id: genre.id, position, created_at: NOW, updated_at: NOW }]);
  });
}

function movie(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Movie ${id}`,
    description: 'desc',
    rating: 8,
    duration_min: 100,
    cover_image: `https://img/${id}.jpg`,
    detail_images: '[]',
    all_branches: 1,
    created_at: NOW,
    updated_at: NOW,
    is_active: 1,
    release_date: '2026-01-01',
    deleted_at: null,
    ...overrides
  };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(TABLES));
  insertRows(raw, 'branches', [
    { id: 1, name: 'CN Hà Nội', code: 'HN', address: 'HN street', phone: '1', email: 'a@x', is_default: 1, is_active: 1, is_open: 1, settings: '{}', created_at: NOW, updated_at: NOW },
    { id: 2, name: 'CN Sài Gòn', code: 'SG', address: 'SG street', phone: '2', email: 'b@x', is_default: 0, is_active: 1, is_open: 1, created_at: NOW, updated_at: NOW },
    { id: 3, name: 'CN Đà Nẵng', code: 'DN', address: 'DN street', is_default: 0, is_active: 0, is_open: 1, created_at: NOW, updated_at: NOW },
    { id: 4, name: 'CN Cũ', code: 'OLD', is_default: 0, is_active: 0, is_open: 0, created_at: NOW, updated_at: NOW, deleted_at: NOW },
    { id: 5, name: 'CN Cũ 2', code: 'OLD2', is_default: 0, is_active: 0, is_open: 0, created_at: NOW, updated_at: NOW, deleted_at: NOW }
  ]);
});

describe('GET /api/admin/movies (listAdminMoviesImpl)', () => {
  beforeEach(() => {
    insertRows(raw, 'movies', [
      movie(1),
      movie(2, { all_branches: 0 }),
      movie(3, { all_branches: 0 }),
      movie(4, { is_active: 0 }),
      movie(5, { deleted_at: NOW, is_active: 0 }),
      movie(6, { deleted_at: NOW })
    ]);
    linkBranches('movie_branches', 'movie_id', [[2, 1], [3, 2]]);
    giveGenres(2, ['Action', 'Drama']);
  });

  const list = (options: Record<string, unknown> = {}) =>
    listAdminMoviesImpl(db, { movies: S.movies }, { page: 1, pageSize: 50, sort: 'title', dir: 'asc', ...options });

  it('never returns deleted movies, for any status', async () => {
    for (const status of ['all', 'active', 'inactive'] as const) {
      const r = await list({ status });
      expect(r.items.map((m: any) => m.id)).not.toContain(5);
      expect(r.items.map((m: any) => m.id)).not.toContain(6);
    }
    expect((await list()).total).toBe(4);
  });

  it('filters by status', async () => {
    expect((await list({ status: 'active' })).items.map((m: any) => m.id)).toEqual([1, 2, 3]);
    expect((await list({ status: 'inactive' })).items.map((m: any) => m.id)).toEqual([4]);
  });

  it('branch staff see global movies and their own branches only', async () => {
    const r = await list({ restrictToBranchIds: [1] });
    expect(r.items.map((m: any) => m.id)).toEqual([1, 2, 4]);
    expect(r.total).toBe(3);
  });

  it('a staff member with no branch sees nothing', async () => {
    expect((await list({ restrictToBranchIds: [] })).items).toEqual([]);
  });

  it('filters by the chosen branch (global movies included)', async () => {
    expect((await list({ branch_id: 2 })).items.map((m: any) => m.id)).toEqual([1, 3, 4]);
  });

  it('searches the title only, never the description', async () => {
    raw.prepare("UPDATE movies SET description = 'Khách được tham gia trận chiến' WHERE id = 3").run();
    expect((await list({ q: 'tham' })).items).toEqual([]);
    expect((await list({ q: 'trận chiến' })).items).toEqual([]);
    expect((await list({ q: ' MOVIE 3 ' })).items.map((m: any) => m.id)).toEqual([3]);
  });

  it('searches the title and pages', async () => {
    const r = await list({ q: 'movie 3' });
    expect(r.items.map((m: any) => m.id)).toEqual([3]);
    const page2 = await list({ page: 2, pageSize: 2 });
    expect(page2.items.map((m: any) => m.id)).toEqual([3, 4]);
    expect(page2.total).toBe(4);
  });

  it('returns only the columns the screens read, genres parsed and the branch scope', async () => {
    const r = await list({ q: 'movie 2' });
    expect(Object.keys(r.items[0]).sort()).toEqual(
      [
        'id',
        'title',
        'release_date',
        'duration_min',
        'genres',
        'cover_image',
        'updated_at',
        'rating',
        'is_active',
        'all_branches',
        'branch_ids',
        'package_count'
      ].sort()
    );
    expect(r.items[0].genres).toEqual(['Action', 'Drama']);
    expect(r.items[0].all_branches).toBe(false);
    expect(r.items[0].branch_ids).toEqual([1]);
    const global = await list({ q: 'movie 1' });
    expect(global.items[0]).toMatchObject({ all_branches: true, branch_ids: [] });
    expect(r.items[0]).not.toHaveProperty('branch');
    expect(r.items[0]).not.toHaveProperty('description');
  });
});

describe('movie detail and deleted movies', () => {
  beforeEach(() => {
    insertRows(raw, 'movies', [movie(1), movie(7, { deleted_at: NOW })]);
    giveGenres(7, ['Horror']);
    insertRows(raw, 'ticket_packages', [
      { id: 10, name: 'VIP', code: 'VIP1', price: 90000, movie_scope: 'selected', is_active: 1, all_branches: 0, description: 'x', created_at: NOW, updated_at: NOW },
      { id: 11, name: 'Thường', code: 'STD', price: 50000, movie_scope: 'selected', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
      { id: 12, name: 'Khác', code: 'OTH', price: 1, movie_scope: 'selected', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
      { id: 13, name: 'Mọi phim', code: 'ALLM', price: 2, movie_scope: 'all_at_branch', is_active: 1, all_branches: 0, created_at: NOW, updated_at: NOW }
    ]);
    linkBranches('package_branches', 'package_id', [[10, 1], [13, 2]]);
    insertRows(raw, 'package_movies', [
      { package_id: 10, movie_id: 1 },
      { package_id: 11, movie_id: 1 },
      { package_id: 11, movie_id: 2 },
      { package_id: 12, movie_id: 2 }
    ]);
    insertRows(raw, 'bookings', [{ id: 1, payment_status: 'paid', total_price: 100, ticket_count: 1, created_at: NOW, updated_at: NOW }]);
    insertRows(raw, 'booking_items', [
      { id: 1, booking_id: 1, position: 0, package_id: 10, package_type: 'movie', unit_price: 100, quantity: 1, line_total: 100, created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'booking_item_movies', [{ item_id: 1, position: 0, movie_id: 1, title: 'Movie 1', created_at: NOW, updated_at: NOW }]);
  });

  it('the package list searches the name and the code, never the description or the type', async () => {
    const tables = { ticket_packages: S.ticket_packages, movies: S.movies, staffs: S.staffs, branches: S.branches, auditLogs: S.auditLogs };
    raw.prepare("UPDATE ticket_packages SET description = 'Gói dành cho khách tham quan' WHERE id = 11").run();
    const found = async (q: string) =>
      (await listTicketPackagesImpl(db, tables, { page: 1, pageSize: 10, q, includeInactive: true })).items.map((item: any) => item.id);
    expect(await found('tham quan')).toEqual([]);
    expect(await found('movie')).toEqual([]);
    expect(await found(' thuong ')).toEqual([11]);
    expect(await found('vip1')).toEqual([10]);
  });

  it('detail has no stats and its packages carry id, name, code, price and branches only', async () => {
    const r: any = await getMovieByIdImpl(db, { movies: S.movies, ticket_packages: S.ticket_packages, auditLogs: S.auditLogs }, 1);
    expect(r).not.toHaveProperty('stats');
    expect(r).not.toHaveProperty('branch');
    // Packages that select the movie, and packages of every movie of a branch the movie is shown at,
    // in the customer order (same display order here, so by price)
    expect(r.applicable_packages).toEqual([
      { id: 13, name: 'Mọi phim', code: 'ALLM', price: 2, all_branches: false, branch_ids: [2] },
      { id: 11, name: 'Thường', code: 'STD', price: 50000, all_branches: true, branch_ids: [] },
      { id: 10, name: 'VIP', code: 'VIP1', price: 90000, all_branches: false, branch_ids: [1] }
    ]);
  });

  it('deleted movies list: only the shown fields, genres as an array', async () => {
    const r = await listDeletedMoviesImpl(db, { movies: S.movies, staffs: S.staffs }, { page: 1, pageSize: 10 });
    expect(r.items).toHaveLength(1);
    expect(Object.keys(r.items[0]).sort()).toEqual(
      ['id', 'title', 'cover_image', 'genres', 'rating', 'duration_min', 'release_date', 'deleted_at', 'deleted_by_staff_name'].sort()
    );
    expect(r.items[0].genres).toEqual(['Horror']);
  });
});

describe('staff with no branch see no movie and no package', () => {
  // restrictToBranchIds = [] is a staff member with no branch: never the same as the Super Admin (null)
  beforeEach(() => {
    insertRows(raw, 'movies', [movie(1), movie(7, { deleted_at: NOW })]);
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'All', code: 'A', price: 1, type: 'movie', movie_scope: 'all_at_branch', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
      { id: 2, name: 'Old', code: 'O', price: 1, type: 'movie', movie_scope: 'selected', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW, deleted_at: NOW }
    ]);
  });

  const movieTables = { movies: S.movies, staffs: S.staffs, ticket_packages: S.ticket_packages, auditLogs: S.auditLogs };
  const packageTables = { ticket_packages: S.ticket_packages, movies: S.movies, staffs: S.staffs, branches: S.branches, auditLogs: S.auditLogs };

  it('movie detail and deleted movies', async () => {
    expect(await getMovieByIdImpl(db, movieTables, 1, [])).toBeNull();
    expect(await getMovieByIdImpl(db, movieTables, 1, null)).not.toBeNull();
    expect((await listDeletedMoviesImpl(db, movieTables, { restrictToBranchIds: [] })).items).toEqual([]);
    expect((await listDeletedMoviesImpl(db, movieTables, { restrictToBranchIds: null })).items).toHaveLength(1);
  });

  it('package list, detail and deleted packages', async () => {
    const list = (restrictToBranchIds: number[] | null) =>
      listTicketPackagesImpl(db, packageTables, { page: 1, pageSize: 10, q: '', includeInactive: true, restrictToBranchIds });
    expect((await list([])).items).toEqual([]);
    expect((await list(null)).items.map((item: any) => item.id)).toEqual([1]);
    expect(await getTicketPackageImpl(db, packageTables, 1, [])).toBeNull();
    expect(await getTicketPackageImpl(db, packageTables, 1, null)).not.toBeNull();
    expect((await listDeletedTicketPackagesImpl(db, packageTables, { restrictToBranchIds: [] })).items).toEqual([]);
    expect((await listDeletedTicketPackagesImpl(db, packageTables, { restrictToBranchIds: null })).items).toHaveLength(1);
  });
});

describe('deleted ticket packages', () => {
  it('returns the branch names the screen shows, and only the shown fields', async () => {
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'A', code: 'A', price: 1, type: 'movie', is_member_only: 0, all_branches: 0, created_at: NOW, updated_at: NOW, deleted_at: '2026-11-02' },
      { id: 2, name: 'B', code: 'B', price: 2, type: 'vr', is_member_only: 1, all_branches: 1, created_at: NOW, updated_at: NOW, deleted_at: '2026-11-01' },
      { id: 3, name: 'C', code: 'C', price: 3, all_branches: 1, created_at: NOW, updated_at: NOW }
    ]);
    linkBranches('package_branches', 'package_id', [[1, 1], [1, 2]]);
    const r = await listDeletedTicketPackagesImpl(
      db,
      { ticket_packages: S.ticket_packages, staffs: S.staffs, branches: S.branches },
      { page: 1, pageSize: 10 }
    );
    expect(r.items.map((item: any) => [item.id, item.branch_name])).toEqual([
      [1, 'CN Hà Nội, CN Sài Gòn'],
      [2, 'Tất cả chi nhánh']
    ]);
    expect(Object.keys(r.items[0]).sort()).toEqual(
      ['id', 'name', 'code', 'price', 'type', 'is_member_only', 'deleted_at', 'deleted_by_staff_name', 'branch_name'].sort()
    );
  });
});

describe('vouchers', () => {
  beforeEach(() => {
    insertRows(raw, 'vouchers', [
      { id: 1, code: 'ALL', name: 'All', description: '{"note":"hello","sale_staff_id":9,"sale_name":"Lan","sale_email":"l@x"}', scope: 'all', discount_type: 'percent', discount_value: 10, used_count: 0, is_active: 1, all_branches: 1, all_packages: 1, created_at: '2026-11-03', updated_at: NOW },
      { id: 2, code: 'HN', name: 'Hn', description: 'plain note', scope: 'vr', discount_type: 'fixed', discount_value: 5000, used_count: 0, is_active: 0, all_branches: 0, all_packages: 1, created_at: '2026-11-02', updated_at: NOW },
      { id: 3, code: 'SG', name: 'Sg', scope: 'vr', discount_type: 'fixed', discount_value: 5000, used_count: 0, is_active: 1, all_branches: 0, all_packages: 1, created_at: '2026-11-01', updated_at: NOW },
      { id: 4, code: 'DEL1', name: 'Del', scope: 'vr', discount_type: 'fixed', discount_value: 1, used_count: 0, is_active: 1, all_branches: 0, all_packages: 1, created_at: NOW, updated_at: NOW, deleted_at: NOW },
      { id: 5, code: 'DEL2', name: 'Del2', scope: 'vr', discount_type: 'fixed', discount_value: 1, used_count: 0, is_active: 0, all_branches: 0, all_packages: 1, created_at: NOW, updated_at: NOW, deleted_at: NOW }
    ]);
    linkBranches('voucher_branches', 'voucher_id', [[2, 1], [3, 2], [4, 2], [5, 1]]);
    // A use of a voucher = a paid order that used it (an unpaid one does not count)
    const paidWith = { voucher_id: 1, payment_status: 'paid', paid_at: NOW, created_at: NOW, updated_at: NOW };
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 1, total_price: 100, voucher_discount_amount: 10, ...paidWith },
      { id: 2, branch_id: 2, total_price: 200, voucher_discount_amount: 20, ...paidWith },
      { id: 9, branch_id: 1, total_price: 900, voucher_id: 1, payment_status: 'expired', created_at: NOW, updated_at: NOW }
    ]);
  });

  const tables = { vouchers: S.vouchers, bookings: S.bookings };
  const list = (args: Record<string, unknown> = {}) => listVouchersImpl(db, tables, { page: 1, pageSize: 20, q: '', ...args });

  it('searches the code and the name, never the description (notes, sale staff)', async () => {
    expect((await list({ q: 'plain note' })).items).toEqual([]);
    expect((await list({ q: 'lan' })).items).toEqual([]);
    expect((await list({ q: ' hn ' })).items.map((v: any) => v.id)).toEqual([2]);
    expect((await list({ q: 'all' })).items.map((v: any) => v.id)).toEqual([1]);
  });

  it('without a branch filter lists every voucher that is not deleted', async () => {
    expect((await list()).items.map((v: any) => v.id)).toEqual([1, 2, 3]);
  });

  // The branch filter also works inside drizzle relational queries (db.query.x.findMany)
  it('honours the branch filter (global vouchers included)', async () => {
    expect((await list({ branch_id: 1 })).items.map((v: any) => v.id)).toEqual([1, 2]);
    expect((await list({ branch_id: 2 })).items.map((v: any) => v.id)).toEqual([1, 3]);
  });

  it('revenue: the Super Admin counts the orders of every branch', async () => {
    const all = await list();
    expect(all.items.find((v: any) => v.id === 1).total_revenue).toBe(300);
  });

  // The branch filter also works inside drizzle relational queries (db.query.x.findMany)
  it('revenue counts only the orders of the staff member branches', async () => {
    const hanoi = await list({ restrictToBranchIds: [1] });
    expect(hanoi.items.find((v: any) => v.id === 1).total_revenue).toBe(100);
  });

  it('the Sale filter matches the exact staff id: Sale 1 is not Sale 10 or 19', async () => {
    insertRows(raw, 'vouchers', [
      { id: 11, code: 'S1', name: 'S1', description: '{"note":"","sale_staff_id":1}', scope: 'all', discount_type: 'fixed', discount_value: 1, used_count: 0, is_active: 1, all_branches: 1, all_packages: 1, created_at: NOW, updated_at: NOW },
      { id: 12, code: 'S10', name: 'S10', description: '{"note":"","sale_staff_id":10}', scope: 'all', discount_type: 'fixed', discount_value: 1, used_count: 0, is_active: 1, all_branches: 1, all_packages: 1, created_at: NOW, updated_at: NOW },
      { id: 13, code: 'S19', name: 'S19', description: '{"note":"","sale_staff_id": "19"}', scope: 'all', discount_type: 'fixed', discount_value: 1, used_count: 0, is_active: 1, all_branches: 1, all_packages: 1, created_at: NOW, updated_at: NOW }
    ]);
    expect((await list({ sale_staff_id: 1 })).items.map((v: any) => v.id)).toEqual([11]);
    expect((await list({ sale_staff_id: '10' })).items.map((v: any) => v.id)).toEqual([12]);
    // a Sale id written as text in the JSON still matches; a plain-text description has no Sale
    expect((await list({ sale_staff_id: 19 })).items.map((v: any) => v.id)).toEqual([13]);
    expect((await list({ sale_staff_id: 9 })).items.map((v: any) => v.id)).toEqual([1]);
    expect((await list({ sale_staff_id: 'abc' })).items).toEqual([]);
  });

  it('a restored voucher is active again (deleting turned it off), like a restored movie or package', async () => {
    const result = await restoreVoucherImpl(db, { vouchers: S.vouchers, auditLogs: S.auditLogs }, 5);
    expect(result).toEqual({ ok: true });
    expect(raw.prepare('SELECT deleted_at, is_active FROM vouchers WHERE id = 5').get()).toEqual({ deleted_at: null, is_active: 1 });
  });

  it('sends the parsed note and Sales person, not the raw description or unused id lists', async () => {
    const r = await list();
    const first = r.items.find((v: any) => v.id === 1);
    expect(first).not.toHaveProperty('description');
    expect(first).not.toHaveProperty('excluded_ticket_package_ids');
    expect(first).not.toHaveProperty('applicable_user_ids');
    expect(first).toMatchObject({ note: 'hello', sale_staff_id: 9, sale_name: 'Lan', sale_email: 'l@x' });
    expect(r.items.find((v: any) => v.id === 2).note).toBe('plain note');
  });

  // The branch filter also works inside drizzle relational queries (db.query.x.findMany)
  it('deleted list honours branch_id', async () => {
    const byBranch = await listDeletedVouchersImpl(db, { vouchers: S.vouchers }, { branch_id: 1 });
    expect(byBranch.items.map((v: any) => v.id)).toEqual([5]);
  });

  it('deleted list honours is_active, and sends the parsed note', async () => {
    const deletedTables = { vouchers: S.vouchers };
    const active = await listDeletedVouchersImpl(db, deletedTables, { is_active: 'true' });
    expect(active.items.map((v: any) => v.id)).toEqual([4]);
    expect(active.items[0]).not.toHaveProperty('description');
    expect(active.items[0]).toHaveProperty('note', '');
  });

  it('voucher detail: branch staff see and count only the uses at their branches; the Super Admin sees all', async () => {
    insertRows(raw, 'bookings', [
      { id: 3, branch_id: 1, booking_code: 'HN000003', total_price: 50, voucher_id: 1, voucher_discount_amount: 5, payment_status: 'paid', paid_at: NOW, created_at: NOW, updated_at: NOW }
    ]);
    raw.prepare("update bookings set booking_code = 'SG000002' where id = 2").run();
    const detailTables = { vouchers: S.vouchers, auditLogs: S.auditLogs };

    const all: any = await getVoucherImpl(db, detailTables, 1, null);
    expect(all.redemption_total_count).toBe(3);
    expect(all.recent_redemptions.map((row: any) => row.id).sort()).toEqual([1, 2, 3]);

    const hanoi: any = await getVoucherImpl(db, detailTables, 1, [1]);
    expect(hanoi.redemption_total_count).toBe(2);
    expect(hanoi.recent_redemptions.map((row: any) => row.id).sort()).toEqual([1, 3]);
    expect(hanoi.recent_redemptions.map((row: any) => row.booking_code)).not.toContain('SG000002');
  });

  it('package options: active and inactive, not deleted, scoped to the staff branches, only the form fields', async () => {
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'VR all', price: 1, type: 'vr', is_active: 1, all_branches: 1, description: 'x', movie_scope: 'selected', created_at: NOW, updated_at: NOW },
      { id: 2, name: 'VR HN off', price: 2, type: 'vr', is_active: 0, all_branches: 0, created_at: NOW, updated_at: NOW },
      { id: 3, name: 'VR SG', price: 3, type: 'vr', is_active: 1, all_branches: 0, created_at: NOW, updated_at: NOW },
      { id: 4, name: 'Movie', price: 4, type: 'movie', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
      { id: 5, name: 'VR deleted', price: 5, type: 'vr', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW, deleted_at: NOW }
    ]);
    linkBranches('package_branches', 'package_id', [[2, 1], [3, 2]]);
    const options = (args: Record<string, unknown>) => listVoucherPackageOptionsImpl(db, { ticket_packages: S.ticket_packages }, args);
    expect((await options({ type: 'vr' })).items.map((p: any) => p.id).sort()).toEqual([1, 2, 3]);
    expect((await options({ type: 'movie' })).items.map((p: any) => p.id)).toEqual([4]);
    expect((await options({ type: 'all' })).items.map((p: any) => p.id).sort()).toEqual([1, 2, 3, 4]);
    const hanoi = await options({ type: 'vr', restrictToBranchIds: [1] });
    expect(hanoi.items.map((p: any) => p.id).sort()).toEqual([1, 2]);
    const off = hanoi.items.find((p: any) => p.id === 2);
    expect(off).toEqual({ id: 2, name: 'VR HN off', price: 2, type: 'vr', all_branches: false, branch_ids: [1], is_active: false });
    expect(hanoi.items.find((p: any) => p.id === 1)).toMatchObject({ all_branches: true, branch_ids: [] });
  });
});

describe('branches', () => {
  const branchTables = { branches: S.branches, movies: S.movies, ticket_packages: S.ticket_packages, bookings: S.bookings };

  it('movie and package counts: items for this branch plus items for all branches (as the customer site shows them)', async () => {
    insertRows(raw, 'movies', [
      movie(1),
      movie(2, { all_branches: 0 }),
      movie(3, { all_branches: 0 }),
      movie(4, { all_branches: 0, is_active: 0 }),
      movie(5, { all_branches: 0, deleted_at: NOW })
    ]);
    linkBranches('movie_branches', 'movie_id', [[2, 1], [3, 1], [3, 2], [4, 2], [5, 2]]);
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'All', price: 1, type: 'movie', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
      { id: 2, name: 'Branch 2 only', price: 1, type: 'movie', is_active: 1, all_branches: 0, created_at: NOW, updated_at: NOW },
      { id: 3, name: 'Offered nowhere', price: 1, type: 'movie', is_active: 1, all_branches: 0, created_at: NOW, updated_at: NOW }
    ]);
    linkBranches('package_branches', 'package_id', [[2, 2]]);
    const r = await listBranchesImpl(db, branchTables, { page: 1, pageSize: 10, q: '', includeInactive: true });
    const counts = Object.fromEntries(r.items.map((b: any) => [b.id, [b.movie_count, b.package_count]]));
    expect(counts).toEqual({ 1: [3, 1], 2: [2, 2], 3: [1, 1] });
  });

  it('the admin list shows staff their own branches only, without ticket codes', async () => {
    const all = await listBranchesImpl(db, branchTables, { page: 1, pageSize: 10, q: '', includeInactive: true });
    expect(all.items.map((b: any) => b.id)).toEqual([1, 2, 3]);
    const mine = await listBranchesImpl(db, branchTables, { page: 1, pageSize: 10, q: '', includeInactive: true, restrictToBranchIds: [2] });
    expect(mine.items.map((b: any) => b.id)).toEqual([2]);
    expect(mine.total).toBe(1);
    expect(mine.items[0]).not.toHaveProperty('paid_unused_codes');
  });

  it('unused codes: per branch, newest first, capped, with the full count', async () => {
    const rows = [];
    for (let id = 1; id <= 60; id++) {
      rows.push({ id, branch_id: 1, payment_status: 'paid', booking_code: `HN${id}`, total_price: 1, created_at: NOW, updated_at: NOW });
    }
    rows.push({ id: 61, branch_id: 2, payment_status: 'paid', booking_code: 'SG1', total_price: 1, created_at: NOW, updated_at: NOW });
    rows.push({ id: 62, branch_id: 2, payment_status: 'paid', checked_in_at: '2026-11-01T05:00:00.000Z', booking_code: 'SG2', total_price: 1, created_at: NOW, updated_at: NOW });
    rows.push({ id: 63, branch_id: 2, payment_status: 'pending', booking_code: 'SG3', total_price: 1, created_at: NOW, updated_at: NOW });
    insertRows(raw, 'bookings', rows);

    const hanoi = await listBranchUnusedCodesImpl(db, { bookings: S.bookings }, 1);
    expect(hanoi.total).toBe(60);
    expect(hanoi.codes).toHaveLength(50);
    expect(hanoi.codes[0]).toBe('HN60');
    // The other branch is not crowded out by the first one
    expect(await listBranchUnusedCodesImpl(db, { bookings: S.bookings }, 2)).toEqual({ codes: ['SG1'], total: 1 });
  });

  it('admin options: only the picker fields, scoped', async () => {
    const r = await listAdminBranchOptionsImpl(db, { branches: S.branches }, { includeInactive: true, restrictToBranchIds: [1, 3] });
    expect(r.items.map((b: any) => b.id)).toEqual([1, 3]);
    expect(Object.keys(r.items[0]).sort()).toEqual(['address', 'code', 'id', 'is_active', 'is_default', 'is_open', 'name'].sort());
    expect((await listAdminBranchOptionsImpl(db, { branches: S.branches }, { restrictToBranchIds: [] })).items).toEqual([]);
  });

  it('the public options keep the fields the customer site reads, banners and bank account from their tables', async () => {
    insertRows(raw, 'branch_banners', [
      { branch_id: 1, position: 1, image_url: 'second.jpg', created_at: NOW, updated_at: NOW },
      { branch_id: 1, position: 0, image_url: 'first.jpg', created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'branch_payment_accounts', [
      { branch_id: 1, bank_code: 'VCB', bank_name: 'VCB', account_number: '123', account_name: 'CINE', created_at: NOW, updated_at: NOW }
    ]);
    const r = await listBranchOptionsImpl(db, { branches: S.branches }, { onlyOpen: true });
    const hanoi = r.items.find((b: any) => b.id === 1);
    expect(hanoi).toHaveProperty('phone');
    expect(JSON.parse(hanoi.banner_images)).toEqual(['first.jpg', 'second.jpg']);
    expect(JSON.parse(hanoi.settings).payment_config).toMatchObject({ bank_code: 'VCB', account_number: '123', account_name: 'CINE' });
    const saigon = r.items.find((b: any) => b.id === 2);
    expect(JSON.parse(saigon.banner_images)).toEqual([]);
  });

  it('deleted branches: scoped to the staff branches', async () => {
    const all = await listDeletedBranchesImpl(db, { branches: S.branches, staffs: S.staffs }, {});
    expect(all.items.map((b: any) => b.id).sort()).toEqual([4, 5]);
    const mine = await listDeletedBranchesImpl(db, { branches: S.branches, staffs: S.staffs }, { restrictToBranchIds: [5] });
    expect(mine.items.map((b: any) => b.id)).toEqual([5]);
  });
});

describe('toys', () => {
  it('the list leaves deleted toys out', async () => {
    insertRows(raw, 'toys', [
      { id: 1, name: 'Bear', price: 1, stock: 1, status: 'active', created_at: '2026-11-02', updated_at: NOW },
      { id: 2, name: 'Car', price: 1, stock: 1, status: 'inactive', created_at: '2026-11-01', updated_at: NOW, deleted_at: NOW }
    ]);
    const r = await listToysImpl(db, { toys: S.toys }, { page: 1, pageSize: 10, q: '', status: 'all' });
    expect(r.items.map((toy: any) => toy.id)).toEqual([1]);
    expect(r.total).toBe(1);
  });
});

describe('site media', () => {
  function insertMedia() {
    insertRows(raw, 'site_media', [
      { id: 1, section: 'hero_section', type: 'image', url: 'u1', all_branches: 1, display_order: 0, is_active: 1, created_at: NOW, updated_at: NOW },
      { id: 2, section: 'hero_section', type: 'image', url: 'u2', all_branches: 0, display_order: 1, is_active: 1, created_at: NOW, updated_at: NOW },
      { id: 3, section: 'hero_section', type: 'image', url: 'u3', all_branches: 0, display_order: 2, is_active: 1, created_at: NOW, updated_at: NOW }
    ]);
    linkBranches('site_media_branches', 'media_id', [[2, 1], [3, 2]]);
  }

  it('the Super Admin lists every media', async () => {
    insertMedia();
    const all = await listSiteMediaImpl(db, { site_media: S.site_media }, {});
    expect(all.items.map((m: any) => m.id)).toEqual([1, 2, 3]);
  });

  // The branch filter also works inside drizzle relational queries (db.query.x.findMany)
  it('branch staff list global media and their own branches only', async () => {
    insertMedia();
    const mine = await listSiteMediaImpl(db, { site_media: S.site_media }, { restrictToBranchIds: [1] });
    expect(mine.items.map((m: any) => m.id)).toEqual([1, 2]);
  });

  it('only the Super Admin changes global media; other staff only media fully inside their branches', () => {
    const everyBranch = { all_branches: true, branch_ids: [] };
    const branches = (...ids: number[]) => ({ all_branches: false, branch_ids: ids });
    expect(staffCanModifySiteMedia(everyBranch, null)).toBe(true);
    expect(staffCanModifySiteMedia(everyBranch, [1])).toBe(false);
    expect(staffCanModifySiteMedia(branches(1), [1, 2])).toBe(true);
    expect(staffCanModifySiteMedia(branches(1, 3), [1, 2])).toBe(false);
    expect(staffCanModifySiteMedia(branches(3), [1])).toBe(false);
    // Media offered nowhere, or a row that does not exist, is left to the Super Admin
    expect(staffCanModifySiteMedia(branches(), [1])).toBe(false);
    expect(staffCanModifySiteMedia(null, [1])).toBe(false);
  });

  it('signs only the folders the admin screens use, under the root of the resource type', () => {
    expect(isAllowedUploadFolder('ctbooking/images/hero_section', 'image')).toBe(true);
    expect(isAllowedUploadFolder('ctbooking/images/posts', 'image')).toBe(true);
    expect(isAllowedUploadFolder('ctbooking/videos/technology_section2', 'video')).toBe(true);
    expect(isAllowedUploadFolder('ctbooking/videos/posts', 'image')).toBe(false);
    expect(isAllowedUploadFolder('ctbooking/images', 'image')).toBe(false);
    expect(isAllowedUploadFolder('ctbooking/images/../secrets', 'image')).toBe(false);
    expect(isAllowedUploadFolder('other/hero_section', 'image')).toBe(false);
    expect(isAllowedUploadFolder('ctbooking/images/hero_section', 'raw')).toBe(false);
  });
});

describe('adding site media (createSiteMediaImpl)', () => {
  const mediaTables = { site_media: S.site_media, auditLogs: S.auditLogs };
  const FILE = { section: 'hero_section', type: 'image', url: 'https://cdn/new.jpg', public_id: 'new' };

  beforeEach(() => {
    // An INTEGER PRIMARY KEY so a new row receives an id
    const columns = getTableConfig(S.site_media)
      .columns.map((column: any) => '"' + column.name + '" ' + (column.name === 'id' ? 'INTEGER PRIMARY KEY' : column.getSQLType()))
      .join(', ');
    raw.exec('DROP TABLE "site_media"');
    raw.exec('CREATE TABLE "site_media" (' + columns + ')');
  });

  const rows = () => raw.prepare('SELECT id, url, title, all_branches FROM site_media ORDER BY id').all().map((row: any) => ({ ...row }));
  const links = () => raw.prepare('SELECT media_id, branch_id FROM site_media_branches ORDER BY media_id, branch_id').all().map((row: any) => ({ ...row }));
  const create = (args: Record<string, unknown>, restrict: number[] | null) =>
    createSiteMediaImpl(db, mediaTables, { ...FILE, ...args } as any, undefined, undefined, restrict);

  it('refuses a missing branch choice with 400, for everyone', async () => {
    for (const restrict of [null, [1]]) {
      await expect(create({}, restrict)).rejects.toMatchObject({ statusCode: 400 });
      await expect(create({ branch_ids: [1] }, restrict)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(rows()).toEqual([]);
  });

  it('branch staff add media for their own branches only, at least one', async () => {
    for (const scope of [{ all_branches: true }, { all_branches: false, branch_ids: [] }, { all_branches: false, branch_ids: [2] }]) {
      await expect(create(scope, [1])).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(rows()).toEqual([]);
    await create({ all_branches: false, branch_ids: [1] }, [1, 2]);
    expect(rows()).toMatchObject([{ all_branches: 0 }]);
    expect(links()).toEqual([{ media_id: rows()[0].id, branch_id: 1 }]);
  });

  it('the Super Admin may add media for every branch or for no branch yet', async () => {
    await create({ all_branches: true }, null);
    // The second file goes to another section: the home banner (hero_section) holds a single file
    await create(
      { section: 'technology_section1', url: 'https://cdn/other.jpg', public_id: 'other', all_branches: false, branch_ids: [] },
      null
    );
    expect(rows().map((row: any) => row.all_branches)).toEqual([1, 0]);
    expect(links()).toEqual([]);
  });

  describe('the file limit of the upload screen: 6 in the technology list, 1 in the other sections', () => {
    const LIST = 'technology_section2';
    const mediaRow = (id: number, section: string, overrides: Record<string, unknown> = {}) => ({
      id,
      section,
      type: 'video',
      url: `https://cdn/${id}.mp4`,
      public_id: `file-${id}`,
      all_branches: 1,
      is_active: 1,
      created_at: NOW,
      updated_at: NOW,
      ...overrides
    });
    const newFile = (id: number, section: string) => ({ section, type: 'video', url: `https://cdn/new-${id}.mp4`, public_id: `new-${id}` });

    it('the technology list takes files up to 6, the 7th is refused with 400 in Vietnamese', async () => {
      insertRows(raw, 'site_media', [1, 2, 3, 4, 5].map((id) => mediaRow(id, LIST)));
      await create({ ...newFile(6, LIST), all_branches: true }, null);
      expect(rows()).toHaveLength(6);
      await expect(create({ ...newFile(7, LIST), all_branches: true }, null)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('giới hạn 6 tệp')
      });
      expect(rows()).toHaveLength(6);
    });

    it('a single-file section with a file refuses a second one with 400', async () => {
      insertRows(raw, 'site_media', [mediaRow(1, 'hero_section')]);
      await expect(create({ ...newFile(2, 'hero_section'), all_branches: true }, null)).rejects.toMatchObject({
        statusCode: 400,
        message: expect.stringContaining('Banner trang chủ')
      });
      expect(rows()).toHaveLength(1);
    });

    it('deleted rows and rows of another section do not count', async () => {
      insertRows(raw, 'site_media', [
        mediaRow(1, 'hero_section', { deleted_at: NOW }),
        mediaRow(2, LIST),
        mediaRow(3, 'technology_section1')
      ]);
      await create({ ...newFile(4, 'hero_section'), all_branches: true }, null);
      expect(rows()).toHaveLength(4);
    });

    it('branch staff count the rows they see: media for every branch and of their own branches', async () => {
      // Five rows of branch 2 that staff of branch 1 do not see, one row for every branch that they do
      insertRows(raw, 'site_media', [1, 2, 3, 4, 5].map((id) => mediaRow(id, LIST, { all_branches: 0 })));
      linkBranches('site_media_branches', 'media_id', [1, 2, 3, 4, 5].map((id) => [id, 2] as [number, number]));
      insertRows(raw, 'site_media', [mediaRow(6, LIST)]);
      await create({ ...newFile(7, LIST), all_branches: false, branch_ids: [1] }, [1]);
      expect(rows()).toHaveLength(7);
      // The Super Admin sees all 7 rows: the list is full for them
      await expect(create({ ...newFile(8, LIST), all_branches: true }, null)).rejects.toMatchObject({ statusCode: 400 });
    });

    it('the same file again (an update of the existing row) is not refused by a full section', async () => {
      insertRows(raw, 'site_media', [mediaRow(1, 'hero_section')]);
      await create({ section: 'hero_section', type: 'video', url: 'https://cdn/1.mp4', public_id: 'file-1', title: 'again', all_branches: true }, null);
      expect(rows()).toEqual([{ id: 1, url: 'https://cdn/1.mp4', title: 'again', all_branches: 1 }]);
    });
  });

  describe('the same file again updates the existing row, which keeps its branches', () => {
    beforeEach(() => {
      insertRows(raw, 'site_media', [{ id: 10, ...FILE, title: 'old', all_branches: 0, is_active: 1, created_at: NOW, updated_at: NOW }]);
      linkBranches('site_media_branches', 'media_id', [[10, 1]]);
    });

    it('the branches sent are ignored', async () => {
      await create({ title: 'new', all_branches: true }, null);
      expect(rows()).toEqual([{ id: 10, url: FILE.url, title: 'new', all_branches: 0 }]);
      expect(links()).toEqual([{ media_id: 10, branch_id: 1 }]);

      await create({ title: 'again', all_branches: false, branch_ids: [1] }, [1]);
      expect(rows()).toEqual([{ id: 10, url: FILE.url, title: 'again', all_branches: 0 }]);
    });

    it('staff who may not change the existing row are refused with 403', async () => {
      await expect(create({ title: 'x', all_branches: false, branch_ids: [2] }, [2])).rejects.toMatchObject({ statusCode: 403 });
      expect(rows()).toEqual([{ id: 10, url: FILE.url, title: 'old', all_branches: 0 }]);
    });
  });
});
