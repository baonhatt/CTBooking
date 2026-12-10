import { Hono, Context } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth, requirePermission } from '../../middleware';
import { getRestrictBranchIds, getMailer } from './admin-helpers';



const getD1Tables = (schema: any) => ({
  bookings: schema.bookings,
  users: schema.users,
  accounts: schema.accounts,
  movies: schema.movies,
  ticket_packages: schema.ticket_packages,
  email_logs: schema.email_logs,
  branches: schema.branches,
  showtimes: schema.showtimes,
  vouchers: (schema as any).vouchers,
  auditLogs: (schema as any).auditLogs,
  payments: schema.payments,
  // "Email gửi lỗi": a failed mail to a staff member is seen by the staff of that staff member's branches
  staff_branches: schema.staffBranches
});

import { getBookingEmailTemplate } from '../../../../server/lib/email-templates';
import { logSystemError } from '../../utils';
import { listTransactionsImpl, getTransactionByIdImpl } from '../../../../server/routes/admin/payments';
import { checkSepayTransactionImpl, sepayCheckWindowImpl } from '../../../../server/routes/admin/sepay';
import { confirmBookingImpl } from '../../../../server/routes/admin/confirm-booking';
import {
  listUnmatchedTransfersImpl,
  assignUnmatchedTransferImpl,
  ignoreUnmatchedTransferImpl,
  suggestOrdersForTransferImpl
} from '../../../../server/routes/admin/unmatched-transfers';
import {
  listOrderIssuesImpl,
  listEmailIssuesImpl,
  countActionItemsImpl,
  resolveActionItemImpl,
  confirmOrderIssueImpl,
  resendEmailIssueImpl
} from '../../../../server/routes/admin/action-items';
import { clampPage, EXPORT_MAX_ROWS, MAX_PAGE_SIZE } from '../../../../server/lib/paging';
import { resendBookingEmailImpl } from '../../../../server/routes/admin/resend-booking-email';
import { confirmUseTicketImpl, getBookingByCodeImpl } from '../../../../server/routes/user/booking/query';
type Variables = { staffId?: number; staffEmail?: string; staffFullname?: string; isSuperAdmin?: boolean; staffPermissions?: Array<{ module: string; action: string }>; staffBranchIds?: number[]; };
const paymentsRouter = new Hono<{ Bindings: any; Variables: Variables }>();

paymentsRouter.get('/api/admin/sepay/check', requireStaffAuth, requirePermission('ticket_check', 'validate'), async (c) => {
  try {
    const code = c.req.query('code') || '';
    const amount = Number(c.req.query('amount') || 0);

    const sepayToken = c.env.SEPAY_API_TOKEN;
    // Look around the order's time, read from the order itself (SePay has no text search)
    const db = drizzle(c.env.cinema_db, { schema });
    const window = await sepayCheckWindowImpl(db, code);

    const r = await checkSepayTransactionImpl(code, amount, sepayToken, window);
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

/** One of the allowed values of a query key, else the fallback */
function pickQuery<T extends string>(c: any, name: string, allowed: readonly T[], fallback: T): T {
  const value = String(c.req.query(name) || '').trim();
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

// The filters of the transaction list, read from the query string. Used by the list and by the export, so the Excel
// file holds exactly the orders the screen lists.
function readTransactionFilters(c: any) {
  const searchText = String(c.req.query('searchText') || '').trim();
  const status = String(c.req.query('status') || 'all').trim();
  const sort = String(c.req.query('sort') || 'created_at');
  const dir = String(c.req.query('dir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
  const payment_method = String(c.req.query('payment_method') || '');
  const from = String(c.req.query('from') || '');
  const to = String(c.req.query('to') || '');
  const booking_type = pickQuery(c, 'booking_type', ['all', 'movie', 'vr', 'combo'] as const, 'all');
  const date_field = pickQuery(c, 'date_field', ['', 'created', 'paid'] as const, '');
  const use_state = pickQuery(c, 'use_state', ['', 'unused', 'used', 'expired', 'expiring'] as const, '');
  const branch_id_raw = c.req.query('branch_id');
  const branch_id = branch_id_raw && branch_id_raw !== 'all' ? Number(branch_id_raw) : undefined;
  return { searchText, status, sort, dir, payment_method, from, to, booking_type, date_field, use_state, branch_id } as const;
}

const TRANSACTION_TABLES = {
  bookings: schema.bookings,
  users: schema.users,
  accounts: schema.accounts,
  movies: schema.movies,
  ticket_packages: schema.ticket_packages,
  vouchers: (schema as any).vouchers,
};

paymentsRouter.get('/api/admin/transactions', requireStaffAuth, requirePermission('transactions', 'view'), async (c) => {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'));
    const filters = readTransactionFilters(c);

    const db = drizzle(c.env.cinema_db, { schema });
    const restrictBranchIds = getRestrictBranchIds(c);

    const r = await listTransactionsImpl(db, TRANSACTION_TABLES, {
      page,
      pageSize,
      ...filters,
      restrictToBranchIds: restrictBranchIds
    });

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Registered BEFORE /api/admin/transactions/:id, otherwise ":id" would match the word "export".
// Export of the transaction list: at most 5000 rows, read in pages of 100. It tells the screen when it cut the list.
// Needs the export right (the screen already hides the button without it), not only the view right
paymentsRouter.get('/api/admin/transactions/export', requireStaffAuth, requirePermission('transactions', 'export'), async (c) => {
  try {
    const filters = readTransactionFilters(c);
    const db = drizzle(c.env.cinema_db, { schema });
    const restrictBranchIds = getRestrictBranchIds(c);

    const items: any[] = [];
    let total = 0;
    for (let page = 1; items.length < EXPORT_MAX_ROWS; page++) {
      const r: any = await listTransactionsImpl(db, TRANSACTION_TABLES, {
        page,
        pageSize: MAX_PAGE_SIZE,
        ...filters,
        restrictToBranchIds: restrictBranchIds
      });
      total = r.total;
      items.push(...r.items);
      if (r.items.length < MAX_PAGE_SIZE) break;
    }
    const rows = items.slice(0, EXPORT_MAX_ROWS);
    return c.json({ items: rows, total, truncated: total > rows.length, limit: EXPORT_MAX_ROWS });
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

paymentsRouter.get(
  '/api/admin/transactions/:id',
  requireStaffAuth,
  requirePermission('transactions', 'view'),
  async (c) => {
    try {
      const id = Number(c.req.param('id'));

      const db = drizzle(c.env.cinema_db, { schema });
      const restrictBranchIds = getRestrictBranchIds(c);

      const r = await getTransactionByIdImpl(
        db,

        {
          bookings: schema.bookings,

          users: schema.users,

          accounts: schema.accounts,

          movies: schema.movies,

          ticket_packages: schema.ticket_packages,

          branches: schema.branches,
          auditLogs: schema.auditLogs,
          vouchers: (schema as any).vouchers,
          staffs: schema.staffs,
          // the order's money rows and its bank reference
          payments: schema.payments,
          // the emails sent for the order ("Lịch sử đơn")
          email_logs: schema.email_logs
        },
        id,
        restrictBranchIds
      );

      if (!r) return c.json({ message: 'Không tìm thấy đơn.' }, 404);

      return c.json(r);
    } catch (err: any) {
      return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
    }
  }
);

// ============================================================
// ===== SETTINGS & EMAIL LOGS ================================
// ============================================================


paymentsRouter.post('/api/admin/confirm-booking', requireStaffAuth, requirePermission('ticket_check', 'validate'), async (c) => {
  let body: any = {};

  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const tables = getD1Tables(schema);

    body = await c.req.json().catch(() => ({}));

    const mailer = getMailer(c);

    const appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';

    const renderBooking = (data: any) => getBookingEmailTemplate(appBaseUrl, data);

    // The staff member and branch scope come from the session, never from the request body
    const r = await confirmBookingImpl(
      db,

      tables,

      body as any,

      { id: c.get('staffId'), email: c.get('staffEmail'), fullname: c.get('staffFullname') },

      getRestrictBranchIds(c),

      mailer,

      renderBooking,

      c.executionCtx
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    // Only what the ticket check screen reads (the whole order row is not sent back)
    const payload = {
      status: status >= 400 ? 'error' : 'success',
      message: (r as any).message,
      voucher_slot_unavailable: (r as any).voucher_slot_unavailable
    };

    return c.json(payload, status as any);
  } catch (err: any) {
    logSystemError('confirm-booking', err, body);

    return c.json({ message: err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// ============================================================
// UNMATCHED TRANSFERS ("Chuyển khoản chưa khớp")
// Money SePay reported that matched no order. Seen by anyone who can view transactions (the money has no branch yet);
// assigning it confirms an order, so it needs the same right as the manual confirmation (ticket_check.validate).
// ============================================================

const staffOf = (c: any) => ({ id: c.get('staffId'), email: c.get('staffEmail'), fullname: c.get('staffFullname') });

paymentsRouter.get('/api/admin/unmatched-transfers', requireStaffAuth, requirePermission('transactions', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    // staff of some branches see only the money that reached their branches' accounts (B36)
    const r = await listUnmatchedTransfersImpl(
      db,
      getD1Tables(schema),
      {
        status: c.req.query('status'),
        q: c.req.query('q'),
        // yyyy-mm-dd, whole Vietnam days, on the time the money arrived
        from: c.req.query('from'),
        to: c.req.query('to'),
        page: Number(c.req.query('page')),
        pageSize: Number(c.req.query('pageSize'))
      },
      getRestrictBranchIds(c)
    );
    return c.json(r, 200);
  } catch (err: any) {
    logSystemError('unmatched-transfers-list', err);
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// The unpaid orders a transfer may belong to (assign dialog): only for staff who may assign it
paymentsRouter.get(
  '/api/admin/unmatched-transfers/:id/suggestions',
  requireStaffAuth,
  requirePermission('ticket_check', 'validate'),
  async (c) => {
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      const r: any = await suggestOrdersForTransferImpl(
        db,
        getD1Tables(schema),
        { id: Number(c.req.param('id')), q: c.req.query('q') },
        getRestrictBranchIds(c)
      );
      return c.json({ ...r, status: r.status >= 400 ? 'error' : 'success' }, r.status);
    } catch (err: any) {
      logSystemError('unmatched-transfers-suggestions', err);
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

paymentsRouter.post(
  '/api/admin/unmatched-transfers/:id/assign',
  requireStaffAuth,
  requirePermission('ticket_check', 'validate'),
  async (c) => {
    let body: any = {};
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      body = await c.req.json().catch(() => ({}));
      const appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
      const r: any = await assignUnmatchedTransferImpl(
        db,
        getD1Tables(schema),
        { id: Number(c.req.param('id')), pay_code: body?.pay_code, note: body?.note, refund: body?.refund },
        staffOf(c),
        getRestrictBranchIds(c),
        getMailer(c),
        (data: any) => getBookingEmailTemplate(appBaseUrl, data),
        c.executionCtx
      );
      return c.json({ ...r, status: r.status >= 400 ? 'error' : 'success' }, r.status);
    } catch (err: any) {
      logSystemError('unmatched-transfers-assign', err, body);
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

paymentsRouter.post(
  '/api/admin/unmatched-transfers/:id/ignore',
  requireStaffAuth,
  requirePermission('ticket_check', 'validate'),
  async (c) => {
    let body: any = {};
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      body = await c.req.json().catch(() => ({}));
      const r: any = await ignoreUnmatchedTransferImpl(
        db,
        getD1Tables(schema),
        { id: Number(c.req.param('id')), note: body?.note, refund: body?.refund },
        staffOf(c),
        getRestrictBranchIds(c)
      );
      return c.json({ ...r, status: r.status >= 400 ? 'error' : 'success' }, r.status);
    } catch (err: any) {
      logSystemError('unmatched-transfers-ignore', err, body);
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

// ============================================================
// ACTION ITEMS ("Đơn cần xử lý"): orders not confirmed automatically and emails that failed
// (unmatched transfers have their own routes above). Same rights as the unmatched transfers.
// ============================================================

const actionItemReply = (c: any, r: any) =>
  c.json({ ...r, status: r.status >= 400 ? 'error' : 'success' }, r.status as any);

paymentsRouter.get('/api/admin/action-items/count', requireStaffAuth, requirePermission('transactions', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    return c.json(await countActionItemsImpl(db, getD1Tables(schema), getRestrictBranchIds(c)), 200);
  } catch (err: any) {
    logSystemError('action-items-count', err);
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

paymentsRouter.get('/api/admin/action-items/:kind', requireStaffAuth, requirePermission('transactions', 'view'), async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const args = {
      status: c.req.query('status'),
      // Order code, customer, amount (orders) / recipient (emails); filtered after the rows are read
      q: c.req.query('q'),
      page: Number(c.req.query('page')),
      pageSize: Number(c.req.query('pageSize'))
    };
    const kind = c.req.param('kind');
    if (kind !== 'orders' && kind !== 'emails') return c.json({ status: 'error', message: 'Không tìm thấy dữ liệu.' }, 404);
    const r =
      kind === 'orders'
        ? await listOrderIssuesImpl(db, getD1Tables(schema), args, getRestrictBranchIds(c))
        : await listEmailIssuesImpl(db, getD1Tables(schema), args, getRestrictBranchIds(c));
    return c.json(r, 200);
  } catch (err: any) {
    logSystemError('action-items-list', err);
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

paymentsRouter.post(
  '/api/admin/action-items/:kind/:id/:action',
  requireStaffAuth,
  requirePermission('ticket_check', 'validate'),
  async (c) => {
    let body: any = {};
    try {
      const db = drizzle(c.env.cinema_db, { schema });
      body = await c.req.json().catch(() => ({}));
      const kind = c.req.param('kind');
      const action = c.req.param('action');
      const id = Number(c.req.param('id'));
      const appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
      const renderBooking = (data: any) => getBookingEmailTemplate(appBaseUrl, data);
      const tables = getD1Tables(schema);
      const restrict = getRestrictBranchIds(c);

      if ((kind === 'orders' || kind === 'emails') && action === 'resolve') {
        const r = await resolveActionItemImpl(db, tables, { kind: kind === 'orders' ? 'order' : 'email', id, note: body?.note, refund: body?.refund }, staffOf(c), restrict);
        return actionItemReply(c, r);
      }
      if (kind === 'orders' && action === 'confirm') {
        const r = await confirmOrderIssueImpl(
          db,
          tables,
          { id, note: body?.note, refund: body?.refund },
          staffOf(c),
          restrict,
          getMailer(c),
          renderBooking,
          c.executionCtx
        );
        return actionItemReply(c, r);
      }
      if (kind === 'emails' && action === 'resend') {
        const r = await resendEmailIssueImpl(db, tables, { id }, staffOf(c), restrict, getMailer(c), renderBooking, c.executionCtx);
        return actionItemReply(c, r);
      }
      return c.json({ status: 'error', message: 'Không tìm thấy dữ liệu.' }, 404);
    } catch (err: any) {
      logSystemError('action-items-action', err, body);
      return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
    }
  }
);

// Staff send the confirmation email of a paid order again. Uses the existing ticket_check.validate right.
paymentsRouter.post('/api/admin/bookings-resend-email', requireStaffAuth, requirePermission('ticket_check', 'validate'), async (c) => {
  let body: any = {};

  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const tables = getD1Tables(schema);
    body = await c.req.json().catch(() => ({}));

    const appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
    const renderBooking = (data: any) => getBookingEmailTemplate(appBaseUrl, data);

    // The staff member and branch scope come from the session, never from the request body
    const r = await resendBookingEmailImpl(
      db,
      tables,
      body,
      { id: c.get('staffId'), email: c.get('staffEmail'), fullname: c.get('staffFullname') },
      getRestrictBranchIds(c),
      getMailer(c),
      renderBooking,
      c.executionCtx
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;
    return c.json({ ...(r as any), status: status >= 400 ? 'error' : 'success' }, status as any);
  } catch (err: any) {
    logSystemError('resend-booking-email', err, body);
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// Ticket checking control system
paymentsRouter.get('/api/admin/bookings-code/:code', requireStaffAuth, requirePermission('ticket_check', 'scan'), async (c) => {


  const db = drizzle(c.env.cinema_db, { schema });

  const tables = getD1Tables(schema);

  const code = String(c.req.param('code') || '');

  // Staff only look up tickets of their own branches
  const r = await getBookingByCodeImpl(db, code, tables, getRestrictBranchIds(c));

  const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

  const payload = {
    ...(r as any),

    status: status >= 400 ? 'error' : 'success'
  };

  return c.json(payload, status as any);
});

paymentsRouter.post('/api/admin/bookings-use', requireStaffAuth, requirePermission('ticket_check', 'validate'), async (c) => {
  const db = drizzle(c.env.cinema_db, { schema });

  const tables = getD1Tables(schema);

  const body = await c.req.json().catch(() => ({}));

  const code = String((body as any)?.code || '');
  const allowExpired = Boolean((body as any)?.allow_expired);

  const restrictBranchIds = getRestrictBranchIds(c);
  const staffInfo = {
    id: c.get('staffId'),
    email: c.get('staffEmail'),
    fullname: c.get('staffFullname')
  };

  const r = await confirmUseTicketImpl(db, code, tables, restrictBranchIds, allowExpired, staffInfo);

  // The impl answers with a numeric HTTP status (400 for a ticket already used, 403, 404 ...). It used to be compared
  // with the word 'error', so a ticket that was already used was reported as a success.
  const rawStatus = (r as any)?.status;
  const status = typeof rawStatus === 'number' ? rawStatus : rawStatus === 'error' ? 400 : 200;

  const payload = {
    ...(r as any),

    status: status >= 400 ? 'error' : 'success'
  };

  return c.json(payload, status as any);
});

// ============================================================
// ===== PHASE 1: MISSING ADMIN GET ROUTES (Leak Fixed) =======
// ============================================================


export default paymentsRouter;
