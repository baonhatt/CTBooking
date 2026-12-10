import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { vnDayStart, vnYmd, vnTodayDate, sqlPaidInRange, sqlCreatedInRange, type IsoRange } from '../../lib/vn-time';
import { loadBranchIds } from '../../lib/catalog-scope';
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
//   - getDashboardTodayImpl:  the "Hôm nay" cards (revenue today against yesterday, orders today, tickets about to expire)
//   - getShowtimesTodayImpl:  "Lịch chiếu hôm nay" (the showtimes of today per branch)
//   - getRevenueSeriesImpl:   "Phân tích doanh thu" (bars per day or month, the period before, split per branch)
//   Same counting rule as the rest of the dashboard: a paid order counts on the Vietnam day it was paid.
// ============================================================

/** Paid tickets that are not used yet and expire within this many days are listed on the "about to expire" card */
export const EXPIRING_SOON_DAYS = 3;
/** The "Ngày" view shows this many days, the chosen day last */
export const DAY_VIEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Vietnam is UTC+7 all year (no daylight saving) */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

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

  // The month's revenue is not here: the revenue chart (Kỳ xem = Tháng) shows it with its comparison
  const yesterdayTotals = await sumPaidOrders(anyDb, tables, dayRangeOf(yesterday, yesterday), branchCondition);
  return { ...result, revenue: { today: paidToday.revenue, yesterday: yesterdayTotals.revenue } };
}

// ============================================================
// SHOWTIMES TODAY ("Lịch chiếu hôm nay")
// ============================================================

type ShowtimeTables = { showtimes: any; movies: any; branches: any };

/** "HH:MM" of an instant on the Vietnam clock (UTC+7 all year), the format of showtimes.start_time */
function vnClock(now: Date) {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  return `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

/** Whether customers see this showtime on the site: the same rule as the public schedule (server/routes/user/showtimes.ts) */
function isShownToCustomers(row: any, linkedBranchIds: Map<number, number[]>) {
  if (row.movie_id === null || row.movie_deleted_at || !(row.movie_is_active === true || row.movie_is_active === 1)) return false;
  if (row.movie_all_branches === true || row.movie_all_branches === 1) return true;
  return (linkedBranchIds.get(Number(row.movie_id)) || []).includes(Number(row.branch_id));
}

/**
 * The showtimes of today for the given branches (null = every branch). The schedule repeats every day, so today's
 * showtimes are the schedule itself.
 *   slots      the showtimes customers see (movie active, not deleted, still shown at the branch)
 *   remaining  those of them that have not started yet (start_time after the Vietnam clock now)
 *   not_shown  showtimes of a movie that is turned off, deleted or no longer shown there: the schedule needs a look
 * Deleted branches are left out. A hidden or closed branch is listed with its state but adds nothing to the totals,
 * since no customer can book there today.
 */
export async function getShowtimesTodayImpl(
  anyDb: any,
  tables: ShowtimeTables,
  restrictToBranchIds: number[] | null = null,
  options: { now?: Date } = {}
) {
  const now = options.now || new Date();
  const nowTime = vnClock(now);
  const result = {
    date: vnTodayDate(now),
    now_time: nowTime,
    total: { slots: 0, remaining: 0 },
    branches: [] as Array<{
      branch_id: number;
      branch_name: string;
      is_active: boolean;
      is_open: boolean;
      slots: number;
      remaining: number;
      not_shown: number;
      first_start: string | null;
      last_end: string | null;
    }>
  };
  if (restrictToBranchIds && restrictToBranchIds.length === 0) return result;

  const branchRows = await anyDb
    .select({ id: tables.branches.id, name: tables.branches.name, is_active: tables.branches.is_active, is_open: tables.branches.is_open })
    .from(tables.branches)
    .where(and(isNull(tables.branches.deleted_at), restrictToBranchIds ? inArray(tables.branches.id, restrictToBranchIds) : undefined))
    .orderBy(asc(tables.branches.id));
  if (branchRows.length === 0) return result;

  const showtimes = tables.showtimes;
  const movies = tables.movies;
  const rows = await anyDb
    .select({
      branch_id: showtimes.branch_id,
      start_time: showtimes.start_time,
      end_time: showtimes.end_time,
      movie_id: movies.id,
      movie_is_active: movies.is_active,
      movie_deleted_at: movies.deleted_at,
      movie_all_branches: movies.all_branches
    })
    .from(showtimes)
    .leftJoin(movies, eq(showtimes.movie_id, movies.id))
    .where(inArray(showtimes.branch_id, branchRows.map((branch: any) => Number(branch.id))))
    .orderBy(asc(showtimes.start_time));
  // Where each movie of a single-branch scope is shown, read through catalog-scope (the one place that knows it)
  const scopedMovieIds = rows
    .filter((row: any) => row.movie_id !== null && !(row.movie_all_branches === true || row.movie_all_branches === 1))
    .map((row: any) => Number(row.movie_id));
  const linkedBranchIds = await loadBranchIds(anyDb, 'movie', scopedMovieIds);

  for (const branch of branchRows) {
    const branchId = Number(branch.id);
    const ofBranch = rows.filter((row: any) => Number(row.branch_id) === branchId);
    const shown = ofBranch.filter((row: any) => isShownToCustomers(row, linkedBranchIds));
    const isActive = branch.is_active !== false && branch.is_active !== 0;
    const isOpen = branch.is_open !== false && branch.is_open !== 0;
    const item = {
      branch_id: branchId,
      branch_name: String(branch.name || ''),
      is_active: isActive,
      is_open: isOpen,
      slots: shown.length,
      remaining: shown.filter((row: any) => String(row.start_time) > nowTime).length,
      not_shown: ofBranch.length - shown.length,
      first_start: shown.length > 0 ? String(shown[0].start_time) : null,
      // Like the showtimes screen: the end of the last showtime of the day
      last_end: shown.length > 0 ? String(shown[shown.length - 1].end_time) : null
    };
    result.branches.push(item);
    if (isActive && isOpen) {
      result.total.slots += item.slots;
      result.total.remaining += item.remaining;
    }
  }
  return result;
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
