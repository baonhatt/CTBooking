import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { insertOrderLines } from '../../test-utils/order-rows';
import {
  dashboardPeriod,
  getDashboardMetricsImpl,
  getRevenueByDateImpl,
  getRevenueByMonthImpl,
  getRevenue7DaysImpl
} from './dashboard';

// The dashboard numbers of the chosen period ("Kỳ xem") and the older revenue endpoints, run on a real in-memory
// SQLite database so the WHERE clauses are really exercised.

const TABLES = ['bookings', 'ticket_packages', 'branches', 'booking_items', 'booking_item_movies'];

const tables: any = {
  bookings: (schema as any).bookings,
  ticket_packages: (schema as any).ticket_packages,
  branches: (schema as any).branches
};

let db: any;
let raw: any;
let nextId = 1;

function booking(overrides: Record<string, unknown>) {
  return {
    id: nextId++,
    user_id: null,
    email: 'guest@example.com',
    branch_id: 1,
    booking_type: 'movie',
    payment_status: 'paid',
    payment_method: 'vietqr',
    total_price: 100000,
    ticket_count: 1,
    created_at: '2026-06-15T03:00:00.000Z',
    paid_at: '2026-06-15T03:05:00.000Z',
    ...overrides
  };
}

beforeEach(() => {
  nextId = 1;
  ({ db, raw } = makeSqliteDb(TABLES));
});

afterEach(() => {
  vi.useRealTimers();
});

// Created 23:55 on 31 Dec (VN), paid 00:03 on 1 Jan (VN)
const NEW_YEAR_ORDER = {
  created_at: '2025-12-31T16:55:00.000Z',
  paid_at: '2025-12-31T17:03:00.000Z',
  total_price: 200000
};

// 10/12/2026 17:00 in Vietnam
const NOW = new Date('2026-12-10T10:00:00.000Z');

const metrics = (period: Record<string, unknown>, restrict: number[] | null = null, canViewRevenue = true) =>
  getDashboardMetricsImpl(db, tables, period as any, restrict, { canViewRevenue, now: NOW }) as Promise<any>;

// ============================================================
// THE PERIOD
// ============================================================

describe('dashboardPeriod', () => {
  it('day: that Vietnam day, from 00:00', () => {
    expect(dashboardPeriod({ mode: 'day', date: '2026-01-01' }, NOW)).toEqual({
      mode: 'day',
      from: '2026-01-01',
      to: '2026-01-01',
      range: { start: '2025-12-31T17:00:00.000Z', end: '2026-01-01T17:00:00.000Z' }
    });
  });

  it('month: the whole Vietnam month', () => {
    expect(dashboardPeriod({ mode: 'month', month: '2026-02' }, NOW)).toEqual({
      mode: 'month',
      from: '2026-02-01',
      to: '2026-02-28',
      range: { start: '2026-01-31T17:00:00.000Z', end: '2026-02-28T17:00:00.000Z' }
    });
  });

  it('year: the whole Vietnam year', () => {
    const period = dashboardPeriod({ mode: 'year', year: 2025 }, NOW);
    expect(period).toMatchObject({ mode: 'year', from: '2025-01-01', to: '2025-12-31' });
    expect(period.range).toEqual({ start: '2024-12-31T17:00:00.000Z', end: '2025-12-31T17:00:00.000Z' });
  });

  it('a missing or broken value gives the current day, month or year; no mode gives this month', () => {
    expect(dashboardPeriod({ mode: 'day', date: '2026-02-30' }, NOW).from).toBe('2026-12-10');
    expect(dashboardPeriod({ mode: 'month', month: '2026-13' }, NOW).from).toBe('2026-12-01');
    expect(dashboardPeriod({ mode: 'year', year: 0 }, NOW).from).toBe('2026-01-01');
    expect(dashboardPeriod({}, NOW)).toMatchObject({ mode: 'month', from: '2026-12-01', to: '2026-12-31' });
  });
});

// ============================================================
// THE NUMBERS OF THE PERIOD
// ============================================================

describe('getDashboardMetricsImpl: one period for everything', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      // Paid 00:03 on 1 Jan 2026 (VN), ordered on 31 Dec 2025, checked in on Fri 2 Jan 2026 (VN)
      booking({ ...NEW_YEAR_ORDER, user_id: 7, email: 'a@example.com', ticket_count: 2, checked_in_at: '2026-01-02T05:00:00.000Z' }),
      // Paid 15 Jun 2026, not used yet
      booking({ user_id: 8, email: 'b@example.com', total_price: 50000, ticket_count: 3 }),
      // Not paid: never in the packages, customers or tickets
      booking({ payment_status: 'pending', paid_at: null, created_at: '2026-06-15T04:00:00.000Z' }),
      booking({ payment_status: 'expired', paid_at: null, created_at: '2026-06-16T04:00:00.000Z' }),
      booking({ payment_status: 'expired', paid_at: null, created_at: '2026-06-17T04:00:00.000Z' }),
      booking({ payment_status: 'cancelled', paid_at: null, created_at: '2026-06-18T04:00:00.000Z' }),
      booking({ payment_status: 'failed', paid_at: null, created_at: '2026-06-19T04:00:00.000Z' })
    ]);
  });

  it('day: only the orders paid that Vietnam day', async () => {
    const newYearsDay = await metrics({ mode: 'day', date: '2026-01-01' });
    expect(newYearsDay.period).toEqual({ mode: 'day', from: '2026-01-01', to: '2026-01-01' });
    expect(newYearsDay.topVipUsers.map((user: any) => user.email)).toEqual(['a@example.com']);
    expect(newYearsDay.ticketUsage).toEqual({ used: 2, total: 2 });

    const newYearsEve = await metrics({ mode: 'day', date: '2025-12-31' });
    expect(newYearsEve.topVipUsers).toEqual([]);
    expect(newYearsEve.ticketUsage).toEqual({ used: 0, total: 0 });
  });

  it('month and year: the orders paid in that month or year', async () => {
    const june = await metrics({ mode: 'month', month: '2026-06' });
    expect(june.topVipUsers.map((user: any) => user.email)).toEqual(['b@example.com']);
    expect(june.ticketUsage).toEqual({ used: 0, total: 3 });

    const year2026 = await metrics({ mode: 'year', year: 2026 });
    expect(year2026.topVipUsers.map((user: any) => user.email)).toEqual(['a@example.com', 'b@example.com']);
    expect(year2026.topVipUsers[0]).toMatchObject({ userId: 7, totalSpent: 200000, bookingCount: 1 });
    expect(year2026.ticketUsage).toEqual({ used: 2, total: 5 });

    expect((await metrics({ mode: 'year', year: 2025 })).topVipUsers).toEqual([]);
  });

  it('orders by outcome count the orders MADE in the period: paid, abandoned (expired), cancelled (and failed), waiting', async () => {
    expect((await metrics({ mode: 'month', month: '2026-06' })).orderOutcomes).toEqual({
      paid: 1,
      abandoned: 2,
      cancelled: 2,
      pending: 1
    });
    // The new-year order was made on 31 Dec 2025 (VN), so it is a December 2025 order
    expect((await metrics({ mode: 'month', month: '2025-12' })).orderOutcomes).toEqual({
      paid: 1,
      abandoned: 0,
      cancelled: 0,
      pending: 0
    });
    expect((await metrics({ mode: 'month', month: '2026-01' })).orderOutcomes.paid).toBe(0);
  });

  it('booking hours use the moment of ordering, check-ins the moment of checking in', async () => {
    const year2025 = await metrics({ mode: 'year', year: 2025 });
    expect(year2025.bookingHours[23]).toBe(1);
    expect(year2025.checkinTraffic).toEqual([0, 0, 0, 0, 0, 0, 0]);

    // Checked in at 12:00 on Friday 2 Jan 2026 (VN)
    const january = await metrics({ mode: 'month', month: '2026-01' });
    expect(january.checkinTraffic).toEqual([0, 0, 0, 0, 0, 1, 0]);
    expect(january.bookingHours.every((orders: number) => orders === 0)).toBe(true);
  });

  it('counts only the branches asked for', async () => {
    insertRows(raw, 'bookings', [booking({ branch_id: 2, user_id: 9, email: 'c@example.com', created_at: '2026-06-20T03:00:00.000Z', paid_at: '2026-06-20T03:05:00.000Z' })]);
    const branch2 = await metrics({ mode: 'month', month: '2026-06' }, [2]);
    expect(branch2.topVipUsers.map((user: any) => user.email)).toEqual(['c@example.com']);
    expect(branch2.orderOutcomes).toEqual({ paid: 1, abandoned: 0, cancelled: 0, pending: 0 });
    expect((await metrics({ mode: 'month', month: '2026-06' }, [])).orderOutcomes.paid).toBe(0);
    expect((await metrics({ mode: 'month', month: '2026-06' }, null)).orderOutcomes.paid).toBe(2);
  });

  it('no longer sends the numbers the screen never showed', async () => {
    const result = await metrics({ mode: 'year', year: 2026 });
    for (const field of [
      'totalMovies',
      'totalToys',
      'totalUsers',
      'totalTransactions',
      'revenueTotal',
      'revenueByMethod',
      'paymentStats',
      'paymentHealth',
      'revenueBreakdown',
      'voucherImpact',
      'ticketBurnRate',
      'customerRetention'
    ]) {
      expect(result).not.toHaveProperty(field);
    }
  });
});

describe('top packages of the period', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      // Movie only: 2 x package 1 at 100.000
      booking({ id: 101, ticket_count: 2, total_price: 200000 }),
      // Movie + VR: 1 x package 1, and 2 x VR package 7 at 80.000 with 10.000 voucher discount on the VR line
      booking({ id: 102, booking_type: 'combo_vr', ticket_count: 3, total_price: 250000 }),
      // VR only: 1 x VR package 7
      booking({ id: 103, booking_type: 'vr', ticket_count: 1, total_price: 80000 }),
      // Not counted: unpaid, paid outside the period; another branch only when every branch is asked for
      booking({ id: 104, payment_status: 'pending', paid_at: null }),
      booking({ id: 105, created_at: '2025-06-01T03:00:00.000Z', paid_at: '2025-06-01T03:05:00.000Z' }),
      booking({ id: 106, branch_id: 2 }),
      // Paid in July: only in the year
      booking({ id: 107, created_at: '2026-07-02T03:00:00.000Z', paid_at: '2026-07-02T03:05:00.000Z' })
    ]);
    insertOrderLines(raw, [
      { booking_id: 101, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000, quantity: 2 },
      { booking_id: 102, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000, quantity: 1 },
      { booking_id: 102, package_id: 7, package_type: 'vr', package_name: 'VR 7', unit_price: 80000, quantity: 2, voucher_discount_amount: 10000 },
      { booking_id: 103, package_id: 7, package_type: 'vr', package_name: 'VR 7', unit_price: 80000, quantity: 1 },
      { booking_id: 104, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000, quantity: 5 },
      { booking_id: 105, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000, quantity: 5 },
      { booking_id: 106, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000, quantity: 1 },
      { booking_id: 107, package_id: 7, package_type: 'vr', package_name: 'VR 7', unit_price: 80000, quantity: 4 },
      // A line whose package was deleted (package_id set to null) is kept, under the name it was bought under
      { booking_id: 103, package_id: null, package_type: 'vr', package_name: 'Đã xóa', unit_price: 1, quantity: 1, line_total: 0 }
    ]);
    insertRows(raw, 'branches', [
      { id: 1, name: 'HCM | CN 1', code: 'CN1', created_at: 'x', updated_at: 'x' },
      { id: 2, name: 'HN | CN 2', code: 'CN2', created_at: 'x', updated_at: 'x' }
    ]);
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'Vé 1 người', code: 'VE-1' },
      { id: 7, name: 'VR 7', code: 'VR-7' }
    ]);
  });

  it('sums the lines of the orders paid in the period: quantities and what each line charged after its voucher share', async () => {
    const june = await metrics({ mode: 'month', month: '2026-06' });
    const byId = new Map(june.topPackages.map((item: any) => [item.id, item]));
    // Package 1: 2 + 1 + 1 (branch 2) = 4 tickets, sold in both branches
    expect(byId.get(1)).toMatchObject({ title: 'Vé 1 người', code: 'VE-1', count: 4, revenue: 400000 });
    expect((byId.get(1) as any).branchNames).toEqual(['HCM | CN 1', 'HN | CN 2']);
    // VR package 7: 2 + 1 = 3 entries; 150.000 (after the voucher) + 80.000
    expect(byId.get(7)).toMatchObject({ title: 'VR 7', code: 'VR-7', count: 3, revenue: 230000 });
    // The removed package has no code, so the screen does not link it
    expect(june.topPackages.find((item: any) => item.title === 'Đã xóa')).toMatchObject({ id: 0, code: null, count: 1, revenue: 0 });
    expect(june.topPackages).toHaveLength(3);
  });

  it('follows the period: the July order only counts in the year', async () => {
    const year2026 = await metrics({ mode: 'year', year: 2026 });
    const vr = year2026.topPackages.find((item: any) => item.id === 7);
    expect(vr).toMatchObject({ count: 3 + 4, revenue: 230000 + 320000 });
    expect(year2026.topPackages[0].id).toBe(7);

    const july = await metrics({ mode: 'month', month: '2026-07' });
    expect(july.topPackages.map((item: any) => item.id)).toEqual([7]);

    const oneDay = await metrics({ mode: 'day', date: '2026-07-02' });
    expect(oneDay.topPackages.map((item: any) => item.id)).toEqual([7]);
    expect((await metrics({ mode: 'day', date: '2026-07-03' })).topPackages).toEqual([]);
  });

  it('counts only the branches asked for', async () => {
    const branch1 = await metrics({ mode: 'month', month: '2026-06' }, [1]);
    const branch1ById = new Map(branch1.topPackages.map((item: any) => [item.id, item]));
    expect(branch1ById.get(1)).toMatchObject({ count: 3, revenue: 300000 });
    expect((branch1ById.get(1) as any).branchNames).toEqual(['HCM | CN 1']);
  });
});

describe('money is hidden without the view_revenue right', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [booking({ id: 1, email: 'vip@example.com', user_id: 9 })]);
    insertOrderLines(raw, [{ booking_id: 1, package_id: 1, package_name: 'Vé 1 người', unit_price: 100000 }]);
  });

  it('removes the package revenues and the top customers, and keeps the counts', async () => {
    const result = await metrics({ mode: 'year', year: 2026 }, null, false);

    expect(result.revenue_hidden).toBe(true);
    expect(result).not.toHaveProperty('topVipUsers');
    expect(JSON.stringify(result)).not.toContain('vip@example.com');
    expect(result.topPackages).toHaveLength(1);
    for (const item of result.topPackages) expect(item).not.toHaveProperty('revenue');
    expect(result.topPackages[0].count).toBe(1);
    expect(result.orderOutcomes.paid).toBe(1);
  });

  it('is hidden by default when the caller does not say', async () => {
    const result: any = await getDashboardMetricsImpl(db, tables, { mode: 'year', year: 2026 }, null);
    expect(result.revenue_hidden).toBe(true);
    expect(result).not.toHaveProperty('topVipUsers');
  });

  it('returns the money to staff who may see it', async () => {
    const result = await metrics({ mode: 'year', year: 2026 }, null, true);
    expect(result.topPackages[0].revenue).toBe(100000);
    expect(result.topVipUsers[0].email).toBe('vip@example.com');
    expect(result).not.toHaveProperty('revenue_hidden');
  });
});

// ============================================================
// OLDER REVENUE ENDPOINTS
// ============================================================

describe('revenue by year: one definition everywhere', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      booking({ ...NEW_YEAR_ORDER }),
      booking({ total_price: 100000 }), // paid 15 Jun 2026
      booking({ total_price: 50000, payment_method: 'cash', paid_at: '2026-12-31T16:59:00.000Z', created_at: '2026-12-31T16:00:00.000Z' }), // 23:59 VN on 31 Dec 2026
      booking({ total_price: 70000, paid_at: null, created_at: '2026-02-01T03:00:00.000Z' }), // old order without paid_at
      booking({ total_price: 900000, payment_status: 'pending', paid_at: null }), // never counts
      booking({ total_price: 800000, payment_status: 'failed', paid_at: null }) // never counts
    ]);
  });

  it('the order paid just after midnight is in the new year only', async () => {
    const y2026: any = await getRevenueByDateImpl(db, tables, { year: 2026 });
    const y2025: any = await getRevenueByDateImpl(db, tables, { year: 2025 });

    expect(y2026.total).toBe(200000 + 100000 + 50000 + 70000);
    expect(y2025.total).toBe(0);
  });

  it('the sum of the 12 months and the by-date total agree', async () => {
    const months: any = await getRevenueByMonthImpl(db, tables, { year: '2026' });
    const monthsTotal = months.data.reduce((total: number, row: any) => total + row.revenue, 0);
    const byDate: any = await getRevenueByDateImpl(db, tables, { year: 2026 });

    expect(byDate.total).toBe(420000);
    expect(monthsTotal).toBe(byDate.total);
  });

  it('puts the new-year order in January 2026, the old order by its creation day, and the last-minute order in December', async () => {
    const months: any = await getRevenueByMonthImpl(db, tables, { year: '2026' });
    expect(months.data[0].revenue).toBe(200000); // January: paid 00:03 on 1 Jan
    expect(months.data[1].revenue).toBe(70000); // February: no paid_at, created 1 Feb
    expect(months.data[5].revenue).toBe(100000); // June
    expect(months.data[11].revenue).toBe(50000); // December: paid 23:59 on 31 Dec
  });

  it('one month and one day use the same rule', async () => {
    const january: any = await getRevenueByMonthImpl(db, tables, { year: '2026', month: '1' });
    expect(january.total).toBe(200000);
    expect(january.count).toBe(1);

    const newYearsDay: any = await getRevenueByDateImpl(db, tables, { date: '2026-01-01' });
    const newYearsEve: any = await getRevenueByDateImpl(db, tables, { date: '2025-12-31' });
    expect(newYearsDay.total).toBe(200000);
    expect(newYearsEve.total).toBe(0);
  });

  it('splits cash and VietQR', async () => {
    const result: any = await getRevenueByDateImpl(db, tables, { year: 2026 });
    expect(result.revenueByMethod).toEqual({ cash: 50000, vietqr: 370000 });
  });

  it('status "all" lists unpaid orders too, by the day they were created', async () => {
    const result: any = await getRevenueByDateImpl(db, tables, { year: 2026, status: 'all' });
    expect(result.total).toBe(420000 + 900000 + 800000);
  });

  it('an invalid date gives zero, not the whole year', async () => {
    const result: any = await getRevenueByDateImpl(db, tables, { date: '2026-02-30' });
    expect(result.total).toBe(0);
  });

  it('counts orders by branch', async () => {
    insertRows(raw, 'bookings', [booking({ branch_id: 2, total_price: 5000 })]);
    const total = async (branchIds?: number[]) => ((await getRevenueByDateImpl(db, tables, { year: 2026, branchIds })) as any).total;
    expect(await total([2])).toBe(5000);
    expect(await total([])).toBe(0);
    expect(await total(undefined)).toBe(425000);
  });
});

describe('last 7 days', () => {
  it('counts an order on the Vietnam day it was paid, and leaves out older ones', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T10:00:00.000Z')); // 17:00 VN on 9 Nov
    insertRows(raw, 'bookings', [
      booking({ total_price: 100000, paid_at: '2026-11-08T17:30:00.000Z', created_at: '2026-11-01T00:00:00.000Z' }), // 00:30 VN on 9 Nov
      booking({ total_price: 50000, paid_at: '2026-11-09T08:00:00.000Z' }),
      booking({ total_price: 70000, paid_at: '2026-11-02T16:59:00.000Z' }), // 23:59 VN on 2 Nov: outside the 7 days
      booking({ total_price: 30000, paid_at: '2026-11-02T17:00:00.000Z' }) // 00:00 VN on 3 Nov: the first day
    ]);

    const { data } = await getRevenue7DaysImpl(db, tables);

    expect(data.map((d) => d.day)).toEqual(['11-03', '11-04', '11-05', '11-06', '11-07', '11-08', '11-09']);
    expect(data[0].revenue).toBe(30000);
    expect(data[6].revenue).toBe(150000);
    expect(data.reduce((total, d) => total + d.revenue, 0)).toBe(180000);
  });

  it('a row with a broken date does not stop the report', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-09T10:00:00.000Z'));
    insertRows(raw, 'bookings', [booking({ total_price: 50000, paid_at: '2026-11-09T08:00:00.000Z' })]);
    raw.exec("UPDATE bookings SET paid_at = 'not a date' WHERE id = 1");
    insertRows(raw, 'bookings', [booking({ total_price: 20000, paid_at: '2026-11-09T08:00:00.000Z' })]);

    const { data } = await getRevenue7DaysImpl(db, tables);

    // the broken row is not found by the range at all (its text is outside it), the good one is counted
    expect(data[6].revenue).toBe(20000);
  });
});
