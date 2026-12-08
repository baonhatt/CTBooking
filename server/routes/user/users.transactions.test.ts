import { describe, it, expect } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { insertOrderLines } from '../../test-utils/order-rows';
import { listUserTransactionsImpl } from './users';

// The customer's order history on a real in-memory SQLite database: the packages and movies of each order are its
// lines (booking_items, booking_item_movies).

const NOW = '2026-11-20T10:00:00.000Z';

const BOOKING = {
  id: 55,
  user_id: 3,
  name: 'Khách',
  phone: '0900',
  email: 'me@example.com',
  booking_code: 'TK123456',
  pay_txt_code: 'CS482913057741',
  payment_expires_at: null,
  branch_id: 2,
  booking_type: 'combo_vr',
  ticket_count: 3,
  total_price: 140000,
  voucher_discount_amount: 10000,
  voucher_code_snapshot: 'SALE10',
  voucher_id: 7,
  payment_method: 'vietqr',
  payment_status: 'paid',
  created_at: NOW,
  updated_at: '2026-11-20T10:05:00.000Z',
  paid_at: '2026-11-20T10:02:00.000Z',
  expiry_date: '2026-12-20T10:02:00.000Z',
};

const tables = {
  accounts: schema.accounts,
  bookings: schema.bookings,
  vouchers: schema.vouchers,
  branches: schema.branches,
  payments: schema.payments
};

const args = { accountId: 1, status: 'all', page: 1, pageSize: 10, sort: 'created_at', dir: 'desc' as const, payment_method: '' };

function historyDb() {
  const { db, raw } = makeSqliteDb([
    'accounts',
    'bookings',
    'booking_items',
    'booking_item_movies',
    'vouchers',
    'voucher_branches',
    'voucher_packages',
    'branches',
    'payments'
  ]);
  insertRows(raw, 'accounts', [{ id: 1, user_id: 3, email: 'me@example.com', login_type: 'email', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'branches', [{ id: 2, name: 'Chi nhánh B', code: 'B', address: '1 Đường A', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'vouchers', [
    {
      id: 7,
      code: 'SALE10',
      name: 'Giảm',
      description: '{"sales_person_email":"s@x.vn"}',
      scope: 'all',
      discount_type: 'fixed',
      discount_value: 10000,
      all_branches: 1,
      all_packages: 0,
      created_at: NOW,
      updated_at: NOW
    }
  ]);
  insertRows(raw, 'voucher_packages', [{ voucher_id: 7, package_id: 9, created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'bookings', [BOOKING]);
  insertOrderLines(raw, [
    {
      booking_id: 55,
      package_id: 4,
      package_type: 'movie',
      package_name: 'Vé 1 người',
      unit_price: 50000,
      quantity: 2,
      movies: [
        { movie_id: 11, title: 'Phim A', duration_min: 90 },
        { movie_id: 12, title: 'Phim B', duration_min: 100 }
      ]
    },
    {
      booking_id: 55,
      package_id: 9,
      package_type: 'vr',
      package_name: 'VR',
      unit_price: 50000,
      quantity: 1,
      voucher_discount_amount: 10000
    }
  ]);
  return { db, raw };
}

describe('listUserTransactionsImpl', () => {
  it('returns the fields the account page reads, without contact details, user id or the voucher description', async () => {
    const { db } = historyDb();

    const result: any = await listUserTransactionsImpl(db, tables, args);
    expect(result.total).toBe(1);
    const item = result.items[0];

    expect(Object.keys(item).sort()).toEqual(
      [
        'amount',
        'booking_code',
        'booking_id',
        'booking_type',
        'branch_address',
        'branch_id',
        'branch_name',
        'checked_in_at',
        'created_at',
        'discount_amount',
        'expiry_date',
        'is_used',
        'items',
        'method',
        'order_token',
        'original_amount',
        'paid_at',
        'pay_txt_code',
        'payment_expires_at',
        'payment_received_late',
        'payment_status',
        'quantity',
        'updated_at',
        'voucher_code',
        'voucher_details'
      ].sort()
    );
    expect(JSON.stringify(item)).not.toContain('me@example.com');
    expect(JSON.stringify(item)).not.toContain('sales_person');
    expect(item.voucher_details).toEqual({ scope: 'all', applicable_ids: [9] });
    expect(item.branch_name).toBe('Chi nhánh B');
    expect(item.branch_address).toBe('1 Đường A');
    expect(item).toMatchObject({ amount: 140000, original_amount: 150000, discount_amount: 10000, quantity: 3 });
  });

  it('the packages, movies and VR lines come from the order lines', async () => {
    const { db } = historyDb();

    const item: any = (await listUserTransactionsImpl(db, tables, args)).items[0];

    expect(item.items.map((line: any) => [line.position, line.package_type, line.package_name, line.line_total])).toEqual([
      [0, 'movie', 'Vé 1 người', 100000],
      [1, 'vr', 'VR', 40000]
    ]);
    expect(item.items[0].movies.map((movie: any) => movie.title)).toEqual(['Phim A', 'Phim B']);
    expect(item.items[1]).toMatchObject({ package_id: 9, package_name: 'VR', quantity: 1, unit_price: 50000, line_total: 40000 });
    for (const field of ['movie', 'ticket_package', 'vr_items']) expect(item).not.toHaveProperty(field);
    // The lines add up to the order total
    expect(item.items.reduce((sum: number, line: any) => sum + line.line_total, 0)).toBe(item.amount);
  });

  it('an order without lines has empty package fields', async () => {
    const { db, raw } = historyDb();
    raw.exec('DELETE FROM booking_items');

    const item: any = (await listUserTransactionsImpl(db, tables, args)).items[0];

    expect(item.items).toEqual([]);
  });

  it('an expired order with late money waiting for staff is listed as payment_received_late', async () => {
    const { db, raw } = historyDb();
    raw.exec("UPDATE bookings SET payment_status = 'expired', paid_at = NULL, booking_code = NULL WHERE id = 55");
    insertRows(raw, 'payments', [
      { id: 1, booking_id: 55, source: 'sepay', amount: 140000, result: 'late', issue: 'late', created_at: NOW }
    ]);

    const result: any = await listUserTransactionsImpl(db, tables, args);

    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ payment_status: 'expired', payment_received_late: true });
  });

  it('an expired order whose money staff already handled is not listed', async () => {
    const { db, raw } = historyDb();
    raw.exec("UPDATE bookings SET payment_status = 'expired', paid_at = NULL, booking_code = NULL WHERE id = 55");
    // Payment id 55 of another order: its id must not be read as the order's id
    insertRows(raw, 'payments', [
      { id: 1, booking_id: 55, source: 'sepay', result: 'late', resolved_at: NOW, created_at: NOW },
      { id: 55, booking_id: 55, source: 'sepay', result: 'ignored', created_at: NOW },
      { id: 56, booking_id: 56, source: 'sepay', result: 'late', created_at: NOW }
    ]);

    expect((await listUserTransactionsImpl(db, tables, args)).total).toBe(0);
  });

  it('gives an empty list without an account', async () => {
    const { db } = historyDb();
    expect((await listUserTransactionsImpl(db, tables, { ...args, accountId: undefined })).items).toEqual([]);
  });
});
