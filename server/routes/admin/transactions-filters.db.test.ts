import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listTransactionsImpl } from './payments';
import { EXPIRING_SOON_DAYS } from './dashboard-daily';

// The filters of the order list ("Đơn hàng") and of its Excel export, run on an in-memory SQLite database so the
// WHERE clauses are really exercised: status, type, date field, ticket state, sort and the trimmed search.

const TABLES = ['users', 'accounts', 'bookings', 'booking_items', 'booking_item_movies', 'vouchers', 'voucher_branches', 'voucher_packages'];

const tables: any = {
  users: (schema as any).users,
  accounts: (schema as any).accounts,
  movies: (schema as any).movies,
  ticket_packages: (schema as any).ticket_packages,
  bookings: (schema as any).bookings,
  vouchers: (schema as any).vouchers
};

/** "Now" for the ticket states */
const NOW = new Date('2026-12-10T05:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS).toISOString();

let db: any;
let raw: any;

function booking(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    user_id: null,
    email: `khach${id}@example.com`,
    branch_id: 1,
    booking_type: 'movie',
    payment_status: 'paid',
    payment_method: 'vietqr',
    total_price: 100000,
    ticket_count: 1,
    created_at: '2026-11-15T03:00:00.000Z',
    paid_at: '2026-11-15T03:05:00.000Z',
    expiry_date: daysFromNow(30),
    ...overrides
  };
}

const baseArgs: any = { page: 1, pageSize: 100, searchText: '', status: 'all', sort: 'created_at', dir: 'asc', payment_method: '', now: NOW };

const ids = async (extra: Record<string, unknown>) => {
  const result: any = await listTransactionsImpl(db, tables, { ...baseArgs, ...extra });
  return result.items.map((item: any) => item.id).sort((first: number, second: number) => first - second);
};

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(TABLES));
});

describe('order list: status', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      booking(1),
      booking(2, { payment_status: 'pending', paid_at: null }),
      booking(3, { payment_status: 'cancelled', paid_at: null }),
      booking(4, { payment_status: 'failed', paid_at: null }),
      booking(5, { payment_status: 'expired', paid_at: null })
    ]);
  });

  it('lists each status; "cancelled" holds the failed orders too (both read "Đã hủy")', async () => {
    expect(await ids({ status: 'paid' })).toEqual([1]);
    expect(await ids({ status: 'pending' })).toEqual([2]);
    expect(await ids({ status: 'cancelled' })).toEqual([3, 4]);
    expect(await ids({ status: 'expired' })).toEqual([5]);
    expect(await ids({ status: 'all' })).toEqual([1, 2, 3, 4, 5]);
    expect(await ids({ status: '' })).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('order list: type', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [booking(1), booking(2, { booking_type: 'vr' }), booking(3, { booking_type: 'combo_vr' })]);
  });

  it('movie, vr and combo never overlap: each lists only its own orders ("Chỉ vé phim", "Chỉ VR", "Combo phim + VR")', async () => {
    expect(await ids({ booking_type: 'movie' })).toEqual([1]);
    expect(await ids({ booking_type: 'vr' })).toEqual([2]);
    expect(await ids({ booking_type: 'combo' })).toEqual([3]);
    expect(await ids({ booking_type: 'all' })).toEqual([1, 2, 3]);
  });
});

describe('order list: which date "Từ – Đến" reads', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      // created 31 Oct, paid 10 Nov (Vietnam days)
      booking(1, { created_at: '2026-10-31T03:00:00.000Z', paid_at: '2026-11-10T03:00:00.000Z' }),
      // created 10 Nov, not paid
      booking(2, { payment_status: 'pending', created_at: '2026-11-10T03:00:00.000Z', paid_at: null })
    ]);
  });

  it('created: by the day ordered, whatever the status', async () => {
    expect(await ids({ date_field: 'created', from: '2026-11-10', to: '2026-11-10' })).toEqual([2]);
    expect(await ids({ date_field: 'created', from: '2026-10-31', to: '2026-10-31' })).toEqual([1]);
  });

  it('paid: by the day paid, unpaid orders drop out', async () => {
    expect(await ids({ date_field: 'paid', from: '2026-11-10', to: '2026-11-10' })).toEqual([1]);
  });

  it('none given: the old rule (paid by the day paid, the others by the day created) for links made before', async () => {
    expect(await ids({ from: '2026-11-10', to: '2026-11-10' })).toEqual([1, 2]);
  });
});

describe('order list: ticket state', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      booking(1), // paid, valid for 30 days
      booking(2, { checked_in_at: '2026-12-01T03:00:00.000Z' }), // used
      booking(3, { expiry_date: daysFromNow(-1) }), // expired yesterday
      booking(4, { expiry_date: daysFromNow(1) }), // expires tomorrow
      booking(5, { expiry_date: daysFromNow(EXPIRING_SOON_DAYS + 1) }), // expires after the card's window
      booking(6, { payment_status: 'pending', paid_at: null, expiry_date: daysFromNow(1) }), // not paid: no ticket yet
      booking(7, { expiry_date: null }), // paid, no end date
      booking(8, { expiry_date: daysFromNow(1), checked_in_at: '2026-12-09T03:00:00.000Z' }) // used before it expired
    ]);
  });

  it('unused: paid, not checked in, not expired (an order without an end date counts)', async () => {
    expect(await ids({ use_state: 'unused' })).toEqual([1, 4, 5, 7]);
  });

  it('used: checked in', async () => {
    expect(await ids({ use_state: 'used' })).toEqual([2, 8]);
  });

  it('expired: paid, not checked in, past its end', async () => {
    expect(await ids({ use_state: 'expired' })).toEqual([3]);
  });

  it('expiring: the rule of the dashboard card "Vé sắp hết hạn" (paid, unused, within the next days)', async () => {
    expect(await ids({ use_state: 'expiring' })).toEqual([4]);
  });

  it('an unknown state filters nothing', async () => {
    expect(await ids({ use_state: 'nonsense' })).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('order list: sort and search', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      booking(1, { total_price: 300000, ticket_count: 1, created_at: '2026-11-01T03:00:00.000Z', booking_code: 'AB12CD34' }),
      booking(2, { total_price: 100000, ticket_count: 3, created_at: '2026-11-03T03:00:00.000Z' }),
      booking(3, { total_price: 200000, ticket_count: 2, created_at: '2026-11-02T03:00:00.000Z' })
    ]);
  });

  const order = async (extra: Record<string, unknown>) =>
    ((await listTransactionsImpl(db, tables, { ...baseArgs, ...extra })) as any).items.map((item: any) => item.id);

  it('sorts by the clicked column, both ways', async () => {
    expect(await order({ sort: 'total_price', dir: 'desc' })).toEqual([1, 3, 2]);
    expect(await order({ sort: 'ticket_count', dir: 'asc' })).toEqual([1, 3, 2]);
    expect(await order({ sort: 'created_at', dir: 'desc' })).toEqual([2, 3, 1]);
  });

  it('an unknown column sorts by the creation time', async () => {
    expect(await order({ sort: 'email; drop table', dir: 'asc' })).toEqual([1, 3, 2]);
  });

  it('spaces around the search are ignored', async () => {
    expect(await ids({ searchText: '  ab12cd34  ' })).toEqual([1]);
  });
});
