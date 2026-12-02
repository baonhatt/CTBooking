import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';
import { clampPage, MAX_PAGE_SIZE } from '../../../../server/lib/paging';

import {
  listRolesImpl,
  getRoleByIdImpl,
  createRoleImpl,
  updateRoleImpl,
  deleteRoleImpl,
  restoreRoleImpl,
  listDeletedRolesImpl,
  listPermissionsImpl
} from '../../../../server/routes/admin/roles';

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const rolesRouter = new Hono<{ Bindings: any; Variables: Variables }>();

/** HTTP status of a refused role restore, by the reason restoreRoleImpl gives */
const RESTORE_ERROR_STATUS: Record<string, 403 | 404 | 409> = { forbidden: 403, not_found: 404, conflict: 409 };

rolesRouter.get('/api/admin/roles', requireStaffAuth, requirePermission('roles', 'view'), async (c) => {
  try {
    // The page size is capped at 100 (the screens ask for 100) and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: MAX_PAGE_SIZE });
    const q = c.req.query('q') || '';
    const isSystemParam = c.req.query('isSystem');
    const isSystem = isSystemParam === 'true' ? true : isSystemParam === 'false' ? false : undefined;

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listRolesImpl(
      db,
      {
        roles: schema.roles,

        rolePermissions: schema.rolePermissions,

        permissions: schema.permissions,

        staffRoles: schema.staffRoles,

        staffs: schema.staffs
      },
      { page, pageSize, q, isSystem }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// GET /api/admin/roles/:id - Get role by ID

rolesRouter.get('/api/admin/roles/:id', requireStaffAuth, requirePermission('roles', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getRoleByIdImpl(
      db,
      {
        roles: schema.roles,

        rolePermissions: schema.rolePermissions,

        permissions: schema.permissions,

        staffRoles: schema.staffRoles,

        staffs: schema.staffs,

        auditLogs: schema.auditLogs
      },
      id
    );

    if (r.status === 'error') return c.json(r, 404);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/roles - Create role

rolesRouter.post('/api/admin/roles', requireStaffAuth, requirePermission('roles', 'create'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');

    const r = await createRoleImpl(
      db,
      {
        roles: schema.roles,

        rolePermissions: schema.rolePermissions,

        permissions: schema.permissions,

        auditLogs: schema.auditLogs
      },
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname, isSuperAdmin: Boolean(c.get('isSuperAdmin')) }
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// PUT /api/admin/roles/:id - Update role

rolesRouter.put('/api/admin/roles/:id', requireStaffAuth, requirePermission('roles', 'edit'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');

    const isSuperAdmin = Boolean(c.get('isSuperAdmin'));

    const r = await updateRoleImpl(
      db,
      {
        roles: schema.roles,

        rolePermissions: schema.rolePermissions,

        permissions: schema.permissions,

        auditLogs: schema.auditLogs
      },
      id,
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname, isSuperAdmin }
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// DELETE /api/admin/roles/:id - Delete role

rolesRouter.delete('/api/admin/roles/:id', requireStaffAuth, requirePermission('roles', 'delete'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');

    const r = await deleteRoleImpl(
      db,
      {
        roles: schema.roles,

        staffRoles: schema.staffRoles,

        // Only staff who are not deleted keep a role from being deleted
        staffs: schema.staffs,

        auditLogs: schema.auditLogs
      },
      id,
      { id: staffId, email: staffEmail, fullname: staffFullname, isSuperAdmin: Boolean(c.get('isSuperAdmin')) }
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/roles/:id/restore
rolesRouter.post('/api/admin/roles/:id/restore', requireStaffAuth, requirePermission('roles', 'restore'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = drizzle(c.env.cinema_db, { schema });
    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await restoreRoleImpl(db, { roles: schema.roles, auditLogs: schema.auditLogs }, id, {
      id: staffId,
      email: staffEmail,
      fullname: staffFullname,
      isSuperAdmin: Boolean(c.get('isSuperAdmin'))
    });

    // A refusal is an error status, so the screen does not report it as a success
    if (r.status === 'error') return c.json(r, RESTORE_ERROR_STATUS[(r as any).code] || 400);
    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: err.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, err.statusCode || 500);
  }
});

// GET /api/admin/deleted/roles
rolesRouter.get('/api/admin/deleted/roles', requireStaffAuth, requirePermission('roles', 'view_deleted'), async (c) => {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });
    const search = String(c.req.query('search') || '');

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listDeletedRolesImpl(
      db,
      { roles: schema.roles, staffs: schema.staffs },
      { page, pageSize, search, sort: String(c.req.query('sort') || ''), dir: String(c.req.query('dir') || '') }
    );

    return c.json(r, 200);
  } catch (err) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

rolesRouter.get('/api/admin/permissions', requireStaffAuth, requirePermission('roles', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listPermissionsImpl(db, { permissions: schema.permissions });

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// ============================================================
// ===== VOUCHERS (Batch 7) ===================================
// ============================================================


export default rolesRouter;
