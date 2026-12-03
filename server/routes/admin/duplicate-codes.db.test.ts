import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createVoucherImpl, updateVoucherImpl } from './vouchers';
import { createTicketPackageImpl, updateTicketPackageImpl } from './tickets';
import { createBranchImpl, updateBranchImpl } from './branches';

// A code another record already has (voucher, package, branch) is answered with 400 and a plain message. drizzle's
// own message is the SQL text, the driver's "UNIQUE constraint failed" is in its cause: the SQL must never be the answer.

const S: any = schema;
const NOW = '2026-11-30T03:00:00.000Z';
const staffInfo = { id: 1, email: 'admin@example.com', fullname: 'Admin' };
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb([
    'branches',
    'branch_banners',
    'branch_payment_accounts',
    'bookings',
    'movies',
    'movie_branches',
    'ticket_packages',
    'package_branches',
    'package_movies',
    'package_features',
    'vouchers',
    'voucher_branches',
    'voucher_packages',
    'staffs',
    'auditLogs'
  ]));
  insertRows(raw, 'branches', [
    {
      id: 1,
      name: 'HN',
      code: 'HN01',
      is_default: true,
      is_active: true,
      is_open: true,
      created_at: NOW,
      updated_at: NOW
    },
    {
      id: 2,
      name: 'VH',
      code: 'VH01',
      is_default: false,
      is_active: true,
      is_open: true,
      created_at: NOW,
      updated_at: NOW
    }
  ]);
});

/** Runs a write and returns what it threw (or null). */
async function failureOf(write: () => Promise<unknown>): Promise<any> {
  try {
    await write();
    return null;
  } catch (error) {
    return error;
  }
}

/** The error is a 400 with this message, and carries no SQL. */
function expectPlain400(error: any, message: string) {
  expect(error).toBeTruthy();
  expect(error.statusCode).toBe(400);
  expect(error.message).toBe(message);
  expect(error.message).not.toMatch(/Failed query|insert into|update "|SQLITE/i);
}

const NEW_VOUCHER = {
  code: 'giam10',
  name: 'Giam 10',
  discount_type: 'percent',
  discount_value: 10,
  scope: 'all',
  all_branches: false,
  branch_ids: [],
  all_packages: true,
  package_ids: []
};

describe('voucher code taken', () => {
  const tables = { vouchers: S.vouchers, auditLogs: S.auditLogs };

  it('creating a second voucher with the same code (any case) answers 400, not the SQL', async () => {
    await createVoucherImpl(db, tables, NEW_VOUCHER, staffInfo, null);
    const error = await failureOf(() =>
      createVoucherImpl(db, tables, { ...NEW_VOUCHER, code: ' GIAM10 ' }, staffInfo, null)
    );
    expectPlain400(error, 'Mã voucher "GIAM10" đã tồn tại, vui lòng chọn mã khác');
  });

  it('renaming a voucher to the code of another answers 400 and leaves both vouchers as they were', async () => {
    await createVoucherImpl(db, tables, NEW_VOUCHER, staffInfo, null);
    const second: any = await createVoucherImpl(
      db,
      tables,
      { ...NEW_VOUCHER, code: 'GIAM20', name: 'Giam 20' },
      staffInfo,
      null
    );
    const error = await failureOf(() =>
      updateVoucherImpl(db, tables, second.voucher.id, { code: 'giam10' }, staffInfo, null)
    );
    expectPlain400(error, 'Mã voucher "GIAM10" đã tồn tại, vui lòng chọn mã khác');
    expect(
      raw
        .prepare('SELECT code FROM vouchers ORDER BY id')
        .all()
        .map((row: any) => row.code)
    ).toEqual(['GIAM10', 'GIAM20']);
  });

  it('a voucher keeping its own code saves normally', async () => {
    const created: any = await createVoucherImpl(db, tables, NEW_VOUCHER, staffInfo, null);
    await updateVoucherImpl(db, tables, created.voucher.id, { code: 'GIAM10', name: 'Giam muoi' }, staffInfo, null);
    expect(raw.prepare('SELECT code, name FROM vouchers').get()).toEqual({ code: 'GIAM10', name: 'Giam muoi' });
  });
});

const NEW_PACKAGE = {
  name: 'Goi VR',
  code: 'vr1',
  price: 100000,
  type: 'vr',
  all_branches: false,
  branch_ids: [2]
};

describe('package code taken', () => {
  const tables = { ticket_packages: S.ticket_packages, movies: S.movies, auditLogs: S.auditLogs };

  it('creating a package with a code in use answers 400, not the SQL, and adds no row', async () => {
    await createTicketPackageImpl(db, tables, NEW_PACKAGE as any, {}, staffInfo, null);
    const error = await failureOf(() =>
      createTicketPackageImpl(db, tables, { ...NEW_PACKAGE, name: 'Goi khac' } as any, {}, staffInfo, null)
    );
    expectPlain400(error, 'Mã gói "vr1" đã được gói khác sử dụng, vui lòng chọn mã khác');
    expect(raw.prepare('SELECT COUNT(*) AS n FROM ticket_packages').get().n).toBe(1);
  });

  it('changing a package to the code of another answers 400', async () => {
    await createTicketPackageImpl(db, tables, NEW_PACKAGE as any, {}, staffInfo, null);
    const second: any = await createTicketPackageImpl(
      db,
      tables,
      { ...NEW_PACKAGE, code: 'vr2' } as any,
      {},
      staffInfo,
      null
    );
    const error = await failureOf(() =>
      updateTicketPackageImpl(db, tables, second.item.id, { code: 'vr1' } as any, {}, staffInfo, null)
    );
    expectPlain400(error, 'Mã gói "vr1" đã được gói khác sử dụng, vui lòng chọn mã khác');
  });

  it('packages left without a code are not duplicates of each other (an empty code is stored as no code)', async () => {
    await createTicketPackageImpl(db, tables, { ...NEW_PACKAGE, code: '' } as any, {}, staffInfo, null);
    await createTicketPackageImpl(db, tables, { ...NEW_PACKAGE, code: '' } as any, {}, staffInfo, null);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM ticket_packages WHERE code IS NULL').get().n).toBe(2);
  });
});

describe('branch code taken', () => {
  const createTables = { branches: S.branches, auditLogs: S.auditLogs };
  const updateTables = { branches: S.branches, auditLogs: S.auditLogs, bookings: S.bookings };
  const defaultBranchIds = () =>
    raw
      .prepare('SELECT id FROM branches WHERE is_default = 1')
      .all()
      .map((row: any) => row.id);

  it('a new default branch with a code in use answers 400 and the old default keeps its flag', async () => {
    const error = await failureOf(() =>
      createBranchImpl(db, createTables, { name: 'Moi', code: 'VH01', is_default: true } as any, staffInfo)
    );
    expectPlain400(error, 'Mã chi nhánh "VH01" đã được chi nhánh khác sử dụng, vui lòng chọn mã khác');
    expect(defaultBranchIds()).toEqual([1]);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM branches').get().n).toBe(2);
  });

  it('a new default branch with a free code takes the flag from the old default', async () => {
    const result: any = await createBranchImpl(
      db,
      createTables,
      { name: 'Moi', code: 'BD01', is_default: true } as any,
      staffInfo
    );
    expect(defaultBranchIds()).toEqual([result.item.id]);
    expect(result.item.is_default).toBeTruthy();
  });

  it('renaming a branch to the code of another (while making it default) answers 400 and changes nothing', async () => {
    const error = await failureOf(() =>
      updateBranchImpl(db, updateTables, 2, { code: 'HN01', is_default: true }, staffInfo)
    );
    expectPlain400(error, 'Mã chi nhánh "HN01" đã được chi nhánh khác sử dụng, vui lòng chọn mã khác');
    expect(defaultBranchIds()).toEqual([1]);
    expect(raw.prepare('SELECT code FROM branches WHERE id = 2').get().code).toBe('VH01');
  });

  it('making another branch the default moves the flag in one save', async () => {
    await updateBranchImpl(db, updateTables, 2, { is_default: true }, staffInfo);
    expect(defaultBranchIds()).toEqual([2]);
  });
});
