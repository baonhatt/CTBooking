import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission, dropStatusWithoutToggleRight } from '../../middleware';
import { getRestrictBranchIds } from './admin-helpers';

import {
  listVouchersImpl,
  getVoucherImpl,
  createVoucherImpl,
  updateVoucherImpl,
  toggleVoucherStatusImpl,
  deleteVoucherImpl,
  restoreVoucherImpl,
  listDeletedVouchersImpl,
  listVoucherPackageOptionsImpl
} from '../../../../server/routes/admin/vouchers';
import { clampPage } from '../../../../server/lib/paging';

/** A branch id from the query, or null for none, "all" or a bad value. */
function branchIdFromQuery(value: string | undefined): number | null {
  const number = Number(value);
  return value && value !== 'all' && Number.isInteger(number) && number > 0 ? number : null;
}

type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const vouchersRouter = new Hono<{ Bindings: any; Variables: Variables }>();

vouchersRouter.get('/api/admin/vouchers', requireStaffAuth, requirePermission('vouchers', 'view'), async (c) => {
  try {
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'));
    const q = String(c.req.query('q') || '');
    const scope = c.req.query('scope') || '';
    const is_active = c.req.query('is_active');
    const sale_staff_id = c.req.query('sale_staff_id');
    const status = c.req.query('status');
    const sort_by = c.req.query('sort_by');
    const sort_dir = c.req.query('sort_dir');
    const restrictBranchIds = getRestrictBranchIds(c);

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await listVouchersImpl(
      db,
      { vouchers: schema.vouchers, bookings: schema.bookings },
      {
        page,
        pageSize,
        q,
        scope,
        is_active,
        sale_staff_id,
        status,
        sort_by,
        sort_dir,
        branch_id: branchIdFromQuery(c.req.query('branch_id')),
        restrictToBranchIds: restrictBranchIds
      }
    );

    return c.json(r, 200 as any);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500 as any);
  }
});

// GET /api/admin/vouchers/package-options - ticket packages the voucher form can pick (before /:id, which would catch it)
vouchersRouter.get('/api/admin/vouchers/package-options', requireStaffAuth, requirePermission('vouchers', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await listVoucherPackageOptionsImpl(
      db,
      { ticket_packages: schema.ticket_packages },
      {
        type: String(c.req.query('type') || 'all'),
        branch_id: branchIdFromQuery(c.req.query('branch_id')),
        restrictToBranchIds: getRestrictBranchIds(c)
      }
    );
    return c.json(r, 200 as any);
  } catch (err: any) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500 as any);
  }
});

// GET /api/admin/vouchers/:id - Get voucher detail
vouchersRouter.get('/api/admin/vouchers/:id', requireStaffAuth, requirePermission('vouchers', 'view'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const restrictBranchIds = getRestrictBranchIds(c);
    const db = drizzle(c.env.cinema_db, { schema });

    const r = await getVoucherImpl(
      db,
      {
        vouchers: schema.vouchers,
        auditLogs: schema.auditLogs,
      },
      id,
      restrictBranchIds,
      // "xem thêm" in the redemption history asks for more rows (the server caps it)
      Number(c.req.query('redemption_limit') || 0) || undefined
    );

    if (!r) return c.json({ message: 'Không tìm thấy voucher.' }, 404 as any);
    return c.json(r, 200 as any);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500 as any);
  }
});

// POST /api/admin/vouchers - Create new voucher
vouchersRouter.post('/api/admin/vouchers', requireStaffAuth, requirePermission('vouchers', 'create'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await createVoucherImpl(
      db,
      { vouchers: schema.vouchers, auditLogs: schema.auditLogs },
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname },
      getRestrictBranchIds(c)
    );

    return c.json(r, 201 as any);
  } catch (err: any) {
    const errStatus = Number(err?.statusCode) || 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
  }
});

// PUT /api/admin/vouchers/:id - Update voucher
vouchersRouter.put('/api/admin/vouchers/:id', requireStaffAuth, requirePermission('vouchers', 'edit'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const body = dropStatusWithoutToggleRight(c, 'vouchers', await c.req.json().catch(() => ({})));
    const restrictBranchIds = getRestrictBranchIds(c);
    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await updateVoucherImpl(
      db,
      { vouchers: schema.vouchers, auditLogs: schema.auditLogs },
      id,
      body,
      { id: staffId, email: staffEmail, fullname: staffFullname },
      restrictBranchIds
    );

    return c.json(r, 200 as any);
  } catch (err: any) {
    const errStatus = Number(err?.statusCode) || 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
  }
});

// POST /api/admin/vouchers/:id/toggle-status - Toggle active status
vouchersRouter.post(
  '/api/admin/vouchers/:id/toggle-status',
  requireStaffAuth,
  requirePermission('vouchers', 'toggle_status'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const restrictBranchIds = getRestrictBranchIds(c);
      const db = drizzle(c.env.cinema_db, { schema });

      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');

      const r = await toggleVoucherStatusImpl(
        db,
        { vouchers: schema.vouchers, auditLogs: schema.auditLogs },
        id,
        { id: staffId, email: staffEmail, fullname: staffFullname },
        restrictBranchIds
      );

      return c.json(r, 200 as any);
    } catch (err: any) {
      const errStatus = Number(err?.statusCode) || 500;
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
    }
  }
);

// DELETE /api/admin/vouchers/:id - Soft delete voucher
vouchersRouter.delete('/api/admin/vouchers/:id', requireStaffAuth, requirePermission('vouchers', 'delete'), async (c) => {
  try {
    const id = Number(c.req.param('id'));
    const restrictBranchIds = getRestrictBranchIds(c);
    const db = drizzle(c.env.cinema_db, { schema });

    const staffId = c.get('staffId');
    const staffEmail = c.get('staffEmail');
    const staffFullname = c.get('staffFullname');

    const r = await deleteVoucherImpl(
      db,
      { vouchers: schema.vouchers, auditLogs: schema.auditLogs },
      id,
      { id: staffId, email: staffEmail, fullname: staffFullname },
      restrictBranchIds
    );

    if (!r) return c.json({ status: 'error', message: 'Không tìm thấy voucher.' }, 404 as any);
    return c.json(r, 200 as any);
  } catch (err: any) {
    const errStatus = Number(err?.statusCode) || 500;
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
  }
});

// POST /api/admin/vouchers/:id/restore - Restore deleted voucher
vouchersRouter.post(
  '/api/admin/vouchers/:id/restore',
  requireStaffAuth,
  requirePermission('vouchers', 'restore'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));
      const restrictBranchIds = getRestrictBranchIds(c);
      const db = drizzle(c.env.cinema_db, { schema });

      const staffId = c.get('staffId');
      const staffEmail = c.get('staffEmail');
      const staffFullname = c.get('staffFullname');

      const r = await restoreVoucherImpl(
        db,
        { vouchers: schema.vouchers, auditLogs: schema.auditLogs },
        id,
        { id: staffId, email: staffEmail, fullname: staffFullname },
        restrictBranchIds
      );

      return c.json(r, 200 as any);
    } catch (err: any) {
      const errStatus = Number(err?.statusCode) || 500;
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, errStatus as any);
    }
  }
);

// GET /api/admin/deleted/vouchers - List deleted vouchers (trash)
vouchersRouter.get(
  '/api/admin/deleted/vouchers',
  requireStaffAuth,
  requirePermission('vouchers', 'view_deleted'),
  async (c) => {
    try {
      const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });
      const search = String(c.req.query('q') || c.req.query('search') || '');
      const scope = c.req.query('scope') || '';
      const restrictBranchIds = getRestrictBranchIds(c);

      const db = drizzle(c.env.cinema_db, { schema });

      const r = await listDeletedVouchersImpl(
        db,
        { vouchers: schema.vouchers },
        {
          page,
          pageSize,
          search,
          scope,
          is_active: c.req.query('is_active'),
          branch_id: branchIdFromQuery(c.req.query('branch_id')),
          restrictToBranchIds: restrictBranchIds
        }
      );

      return c.json(r, 200 as any);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500 as any);
    }
  }
);



export default vouchersRouter;
