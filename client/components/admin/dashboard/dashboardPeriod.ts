import type { DashboardPeriodMode } from '@/lib/api/dashboard';

// ============================================================
// DASHBOARD: THE "KỲ XEM" STATE
//   In this file, in order: constants, the state, the value sent to the server, the words of the screen,
//   reading and saving the remembered choice.
//   Remembered in localStorage: the branch, the mode and the year. The day and the month start at today each time the
//   page opens, so the dashboard never opens on an old day by surprise.
//   The key ends in "_filters", so signing out removes it with the other saved admin filters.
// ============================================================

/** localStorage key of the remembered choice */
const STORAGE_KEY = 'admin_dashboard_filters';
/** Keys of the old dashboard, removed when found */
const OLD_STORAGE_KEYS = ['dashboard_selected_branch_id', 'dashboard_selected_year'];
/** The years offered in the "Năm" view: this year and the 3 before */
const YEAR_CHOICES = 4;

export type DashboardFilters = {
  /** Branch id as text, '' = every branch the staff member may see */
  branch: string;
  mode: DashboardPeriodMode;
  /** "YYYY-MM-DD" */
  day: string;
  /** "YYYY-MM" */
  month: string;
  year: number;
};

/** Today in Vietnam as "YYYY-MM-DD" (the browser may be in another time zone) */
export function vnTodayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

/** The years of the "Năm" picker, the newest first */
export function yearChoices(): number[] {
  const currentYear = Number(vnTodayIso().slice(0, 4));
  return Array.from({ length: YEAR_CHOICES }, (_, offset) => currentYear - offset);
}

/** The value the server takes for the mode: "YYYY-MM-DD", "YYYY-MM" or "YYYY" */
export function periodValue(filters: DashboardFilters) {
  if (filters.mode === 'day') return filters.day;
  if (filters.mode === 'month') return filters.month;
  return String(filters.year);
}

/** "Ngày 10/12/2026", "Tháng 12/2026", "Năm 2026" */
export function periodLabel(filters: DashboardFilters) {
  if (filters.mode === 'day') {
    const [year, month, day] = filters.day.split('-');
    return `Ngày ${day}/${month}/${year}`;
  }
  if (filters.mode === 'month') {
    const [year, month] = filters.month.split('-');
    return `Tháng ${month}/${year}`;
  }
  return `Năm ${filters.year}`;
}

/** The choice of last time (branch, mode, year), the day and month of today */
export function readDashboardFilters(): DashboardFilters {
  const today = vnTodayIso();
  const years = yearChoices();
  const filters: DashboardFilters = { branch: '', mode: 'month', day: today, month: today.slice(0, 7), year: years[0] };
  try {
    for (const oldKey of OLD_STORAGE_KEYS) localStorage.removeItem(oldKey);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!stored || typeof stored !== 'object') return filters;
    if (typeof stored.branch === 'string' && /^\d*$/.test(stored.branch)) filters.branch = stored.branch;
    if (stored.mode === 'day' || stored.mode === 'month' || stored.mode === 'year') filters.mode = stored.mode;
    if (years.includes(Number(stored.year))) filters.year = Number(stored.year);
  } catch {
    // Storage blocked or broken: start from the defaults
  }
  return filters;
}

export function saveDashboardFilters(filters: DashboardFilters) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ branch: filters.branch, mode: filters.mode, year: filters.year }));
  } catch {
    // Storage blocked: the choice is simply not remembered
  }
}
