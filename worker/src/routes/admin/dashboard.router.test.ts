import { describe, it, expect, vi, beforeEach } from 'vitest';
import dashboardRouter from './dashboard.router';
import { getDashboardMetricsImpl } from '../../../../server/routes/admin/dashboard';
import { getDashboardTodayImpl, getRevenueSeriesImpl } from '../../../../server/routes/admin/dashboard-daily';

// The guards are tested elsewhere. Here they copy the staff member from test headers into the context.
vi.mock('../../middleware', () => ({
  requireStaffAuth: async (c: any, next: any) => {
    c.set('isSuperAdmin', c.req.header('x-test-super') === '1');
    c.set(
      'staffPermissions',
      (c.req.header('x-test-permissions') || '')
        .split(',')
        .filter(Boolean)
        .map((entry: string) => {
          const [module, action] = entry.split(':');
          return { module, action };
        })
    );
    c.set('staffBranchIds', []);
    await next();
  },
  requirePermission: () => async (_c: any, next: any) => next()
}));

vi.mock('../../../../server/routes/admin/dashboard', async (importOriginal) => ({
  ...(await importOriginal<any>()),
  getDashboardMetricsImpl: vi.fn(async () => ({ ok: true }))
}));

vi.mock('../../../../server/routes/admin/dashboard-daily', () => ({
  getDashboardTodayImpl: vi.fn(async () => ({ ok: true })),
  getRevenueSeriesImpl: vi.fn(async () => ({ ok: true }))
}));

const env = { cinema_db: {} };
const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };

function metrics(headers: Record<string, string>) {
  return dashboardRouter.request('/api/admin/dashboard/metrics?year=2026', { method: 'GET', headers }, env, executionContext);
}

const canViewRevenueSentToImpl = () => (getDashboardMetricsImpl as any).mock.calls[0][5];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/admin/dashboard/metrics: who gets the money fields', () => {
  it('the Super Admin does', async () => {
    await metrics({ 'x-test-super': '1' });
    expect(canViewRevenueSentToImpl()).toEqual({ canViewRevenue: true });
  });

  it('staff with dashboard.view_revenue do', async () => {
    await metrics({ 'x-test-permissions': 'dashboard:view,dashboard:view_revenue' });
    expect(canViewRevenueSentToImpl()).toEqual({ canViewRevenue: true });
  });

  it('staff with only dashboard.view do not', async () => {
    await metrics({ 'x-test-permissions': 'dashboard:view' });
    expect(canViewRevenueSentToImpl()).toEqual({ canViewRevenue: false });
  });

  it('staff with a revenue right in another module do not', async () => {
    await metrics({ 'x-test-permissions': 'dashboard:view,transactions:view_revenue,vouchers:view_revenue' });
    expect(canViewRevenueSentToImpl()).toEqual({ canViewRevenue: false });
  });

  it('staff with no permissions do not', async () => {
    await metrics({});
    expect(canViewRevenueSentToImpl()).toEqual({ canViewRevenue: false });
  });
});

describe('GET /api/admin/dashboard/today', () => {
  function today(headers: Record<string, string>, query = '') {
    return dashboardRouter.request('/api/admin/dashboard/today' + query, { method: 'GET', headers }, env, executionContext);
  }
  const callOfToday = () => (getDashboardTodayImpl as any).mock.calls[0];

  it('sends the revenue right like the metrics do', async () => {
    await today({ 'x-test-permissions': 'dashboard:view' });
    expect(callOfToday()[3]).toEqual({ canViewRevenue: false });
    vi.clearAllMocks();
    await today({ 'x-test-permissions': 'dashboard:view,dashboard:view_revenue' });
    expect(callOfToday()[3]).toEqual({ canViewRevenue: true });
  });

  it('keeps the picked branch inside the staff branches', async () => {
    // The mocked guard gives this staff member no branch at all, so a picked branch leaves nothing
    await today({ 'x-test-permissions': 'dashboard:view' }, '?branch_id=2');
    expect(callOfToday()[2]).toEqual([]);
  });
});

describe('GET /api/admin/dashboard/revenue-series', () => {
  it('passes the mode, the period and the branch to the series', async () => {
    const response = await dashboardRouter.request(
      '/api/admin/dashboard/revenue-series?mode=year&year=2025&branch_id=all',
      { method: 'GET', headers: { 'x-test-super': '1' } },
      env,
      executionContext
    );
    expect(response.status).toBe(200);
    const args = (getRevenueSeriesImpl as any).mock.calls[0][2];
    expect(args).toMatchObject({ mode: 'year', year: 2025 });
  });
});
