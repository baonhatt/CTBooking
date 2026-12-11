import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listBranchesImpl, listDeletedBranchesImpl } from './branches';

// The filters of the branch list and of the deleted branch list on a real in-memory SQLite database:
// "Trạng thái" (active / inactive), "Mở cửa" (open / closed), the column sort, the trimmed search.

const S: any = schema;
const NOW = '2026-12-10T03:00:00.000Z';
const branchTables = { branches: S.branches, movies: S.movies, ticket_packages: S.ticket_packages, bookings: S.bookings };
const deletedTables = { branches: S.branches, staffs: S.staffs };
let db: any;
let raw: any;

function branch(id: number, overrides: Record<string, unknown> = {}) {
  return { id, name: `Chi nhánh ${id}`, code: `B${id}`, is_active: 1, is_open: 1, is_default: 0, created_at: NOW, updated_at: NOW, ...overrides };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb([
    'branches',
    'branch_banners',
    'branch_payment_accounts',
    'movies',
    'movie_branches',
    'ticket_packages',
    'package_branches',
    'bookings',
    'staffs'
  ]));
  insertRows(raw, 'branches', [
    branch(1, { name: 'HCM | Vạn Hạnh', code: 'VH', is_default: 1, address: '11 Sư Vạn Hạnh' }),
    branch(2, { name: 'HN | Cầu Giấy', code: 'CG', is_open: 0, address: '1 Xuân Thủy' }),
    branch(3, { name: 'ĐN | Hải Châu', code: 'HC', is_active: 0, is_open: 0 }),
    branch(4, { name: 'Bình Dương', code: 'BD', is_active: 0 }),
    branch(5, { name: 'Đã xóa Quận 7', code: 'Q7', address: '99 Nguyễn Thị Thập', deleted_at: '2026-12-01T00:00:00.000Z' }),
    branch(6, { name: 'Đã xóa Thủ Đức', code: 'TD', address: '1 Võ Văn Ngân', deleted_at: '2026-12-05T00:00:00.000Z' })
  ]);
});

const ids = (result: any) => result.items.map((item: any) => item.id);
const list = (args: Record<string, unknown>) => listBranchesImpl(db, branchTables, { page: 1, pageSize: 10, q: '', ...args } as any);

describe('branch list filters', () => {
  it('status: active, inactive, or every branch (never the deleted ones)', async () => {
    expect(ids(await list({ status: 'active' }))).toEqual([1, 2]);
    expect(ids(await list({ status: 'inactive' }))).toEqual([3, 4]);
    expect(ids(await list({ includeInactive: true }))).toEqual([1, 2, 3, 4]);
    // An old caller without status keeps the active branches only
    expect(ids(await list({}))).toEqual([1, 2]);
    // status wins over includeInactive, and the total counts the filtered rows
    const inactive = await list({ includeInactive: true, status: 'inactive' });
    expect(inactive.total).toBe(2);
  });

  it('open: open or closed, with the status and the staff scope', async () => {
    expect(ids(await list({ includeInactive: true, open: 'open' }))).toEqual([1, 4]);
    expect(ids(await list({ includeInactive: true, open: 'closed' }))).toEqual([2, 3]);
    expect(ids(await list({ status: 'active', open: 'closed' }))).toEqual([2]);
    expect(ids(await list({ includeInactive: true, open: 'closed', restrictToBranchIds: [1, 3] }))).toEqual([3]);
    // Anything else means both
    expect(ids(await list({ includeInactive: true, open: 'x' }))).toEqual([1, 2, 3, 4]);
  });

  it('sort by a clicked column, default branch first without one', async () => {
    expect(ids(await list({ includeInactive: true, sort: 'code', dir: 'asc' }))).toEqual([4, 2, 3, 1]);
    expect(ids(await list({ includeInactive: true, sort: 'code', dir: 'desc' }))).toEqual([1, 3, 2, 4]);
    expect(ids(await list({ includeInactive: true, sort: 'unknown' }))).toEqual([1, 2, 3, 4]);
  });

  it('the search is trimmed', async () => {
    expect(ids(await list({ includeInactive: true, q: '  cg  ' }))).toEqual([2]);
  });

  it('finds Vietnamese letters in any case; % is a plain letter', async () => {
    expect(ids(await list({ includeInactive: true, q: 'cầu giấy' }))).toEqual([2]);
    expect(ids(await list({ includeInactive: true, q: ' ĐN | HẢI ' }))).toEqual([3]);
    expect(ids(await list({ includeInactive: true, q: 'đn' }))).toEqual([3]);
    expect(ids(await list({ includeInactive: true, q: '%' }))).toEqual([]);
  });

  it('finds names and addresses typed without accents', async () => {
    expect(ids(await list({ includeInactive: true, q: 'cau giay' }))).toEqual([2]);
    expect(ids(await list({ includeInactive: true, q: 'HAI CHAU' }))).toEqual([3]);
    expect(ids(await list({ includeInactive: true, q: 'dn' }))).toEqual([3]);
    expect(ids(await list({ includeInactive: true, q: 'xuan thuy' }))).toEqual([2]);
  });

  it('without a clicked column, branches holding the text as typed come first', async () => {
    insertRows(raw, 'branches', [branch(7, { name: 'Van Phuc', code: 'VP' })]);
    expect(ids(await list({ includeInactive: true, q: 'van' }))).toEqual([1, 7]);
    expect(ids(await list({ includeInactive: true, q: 'Vạn' }))).toEqual([1, 7]);
    expect(ids(await list({ includeInactive: true, q: 'VAN' }))).toEqual([7, 1]);
    expect(ids(await list({ includeInactive: true, q: 'VAN', sort: 'code', dir: 'asc' }))).toEqual([1, 7]);
  });
});

describe('deleted branch list', () => {
  const deleted = (args: Record<string, unknown>) => listDeletedBranchesImpl(db, deletedTables, args as any);

  it('searches the name, the code and the address, trimmed and in any case', async () => {
    expect(ids(await deleted({ search: ' q7 ' }))).toEqual([5]);
    expect(ids(await deleted({ search: 'VÕ VĂN' }))).toEqual([6]);
    expect(ids(await deleted({ search: 'ngân' }))).toEqual([6]);
    expect(ids(await deleted({ search: 'thủ' }))).toEqual([6]);
    expect((await deleted({ search: 'td' })).total).toBe(1);
    expect(ids(await deleted({ search: 'vo van ngan' }))).toEqual([6]);
    expect(ids(await deleted({ search: 'NGUYEN THI' }))).toEqual([5]);
    expect(ids(await deleted({ search: 'da xoa' }))).toEqual([6, 5]);
  });

  it('newest deletion first by default; name and code sort when clicked', async () => {
    expect(ids(await deleted({}))).toEqual([6, 5]);
    expect(ids(await deleted({ sort: 'deleted_at', dir: 'asc' }))).toEqual([5, 6]);
    expect(ids(await deleted({ sort: 'code', dir: 'asc' }))).toEqual([5, 6]);
    expect(ids(await deleted({ sort: 'code', dir: 'desc' }))).toEqual([6, 5]);
  });
});
