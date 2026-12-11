import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';

import {
  listBranchesImpl,
  listBranchOptionsImpl,
  getBranchImpl,
  createBranchImpl,
  updateBranchImpl,
  deleteBranchImpl,
  toggleBranchStatusImpl,
  toggleBranchOpenImpl,
  restoreBranchImpl,
  listDeletedBranchesImpl,
  listAdminBranchOptionsImpl,
  listBranchUnusedCodesImpl
} from '../../../../server/routes/admin/branches';
import { clampPage } from '../../../../server/lib/paging';

/** True when the staff member may act on this branch: the Super Admin on any, other staff only on their own branches. */
export function staffHasBranch(c: Context, branchId: number): boolean {
  const restrictBranchIds = getRestrictBranchIds(c);
  return restrictBranchIds === null || restrictBranchIds.includes(branchId);
}

const OTHER_BRANCH_MESSAGE = 'Bạn không có quyền với chi nhánh này';
// Creating, hiding, deleting and restoring branches stay with the Super Admin whatever a role holds
const SUPER_ADMIN_ONLY_BRANCH_MESSAGE = 'Chỉ siêu quản trị được thêm, kích hoạt / ngừng hoạt động, xóa hoặc khôi phục chi nhánh';

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const branchesRouter = new Hono<{ Bindings: any; Variables: Variables }>();

branchesRouter.get('/api/admin/branches/options', requireStaffAuth, async (c) => {
  try {
    const includeInactive = c.req.query('includeInactive') === 'true';
    const onlyOpen = c.req.query('onlyOpen') === 'true';
    const restrictBranchIds = getRestrictBranchIds(c);

    const db = drizzle(c.env.cinema_db, { schema });

    // namesOnly: id and name of every branch, also those this staff member does not manage. A package or movie of
    // several branches then shows their names instead of "Chi nhánh #3"; the names are public on the customer site.
    if (c.req.query('namesOnly') === 'true') {
      const all = await listAdminBranchOptionsImpl(db, { branches: schema.branches }, { includeInactive: true });
      return c.json({ items: all.items.map((branch: any) => ({ id: branch.id, name: branch.name })) });
    }

    const r = await listAdminBranchOptionsImpl(
      db,
      { branches: schema.branches },
      { includeInactive, onlyOpen, restrictToBranchIds: restrictBranchIds }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

branchesRouter.get('/api/admin/branches', requireStaffAuth, requirePermission('branches', 'view'), async (c) => {
  try {
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });

    const q = String(c.req.query('q') || '');

    const includeInactive = c.req.query('includeInactive') === 'true';
    // Filters of the branch list: "Trạng thái" (active / inactive), "Mở cửa" (open / closed), column sort
    const status = String(c.req.query('status') || '');
    const open = String(c.req.query('open') || '');
    const sort = String(c.req.query('sort') || '');
    const dir = c.req.query('dir') === 'desc' ? 'desc' : 'asc';

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listBranchesImpl(
      db,
      {
        branches: schema.branches,
        movies: schema.movies,
        ticket_packages: schema.ticket_packages,
        bookings: schema.bookings
      },
      { page, pageSize, q, includeInactive, status, open, sort, dir, restrictToBranchIds: getRestrictBranchIds(c) }
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Paid tickets of one branch never used: the close-branch dialog warns with their codes (read when it opens)
branchesRouter.get('/api/admin/branches/:id/unused-codes', requireStaffAuth, requirePermission('branches', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ message: 'Không tìm thấy chi nhánh' }, 404);
    if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);

    const db = drizzle(c.env.cinema_db, { schema });
    const r = await listBranchUnusedCodesImpl(db, { bookings: schema.bookings }, id);
    return c.json(r, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

branchesRouter.get('/api/admin/branches/:id', requireStaffAuth, requirePermission('branches', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    // Another branch's record is answered like a missing one
    if (!staffHasBranch(c, id)) return c.json({ message: 'Không tìm thấy chi nhánh' }, 404);

    const db = drizzle(c.env.cinema_db, { schema });

    const branch = await getBranchImpl(db, { branches: schema.branches, auditLogs: schema.auditLogs }, id);

    if (!branch) return c.json({ message: 'Không tìm thấy chi nhánh' }, 404);

    return c.json({ branch }, 200);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

branchesRouter.post('/api/admin/branches', requireStaffAuth, requirePermission('branches', 'create'), async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SUPER_ADMIN_ONLY_BRANCH_MESSAGE }, 403);
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await createBranchImpl(
      db,
      { branches: schema.branches, auditLogs: schema.auditLogs },
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname },
      { superAdmin: true }
    );

    return c.json({ status: 'success', branch: r.item });
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, err?.statusCode === 400 ? 400 : 500);
  }
});

// Admin: Update branch

branchesRouter.put('/api/admin/branches/:id', requireStaffAuth, requirePermission('branches', 'edit'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);

    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    // Staff who are not the Super Admin edit the display details only: bank account, code, default, hidden, open,
    // ticket validity and legal details they send are ignored, the stored ones are kept (displayOnlyBranchArgs)
    const r = await updateBranchImpl(
      db,
      { branches: schema.branches, auditLogs: schema.auditLogs, bookings: schema.bookings },
      id,
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname },
      { superAdmin: Boolean(c.get('isSuperAdmin')) }
    );

    if (!r) return c.json({ message: 'Không tìm thấy chi nhánh' }, 404);

    return c.json({ status: 'success', branch: r });
  } catch (err: any) {
    const status = err?.statusCode === 400 || err?.statusCode === 403 ? err.statusCode : 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, status);
  }
});

// Admin: Delete branch

branchesRouter.delete('/api/admin/branches/:id', requireStaffAuth, requirePermission('branches', 'delete'), async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SUPER_ADMIN_ONLY_BRANCH_MESSAGE }, 403);
  try {
    const id = Number(c.req.param('id'));
    if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);

    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await deleteBranchImpl(
      db,
      {
        branches: schema.branches,
        movies: schema.movies,
        ticket_packages: schema.ticket_packages,
        bookings: schema.bookings,
        staff_branches: schema.staffBranches,
        auditLogs: schema.auditLogs
      },
      id,
      { id: staffId, email: staffEmail, fullname: staffFullname }
    );

    if (!r) return c.json({ message: 'Không tìm thấy chi nhánh' }, 404);

    return c.json({ status: 'success', message: 'Đã xóa chi nhánh' });
  } catch (err: any) {
    // a refused delete (default branch, still linked, has orders) is a 400 with its message, anything else a 500
    const status = err?.statusCode === 400 ? 400 : 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, status);
  }
});

branchesRouter.post(
  '/api/admin/branches/:id/toggle-status',
  requireStaffAuth,
  requirePermission('branches', 'toggle_status'),
  async (c) => {
    if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SUPER_ADMIN_ONLY_BRANCH_MESSAGE }, 403);
    try {
      const id = Number(c.req.param('id'));
      if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);

      const db = drizzle(c.env.cinema_db, { schema });

      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');

      const r = await toggleBranchStatusImpl(
        db,
        {
          branches: schema.branches,
          auditLogs: schema.auditLogs,
          staff_branches: schema.staffBranches,
          bookings: schema.bookings
        },
        id,
        { id: staffId, email: staffEmail, fullname: staffFullname }
      );

      return c.json(r, 200);
    } catch (err: any) {
      // a refused change (400) or an unknown branch (404) is the staff member's message, anything else is a 500
      const status = err?.statusCode === 400 || err?.statusCode === 404 ? err.statusCode : 500;
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, status);
    }
  }
);

branchesRouter.post(
  '/api/admin/branches/:id/toggle-open',
  requireStaffAuth,
  requirePermission('branches', 'edit'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));
      if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);
      // Opening / closing a branch stays with the Super Admin (branches:edit covers the display details only)
      if (!c.get('isSuperAdmin')) {
        return c.json({ status: 'error', message: 'Chỉ siêu quản trị được đóng / mở cửa chi nhánh' }, 403);
      }
      const db = drizzle(c.env.cinema_db, { schema });
      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');

      const r = await toggleBranchOpenImpl(
        db,
        {
          branches: schema.branches,
          auditLogs: schema.auditLogs,
          bookings: schema.bookings
        },
        id,
        { id: staffId, email: staffEmail, fullname: staffFullname }
      );

      return c.json(r, 200);
    } catch (err: any) {
      // B20: a refused close (default branch, customers paying) is a 400 with its message, not a 500
      const status = err?.statusCode === 400 || err?.statusCode === 404 ? err.statusCode : 500;
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, status);
    }
  }
);

branchesRouter.post(
  '/api/admin/branches/:id/restore',
  requireStaffAuth,
  requirePermission('branches', 'restore'),
  async (c) => {
    if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SUPER_ADMIN_ONLY_BRANCH_MESSAGE }, 403);
    try {
      const id = Number(c.req.param('id'));
      if (!staffHasBranch(c, id)) return c.json({ status: 'error', message: OTHER_BRANCH_MESSAGE }, 403);
      const db = drizzle(c.env.cinema_db, { schema });
      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');

      const r = await restoreBranchImpl(db, { branches: schema.branches, auditLogs: schema.auditLogs }, id, {
        id: staffId,
        email: staffEmail,
        fullname: staffFullname
      });

      return c.json(r, 200);
    } catch (err: any) {
      return c.json({ status: 'error', message: err.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, err.statusCode || 500);
    }
  }
);

branchesRouter.get(
  '/api/admin/deleted/branches',
  requireStaffAuth,
  requirePermission('branches', 'view_deleted'),
  async (c) => {
    if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SUPER_ADMIN_ONLY_BRANCH_MESSAGE }, 403);
    try {
      const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });
      const search = String(c.req.query('search') || '');

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await listDeletedBranchesImpl(
        db,
        { branches: schema.branches, staffs: schema.staffs },
        {
          page,
          pageSize,
          search,
          sort: String(c.req.query('sort') || ''),
          dir: String(c.req.query('dir') || ''),
          restrictToBranchIds: getRestrictBranchIds(c)
        }
      );

      return c.json(r, 200);
    } catch (err) {
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

// ============================================================
// ===== STAFF & ROLES (Batch 6) ==============================
// ============================================================


export default branchesRouter;
