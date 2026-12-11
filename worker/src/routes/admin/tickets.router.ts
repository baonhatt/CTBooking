import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission, dropStatusWithoutToggleRight } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';

import {
  createTicketPackageImpl,
  updateTicketPackageImpl,
  deleteTicketPackageImpl,
  restoreTicketPackageImpl,
  listDeletedTicketPackagesImpl,
  toggleTicketStatusImpl,
  listTicketPackagesImpl,
  getTicketPackageImpl,
  previewHiddenAtBranchesImpl,
  exportTicketPackagesImpl,
  type TicketPackageFilters
} from '../../../../server/routes/admin/tickets';
import { clampPage } from '../../../../server/lib/paging';

const getD1Tables = (schema: any) => ({ bookings: schema.bookings, users: schema.users, accounts: schema.accounts, movies: schema.movies, ticket_packages: schema.ticket_packages, email_logs: schema.email_logs, branches: schema.branches, showtimes: schema.showtimes });

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const ticketsRouter = new Hono<{ Bindings: any; Variables: Variables }>();

ticketsRouter.post('/api/admin/tickets', requireStaffAuth, requirePermission('tickets', 'create'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');
    const restrictBranchIds = getRestrictBranchIds(c);

    const r = await createTicketPackageImpl(
      db,

      { ticket_packages: schema.ticket_packages, movies: schema.movies, auditLogs: schema.auditLogs },

      body as any,

      c.env,

      { id: staffId, email: staffEmail, fullname: staffFullname },
      restrictBranchIds
    );

    // Không cần xóa cache: KV cache cho vé đã bị vô hiệu hóa hoàn toàn

    return c.json(r, 201);
  } catch (err: any) {
    const msg = err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.';
    // The impl sets the status of every refusal (statusCode); anything else is a server error
    const statusCode = err?.statusCode || 500;
    return c.json({ status: 'error', message: msg }, statusCode as any);
  }
});

ticketsRouter.put('/api/admin/tickets/:id', requireStaffAuth, requirePermission('tickets', 'edit'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const body = dropStatusWithoutToggleRight(c, 'tickets', await c.req.json().catch(() => ({})));

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');
    const restrictBranchIds = getRestrictBranchIds(c);

    const r = await updateTicketPackageImpl(
      db,

      { ticket_packages: schema.ticket_packages, movies: schema.movies, auditLogs: schema.auditLogs },

      id,

      body as any,

      c.env,

      { id: staffId, email: staffEmail, fullname: staffFullname },
      restrictBranchIds
    );

    if (!r) return c.json({ status: 'error', message: 'Không tìm thấy gói vé' }, 404);

    // Không cần xóa cache: KV cache cho vé đã bị vô hiệu hóa hoàn toàn

    return c.json(r, 200);
  } catch (err: any) {
    console.error('Error updating ticket package:', err?.message || err);
    const msg = err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.';
    // The impl sets the status of every refusal (statusCode); anything else is a server error
    const statusCode = err?.statusCode || 500;
    return c.json({ status: 'error', message: msg }, statusCode as any);
  }
});

ticketsRouter.delete('/api/admin/tickets/:id', requireStaffAuth, requirePermission('tickets', 'delete'), async (c) => {
  try {
    const id = Number(c.req.param('id'));

    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');

    const staffEmail = c.get('staffEmail');

    const staffFullname = c.get('staffFullname');
    const restrictBranchIds = getRestrictBranchIds(c);

    const r = await deleteTicketPackageImpl(
      db,

      { ticket_packages: schema.ticket_packages, bookings: schema.bookings, auditLogs: schema.auditLogs },

      id,

      c.env,

      { id: staffId, email: staffEmail, fullname: staffFullname },
      restrictBranchIds
    );

    if (!r) return c.json({ status: 'error', message: 'Không tìm thấy gói vé' }, 404);

    // Không cần xóa cache: KV cache cho vé đã bị vô hiệu hóa hoàn toàn

    return c.json(r, 200);
  } catch (err: any) {
    const msg = err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.';
    // The impl sets the status of every refusal (statusCode); anything else is a server error
    const statusCode = err?.statusCode || 500;
    return c.json({ status: 'error', message: msg }, statusCode as any);
  }
});

ticketsRouter.post(
  '/api/admin/tickets/:id/restore',
  requireStaffAuth,
  requirePermission('tickets', 'restore'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const db = drizzle(c.env.cinema_db, { schema });
      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');
      const restrictBranchIds = getRestrictBranchIds(c);

      const r = await restoreTicketPackageImpl(
        db,
        { ticket_packages: schema.ticket_packages, auditLogs: schema.auditLogs },
        id,
        { id: staffId, email: staffEmail, fullname: staffFullname },
        restrictBranchIds
      );

      return c.json(r, 200);
    } catch (err: any) {
      return c.json({ status: 'error', message: err.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, err.statusCode || 500);
    }
  }
);

ticketsRouter.get(
  '/api/admin/deleted/tickets',
  requireStaffAuth,
  requirePermission('tickets', 'view_deleted'),
  async (c) => {
    try {
      const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });
      const search = String(c.req.query('search') || '').trim();
      const branchNumber = Number(c.req.query('branch_id'));
      const branch_id = Number.isInteger(branchNumber) && branchNumber > 0 ? branchNumber : null;
      const restrictBranchIds = getRestrictBranchIds(c);

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await listDeletedTicketPackagesImpl(
        db,
        { ticket_packages: schema.ticket_packages, staffs: schema.staffs, branches: schema.branches },
        { page, pageSize, search, sort: String(c.req.query('sort') || ''), dir: String(c.req.query('dir') || ''), branch_id, restrictToBranchIds: restrictBranchIds }
      );

      return c.json(r, 200);
    } catch (err) {
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

ticketsRouter.post(
  '/api/admin/tickets/:id/toggle-status',
  requireStaffAuth,
  requirePermission('tickets', 'toggle_status'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const db = drizzle(c.env.cinema_db, { schema });
      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');
      const restrictBranchIds = getRestrictBranchIds(c);

      const r = await toggleTicketStatusImpl(
        db,
        { ticket_packages: schema.ticket_packages, auditLogs: schema.auditLogs },
        id,
        c.env,
        { id: staffId, email: staffEmail, fullname: staffFullname },
        restrictBranchIds
      );

      return c.json(r, 200);
    } catch (err: any) {
      return c.json({ status: 'error', message: err.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, err.statusCode || 500);
    }
  }
);

// ============================================================

// The branches where the package in the form would be hidden (none of its movies shown there): a warning only
ticketsRouter.post(
  '/api/admin/tickets/hidden-branches-preview',
  requireStaffAuth,
  requirePermission('tickets', 'view'),
  async (c) => {
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      const body = await c.req.json().catch(() => ({}));
      return c.json(await previewHiddenAtBranchesImpl(db, body), 200);
    } catch (e: any) {
      const status = e?.statusCode === 400 ? 400 : 500;
      return c.json({ status: 'error', message: status === 400 ? e.message : 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, status);
    }
  }
);

// The filters of the package list, read from the query string. Used by the list and by the export, so the price
// list file holds exactly the packages the screen lists. The staff member's branch limit is added here too.
function readTicketFilters(c: any): TicketPackageFilters {
  const q = String(c.req.query('q') || '').trim();
  const includeInactive = c.req.query('includeInactive') === 'true';
  // status=active|inactive|all wins over the older includeInactive=true
  const statusRaw = c.req.query('status');
  const status = statusRaw === 'active' || statusRaw === 'inactive' || statusRaw === 'all' ? statusRaw : undefined;
  const typeRaw = c.req.query('type') || 'all';
  const type = typeRaw === 'movie' || typeRaw === 'vr' ? typeRaw : 'all';
  const branchIdRaw = c.req.query('branch_id');
  const branchNumber = Number(branchIdRaw);
  const branchId = branchIdRaw && branchIdRaw !== 'all' && Number.isInteger(branchNumber) && branchNumber > 0 ? branchNumber : undefined;
  const movieNumber = Number(c.req.query('movie_id'));
  const movieId = Number.isInteger(movieNumber) && movieNumber > 0 ? movieNumber : null;
  // "Hiển thị": member_only=true (Chỉ thành viên), hidden=true (Bị ẩn ở chi nhánh)
  const member_only = c.req.query('member_only') === 'true';
  const hidden_only = c.req.query('hidden') === 'true';
  return {
    q,
    includeInactive,
    status,
    type,
    branch_id: branchId,
    movie_id: movieId,
    member_only,
    hidden_only,
    restrictToBranchIds: getRestrictBranchIds(c),
    sort: c.req.query('sort'),
    dir: c.req.query('dir')
  };
}

const LIST_TABLES = { ticket_packages: schema.ticket_packages, movies: schema.movies };

ticketsRouter.get('/api/admin/tickets', requireStaffAuth, requirePermission('tickets', 'view'), async (c) => {
  try {
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'));
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await listTicketPackagesImpl(db, LIST_TABLES, { page, pageSize, ...readTicketFilters(c) });
    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});

// Registered BEFORE /api/admin/tickets/:id, otherwise ":id" would match the word "export".
// "Xuất bảng giá": every package matching the filters (at most 5000), with branch and movie names. The price list is
// what the screen already shows, so the right to view packages is enough (there is no separate export right for it).
ticketsRouter.get('/api/admin/tickets/export', requireStaffAuth, requirePermission('tickets', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    return c.json(await exportTicketPackagesImpl(db, LIST_TABLES, readTicketFilters(c)), 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

ticketsRouter.get('/api/admin/tickets/:id', requireStaffAuth, requirePermission('tickets', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const db = drizzle(c.env.cinema_db, { schema });
    const restrictBranchIds = getRestrictBranchIds(c);

    const r = await getTicketPackageImpl(
      db,
      { ticket_packages: schema.ticket_packages, auditLogs: schema.auditLogs, movies: schema.movies, bookings: schema.bookings },
      id,
      restrictBranchIds
    );
    if (!r) return c.json({ message: 'Không tìm thấy gói vé' }, 404);
    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Internal error') }, 500);
  }
});


export default ticketsRouter;
