import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { createBranchImpl, deleteBranchImpl, toggleBranchOpenImpl, toggleBranchStatusImpl, updateBranchImpl } from './branches';
import { formatDateForDb } from '../../lib/date-utils';

// Closing or hiding a branch while customers are paying there is refused with a 400 (B4, B20); an empty bank account
// form writes no account row (B28).

const S: any = schema;
const NOW = formatDateForDb(new Date());
const staffInfo = { id: 7, email: 'admin@example.com', fullname: 'Admin' };
const tables = { branches: S.branches, auditLogs: S.auditLogs, bookings: S.bookings, staff_branches: S.staffBranches };
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['branches', 'branch_banners', 'branch_payment_accounts', 'bookings', 'auditLogs', 'staffBranches']));
  insertRows(raw, 'branches', [
    { id: 1, name: 'Mặc định', code: 'MD01', is_default: true, is_active: true, is_open: true, created_at: NOW, updated_at: NOW },
    { id: 2, name: 'Vạn Hạnh', code: 'VH01', is_default: false, is_active: true, is_open: true, created_at: NOW, updated_at: NOW }
  ]);
});

/** A customer paying right now at branch 2 */
const customerPaying = () =>
  insertRows(raw, 'bookings', [
    { id: 1, branch_id: 2, payment_status: 'pending', total_price: 100000, email: 'khach@example.com', created_at: NOW, updated_at: NOW }
  ]);

const branch = (id: number) => raw.prepare('SELECT is_active, is_open FROM branches WHERE id = ?').get(id);

describe('hiding a branch while customers pay (B4)', () => {
  it('the hide switch is refused with 400 and the branch stays shown', async () => {
    customerPaying();
    await expect(toggleBranchStatusImpl(db, tables, 2, staffInfo)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('Không thể ẩn chi nhánh lúc này. Có 1 khách hàng')
    });
    expect(branch(2).is_active).toBe(1);
  });

  it('hiding in the edit form is refused the same way; with no one paying it hides', async () => {
    customerPaying();
    await expect(updateBranchImpl(db, tables, 2, { is_active: false }, staffInfo)).rejects.toMatchObject({ statusCode: 400 });
    raw.exec("UPDATE bookings SET payment_status = 'paid'");
    await updateBranchImpl(db, tables, 2, { is_active: false }, staffInfo);
    expect(branch(2).is_active).toBe(0);
    // saving the branch that is already hidden is not checked again
    raw.exec("UPDATE bookings SET payment_status = 'pending'");
    await expect(updateBranchImpl(db, tables, 2, { name: 'Vạn Hạnh 2', is_active: false }, staffInfo)).resolves.toBeTruthy();
  });

  it('showing a hidden branch is never blocked', async () => {
    raw.exec('UPDATE branches SET is_active = 0 WHERE id = 2');
    customerPaying();
    await expect(toggleBranchStatusImpl(db, tables, 2, staffInfo)).resolves.toMatchObject({ ok: true, is_active: true });
  });
});

describe('closing a branch (B20: a refusal is a 400 with its message)', () => {
  it('customers paying: 400, still open', async () => {
    customerPaying();
    await expect(toggleBranchOpenImpl(db, tables, 2, staffInfo)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('Không thể đóng cửa chi nhánh lúc này')
    });
    expect(branch(2).is_open).toBe(1);
  });

  it('the default branch: 400; an unknown branch: 404', async () => {
    await expect(toggleBranchOpenImpl(db, tables, 1, staffInfo)).rejects.toMatchObject({ statusCode: 400 });
    await expect(toggleBranchOpenImpl(db, tables, 99, staffInfo)).rejects.toMatchObject({ statusCode: 404 });
    await expect(toggleBranchStatusImpl(db, tables, 99, staffInfo)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('nobody paying: closes and opens again', async () => {
    await expect(toggleBranchOpenImpl(db, tables, 2, staffInfo)).resolves.toMatchObject({ is_open: false });
    customerPaying();
    await expect(toggleBranchOpenImpl(db, tables, 2, staffInfo)).resolves.toMatchObject({ is_open: true });
  });
});

describe('bank account of a branch (B28)', () => {
  const emptyAccount = { payment_config: { bank_name: '', bank_code: '', account_number: '', account_name: '' } };
  const accountRows = () => raw.prepare('SELECT branch_id, account_number FROM branch_payment_accounts').all();

  it('a new branch with the empty account form gets no account row', async () => {
    const created: any = await createBranchImpl(
      db,
      tables,
      { name: 'Thủ Đức', code: 'TD01', settings: JSON.stringify(emptyAccount) },
      staffInfo
    );
    expect(created).toBeTruthy();
    expect(accountRows()).toEqual([]);
  });

  it('emptying every field removes the account; a filled form stores it', async () => {
    const filled = { payment_config: { bank_name: 'OCB', bank_code: 'OCB', account_number: '0071000123', account_name: 'CTY' } };
    await updateBranchImpl(db, tables, 2, { settings: JSON.stringify(filled) }, staffInfo);
    expect(accountRows()).toEqual([{ branch_id: 2, account_number: '0071000123' }]);
    await updateBranchImpl(db, tables, 2, { settings: JSON.stringify(emptyAccount) }, staffInfo);
    expect(accountRows()).toEqual([]);
  });
});

describe('deleting a branch that may not be deleted (N4, 02/12)', () => {
  const deleteTables = { ...tables, movies: S.movies, ticket_packages: S.ticket_packages };

  beforeEach(() => {
    ({ db, raw } = makeSqliteDb([
      'branches', 'bookings', 'auditLogs', 'staffBranches', 'movies', 'ticket_packages', 'vouchers', 'posts', 'site_media',
      'movie_branches', 'package_branches', 'voucher_branches', 'post_branches', 'site_media_branches'
    ]));
    insertRows(raw, 'branches', [
      { id: 1, name: 'Mặc định', code: 'MD01', is_default: true, is_active: true, is_open: true, created_at: NOW, updated_at: NOW },
      { id: 2, name: 'Vạn Hạnh', code: 'VH01', is_default: false, is_active: true, is_open: true, created_at: NOW, updated_at: NOW }
    ]);
  });

  it('the default branch is refused with a 400 (the route answers 400, not 500)', async () => {
    await expect(deleteBranchImpl(db, deleteTables, 1, staffInfo)).rejects.toMatchObject({
      statusCode: 400,
      message: 'Không thể xóa chi nhánh mặc định'
    });
  });

  it('a branch with orders in its history is refused with a 400 and stays', async () => {
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 2, payment_status: 'expired', total_price: 100000, email: 'khach@example.com', created_at: NOW, updated_at: NOW }
    ]);
    await expect(deleteBranchImpl(db, deleteTables, 2, staffInfo)).rejects.toMatchObject({
      statusCode: 400,
      message: 'Không thể xóa chi nhánh vì có 1 giao dịch trong lịch sử'
    });
    expect(raw.prepare('SELECT deleted_at FROM branches WHERE id = 2').get().deleted_at).toBeNull();
  });
});
