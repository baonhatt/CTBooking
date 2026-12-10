import { request } from './http';

// ============================================================
// ADMIN DASHBOARD API
//   In this file, in order: the period, the numbers of the period (/metrics), today's cards (/today),
//   today's showtimes (/showtimes-today), the revenue chart (/revenue-series).
//   Not exported from '@/lib/api' on purpose: import from '@/lib/api/dashboard'.
// ============================================================

/** The "Kỳ xem" of the dashboard: one Vietnam day, month or year */
export type DashboardPeriodMode = 'day' | 'month' | 'year';

/** Kept for the revenue chart, which speaks of "series" modes */
export type RevenueSeriesMode = DashboardPeriodMode;

/** branch '' = every branch the staff member may see */
function dashboardParams(mode: DashboardPeriodMode, value: string, branch: string) {
  const params = new URLSearchParams();
  params.append('mode', mode);
  // value: "YYYY-MM-DD" for day, "YYYY-MM" for month, "YYYY" for year
  params.append(mode === 'day' ? 'date' : mode, value);
  if (branch) params.append('branch_id', branch);
  return params.toString();
}

// ============================================================
// THE NUMBERS OF THE PERIOD
// ============================================================

/** Top 5, top customers and the indicators of one period. Money fields are missing when revenue_hidden is true. */
export type DashboardMetrics = {
  period: { mode: DashboardPeriodMode; from: string; to: string };
  revenue_hidden?: boolean;
  topPackages: Array<{
    id: number;
    title: string;
    /** The package's code, for the link to "Gói vé"; null when the package was removed */
    code: string | null;
    count: number;
    revenue?: number;
    branchNames: string[];
  }>;
  topVipUsers?: Array<{ userId: number | null; name: string; email: string; totalSpent: number; bookingCount: number }>;
  ticketUsage: { used: number; total: number };
  /** Orders made in the period by outcome: abandoned = the QR expired unpaid */
  orderOutcomes: { paid: number; abandoned: number; cancelled: number; pending: number };
  /** Paid orders per Vietnam hour of ordering (24) */
  bookingHours: number[];
  /** Check-ins per Vietnam weekday, Sunday first (7) */
  checkinTraffic: number[];
};

export async function getDashboardPeriodMetrics(mode: DashboardPeriodMode, value: string, branch: string) {
  return request<DashboardMetrics>(`/api/admin/dashboard/metrics?${dashboardParams(mode, value, branch)}`);
}

// ============================================================
// TODAY'S CARDS
// ============================================================

/** The cards at the top of the dashboard (revenue only with the view_revenue right) */
export type DashboardToday = {
  date: string;
  orders_today: { paid: number; pending: number; tickets: number };
  expiring_soon: { days: number; orders: number; tickets: number; first_expiry: string | null };
  revenue_hidden?: boolean;
  revenue?: { today: number; yesterday: number };
};

export async function getDashboardTodayCards(branch: string) {
  const params = new URLSearchParams();
  if (branch) params.append('branch_id', branch);
  return request<DashboardToday>(`/api/admin/dashboard/today?${params.toString()}`);
}

// ============================================================
// TODAY'S SHOWTIMES
// ============================================================

/** One branch in "Lịch chiếu hôm nay". Times are "HH:MM" (Vietnam). */
export type ShowtimesTodayBranch = {
  branch_id: number;
  branch_name: string;
  is_active: boolean;
  is_open: boolean;
  /** Showtimes customers see today */
  slots: number;
  /** Of those, the ones that have not started yet */
  remaining: number;
  /** Showtimes of a movie turned off, deleted or no longer shown at the branch */
  not_shown: number;
  first_start: string | null;
  last_end: string | null;
};

/** The totals only count the branches that are shown and open */
export type ShowtimesToday = {
  date: string;
  now_time: string;
  total: { slots: number; remaining: number };
  branches: ShowtimesTodayBranch[];
};

export async function getDashboardShowtimesToday(branch: string) {
  const params = new URLSearchParams();
  if (branch) params.append('branch_id', branch);
  return request<ShowtimesToday>(`/api/admin/dashboard/showtimes-today?${params.toString()}`);
}

// ============================================================
// THE REVENUE CHART
// ============================================================

/** The bars (revenue null = still to come) and the totals of the chosen period */
export type RevenueSeries = {
  mode: RevenueSeriesMode;
  from: string;
  to: string;
  total: number;
  orders: number;
  discount: number;
  split: { movie: number; vr: number };
  previous: { from: string; to: string; total: number; orders: number };
  points: Array<{ key: string; revenue: number | null; orders: number; previous_revenue: number | null }>;
  by_branch: Array<{ branch_id: number | null; branch_name: string; revenue: number; orders: number }>;
};

export async function getDashboardRevenueSeries(mode: DashboardPeriodMode, value: string, branch: string) {
  return request<RevenueSeries>(`/api/admin/dashboard/revenue-series?${dashboardParams(mode, value, branch)}`);
}
