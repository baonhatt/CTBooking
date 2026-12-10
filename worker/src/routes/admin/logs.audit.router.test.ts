import { describe, it, expect, vi, beforeEach } from 'vitest';
import logsRouter from './logs.router';
import { exportAuditLogsImpl, getAuditLogByIdImpl, getAuditLogsImpl } from '../../../../server/lib/audit-logger';

// The audit-log routes pass the filters and the caller's branch limit to the server code (tested on a real database
// in server/lib/audit-logger-branch.db.test.ts). The guards are replaced: the test headers say who is signed in.
vi.mock('../../middleware', () => ({
  requireStaffAuth: async (c: any, next: any) => {
    c.set('isSuperAdmin', c.req.header('x-test-super') === '1');
    c.set('staffId', Number(c.req.header('x-test-staff') || 7));
    c.set('staffBranchIds', (c.req.header('x-test-branches') || '').split(',').filter(Boolean).map(Number));
    await next();
  },
  requirePermission: () => async (_c: any, next: any) => next()
}));

vi.mock('../../../../server/lib/audit-logger', async (importOriginal) => ({
  ...(await importOriginal<any>()),
  getAuditLogsImpl: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20 })),
  getAuditLogByIdImpl: vi.fn(async () => ({ status: 'success', log: { id: 5 } })),
  exportAuditLogsImpl: vi.fn(async () => ({ items: [], total: 0, truncated: false, limit: 10000 }))
}));

const env = { cinema_db: {} };
const get = (path: string, headers: Record<string, string>) => logsRouter.request(path, { method: 'GET', headers }, env);
const BRANCH_STAFF = { 'x-test-staff': '7', 'x-test-branches': '1,3' };
const SUPER_ADMIN = { 'x-test-super': '1', 'x-test-staff': '1' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/admin/audit-logs', () => {
  it('passes the branch filter and the limit of a branch staff member', async () => {
    await get('/api/admin/audit-logs?branch_id=3&staffId=9&action=delete&search=%20Lan%20', BRANCH_STAFF);
    expect((getAuditLogsImpl as any).mock.calls[0][1]).toHaveProperty('staff_branches');
    expect((getAuditLogsImpl as any).mock.calls[0][2]).toMatchObject({
      branchId: 3,
      staffId: 9,
      action: 'delete',
      search: 'Lan',
      restrictToBranchIds: [1, 3],
      callerStaffId: 7
    });
  });

  it('a Super Admin has no limit; a bad branch id is no filter', async () => {
    await get('/api/admin/audit-logs?branch_id=abc', SUPER_ADMIN);
    const params = (getAuditLogsImpl as any).mock.calls[0][2];
    expect(params.restrictToBranchIds).toBeNull();
    expect(params.branchId).toBeUndefined();
  });
});

describe('GET /api/admin/audit-logs/export', () => {
  it('is its own route (not the detail of a line called "export") and takes the same filters and limit', async () => {
    const response = await get('/api/admin/audit-logs/export?module=movie&branch_id=1&from=2026-11-01T00:00:00.000Z', BRANCH_STAFF);
    expect(response.status).toBe(200);
    expect(getAuditLogByIdImpl).not.toHaveBeenCalled();
    expect((exportAuditLogsImpl as any).mock.calls[0][2]).toMatchObject({
      module: 'movie',
      branchId: 1,
      from: '2026-11-01T00:00:00.000Z',
      restrictToBranchIds: [1, 3],
      callerStaffId: 7
    });
  });
});

describe('GET /api/admin/audit-logs/:id', () => {
  it('reads the line with the caller limit', async () => {
    await get('/api/admin/audit-logs/5', BRANCH_STAFF);
    expect((getAuditLogByIdImpl as any).mock.calls[0][2]).toBe(5);
    expect((getAuditLogByIdImpl as any).mock.calls[0][3]).toEqual({ restrictToBranchIds: [1, 3], callerStaffId: 7 });
  });
});
