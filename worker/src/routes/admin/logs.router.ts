import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds, getMailer } from './admin-helpers';



import { getEmailLogsImpl } from '../../../../server/routes/admin/email-logs';
import { getAuditLogsImpl, getAuditLogByIdImpl, exportAuditLogsImpl } from '../../../../server/lib/audit-logger';
import { getUsersImpl, getUserByIdImpl, setUserActiveImpl } from '../../../../server/routes/admin/users';
import { configureEmailBrand } from '../../../../server/lib/email-layout';
import { refreshEmailBrandFromBranches } from '../../../../server/lib/email-brand-source';
import {
  sendTestEmailImpl,
  getEmailPreviewImpl,
  takeTestMailSlot,
  TEST_MAIL_LIMIT
} from '../../../../server/routes/admin/email-preview';
import { clampPage } from '../../../../server/lib/paging';
type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const logsRouter = new Hono<{ Bindings: any; Variables: Variables }>();

logsRouter.get('/api/admin/email-logs', requireStaffAuth, requirePermission('email_logs', 'view'), async (c) => {
  try {
    const status = c.req.query('status') || 'all';

    const email_type = c.req.query('email_type') || 'all';

    const search = String(c.req.query('search') || '').trim();

    // 'user' / 'staff'; anything else = both
    const recipient_type = c.req.query('recipient_type') || '';

    // ISO bounds of whole Vietnam days, sent by the client
    const from = c.req.query('from') || '';

    const to = c.req.query('to') || '';

    const page = Number(c.req.query('page') || 1);

    const limit = Number(c.req.query('limit') || 20);

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getEmailLogsImpl(
      db,

      {
        email_logs: schema.email_logs,

        users: schema.users,

        bookings: schema.bookings,

        // A staff member's mails are seen by the managers of that staff member's branches
        staff_branches: schema.staffBranches
      },

      // Staff who are not Super Admin see the mails of their branches and the customer account mails
      { status, email_type, search, recipient_type, from, to, page, limit, restrictToBranchIds: getRestrictBranchIds(c) }
    );

    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// ============================================================
// ===== USERS (Admin View) ===================================
// ============================================================

logsRouter.get('/api/admin/users', requireStaffAuth, requirePermission('users', 'view'), async (c) => {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'));

    const q = String(c.req.query('q') || '');
    const status = String(c.req.query('status') || '');
    const has_bookings = String(c.req.query('has_bookings') || '');
    const sort = String(c.req.query('sort') || '');
    const dir = c.req.query('dir') === 'asc' ? 'asc' : 'desc';

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getUsersImpl(
      db,

      {
        users: schema.users,

        accounts: schema.accounts,

        bookings: schema.bookings
      },

      { page, pageSize, q, status, has_bookings, sort, dir }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

logsRouter.get('/api/admin/users/:id', requireStaffAuth, requirePermission('users', 'view_detail'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getUserByIdImpl(
      db,

      {
        users: schema.users,

        bookings: schema.bookings,

        movies: schema.movies,

        ticket_packages: schema.ticket_packages,

        auditLogs: schema.auditLogs
      },

      id
    );

    if (!r) return c.json({ status: 'error', message: 'Không tìm thấy khách hàng' }, 404);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});


// PATCH /api/admin/users/:id/active - lock or unlock a customer account. Body: { is_active: boolean, reason?: string }
logsRouter.patch('/api/admin/users/:id/active', requireStaffAuth, requirePermission('users', 'lock'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id) || id <= 0) return c.json({ status: 'error', message: 'Mã khách hàng không hợp lệ' }, 400);

    const body: any = await c.req.json().catch(() => ({}));
    if (typeof body?.is_active !== 'boolean') {
      return c.json({ status: 'error', message: 'Thiếu trạng thái khóa hay mở' }, 400);
    }

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await setUserActiveImpl(
      db,
      { users: schema.users, accounts: schema.accounts, tokens: schema.tokens, auditLogs: schema.auditLogs },
      id,
      body.is_active,
      String(body.reason || ''),
      { id: c.get('staffId') as number, email: c.get('staffEmail') as string, fullname: c.get('staffFullname') as string }
    );

    return c.json(r);
  } catch (err: any) {
    const errStatus = Number(err?.statusCode) || 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
  }
});


// ============================================================
// ===== AUDIT LOGS ===========================================
// ============================================================

// The tables the audit log reads: bookings and payments (read only) for the order code of lines about an order or
// its money (booking_code); staff_branches and staffs for the branch filter and the caller's branch limit
const AUDIT_TABLES = {
  auditLogs: schema.auditLogs,
  bookings: schema.bookings,
  payments: schema.payments,
  staff_branches: schema.staffBranches,
  staffs: schema.staffs
};

// Who is asking: a staff member who is not a Super Admin sees the lines of the staff of their branches and their own
function auditLogScope(c: Context) {
  return { restrictToBranchIds: getRestrictBranchIds(c), callerStaffId: Number(c.get('staffId')) || undefined };
}

// The filters of the list, shared by the list and its export
function readAuditLogFilters(c: Context) {
  const wholeNumber = (name: string) => {
    const value = Number(c.req.query(name));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  };
  return {
    module: c.req.query('module') || '',
    action: c.req.query('action') || '',
    staffId: wholeNumber('staffId'),
    // lines by the staff of this branch (audit lines have no branch of their own)
    branchId: wholeNumber('branch_id'),
    from: c.req.query('from') || '',
    to: c.req.query('to') || '',
    search: String(c.req.query('search') || '').trim(),
    ...auditLogScope(c)
  };
}

logsRouter.get('/api/admin/audit-logs', requireStaffAuth, requirePermission('audit_logs', 'view'), async (c) => {
  try {
    const page = Number(c.req.query('page') || '1');
    const pageSize = Number(c.req.query('pageSize') || '20');
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await getAuditLogsImpl(db, AUDIT_TABLES, { page, pageSize, ...readAuditLogFilters(c) });
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Registered BEFORE /api/admin/audit-logs/:id, otherwise ":id" would match the word "export".
// Every line matching the list's filters, at most AUDIT_EXPORT_MAX_ROWS; it tells the screen when it cut the list.
// The same right as the list: the CSV holds nothing the list does not show.
logsRouter.get('/api/admin/audit-logs/export', requireStaffAuth, requirePermission('audit_logs', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await exportAuditLogsImpl(db, AUDIT_TABLES, readAuditLogFilters(c));
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// One audit line with its saved values (the list leaves them out) and browser. Same right and branch limit as the list.
logsRouter.get('/api/admin/audit-logs/:id', requireStaffAuth, requirePermission('audit_logs', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await getAuditLogByIdImpl(db, AUDIT_TABLES, Number(c.req.param('id')), auditLogScope(c));
    if (!r) return c.json({ status: 'error', message: 'Không tìm thấy dữ liệu' }, 404);
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// ============================================================
// ===== MOVIES (Batch 2) =====================================
// ============================================================

// ===== SHOWTIMES (Batch 3) ==================================
// ============================================================

// ===== TOYS & TICKETS (Batch 4) =============================
// ============================================================


logsRouter.get('/api/admin/email-preview', requireStaffAuth, requirePermission('email_logs', 'view'), async (c) => {
  try {
    await refreshEmailBrandFromBranches(drizzle(c.env.cinema_db, { schema }), schema.branches);
    configureEmailBrand(c.env);
    const r = await getEmailPreviewImpl();
    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});


// POST /api/admin/email-preview/send-test - send one sample mail to the address typed on the preview page.
// Only the Super Admin, and at most 10 test mails in 10 minutes: a real branded mail goes out through the real provider.
logsRouter.post(
  '/api/admin/email-preview/send-test',
  requireStaffAuth,
  requirePermission('email_logs', 'view'),
  async (c) => {
    try {
      if (!c.get('isSuperAdmin')) {
        return c.json({ status: 'error', message: 'Chỉ siêu quản trị được gửi email thử' }, 403);
      }
      const body: any = await c.req.json().catch(() => ({}));
      const slot = await takeTestMailSlot(c.env.SETTINGS_KV, Number(c.get('staffId')));
      if (slot.allowed === false) {
        return c.json(
          {
            status: 'error',
            message: `Đã gửi ${TEST_MAIL_LIMIT} email thử trong 10 phút. Vui lòng đợi ${slot.waitSeconds} giây.`
          },
          429
        );
      }
      const r = await sendTestEmailImpl(String(body?.templateId || ''), String(body?.toEmail || ''), getMailer(c));
      return c.json(r, r.status === 'error' ? 400 : 200);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Không gửi được email thử') }, 500);
    }
  }
);

export default logsRouter;
