import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds, getMailer } from './admin-helpers';
import { queueStaffCredentialsEmail, resolve_staff_login_url } from '../../../../server/lib/staff-credentials-mail';
import { getEmailBrand } from '../../../../server/lib/email-layout';
import { eq } from 'drizzle-orm';
import { clampPage } from '../../../../server/lib/paging';

import {
  listStaffImpl,
  getStaffByIdImpl,
  createStaffImpl,
  updateStaffImpl,
  deleteStaffImpl,
  restoreStaffImpl,
  listDeletedStaffImpl,
  resetStaffPasswordImpl
} from '../../../../server/routes/admin/staff-management';

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const staffRouter = new Hono<{ Bindings: any; Variables: Variables }>();

/**
 * Emails the staff member their login details, and keeps the password on screen for the Super Admin only.
 * The mail is queued: a failure to send is recorded in the email log, it does not fail the request.
 */
function sendCredentialsAndHidePassword(
  c: Context<any>,
  db: any,
  kind: 'created' | 'reset',
  staff: { id: number; email: string; fullname: string },
  result: any
) {
  const password = String(result?.generated_password || '');
  if (!password) return;
  // Only the Super Admin sees the password on screen; everyone else gets it by email only
  if (!c.get('isSuperAdmin')) delete result.generated_password;

  const mailer = getMailer(c);
  // Outside a real worker request (tests) there is no execution context
  let context: { waitUntil: (promise: Promise<any>) => void } | undefined;
  try {
    context = c.executionCtx;
  } catch {}
  queueStaffCredentialsEmail({
    anyDb: db,
    emailLogsTable: schema.email_logs,
    kind,
    staff,
    password,
    // The admin site the request came from, else the admin site setting (ADMIN_BASE_URL), never the customer site
    loginUrl: resolve_staff_login_url(c.req.header('Origin'), getEmailBrand().adminBaseUrl),
    sendMailFn: mailer,
    context
  });
}

/** The signed-in staff member, as the Impl functions expect it. */
function getCaller(c: Context<any>) {
  return {
    isSuperAdmin: c.get('isSuperAdmin'),
    branchIds: c.get('staffBranchIds') || [],
    id: c.get('staffId'),
    email: c.get('staffEmail'),
    fullname: c.get('staffFullname')
  };
}

/** 403 for a refusal by permission or scope, 400 for any other error. */
function errorStatus(result: { code?: string }) {
  return result.code === 'forbidden' ? 403 : 400;
}

staffRouter.get('/api/admin/staff', requireStaffAuth, requirePermission('staff', 'view'), async (c) => {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'));

    const q = c.req.query('q') || '';
    const includeInactive = c.req.query('includeInactive') === 'true';
    const roleId = c.req.query('roleId') ? Number(c.req.query('roleId')) : undefined;
    const branchId = c.req.query('branchId') ? Number(c.req.query('branchId')) : undefined;
    const restrictToBranchIds = getRestrictBranchIds(c);
    // '' / 'active' / 'inactive' / 'must_change_password'
    const status = String(c.req.query('status') || '');
    // 'fullname' / 'lastLoginAt' / 'createdAt'
    const sort = String(c.req.query('sort') || '');
    const dir = c.req.query('dir') === 'asc' ? 'asc' : 'desc';

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listStaffImpl(
      db,
      {
        staffs: schema.staffs,

        staffRoles: schema.staffRoles,

        roles: schema.roles,

        staffBranches: schema.staffBranches,

        branches: schema.branches
      },
      { page, pageSize, q, includeInactive, roleId, branchId, restrictToBranchIds, status, sort, dir }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// GET /api/admin/staff/:id - Get staff by ID

staffRouter.get('/api/admin/staff/:id', requireStaffAuth, requirePermission('staff', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getStaffByIdImpl(
      db,
      {
        staffs: schema.staffs,

        staffRoles: schema.staffRoles,

        roles: schema.roles,

        staffBranches: schema.staffBranches,

        branches: schema.branches,

        auditLogs: schema.auditLogs
      },
      id,
      getCaller(c)
    );

    if (r.status === 'error') return c.json(r, 404);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/staff - Create staff

staffRouter.post('/api/admin/staff', requireStaffAuth, requirePermission('staff', 'create'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await createStaffImpl(
      db,
      {
        staffs: schema.staffs,
        staffRoles: schema.staffRoles,
        // role ids are checked: an unknown or deleted role is refused
        roles: schema.roles,
        staffBranches: schema.staffBranches,
        // Open sessions are revoked when a staff member is locked or an account is reactivated
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs
      },
      null,
      body,
      getCaller(c)
    );

    if (r.status === 'error') return c.json(r, errorStatus(r));

    // The account already exists at this point, so a problem with the mail must not fail the request
    try {
      if ((r as any).staff) sendCredentialsAndHidePassword(c, db, 'created', (r as any).staff, r);
    } catch (mailError) {
      console.error('[StaffCredentials] Could not queue the account email:', mailError);
    }

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// PUT /api/admin/staff/:id - Update staff

staffRouter.put('/api/admin/staff/:id', requireStaffAuth, requirePermission('staff', 'edit'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await updateStaffImpl(
      db,
      {
        staffs: schema.staffs,
        staffRoles: schema.staffRoles,
        // role ids are checked: an unknown or deleted role is refused
        roles: schema.roles,
        staffBranches: schema.staffBranches,
        // Open sessions are revoked when a staff member is locked or an account is reactivated
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs
      },
      null,
      id,
      body,
      getCaller(c)
    );

    if (r.status === 'error') return c.json(r, errorStatus(r));

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// DELETE /api/admin/staff/:id - Delete staff

staffRouter.delete('/api/admin/staff/:id', requireStaffAuth, requirePermission('staff', 'delete'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await deleteStaffImpl(
      db,
      { staffs: schema.staffs, staffBranches: schema.staffBranches, staffTokens: schema.staffTokens, auditLogs: schema.auditLogs },
      id,
      getCaller(c)
    );

    if (r.status === 'error') return c.json(r, errorStatus(r));

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/staff/:id/restore
staffRouter.post('/api/admin/staff/:id/restore', requireStaffAuth, requirePermission('staff', 'restore'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await restoreStaffImpl(
      db,
      {
        staffs: schema.staffs,
        staffBranches: schema.staffBranches,
        // Links to roles deleted meanwhile are dropped, and sessions left from before the delete are revoked
        staffRoles: schema.staffRoles,
        roles: schema.roles,
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs
      },
      id,
      getCaller(c)
    );

    if (r.status === 'error') return c.json(r, errorStatus(r));

    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: err.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, err.statusCode || 500);
  }
});

// GET /api/admin/deleted/staff
staffRouter.get('/api/admin/deleted/staff', requireStaffAuth, requirePermission('staff', 'view_deleted'), async (c) => {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });
    const search = String(c.req.query('search') || '').trim();
    const branchId = Number(c.req.query('branchId')) || undefined;

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listDeletedStaffImpl(
      db,
      { staffs: schema.staffs, staffBranches: schema.staffBranches, staffRoles: schema.staffRoles, roles: schema.roles },
      { page, pageSize, search, branchId, sort: String(c.req.query('sort') || ''), dir: String(c.req.query('dir') || '') },
      getRestrictBranchIds(c)
    );

    return c.json(r, 200);
  } catch (err) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// POST /api/admin/staff/:id/reset-password - Reset staff password

staffRouter.post(
  '/api/admin/staff/:id/reset-password',
  requireStaffAuth,
  requirePermission('staff', 'reset_password'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await resetStaffPasswordImpl(
        db,
        {
          staffs: schema.staffs,
          staffTokens: schema.staffTokens,
          auditLogs: schema.auditLogs
        },
        null,
        id,
        getCaller(c)
      );

      if (r.status === 'error') return c.json(r, errorStatus(r));

      // The password is already changed at this point, so a problem with the mail must not fail the request
      try {
        const [staffRow] = await db
          .select({ id: schema.staffs.id, email: schema.staffs.email, fullname: schema.staffs.fullname })
          .from(schema.staffs)
          .where(eq(schema.staffs.id, id))
          .limit(1);
        if (staffRow) sendCredentialsAndHidePassword(c, db, 'reset', staffRow, r);
      } catch (mailError) {
        console.error('[StaffCredentials] Could not queue the reset email:', mailError);
      }

      return c.json(r);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
    }
  }
);


export default staffRouter;
