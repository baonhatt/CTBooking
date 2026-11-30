import { describe, it, expect, vi, beforeEach } from 'vitest';
import authRouter from './auth.router';
import { planRoleSeedImpl, seedRolesAndPermissionsImpl } from '../../../../server/routes/admin/setup';

// "Khởi tạo vai trò mặc định": Super Admin only; the run needs { confirm: true } (sent after the preview dialog).

vi.mock('../../middleware', () => ({
  requireStaffAuth: async (c: any, next: any) => {
    c.set('staffId', 1);
    c.set('staffEmail', 'super@example.com');
    c.set('staffFullname', 'Super');
    c.set('isSuperAdmin', c.req.header('x-test-super') === '1');
    await next();
  },
  requirePermission: () => async (_c: any, next: any) => next()
}));

vi.mock('../../../../server/routes/admin/setup', async (importOriginal) => ({
  ...(await importOriginal<any>()),
  planRoleSeedImpl: vi.fn(async () => ({
    permissionsAdded: [],
    permissionDescriptionsUpdated: [],
    roles: [],
    unchanged: true
  })),
  seedRolesAndPermissionsImpl: vi.fn(async () => ({ status: 'success', message: 'ok', changes: {} }))
}));

const env = { cinema_db: {} };
const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };
function call(path: string, options: { method?: string; superAdmin?: boolean; body?: unknown } = {}) {
  return authRouter.request(
    path,
    {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'x-test-super': options.superAdmin ? '1' : '0' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    },
    env,
    executionContext
  );
}

beforeEach(() => vi.clearAllMocks());

describe('seed-roles routes', () => {
  it('preview and run are refused to staff who are not the Super Admin', async () => {
    expect((await call('/api/admin/setup/seed-roles/preview')).status).toBe(403);
    expect((await call('/api/admin/setup/seed-roles', { method: 'POST', body: { confirm: true } })).status).toBe(403);
    expect(planRoleSeedImpl).not.toHaveBeenCalled();
    expect(seedRolesAndPermissionsImpl).not.toHaveBeenCalled();
  });

  it('the preview answers the plan without writing', async () => {
    const response = await call('/api/admin/setup/seed-roles/preview', { superAdmin: true });
    expect(response.status).toBe(200);
    expect((await response.json()).plan.unchanged).toBe(true);
    expect(seedRolesAndPermissionsImpl).not.toHaveBeenCalled();
  });

  it('the run without confirmation or without the preview version is refused', async () => {
    expect((await call('/api/admin/setup/seed-roles', { method: 'POST', superAdmin: true })).status).toBe(400);
    expect(
      (await call('/api/admin/setup/seed-roles', { method: 'POST', superAdmin: true, body: { confirm: true } })).status
    ).toBe(400);
    expect(seedRolesAndPermissionsImpl).not.toHaveBeenCalled();
  });

  it('with both, it runs as the Super Admin (for the audit log) against the previewed version', async () => {
    const response = await call('/api/admin/setup/seed-roles', {
      method: 'POST',
      superAdmin: true,
      body: { confirm: true, version: 'abc123' }
    });
    expect(response.status).toBe(200);
    const [, , staffInfo, options] = (seedRolesAndPermissionsImpl as any).mock.calls[0];
    expect(staffInfo).toEqual({ id: 1, email: 'super@example.com', fullname: 'Super' });
    expect(options).toEqual({ expectedVersion: 'abc123' });
  });

  it('the roles changed after the preview: 409 with the new plan', async () => {
    (seedRolesAndPermissionsImpl as any).mockRejectedValueOnce(
      Object.assign(new Error('Dữ liệu vai trò đã thay đổi từ lúc xem trước'), { statusCode: 409, plan: { version: 'new' } })
    );
    const response = await call('/api/admin/setup/seed-roles', {
      method: 'POST',
      superAdmin: true,
      body: { confirm: true, version: 'old' }
    });
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.code).toBe('stale_preview');
    expect(body.plan.version).toBe('new');
  });
});
