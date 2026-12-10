import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';

import { getDashboardMetricsImpl } from '../../../../server/routes/admin/dashboard';
import {
  getDashboardTodayImpl,
  getRevenueSeriesImpl,
  getShowtimesTodayImpl
} from '../../../../server/routes/admin/dashboard-daily';

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const dashboardRouter = new Hono<{ Bindings: any; Variables: Variables }>();

// ============================================================
// HELPERS
// ============================================================

/** Super Admin, or staff with dashboard.view_revenue: who gets the money fields */
function canViewRevenueOf(c: Context) {
  const staffPermissions = (c.get('staffPermissions') as Array<{ module: string; action: string }> | undefined) || [];
  return (
    c.get('isSuperAdmin') === true ||
    staffPermissions.some(
      (permission) =>
        (permission.module === 'dashboard' || permission.module === '*') &&
        (permission.action === 'view_revenue' || permission.action === '*')
    )
  );
}

/** The branch picked on the screen (?branch_id=), kept inside the branches the staff member may see */
function branchIdsOf(c: Context) {
  const branchIdParam = c.req.query('branch_id');
  const branchId = branchIdParam && branchIdParam !== 'all' ? Number(branchIdParam) : undefined;
  const restrictBranchIds = getRestrictBranchIds(c);
  if (branchId === undefined || Number.isNaN(branchId)) return restrictBranchIds;
  return restrictBranchIds ? restrictBranchIds.filter((id) => id === branchId) : [branchId];
}

/** The "Kỳ xem" of the screen: ?mode=day|month|year with ?date=YYYY-MM-DD, ?month=YYYY-MM or ?year=YYYY */
function periodOf(c: Context) {
  const yearParam = Number(c.req.query('year'));
  return {
    mode: c.req.query('mode'),
    date: c.req.query('date'),
    month: c.req.query('month'),
    year: Number.isInteger(yearParam) && yearParam > 0 ? yearParam : undefined
  };
}

// ============================================================
// THE CHOSEN PERIOD (Top 5, top customers, indicators)
// ============================================================

dashboardRouter.get('/api/admin/dashboard/metrics', requireStaffAuth, requirePermission('dashboard', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const result = await getDashboardMetricsImpl(
      db,
      { bookings: schema.bookings, ticket_packages: schema.ticket_packages, branches: schema.branches },
      periodOf(c),
      branchIdsOf(c),
      { canViewRevenue: canViewRevenueOf(c) }
    );
    return c.json(result);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});

// ============================================================
// DAY-TO-DAY NUMBERS (the "Hôm nay" cards, the revenue chart)
// ============================================================

dashboardRouter.get('/api/admin/dashboard/today', requireStaffAuth, requirePermission('dashboard', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const result = await getDashboardTodayImpl(db, { bookings: schema.bookings, branches: schema.branches }, branchIdsOf(c), {
      canViewRevenue: canViewRevenueOf(c)
    });
    return c.json(result);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});

/** "Lịch chiếu hôm nay": the showtimes of today per branch (the schedule repeats every day) */
dashboardRouter.get('/api/admin/dashboard/showtimes-today', requireStaffAuth, requirePermission('dashboard', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const result = await getShowtimesTodayImpl(
      db,
      { showtimes: schema.showtimes, movies: schema.movies, branches: schema.branches },
      branchIdsOf(c)
    );
    return c.json(result);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});

dashboardRouter.get(
  '/api/admin/dashboard/revenue-series',
  requireStaffAuth,
  requirePermission('dashboard', 'view_revenue'),
  async (c) => {
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      const result = await getRevenueSeriesImpl(
        db,
        { bookings: schema.bookings, branches: schema.branches },
        { ...periodOf(c), branchIds: branchIdsOf(c) }
      );
      return c.json(result);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
    }
  }
);

// ============================================================

export default dashboardRouter;
