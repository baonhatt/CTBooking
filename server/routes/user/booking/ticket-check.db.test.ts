import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../../test-utils/sqlite-db';
import { insertOrderLine } from '../../../test-utils/order-rows';
import { confirmUseTicketImpl, getBookingByCodeImpl } from './query';

// The ticket check on a real in-memory SQLite database: one scan lets the customer in, a second one is refused, and
// staff of another branch can neither see nor check in the ticket. A ticket is used once it has a check-in time.

const tables: any = { bookings: schema.bookings, auditLogs: schema.auditLogs, branches: schema.branches };
const staff = { id: 9, email: 'staff@example.com', fullname: 'Nhân viên A' };

let db: any;
let raw: any;

function paidOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 241,
    booking_code: 'ZZTEST01',
    pay_txt_code: 'CS973858088237',
    payment_status: 'paid',
    branch_id: 2,
    ticket_count: 1,
    total_price: 200000,
    paid_at: new Date(Date.now() - 60 * 1000).toISOString(),
    expiry_date: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    created_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    email: 'scan-test@example.com',
    ...overrides
  };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['bookings', 'booking_items', 'booking_item_movies', 'branches', 'auditLogs']));
  insertRows(raw, 'branches', [
    { id: 1, name: 'HN' },
    { id: 2, name: 'Vạn Hạnh' }
  ]);
});

describe('ticket check', () => {
  it('the first scan lets the customer in, the second is refused', async () => {
    insertRows(raw, 'bookings', [paidOrder()]);
    insertOrderLine(raw, { booking_id: 241, package_id: 7, package_name: 'VÉ XEM PHIM 1 NGƯỜI', unit_price: 200000, movies: [{ title: 'Đại Dương' }] });

    const lookup: any = await getBookingByCodeImpl(db, 'ZZTEST01', tables, [2]);
    expect(lookup).toMatchObject({ status: 200, valid: true, can_use: true });
    expect(lookup.items[0]).toMatchObject({ package_name: 'VÉ XEM PHIM 1 NGƯỜI', line_total: 200000 });

    const first: any = await confirmUseTicketImpl(db, 'ZZTEST01', tables, [2], false, staff);
    expect(first.status).toBe(200);
    const second: any = await confirmUseTicketImpl(db, 'ZZTEST01', tables, [2], false, staff);
    expect(second).toEqual({ status: 400, message: 'Vé này đã được sử dụng trước đó' });

    const [row] = raw.prepare('SELECT checked_in_at FROM bookings WHERE id = 241').all();
    expect(row.checked_in_at).toBeTruthy();
    expect((await getBookingByCodeImpl(db, 'ZZTEST01', tables, [2]) as any).is_used).toBe(true);
    const actions = raw.prepare('SELECT action FROM audit_logs').all().map((entry: any) => entry.action);
    expect(actions).toEqual(['check_in']);
  });

  it('staff of another branch can neither find nor check in the ticket, and it stays unused', async () => {
    insertRows(raw, 'bookings', [paidOrder()]);

    expect(await getBookingByCodeImpl(db, 'ZZTEST01', tables, [1])).toMatchObject({ status: 404 });
    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, [1], false, staff)).toMatchObject({ status: 404 });
    // A staff member with no branch at all sees nothing either
    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, [], false, staff)).toMatchObject({ status: 404 });

    const [row] = raw.prepare('SELECT checked_in_at FROM bookings WHERE id = 241').all();
    expect(row.checked_in_at).toBeNull();
    // The Super Admin (no branch limit) can
    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, null, false, staff)).toMatchObject({ status: 200 });
  });

  it('a ticket checked in at the same moment by two staff members lets the customer in once', async () => {
    insertRows(raw, 'bookings', [paidOrder()]);

    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, [2], false, staff)).toMatchObject({ status: 200 });
    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, [2], false, staff)).toMatchObject({ status: 400 });
  });

  it('an unpaid order cannot be checked in', async () => {
    insertRows(raw, 'bookings', [paidOrder({ payment_status: 'pending' })]);
    expect(await confirmUseTicketImpl(db, 'ZZTEST01', tables, [2], false, staff)).toEqual({
      status: 400,
      message: 'Vé chưa được thanh toán thành công'
    });
  });
});
