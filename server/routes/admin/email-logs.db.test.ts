import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { getEmailLogsImpl } from './email-logs';

// The email log filters and the branch limits on a real in-memory SQLite database.

const tables = {
  email_logs: schema.email_logs,
  users: schema.users,
  bookings: schema.bookings,
  staff_branches: schema.staffBranches
};

let db: any;
let raw: any;

function mail(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    recipient: 'khach' + id + '@example.com',
    subject: 'Thư ' + id,
    email_type: 'booking_confirmation',
    status: 'sent',
    recipient_type: 'user',
    created_at: '2026-11-0' + id + 'T03:00:00.000Z',
    updated_at: '2026-11-0' + id + 'T03:00:00.000Z',
    ...overrides
  };
}

async function ids(query: Parameters<typeof getEmailLogsImpl>[2]) {
  const result: any = await getEmailLogsImpl(db, tables, query);
  return result.data.map((row: any) => row.id).sort((left: number, right: number) => left - right);
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['email_logs', 'users', 'bookings', 'staffBranches']));
  insertRows(raw, 'bookings', [
    { id: 10, branch_id: 1, booking_code: 'AAAA1111', pay_txt_code: 'CS101', created_at: '2026-11-01' },
    { id: 20, branch_id: 2, booking_code: null, pay_txt_code: 'CS202', created_at: '2026-11-01' }
  ]);
  insertRows(raw, 'staffBranches', [
    { staff_id: 7, branch_id: 1 },
    { staff_id: 8, branch_id: 2 }
  ]);
  insertRows(raw, 'email_logs', [
    // order of branch 1, order of branch 2
    mail(1, { booking_id: 10 }),
    mail(2, { booking_id: 20, status: 'failed' }),
    // staff of branch 1, staff of branch 2, a staff member no longer known (staff_id cleared)
    mail(3, { email_type: 'staff_credentials', recipient_type: 'staff', staff_id: 7, recipient: 'nv7@example.com' }),
    mail(4, { email_type: 'staff_otp', recipient_type: 'staff', staff_id: 8, recipient: 'nv8@example.com' }),
    mail(5, { email_type: 'staff_otp', recipient_type: 'staff', staff_id: null, recipient: 'nv-cu@example.com' }),
    // customer account mails tied to no order, one stored without a recipient type
    mail(6, { email_type: 'otp', subject: 'Mã xác nhận đăng ký' }),
    mail(7, { email_type: 'reset_password', recipient_type: null })
  ]);
});

describe('email logs', () => {
  it('caps the limit at 100', async () => {
    const result: any = await getEmailLogsImpl(db, tables, { limit: 100000 });
    expect(result.pagination).toMatchObject({ limit: 100, total: 7 });
  });

  it('gives the Super Admin every line', async () => {
    expect(await ids({ restrictToBranchIds: null })).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(await ids({})).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('limits other staff to the orders and staff of their branches, plus the customer account mails', async () => {
    expect(await ids({ restrictToBranchIds: [1] })).toEqual([1, 3, 6, 7]);
    expect(await ids({ restrictToBranchIds: [2] })).toEqual([2, 4, 6, 7]);
    expect(await ids({ restrictToBranchIds: [1, 2] })).toEqual([1, 2, 3, 4, 6, 7]);
    // No branch at all: only the mails that belong to no branch
    expect(await ids({ restrictToBranchIds: [] })).toEqual([6, 7]);
  });

  it('counts the same lines it lists under the branch limit', async () => {
    const result: any = await getEmailLogsImpl(db, tables, { restrictToBranchIds: [2], status: 'failed' });
    expect(result.data.map((row: any) => row.id)).toEqual([2]);
    expect(result.pagination.total).toBe(1);
  });

  it('finds a line by the order code, the transfer content or the subject, with spaces trimmed', async () => {
    expect(await ids({ search: ' aaaa1111 ' })).toEqual([1]);
    expect(await ids({ search: 'cs202' })).toEqual([2]);
    expect(await ids({ search: 'đăng ký' })).toEqual([6]);
    expect(await ids({ search: 'NV8@' })).toEqual([4]);
    // Vietnamese letters in any case, and a % that matches only itself
    expect(await ids({ search: ' MÃ XÁC NHẬN ' })).toEqual([6]);
    // ...and typed without accents
    expect(await ids({ search: 'dang ky' })).toEqual([6]);
    expect(await ids({ search: 'MA XAC NHAN' })).toEqual([6]);
    expect(await ids({ search: '%' })).toEqual([]);
    // the branch limit still applies to a search
    expect(await ids({ search: 'cs202', restrictToBranchIds: [1] })).toEqual([]);
  });

  it('filters by recipient type; a line without a type is a customer mail', async () => {
    expect(await ids({ recipient_type: 'staff' })).toEqual([3, 4, 5]);
    expect(await ids({ recipient_type: 'user' })).toEqual([1, 2, 6, 7]);
    expect(await ids({ recipient_type: 'other' })).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('filters by the creation time, both ends included', async () => {
    expect(await ids({ from: '2026-11-03T03:00:00.000Z', to: '2026-11-05T03:00:00.000Z' })).toEqual([3, 4, 5]);
    expect(await ids({ from: '2026-11-06T00:00:00.000Z' })).toEqual([6, 7]);
  });
});
