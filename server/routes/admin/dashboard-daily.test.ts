import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { bookings, branches } from '../../../shared/schema';
import { getDashboardTodayImpl, getRevenueSeriesImpl } from './dashboard-daily';

// The numbers are summed by the database, so they are tested on a real SQLite database in memory

type OrderRow = {
  total_price: number;
  paid_at?: string | null;
  created_at?: string;
  payment_status?: string;
  branch_id?: number;
  ticket_count?: number;
  voucher_discount_amount?: number;
  checked_in_at?: string | null;
  expiry_date?: string | null;
  vr_line_total?: number;
};

function makeDb(rows: OrderRow[]) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, total_price REAL, paid_at TEXT, created_at TEXT,
    payment_status TEXT, payment_method TEXT, branch_id INTEGER, ticket_count INTEGER, voucher_discount_amount INTEGER,
    checked_in_at TEXT, expiry_date TEXT)`);
  sqlite.exec('CREATE TABLE booking_items (id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id INTEGER, line_total INTEGER, package_type TEXT)');
  sqlite.exec('CREATE TABLE branches (id INTEGER PRIMARY KEY, name TEXT)');
  sqlite.exec("INSERT INTO branches (id, name) VALUES (1, 'HCM | CN Một'), (2, 'HN | CN Hai')");
  const insertOrder = sqlite.prepare(`insert into bookings (total_price, paid_at, created_at, payment_status, payment_method,
    branch_id, ticket_count, voucher_discount_amount, checked_in_at, expiry_date) values (?, ?, ?, ?, 'vietqr', ?, ?, ?, ?, ?)`);
  const insertLine = sqlite.prepare("insert into booking_items (booking_id, line_total, package_type) values (?, ?, 'vr')");
  for (const row of rows) {
    const result = insertOrder.run(
      row.total_price,
      row.paid_at === undefined ? row.created_at || null : row.paid_at,
      row.created_at || row.paid_at || null,
      row.payment_status || 'paid',
      row.branch_id ?? 1,
      row.ticket_count ?? 1,
      row.voucher_discount_amount ?? 0,
      row.checked_in_at ?? null,
      row.expiry_date ?? null
    );
    if (row.vr_line_total) insertLine.run(Number(result.lastInsertRowid), row.vr_line_total);
  }
  return drizzle(async (query, params, method) => {
    const statement: any = sqlite.prepare(query);
    statement.setReturnArrays(true); // like D1: rows as arrays
    const rows = statement.all(...(params as any[]));
    return { rows: method === 'get' ? rows[0] : rows };
  });
}

const tables = { bookings, branches };
// 07/12/2026 15:00 in Vietnam
const NOW = new Date('2026-12-07T08:00:00.000Z');

describe('getDashboardTodayImpl', () => {
  const rows: OrderRow[] = [
    { total_price: 100000, paid_at: '2026-12-07T01:00:00.000Z', ticket_count: 2 }, // today 08:00 VN
    { total_price: 50000, paid_at: '2026-12-06T17:30:00.000Z', ticket_count: 1 }, // today 00:30 VN
    { total_price: 80000, paid_at: '2026-12-06T16:00:00.000Z' }, // yesterday 23:00 VN
    { total_price: 30000, paid_at: '2026-12-01T03:00:00.000Z' }, // this month
    { total_price: 70000, paid_at: '2026-11-07T03:00:00.000Z' }, // 07/11: inside 1-7/11
    { total_price: 90000, paid_at: '2026-11-08T03:00:00.000Z' }, // 08/11: after the compared days
    { total_price: 40000, paid_at: null, created_at: '2026-12-07T02:00:00.000Z', payment_status: 'pending' }, // waiting
    { total_price: 40000, paid_at: null, created_at: '2026-12-06T02:00:00.000Z', payment_status: 'pending' }, // yesterday
    { total_price: 60000, paid_at: '2026-12-07T09:00:00.000Z', branch_id: 2 } // other branch, today 16:00 VN
  ];

  it('revenue today / yesterday / this month against the same days of last month', async () => {
    const result: any = await getDashboardTodayImpl(makeDb(rows), tables, [1], { canViewRevenue: true, now: NOW });
    expect(result.date).toBe('2026-12-07');
    expect(result.revenue).toEqual({
      today: 150000,
      yesterday: 80000,
      month: 260000,
      previous_month: 70000,
      previous_month_from: '2026-11-01',
      previous_month_to: '2026-11-07'
    });
    expect(result.orders_today).toEqual({ paid: 2, pending: 1, tickets: 3 });
  });

  it('every branch when no branch limit is given', async () => {
    const result: any = await getDashboardTodayImpl(makeDb(rows), tables, null, { canViewRevenue: true, now: NOW });
    expect(result.revenue.today).toBe(210000);
  });

  it('no money fields without the revenue right', async () => {
    const result: any = await getDashboardTodayImpl(makeDb(rows), tables, [1], { canViewRevenue: false, now: NOW });
    expect(result.revenue).toBeUndefined();
    expect(result.revenue_hidden).toBe(true);
    expect(result.orders_today.paid).toBe(2);
  });

  it('tickets about to expire: paid, not used, expiring within 3 days from now', async () => {
    const result: any = await getDashboardTodayImpl(
      makeDb([
        { total_price: 1, paid_at: '2026-12-01T00:00:00.000Z', ticket_count: 2, expiry_date: '2026-12-08T00:00:00.000Z' },
        { total_price: 1, paid_at: '2026-12-01T00:00:00.000Z', ticket_count: 3, expiry_date: '2026-12-10T08:00:00.000Z' },
        // after the 3 days, already expired, already used, not paid: left out
        { total_price: 1, paid_at: '2026-12-01T00:00:00.000Z', ticket_count: 4, expiry_date: '2026-12-10T08:00:01.000Z' },
        { total_price: 1, paid_at: '2026-12-01T00:00:00.000Z', ticket_count: 5, expiry_date: '2026-12-07T07:59:59.000Z' },
        {
          total_price: 1,
          paid_at: '2026-12-01T00:00:00.000Z',
          ticket_count: 6,
          expiry_date: '2026-12-08T00:00:00.000Z',
          checked_in_at: '2026-12-02T00:00:00.000Z'
        },
        { total_price: 1, paid_at: null, payment_status: 'pending', created_at: '2026-12-07T00:00:00.000Z', ticket_count: 7, expiry_date: '2026-12-08T00:00:00.000Z' }
      ]),
      tables,
      null,
      { now: NOW }
    );
    expect(result.expiring_soon).toEqual({ days: 3, orders: 2, tickets: 5, first_expiry: '2026-12-08T00:00:00.000Z' });
  });
});

describe('getRevenueSeriesImpl', () => {
  it('month: one bar per day, days still to come are empty, the month before is cut at the same day', async () => {
    const db = makeDb([
      { total_price: 100000, paid_at: '2026-12-07T01:00:00.000Z', voucher_discount_amount: 20000, vr_line_total: 40000 },
      { total_price: 30000, paid_at: '2026-12-01T03:00:00.000Z', branch_id: 2 },
      { total_price: 70000, paid_at: '2026-11-07T03:00:00.000Z' },
      { total_price: 90000, paid_at: '2026-11-30T03:00:00.000Z' }
    ]);
    const result: any = await getRevenueSeriesImpl(db, tables, { mode: 'month', month: '2026-12', now: NOW });

    expect(result.points).toHaveLength(31);
    expect(result.points[0]).toEqual({ key: '2026-12-01', revenue: 30000, orders: 1, previous_revenue: 0 });
    expect(result.points[6]).toEqual({ key: '2026-12-07', revenue: 100000, orders: 1, previous_revenue: 70000 });
    expect(result.points[7].revenue).toBeNull(); // 08/12 is still to come
    expect(result.points[29].previous_revenue).toBe(90000); // 30/11 is still drawn as the month before
    expect(result.points[30].previous_revenue).toBeNull(); // November has no 31st
    expect(result).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-07',
      total: 130000,
      orders: 2,
      discount: 20000,
      split: { movie: 90000, vr: 40000 },
      previous: { from: '2026-11-01', to: '2026-11-07', total: 70000, orders: 1 }
    });
    expect(result.by_branch).toEqual([
      { branch_id: 1, branch_name: 'HCM | CN Một', revenue: 100000, orders: 1 },
      { branch_id: 2, branch_name: 'HN | CN Hai', revenue: 30000, orders: 1 }
    ]);
  });

  it('a past month is compared with the whole month before', async () => {
    const db = makeDb([{ total_price: 90000, paid_at: '2026-10-31T03:00:00.000Z' }]);
    const result: any = await getRevenueSeriesImpl(db, tables, { mode: 'month', month: '2026-11', now: NOW });
    expect(result.to).toBe('2026-11-30');
    expect(result.previous).toEqual({ from: '2026-10-01', to: '2026-10-31', total: 90000, orders: 1 });
    expect(result.points.every((point: any) => point.revenue === 0)).toBe(true);
  });

  it('day: the 14 days up to the chosen day, compared with the day before', async () => {
    const db = makeDb([
      { total_price: 100000, paid_at: '2026-12-05T01:00:00.000Z' },
      { total_price: 40000, paid_at: '2026-12-04T01:00:00.000Z' },
      { total_price: 5000, paid_at: '2026-11-21T01:00:00.000Z' } // 15 days before: outside the bars
    ]);
    const result: any = await getRevenueSeriesImpl(db, tables, { mode: 'day', date: '2026-12-05', now: NOW });
    expect(result.points.map((point: any) => point.key)[0]).toBe('2026-11-22');
    expect(result.points.at(-1)).toEqual({ key: '2026-12-05', revenue: 100000, orders: 1, previous_revenue: null });
    expect(result.total).toBe(100000);
    expect(result.previous).toMatchObject({ from: '2026-12-04', to: '2026-12-04', total: 40000 });
  });

  it('day: a wrong date falls back to today', async () => {
    const result: any = await getRevenueSeriesImpl(makeDb([]), tables, { mode: 'day', date: '2026-02-30', now: NOW });
    expect(result.from).toBe('2026-12-07');
  });

  it('year: 12 months, months still to come are empty, compared with the year before up to the same date', async () => {
    const db = makeDb([
      { total_price: 100000, paid_at: '2026-03-10T01:00:00.000Z' },
      { total_price: 60000, paid_at: '2025-03-10T01:00:00.000Z' },
      { total_price: 80000, paid_at: '2025-12-20T01:00:00.000Z' } // after 07/12/2025: bar only, not in the total
    ]);
    const result: any = await getRevenueSeriesImpl(db, tables, { mode: 'year', year: 2026, now: NOW });
    expect(result.points).toHaveLength(12);
    expect(result.points[2]).toEqual({ key: '2026-03', revenue: 100000, orders: 1, previous_revenue: 60000 });
    expect(result.points[11]).toEqual({ key: '2026-12', revenue: 0, orders: 0, previous_revenue: 80000 });
    expect(result.previous).toEqual({ from: '2025-01-01', to: '2025-12-07', total: 60000, orders: 1 });
  });

  it('only the given branches', async () => {
    const db = makeDb([
      { total_price: 100000, paid_at: '2026-12-07T01:00:00.000Z', branch_id: 1 },
      { total_price: 30000, paid_at: '2026-12-07T01:00:00.000Z', branch_id: 2 }
    ]);
    const result: any = await getRevenueSeriesImpl(db, tables, { mode: 'month', branchIds: [2], now: NOW });
    expect(result.total).toBe(30000);
    expect(result.by_branch).toEqual([{ branch_id: 2, branch_name: 'HN | CN Hai', revenue: 30000, orders: 1 }]);
  });
});
