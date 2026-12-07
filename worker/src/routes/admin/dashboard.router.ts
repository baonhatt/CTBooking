import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';

import {
  getDashboardMetricsImpl,
  getRevenueByDateImpl,
  getRevenue7DaysImpl,
  getRevenueByMonthImpl
} from '../../../../server/routes/admin/dashboard';
import { getDashboardTodayImpl, getRevenueSeriesImpl } from '../../../../server/routes/admin/dashboard-daily';

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const dashboardRouter = new Hono<{ Bindings: any; Variables: Variables }>();

dashboardRouter.get('/api/admin/dashboard/metrics', requireStaffAuth, requirePermission('dashboard', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const period = c.req.query('period') || 'week';

    const yearParam = c.req.query('year');

    const year = yearParam ? parseInt(yearParam) : undefined;
    const branchIdParam = c.req.query('branch_id');
    const branchId = branchIdParam && branchIdParam !== 'all' ? Number(branchIdParam) : undefined;
    const restrictBranchIds = getRestrictBranchIds(c);
    // Money fields are only returned to staff who have the view_revenue right
    const staffPermissions = (c.get('staffPermissions') as Array<{ module: string; action: string }> | undefined) || [];
    const canViewRevenue =
      c.get('isSuperAdmin') === true ||
      staffPermissions.some(
        (p) => (p.module === 'dashboard' || p.module === '*') && (p.action === 'view_revenue' || p.action === '*')
      );
    const branchIds =
      branchId !== undefined && !Number.isNaN(branchId)
        ? restrictBranchIds
          ? restrictBranchIds.filter((id) => id === branchId)
          : [branchId]
        : restrictBranchIds;

    const r = await getDashboardMetricsImpl(
      db,

      {
        movies: schema.movies,

        users: schema.users,

        bookings: schema.bookings,

        ticket_packages: schema.ticket_packages,

        toys: schema.toys,

        branches: schema.branches,

      },

      period,

      year,
      branchIds,
      { canViewRevenue }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});

dashboardRouter.get(
  '/api/admin/dashboard/revenue-date',
  requireStaffAuth,
  requirePermission('dashboard', 'view_revenue'),
  async (c) => {
    try {
      const date = String(c.req.query('date') || '');

      const status = String(c.req.query('status') || 'paid');

      const yearParam = c.req.query('year');

      const year = yearParam ? parseInt(yearParam) : undefined;
      const branchIdParam = c.req.query('branch_id');
      const branchId = branchIdParam && branchIdParam !== 'all' ? Number(branchIdParam) : undefined;
      const restrictBranchIds = getRestrictBranchIds(c);
      const branchIds =
        branchId !== undefined && !Number.isNaN(branchId)
          ? restrictBranchIds
            ? restrictBranchIds.filter((id) => id === branchId)
            : [branchId]
          : restrictBranchIds;

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await getRevenueByDateImpl(db, { bookings: schema.bookings }, { date, status, year, branchIds });

      return c.json(r);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
    }
  }
);

dashboardRouter.get(
  '/api/admin/dashboard/revenue-7days',
  requireStaffAuth,
  requirePermission('dashboard', 'view_revenue'),
  async (c) => {
    try {
      const yearParam = c.req.query('year');

      const year = yearParam ? parseInt(yearParam) : undefined;
      const branchIdParam = c.req.query('branch_id');
      const branchId = branchIdParam && branchIdParam !== 'all' ? Number(branchIdParam) : undefined;
      const restrictBranchIds = getRestrictBranchIds(c);
      const branchIds =
        branchId !== undefined && !Number.isNaN(branchId)
          ? restrictBranchIds
            ? restrictBranchIds.filter((id) => id === branchId)
            : [branchId]
          : restrictBranchIds;

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await getRevenue7DaysImpl(db, { bookings: schema.bookings }, year, branchIds);

      return c.json(r);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
    }
  }
);

dashboardRouter.get(
  '/api/admin/dashboard/revenue-month',
  requireStaffAuth,
  requirePermission('dashboard', 'view_revenue'),
  async (c) => {
    try {
      const year = String(c.req.query('year') || '');

      const month = String(c.req.query('month') || '');

      const status = String(c.req.query('status') || 'paid');
      const branchIdParam = c.req.query('branch_id');
      const branchId = branchIdParam && branchIdParam !== 'all' ? Number(branchIdParam) : undefined;
      const restrictBranchIds = getRestrictBranchIds(c);
      const branchIds =
        branchId !== undefined && !Number.isNaN(branchId)
          ? restrictBranchIds
            ? restrictBranchIds.filter((id) => id === branchId)
            : [branchId]
          : restrictBranchIds;

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await getRevenueByMonthImpl(
        db,

        { bookings: schema.bookings },

        { year, month, status, branchIds }
      );

      return c.json(r);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
    }
  }
);

// ============================================================
// DAY-TO-DAY NUMBERS (cards at the top, "Phân tích doanh thu")
// ============================================================

/** Super Admin, or staff with dashboard.view_revenue: the same rule as the metrics above */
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

dashboardRouter.get(
  '/api/admin/dashboard/revenue-series',
  requireStaffAuth,
  requirePermission('dashboard', 'view_revenue'),
  async (c) => {
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      const yearParam = Number(c.req.query('year'));
      const result = await getRevenueSeriesImpl(
        db,
        { bookings: schema.bookings, branches: schema.branches },
        {
          mode: c.req.query('mode'),
          date: c.req.query('date'),
          month: c.req.query('month'),
          year: Number.isInteger(yearParam) && yearParam > 0 ? yearParam : undefined,
          branchIds: branchIdsOf(c)
        }
      );
      return c.json(result);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
    }
  }
);

// ============================================================

export default dashboardRouter;
