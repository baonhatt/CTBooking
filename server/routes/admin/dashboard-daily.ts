import { and, count, inArray, isNull, sql } from 'drizzle-orm';
import { vnDayStart, vnYmd, vnTodayDate, sqlPaidInRange, sqlCreatedInRange, type IsoRange } from '../../lib/vn-time';
import {
  buildBranchBookingCondition,
  sqlMoneySum,
  sqlRevenueInstant,
  sqlVnFormat,
  sqlVrPartOfOrder
} from './dashboard';

// ============================================================
// DASHBOARD: DAY-TO-DAY NUMBERS
//   In this file, in order:
//   - getDashboardTodayImpl: the cards at the top (revenue today / this month, orders today, tickets about to expire)
//   - getRevenueSeriesImpl:  "Phân tích doanh thu" (bars per day or month, the period before, split per branch)
//   Same counting rule as the rest of the dashboard: a paid order counts on the Vietnam day it was paid.
// ============================================================

/** Paid tickets that are not used yet and expire within this many days are listed on the "about to expire" card */
export const EXPIRING_SOON_DAYS = 3;
/** The "Ngày" view shows this many days, the chosen day last */
export const DAY_VIEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

type CalendarDay = { year: number; month: number; day: number };
type BookingTables = { bookings: any; branches?: any };

// ---- small date helpers (Vietnam calendar) ----

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

/** "YYYY-MM-DD" of a calendar day */
function dayKey(day: CalendarDay) {
  return `${day.year}-${pad2(day.month)}-${pad2(day.day)}`;
}

/** The calendar day `offset` days after the given one (negative = before) */
function shiftDay(day: CalendarDay, offset: number): CalendarDay {
  return vnYmd(vnDayStart(day.year, day.month, day.day + offset));
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** [start of the first day, start of the day after the last day) */
function dayRangeOf(first: CalendarDay, last: CalendarDay): IsoRange {
  return {
    start: vnDayStart(first.year, first.month, first.day).toISOString(),
    end: vnDayStart(last.year, last.month, last.day + 1).toISOString()
  };
}

/** A "YYYY-MM-DD" text as a calendar day, or null when it is not a real date */
function parseDay(text: string | undefined): CalendarDay | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
  if (!match) return null;
  const day = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  return dayKey(shiftDay(day, 0)) === match[0] ? day : null;
}

/** A "YYYY-MM" text as year + month, or null */
function parseMonth(text: string | undefined): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(text || '').trim());
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

// ---- SQL sums ----

/** Revenue, number of orders, voucher discount and VR part of the paid orders in a range */
async function sumPaidOrders(anyDb: any, tables: BookingTables, range: IsoRange, branchCondition: any) {
  const bookings = tables.bookings;
  const [row] = await anyDb
    .select({
      revenue: sqlMoneySum(bookings.total_price),
      orders: count(),
      tickets: sqlMoneySum(bookings.ticket_count),
      discount: sqlMoneySum(bookings.voucher_discount_amount),
      vr: sql<number>`coalesce(sum(${sqlVrPartOfOrder(bookings)}), 0)`
    })
    .from(bookings)
    .where(and(sqlPaidInRange(bookings, range), branchCondition));
  return {
    revenue: Number(row?.revenue || 0),
    orders: Number(row?.orders || 0),
    tickets: Number(row?.tickets || 0),
    discount: Number(row?.discount || 0),
    vr: Number(row?.vr || 0)
  };
}

/** Revenue and orders per bucket ("%Y-%m-%d" = per Vietnam day, "%Y-%m" = per Vietnam month) inside a range */
async function revenueByBucket(anyDb: any, tables: BookingTables, range: IsoRange, bucketFormat: string, branchCondition: any) {
  const bookings = tables.bookings;
  const bucket = sqlVnFormat(bucketFormat, sqlRevenueInstant(bookings));
  const rows = await anyDb
    .select({ bucket, revenue: sqlMoneySum(bookings.total_price), orders: count() })
    .from(bookings)
    .where(and(sqlPaidInRange(bookings, range), branchCondition))
    .groupBy(bucket);
  const byBucket = new Map<string, { revenue: number; orders: number }>();
  for (const row of rows) {
    if (row.bucket) byBucket.set(String(row.bucket), { revenue: Number(row.revenue || 0), orders: Number(row.orders || 0) });
  }
  return byBucket;
}

/** Revenue per branch in a range, the biggest first, with the branch names */
async function revenueByBranch(anyDb: any, tables: BookingTables, range: IsoRange, branchCondition: any) {
  const bookings = tables.bookings;
  const rows = await anyDb
    .select({ branch_id: bookings.branch_id, revenue: sqlMoneySum(bookings.total_price), orders: count() })
    .from(bookings)
    .where(and(sqlPaidInRange(bookings, range), branchCondition))
    .groupBy(bookings.branch_id);

  const branchIds = rows.map((row: any) => Number(row.branch_id)).filter((branchId: number) => branchId > 0);
  const nameById = new Map<number, string>();
  if (branchIds.length > 0 && tables.branches) {
    const branchRows = await anyDb
      .select({ id: tables.branches.id, name: tables.branches.name })
      .from(tables.branches)
      .where(inArray(tables.branches.id, branchIds));
    for (const branch of branchRows) nameById.set(Number(branch.id), String(branch.name));
  }

  return rows
    .map((row: any) => ({
      branch_id: row.branch_id === null ? null : Number(row.branch_id),
      branch_name: nameById.get(Number(row.branch_id)) || 'Không rõ chi nhánh',
      revenue: Number(row.revenue || 0),
      orders: Number(row.orders || 0)
    }))
    .filter((row: any) => row.revenue > 0 || row.orders > 0)
    .sort((first: any, second: any) => second.revenue - first.revenue);
}

// ============================================================
// TODAY CARDS
// ============================================================

/**
 * The numbers of the cards at the top of the dashboard, for the given branches (null = every branch).
 * Revenue fields are only returned when canViewRevenue is true (revenue_hidden otherwise).
 */
export async function getDashboardTodayImpl(
  anyDb: any,
  tables: BookingTables,
  restrictToBranchIds: number[] | null = null,
  options: { canViewRevenue?: boolean; now?: Date } = {}
) {
  const now = options.now || new Date();
  const bookings = tables.bookings;
  const branchCondition = buildBranchBookingCondition(bookings, restrictToBranchIds);
  const today = vnYmd(now);
  const yesterday = shiftDay(today, -1);

  // Orders today: paid today (by the payment time) and still waiting for payment (created today)
  const paidToday = await sumPaidOrders(anyDb, tables, dayRangeOf(today, today), branchCondition);
  const [pendingRow] = await anyDb
    .select({ orders: count() })
    .from(bookings)
    .where(and(inArray(bookings.payment_status, ['pending']), sqlCreatedInRange(bookings, dayRangeOf(today, today)), branchCondition));

  // Tickets paid but not used yet whose order expires within the next EXPIRING_SOON_DAYS days
  const nowIso = now.toISOString();
  const limitIso = new Date(now.getTime() + EXPIRING_SOON_DAYS * DAY_MS).toISOString();
  const [expiringRow] = await anyDb
    .select({
      orders: count(),
      tickets: sqlMoneySum(bookings.ticket_count),
      first_expiry: sql<string | null>`min(${bookings.expiry_date})`
    })
    .from(bookings)
    .where(
      and(
        inArray(bookings.payment_status, ['paid']),
        isNull(bookings.checked_in_at),
        sql`${bookings.expiry_date} > ${nowIso}`,
        sql`${bookings.expiry_date} <= ${limitIso}`,
        branchCondition
      )
    );

  const result: Record<string, any> = {
    date: vnTodayDate(now),
    orders_today: {
      paid: paidToday.orders,
      pending: Number(pendingRow?.orders || 0),
      tickets: paidToday.tickets
    },
    expiring_soon: {
      days: EXPIRING_SOON_DAYS,
      orders: Number(expiringRow?.orders || 0),
      tickets: Number(expiringRow?.tickets || 0),
      first_expiry: expiringRow?.first_expiry || null
    }
  };

  if (options.canViewRevenue !== true) return { ...result, revenue_hidden: true };

  // This month so far, against the same days of the month before (1 to today's day, cut at that month's end)
  const yesterdayTotals = await sumPaidOrders(anyDb, tables, dayRangeOf(yesterday, yesterday), branchCondition);
  const monthStart = { year: today.year, month: today.month, day: 1 };
  const monthTotals = await sumPaidOrders(anyDb, tables, dayRangeOf(monthStart, today), branchCondition);
  const previousMonthStart = shiftDay(monthStart, -1);
  previousMonthStart.day = 1;
  const previousMonthEnd = {
    ...previousMonthStart,
    day: Math.min(today.day, daysInMonth(previousMonthStart.year, previousMonthStart.month))
  };
  const previousMonthTotals = await sumPaidOrders(anyDb, tables, dayRangeOf(previousMonthStart, previousMonthEnd), branchCondition);

  return {
    ...result,
    revenue: {
      today: paidToday.revenue,
      yesterday: yesterdayTotals.revenue,
      month: monthTotals.revenue,
      previous_month: previousMonthTotals.revenue,
      previous_month_from: dayKey(previousMonthStart),
      previous_month_to: dayKey(previousMonthEnd)
    }
  };
}

// ============================================================
// REVENUE SERIES ("Phân tích doanh thu")
// ============================================================

export type RevenueSeriesMode = 'day' | 'month' | 'year';

/** One bar: revenue null = a day / month still to come (no bar); previous_revenue null = no bar of the period before */
export type RevenueSeriesPoint = {
  key: string;
  revenue: number | null;
  orders: number;
  previous_revenue: number | null;
};

/** The period shown and the one it is compared with, as calendar days, plus the bars, for one mode */
function seriesPlan(mode: RevenueSeriesMode, args: { date?: string; month?: string; year?: number }, today: CalendarDay) {
  if (mode === 'day') {
    const chosen = parseDay(args.date) || today;
    const firstBar = shiftDay(chosen, -(DAY_VIEW_DAYS - 1));
    const bars = Array.from({ length: DAY_VIEW_DAYS }, (_, index) => {
      const day = shiftDay(firstBar, index);
      return { key: dayKey(day), previous_key: null as string | null };
    });
    const previous = shiftDay(chosen, -1);
    return {
      bucketFormat: '%Y-%m-%d',
      period: { from: chosen, to: chosen },
      previous: { from: previous, to: previous },
      barsRange: dayRangeOf(firstBar, chosen),
      previousBarsRange: null as IsoRange | null,
      bars
    };
  }

  if (mode === 'month') {
    const chosen = parseMonth(args.month) || { year: today.year, month: today.month };
    const length = daysInMonth(chosen.year, chosen.month);
    const previousMonth = chosen.month === 1 ? { year: chosen.year - 1, month: 12 } : { year: chosen.year, month: chosen.month - 1 };
    const previousLength = daysInMonth(previousMonth.year, previousMonth.month);
    const isCurrentMonth = chosen.year === today.year && chosen.month === today.month;
    // The current month counts up to today; the month before is cut at the same day number to compare like with like
    const lastDay = isCurrentMonth ? today.day : length;
    const bars = Array.from({ length }, (_, index) => ({
      key: `${chosen.year}-${pad2(chosen.month)}-${pad2(index + 1)}`,
      previous_key: index < previousLength ? `${previousMonth.year}-${pad2(previousMonth.month)}-${pad2(index + 1)}` : null
    }));
    return {
      bucketFormat: '%Y-%m-%d',
      period: { from: { ...chosen, day: 1 }, to: { ...chosen, day: lastDay } },
      previous: {
        from: { ...previousMonth, day: 1 },
        to: { ...previousMonth, day: isCurrentMonth ? Math.min(lastDay, previousLength) : previousLength }
      },
      barsRange: dayRangeOf({ ...chosen, day: 1 }, { ...chosen, day: length }),
      previousBarsRange: dayRangeOf({ ...previousMonth, day: 1 }, { ...previousMonth, day: previousLength }),
      bars
    };
  }

  const year = Number.isInteger(args.year) && Number(args.year) > 2000 ? Number(args.year) : today.year;
  const isCurrentYear = year === today.year;
  // The current year counts up to today; the year before up to the same date
  const lastDay = isCurrentYear ? today : { year, month: 12, day: 31 };
  const previousLast = isCurrentYear
    ? { year: year - 1, month: today.month, day: Math.min(today.day, daysInMonth(year - 1, today.month)) }
    : { year: year - 1, month: 12, day: 31 };
  return {
    bucketFormat: '%Y-%m',
    period: { from: { year, month: 1, day: 1 }, to: lastDay },
    previous: { from: { year: year - 1, month: 1, day: 1 }, to: previousLast },
    barsRange: dayRangeOf({ year, month: 1, day: 1 }, { year, month: 12, day: 31 }),
    previousBarsRange: dayRangeOf({ year: year - 1, month: 1, day: 1 }, { year: year - 1, month: 12, day: 31 }),
    bars: Array.from({ length: 12 }, (_, index) => ({
      key: `${year}-${pad2(index + 1)}`,
      previous_key: `${year - 1}-${pad2(index + 1)}` as string | null
    }))
  };
}

/**
 * The bars and totals of "Phân tích doanh thu" for one day (the 14 days up to it), one month (each day, against the
 * month before) or one year (each month, against the year before). Days or months after today have no bar.
 * by_branch splits the chosen period per branch (the screen shows it when every branch is selected).
 */
export async function getRevenueSeriesImpl(
  anyDb: any,
  tables: BookingTables,
  args: { mode?: string; date?: string; month?: string; year?: number; branchIds?: number[] | null; now?: Date }
) {
  const now = args.now || new Date();
  const today = vnYmd(now);
  const todayKey = dayKey(today);
  const mode: RevenueSeriesMode = args.mode === 'day' || args.mode === 'year' ? args.mode : 'month';
  const plan = seriesPlan(mode, args, today);
  const branchCondition = buildBranchBookingCondition(tables.bookings, args.branchIds);

  const current = await revenueByBucket(anyDb, tables, plan.barsRange, plan.bucketFormat, branchCondition);
  const before = plan.previousBarsRange
    ? await revenueByBucket(anyDb, tables, plan.previousBarsRange, plan.bucketFormat, branchCondition)
    : new Map<string, { revenue: number; orders: number }>();
  // A bar whose day (or month) is still to come stays empty
  const thisBucket = mode === 'year' ? todayKey.slice(0, 7) : todayKey;

  const points: RevenueSeriesPoint[] = plan.bars.map((bar) => ({
    key: bar.key,
    revenue: bar.key > thisBucket ? null : current.get(bar.key)?.revenue || 0,
    orders: current.get(bar.key)?.orders || 0,
    previous_revenue: bar.previous_key ? before.get(bar.previous_key)?.revenue || 0 : null
  }));

  const periodRange = dayRangeOf(plan.period.from, plan.period.to);
  const totals = await sumPaidOrders(anyDb, tables, periodRange, branchCondition);
  const previousTotals = await sumPaidOrders(anyDb, tables, dayRangeOf(plan.previous.from, plan.previous.to), branchCondition);

  return {
    mode,
    from: dayKey(plan.period.from),
    to: dayKey(plan.period.to),
    total: totals.revenue,
    orders: totals.orders,
    discount: totals.discount,
    split: { movie: totals.revenue - totals.vr, vr: totals.vr },
    previous: {
      from: dayKey(plan.previous.from),
      to: dayKey(plan.previous.to),
      total: previousTotals.revenue,
      orders: previousTotals.orders
    },
    points,
    by_branch: await revenueByBranch(anyDb, tables, periodRange, branchCondition)
  };
}
