import { count, sum, eq, inArray, and, gte, lt, sql, isNotNull } from 'drizzle-orm';
import {
  vnDayStart,
  vnYmd,
  vnYearRange,
  vnMonthRange,
  vnDateStringRange,
  currentVnYear,
  sqlPaidInRange,
  sqlListedInRange,
  sqlCreatedInRange,
  type IsoRange
} from '../../../server/lib/vn-time';
import * as schema from '../../../shared/schema';

// ============================================================
// ADMIN DASHBOARD: THE NUMBERS OF THE CHOSEN PERIOD ("Kỳ xem")
//   In this file, in order:
//   - dashboardPeriod:         the period the screen picked (day / month / year + value), read like GET /revenue-series
//   - topPackagesFromRows:     the Top 5 packages from grouped order lines
//   - SQL helpers, also used by dashboard-daily.ts
//   - getDashboardMetricsImpl: Top 5 packages, top customers, tickets used, orders by outcome, booking hours and
//                              check-ins per weekday, all for the same period and branches
//   - the older revenue endpoints (one day, the last 7 days, by month)
// ============================================================

/** Top packages and top customers listed */
const TOP_LIST_SIZE = 5;

// ============================================================
// THE PERIOD
// ============================================================

export type DashboardPeriodMode = 'day' | 'month' | 'year';

/** What the screen sends: mode + date "YYYY-MM-DD", month "YYYY-MM" or year */
export type DashboardPeriodInput = { mode?: string; date?: string; month?: string; year?: number };

export type DashboardPeriod = { mode: DashboardPeriodMode; from: string; to: string; range: IsoRange };

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The period of everything under the "Hôm nay" cards. It is read like GET /revenue-series reads it, so the Top 5, the
 * top customers and the indicators always cover the days of the revenue total shown next to them:
 *   day = that Vietnam day, month = that Vietnam month, year = that Vietnam year.
 * A missing or broken value gives the current day / month / year; a missing mode gives month.
 */
export function dashboardPeriod(input: DashboardPeriodInput = {}, now: Date = new Date()): DashboardPeriod {
  const today = vnYmd(now);

  if (input.mode === 'day') {
    const typed = String(input.date || '').trim();
    const chosen = vnDateStringRange(typed) ? typed : vnKey(today);
    return { mode: 'day', from: chosen, to: chosen, range: vnDateStringRange(chosen)! };
  }

  if (input.mode === 'year') {
    const typedYear = Number(input.year);
    const year = Number.isInteger(typedYear) && typedYear > 2000 && typedYear < 10000 ? typedYear : today.year;
    return { mode: 'year', from: `${year}-01-01`, to: `${year}-12-31`, range: vnYearRange(year) };
  }

  const match = /^(\d{4})-(\d{2})$/.exec(String(input.month || '').trim());
  const typedMonth = match ? Number(match[2]) : 0;
  const isValid = typedMonth >= 1 && typedMonth <= 12;
  const year = isValid ? Number(match![1]) : today.year;
  const month = isValid ? typedMonth : today.month;
  return {
    mode: 'month',
    from: `${year}-${pad2(month)}-01`,
    to: `${year}-${pad2(month)}-${pad2(lastDayOfMonth(year, month))}`,
    range: vnMonthRange(year, month)
  };
}

// ============================================================
// TOP PACKAGES FROM ROWS
// ============================================================

/** One group of order lines for the "top packages" table: a package (or, without one, a name) and its totals. */
type TopPackageRow = {
  package_id: number | null;
  package_name: string | null;
  branch_id?: number | null;
  revenue: number;
  count: number;
  last_at: string | null;
};

/**
 * The 5 packages that brought the most, from line totals grouped by (package, name, branch of the order). The rows of
 * one package are added up and named after the most recent one; lines without a package keep their own name (id 0).
 * branchIds = the branches whose orders sold it (two packages of the same name in two branches are told apart).
 */
export function topPackagesFromRows(rows: TopPackageRow[]) {
  const groups = new Map<
    string,
    { id: number; title: string; revenue: number; count: number; last_at: string; branchIds: Set<number> }
  >();
  for (const row of rows) {
    const key = row.package_id ? `id:${row.package_id}` : `name:${row.package_name || ''}`;
    const group = groups.get(key) || {
      id: Number(row.package_id || 0),
      title: '',
      revenue: 0,
      count: 0,
      last_at: '',
      branchIds: new Set<number>()
    };
    group.revenue += Number(row.revenue || 0);
    group.count += Number(row.count || 0);
    if (row.branch_id) group.branchIds.add(Number(row.branch_id));
    const lastAt = String(row.last_at || '');
    if (!group.title || lastAt > group.last_at) {
      group.title = row.package_name || 'Gói không tên';
      group.last_at = lastAt;
    }
    groups.set(key, group);
  }
  return Array.from(groups.values())
    .map(({ id, title, revenue, count, branchIds }) => ({
      id,
      title,
      revenue,
      count,
      branchIds: Array.from(branchIds).sort((a, b) => a - b)
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, TOP_LIST_SIZE);
}

// ============================================================
// SQL HELPERS
// Dates are stored as ISO text in UTC. Vietnam is UTC+7 all year (no daylight saving), so "+7 hours" gives the
// Vietnam wall clock. A row whose date cannot be read gives NULL and is left out.
// ============================================================

/** The paid time of an order (paid_at, or created_at for old rows), like revenueInstant(). Empty text counts as missing. */
export function sqlRevenueInstant(bookingsTable: any) {
  return sql`coalesce(nullif(${bookingsTable.paid_at}, ''), nullif(${bookingsTable.created_at}, ''))`;
}

/** strftime on a stored date, in Vietnam time. */
export function sqlVnFormat(format: string, column: any) {
  return sql`strftime(${format}, ${column}, '+7 hours')`;
}

/** Sum of a money column, 0 when there are no rows (Number(x || 0) per row in the JS version). */
export function sqlMoneySum(column: any) {
  return sql<number>`coalesce(sum(coalesce(${column}, 0)), 0)`;
}

/** Sum of one payment method, matched without case ("cash", "Cash"...). The method is one of two fixed words. */
function sqlMethodSum(bookingsTable: any, method: 'cash' | 'vietqr') {
  const methodWord = sql.raw(method === 'cash' ? "'cash'" : "'vietqr'");
  return sql<number>`coalesce(sum(case when lower(${bookingsTable.payment_method}) = ${methodWord} then coalesce(${bookingsTable.total_price}, 0) else 0 end), 0)`;
}

export function buildBranchBookingCondition(bookingsTable: any, restrictToBranchIds: number[] | null | undefined) {
  if (restrictToBranchIds === null || restrictToBranchIds === undefined) return undefined;
  if (restrictToBranchIds.length === 0) return sql`1 = 0`;
  return inArray(bookingsTable.branch_id, restrictToBranchIds);
}

/**
 * The VR part of one order: what its VR lines charged (line_total, after their share of the voucher; the lines of an
 * order add up to its total), kept between 0 and the order total. Used inside a select on the bookings table.
 */
export function sqlVrPartOfOrder(bookingsTable: any) {
  const lines = schema.booking_items;
  const total = sql`coalesce(${bookingsTable.total_price}, 0)`;
  const lineSum = sql`(select sum(${lines.line_total}) from ${lines}
    where ${lines.booking_id} = ${bookingsTable.id} and ${lines.package_type} = 'vr')`;
  return sql`min(max(coalesce(${lineSum}, 0), 0), ${total})`;
}

// ============================================================
// THE NUMBERS OF THE PERIOD
// ============================================================

type MetricsTables = { bookings: any; ticket_packages?: any; branches?: any };

/**
 * Top 5 packages of the paid orders in the period. Every line counts at what it charged (line_total: after its share
 * of the voucher), movie and VR alike. A line whose package was removed (package_id empty) is grouped by the name it
 * was bought under, so it is never left out. Each package comes with the branches that sold it and its current code
 * (the screen opens "Gói vé" searched by that code; a removed package has none).
 */
async function topPackagesOfPeriod(anyDb: any, tables: MetricsTables, paidInPeriod: any) {
  const items = schema.booking_items;
  const rows = await anyDb
    .select({
      package_id: items.package_id,
      package_name: items.package_name,
      branch_id: tables.bookings.branch_id,
      revenue: sql<number>`coalesce(sum(${items.line_total}), 0)`,
      count: sql<number>`coalesce(sum(${items.quantity}), 0)`,
      last_at: sql<string>`max(${tables.bookings.created_at})`
    })
    .from(items)
    .innerJoin(tables.bookings, eq(tables.bookings.id, items.booking_id))
    .where(paidInPeriod)
    .groupBy(items.package_id, items.package_name, tables.bookings.branch_id);
  const top = topPackagesFromRows(rows);

  const branchIds = Array.from(new Set(top.flatMap((item) => item.branchIds)));
  const branchNameById = new Map<number, string>();
  if (branchIds.length > 0 && tables.branches) {
    const branchRows = await anyDb
      .select({ id: tables.branches.id, name: tables.branches.name })
      .from(tables.branches)
      .where(inArray(tables.branches.id, branchIds));
    for (const branch of branchRows) branchNameById.set(Number(branch.id), String(branch.name));
  }

  const packageIds = top.map((item) => item.id).filter((packageId) => packageId > 0);
  const codeById = new Map<number, string>();
  if (packageIds.length > 0 && tables.ticket_packages) {
    const packageRows = await anyDb
      .select({ id: tables.ticket_packages.id, code: tables.ticket_packages.code })
      .from(tables.ticket_packages)
      .where(inArray(tables.ticket_packages.id, packageIds));
    for (const row of packageRows) if (row.code) codeById.set(Number(row.id), String(row.code));
  }

  return top.map(({ branchIds: soldIn, ...item }) => ({
    ...item,
    code: codeById.get(item.id) || null,
    branchNames: soldIn.map((branchId) => branchNameById.get(branchId)).filter((name): name is string => !!name)
  }));
}

/** The customers who paid the most in the period (an account, or a guest e-mail) */
async function topCustomersOfPeriod(anyDb: any, tables: MetricsTables, paidInPeriod: any) {
  const bookings = tables.bookings;
  const rows = await anyDb
    .select({
      user_id: bookings.user_id,
      email: bookings.email,
      // A customer can have typed different names on different bookings, so one of them is taken
      name: sql<string>`max(${bookings.name})`,
      total_spent: sum(bookings.total_price),
      booking_count: count()
    })
    .from(bookings)
    .where(paidInPeriod)
    .groupBy(bookings.user_id, bookings.email)
    .orderBy(sql`sum(${bookings.total_price}) DESC`)
    .limit(TOP_LIST_SIZE);
  return rows.map((row: any) => ({
    userId: row.user_id ?? null,
    name: row.name || '',
    email: row.email || 'Khách vãng lai',
    totalSpent: Number(row.total_spent || 0),
    bookingCount: Number(row.booking_count || 0)
  }));
}

/** Tickets of the orders paid in the period, and how many of them were checked in */
async function ticketUsageOfPeriod(anyDb: any, tables: MetricsTables, paidInPeriod: any) {
  const bookings = tables.bookings;
  const [row] = await anyDb
    .select({
      total: sqlMoneySum(bookings.ticket_count),
      used: sql<number>`coalesce(sum(case when ${bookings.checked_in_at} is not null then coalesce(${bookings.ticket_count}, 0) else 0 end), 0)`
    })
    .from(bookings)
    .where(paidInPeriod);
  return { used: Number(row?.used || 0), total: Number(row?.total || 0) };
}

/**
 * The orders made in the period, by what became of them: paid; abandoned (the QR expired unpaid, mostly customers who
 * left); cancelled (by staff or the customer, or failed); still waiting for payment.
 */
async function orderOutcomesOfPeriod(anyDb: any, tables: MetricsTables, range: IsoRange, branchCondition: any) {
  const bookings = tables.bookings;
  const status = sql<string>`lower(coalesce(${bookings.payment_status}, ''))`;
  const rows = await anyDb
    .select({ status, orders: count() })
    .from(bookings)
    .where(and(sqlCreatedInRange(bookings, range), branchCondition))
    .groupBy(status);
  const outcomes = { paid: 0, abandoned: 0, cancelled: 0, pending: 0 };
  for (const row of rows) {
    const orders = Number(row.orders || 0);
    if (row.status === 'paid') outcomes.paid += orders;
    else if (row.status === 'expired') outcomes.abandoned += orders;
    else if (row.status === 'cancelled' || row.status === 'failed') outcomes.cancelled += orders;
    else if (row.status === 'pending') outcomes.pending += orders;
  }
  return outcomes;
}

/** Paid orders per Vietnam hour of ordering, for the orders made in the period */
async function bookingHoursOfPeriod(anyDb: any, tables: MetricsTables, range: IsoRange, branchCondition: any) {
  const bookings = tables.bookings;
  const hourSql = sqlVnFormat('%H', bookings.created_at);
  const rows = await anyDb
    .select({ hour: hourSql, orders: count() })
    .from(bookings)
    .where(and(inArray(bookings.payment_status, ['paid']), sqlCreatedInRange(bookings, range), branchCondition))
    .groupBy(hourSql);
  const hours = Array(24).fill(0);
  for (const row of rows) {
    const hour = Number(row.hour);
    if (row.hour !== null && hour >= 0 && hour < 24) hours[hour] += Number(row.orders || 0);
  }
  return hours;
}

/** Check-ins made in the period per Vietnam weekday, Sunday (0) to Saturday (6) */
async function checkinsByWeekdayOfPeriod(anyDb: any, tables: MetricsTables, range: IsoRange, branchCondition: any) {
  const bookings = tables.bookings;
  const weekdaySql = sqlVnFormat('%w', bookings.checked_in_at);
  const rows = await anyDb
    .select({ weekday: weekdaySql, orders: count() })
    .from(bookings)
    .where(
      and(
        inArray(bookings.payment_status, ['paid']),
        isNotNull(bookings.checked_in_at),
        gte(bookings.checked_in_at, range.start),
        lt(bookings.checked_in_at, range.end),
        branchCondition
      )
    )
    .groupBy(weekdaySql);
  const weekdays = Array(7).fill(0);
  for (const row of rows) {
    const weekday = Number(row.weekday);
    if (row.weekday !== null && weekday >= 0 && weekday <= 6) weekdays[weekday] += Number(row.orders || 0);
  }
  return weekdays;
}

/**
 * Everything under the "Hôm nay" cards except the revenue chart, for one period and the given branches
 * (null = every branch). Staff without the view_revenue right get no money and no customer e-mails: the package
 * revenues and the top customers are left out and revenue_hidden is true.
 */
export async function getDashboardMetricsImpl(
  anyDb: any,
  tables: MetricsTables,
  periodInput: DashboardPeriodInput = {},
  restrictToBranchIds: number[] | null = null,
  options: { canViewRevenue?: boolean; now?: Date } = {}
) {
  const canViewRevenue = options.canViewRevenue === true;
  const period = dashboardPeriod(periodInput, options.now);
  const branchCondition = buildBranchBookingCondition(tables.bookings, restrictToBranchIds);
  // Packages, customers and tickets count the orders PAID in the period, like the revenue next to them
  const paidInPeriod = and(sqlPaidInRange(tables.bookings, period.range), branchCondition);

  const topPackages = await topPackagesOfPeriod(anyDb, tables, paidInPeriod);
  const result = {
    period: { mode: period.mode, from: period.from, to: period.to },
    topPackages: canViewRevenue ? topPackages : topPackages.map(({ revenue, ...item }) => item),
    ticketUsage: await ticketUsageOfPeriod(anyDb, tables, paidInPeriod),
    // Outcomes and booking hours belong to the moment of ordering, so they count the orders MADE in the period
    orderOutcomes: await orderOutcomesOfPeriod(anyDb, tables, period.range, branchCondition),
    bookingHours: await bookingHoursOfPeriod(anyDb, tables, period.range, branchCondition),
    checkinTraffic: await checkinsByWeekdayOfPeriod(anyDb, tables, period.range, branchCondition)
  };

  if (!canViewRevenue) return { ...result, revenue_hidden: true as const };
  return { ...result, topVipUsers: await topCustomersOfPeriod(anyDb, tables, paidInPeriod) };
}

// ============================================================
// OLDER REVENUE ENDPOINTS
// ============================================================

/**
 * Revenue of one Vietnam day ("YYYY-MM-DD"), or of a whole year when no date is given.
 * status "paid" (default) counts paid orders on the day they were paid. status "all" lists orders of every status:
 * paid ones by the day paid, the others by the day created.
 */
export async function getRevenueByDateImpl(
  anyDb: any,
  tables: { bookings: any },
  args: { date?: string; status?: string; year?: number; branchIds?: number[] }
) {
  const dateStr = String(args.date || '');
  const status = String(args.status || 'paid').toLowerCase();
  const selectedYear = args.year || currentVnYear();
  const emptyResult = { date: dateStr || 'all', total: 0, count: 0, revenueByMethod: { cash: 0, vietqr: 0 } };

  const wantsOneDay = Boolean(dateStr) && dateStr !== 'all';
  const dayRange = wantsOneDay ? vnDateStringRange(dateStr) : null;
  if (wantsOneDay && !dayRange) return emptyResult;
  const range = dayRange || vnYearRange(selectedYear);

  const timeCondition = status === 'all' ? sqlListedInRange(tables.bookings, range) : sqlPaidInRange(tables.bookings, range);
  const branchCondition = buildBranchBookingCondition(tables.bookings, args.branchIds);

  const totals = await sumOrders(anyDb, tables, and(timeCondition, branchCondition));
  return { date: dateStr || 'all', ...totals };
}

/** Total, number of orders and cash / VietQR totals of the matching orders, summed by the database. */
async function sumOrders(anyDb: any, tables: { bookings: any }, where: any) {
  const [row] = await anyDb
    .select({
      total: sqlMoneySum(tables.bookings.total_price),
      cnt: count(),
      cash: sqlMethodSum(tables.bookings, 'cash'),
      vietqr: sqlMethodSum(tables.bookings, 'vietqr')
    })
    .from(tables.bookings)
    .where(where);
  return {
    total: Number(row?.total || 0),
    count: Number(row?.cnt || 0),
    revenueByMethod: { cash: Number(row?.cash || 0), vietqr: Number(row?.vietqr || 0) }
  };
}

/** Revenue of the last 7 Vietnam days, today last. */
export async function getRevenue7DaysImpl(anyDb: any, tables: { bookings: any }, year?: number, branchIds?: number[]) {
  const branchCondition = buildBranchBookingCondition(tables.bookings, branchIds);
  const today = vnYmd(new Date());

  // The 7 days, oldest first, as "YYYY-MM-DD" keys
  const daysMap = new Map<string, number>();
  for (let back = 6; back >= 0; back--) {
    const day = vnYmd(vnDayStart(today.year, today.month, today.day - back));
    daysMap.set(vnKey(day), 0);
  }
  const range = {
    start: vnDayStart(today.year, today.month, today.day - 6).toISOString(),
    end: vnDayStart(today.year, today.month, today.day + 1).toISOString()
  };

  // Revenue per Vietnam day of payment, summed by the database (a row with a broken date is left out)
  const daySql = sqlVnFormat('%Y-%m-%d', sqlRevenueInstant(tables.bookings));
  const rows = await anyDb
    .select({ day: daySql, revenue: sqlMoneySum(tables.bookings.total_price) })
    .from(tables.bookings)
    .where(and(sqlPaidInRange(tables.bookings, range), branchCondition))
    .groupBy(daySql);

  for (const row of rows) {
    const key = String(row.day || '');
    if (daysMap.has(key)) daysMap.set(key, daysMap.get(key)! + Number(row.revenue || 0));
  }

  const days: { day: string; revenue: number }[] = [];
  for (const [key, revenue] of daysMap.entries()) {
    // key is YYYY-MM-DD; the screen shows MM-DD
    days.push({ day: key.substring(5, 7) + '-' + key.substring(8, 10), revenue });
  }
  return { data: days };
}

function vnKey(day: { year: number; month: number; day: number }) {
  return day.year + '-' + String(day.month).padStart(2, '0') + '-' + String(day.day).padStart(2, '0');
}

/** Revenue of one Vietnam month, or of every month of a year. Same counting rule as the other revenue numbers. */
export async function getRevenueByMonthImpl(
  anyDb: any,
  tables: { bookings: any },
  args: { year?: string; month?: string; status?: string; branchIds?: number[] }
) {
  const yearStr = String(args.year || '');
  const monthStr = String(args.month || '');
  const status = String(args.status || 'paid').toLowerCase();
  const branchCondition = buildBranchBookingCondition(tables.bookings, args.branchIds);

  let targetYear = currentVnYear();
  if (yearStr) {
    targetYear = Number(yearStr) > 0 ? Number(yearStr) : targetYear;
  }

  const oneMonth = Boolean(monthStr && yearStr);
  const targetMonth = Number(monthStr);
  if (oneMonth && !(Number.isInteger(targetMonth) && targetMonth >= 1 && targetMonth <= 12)) {
    return { total: 0, count: 0, revenueByMethod: { cash: 0, vietqr: 0 } };
  }

  const range = oneMonth ? vnMonthRange(targetYear, targetMonth) : vnYearRange(targetYear);
  const timeCondition = status === 'all' ? sqlListedInRange(tables.bookings, range) : sqlPaidInRange(tables.bookings, range);

  if (oneMonth) {
    return sumOrders(anyDb, tables, and(timeCondition, branchCondition));
  }

  // Array length 12. A paid order counts in the month it was paid, any other order in the month it was created.
  // Summed per Vietnam month by the database; a row with a broken date is left out.
  const instantSql = sql`case when lower(coalesce(${tables.bookings.payment_status}, '')) = 'paid'
      then ${sqlRevenueInstant(tables.bookings)} else nullif(${tables.bookings.created_at}, '') end`;
  const monthSql = sqlVnFormat('%Y-%m', instantSql);
  const rows = await anyDb
    .select({ month: monthSql, revenue: sqlMoneySum(tables.bookings.total_price) })
    .from(tables.bookings)
    .where(and(timeCondition, branchCondition))
    .groupBy(monthSql);
  const months = Array(12)
    .fill(0)
    .map((_, i) => ({ month: i + 1, revenue: 0 }));
  for (const row of rows) {
    const [rowYear, rowMonth] = String(row.month || '').split('-').map(Number);
    if (rowYear === targetYear && rowMonth >= 1 && rowMonth <= 12) months[rowMonth - 1].revenue += Number(row.revenue || 0);
  }

  return { year: targetYear, data: months };
}
