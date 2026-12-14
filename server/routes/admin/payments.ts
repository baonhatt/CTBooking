import { eq, and, or, inArray, desc, asc, count, sql, isNull, isNotNull } from 'drizzle-orm';
import { matchCondition, matchingIds, plainSearchCondition } from '../../lib/text-search';
import { readVoucherScope } from '../../lib/catalog-scope';
import { voucherInvoicePackageIds } from '../user/vouchers';
import { formatDateForDb } from '../../../server/lib/date-utils';
import { vnRangeFromInputs, sqlPaidInRange, sqlListedInRange, sqlCreatedInRange } from '../../../server/lib/vn-time';
import { loadOrderItems, orderLineFields } from '../../lib/order-lines';
import { originalTotalSql } from '../../lib/booking-utils';
import { loadOrderPayments, orderBankRefSql } from '../../lib/payment-ledger';
import { EXPIRING_SOON_DAYS } from './dashboard-daily';

// ============================================================
// ORDER LIST ("Đơn hàng")
//   The filters of the list and of its Excel export (worker payments.router.ts reads them from the query string).
// ============================================================

/** status=cancelled lists every order that stopped without payment by a cancel: cancelled and failed ones */
const CANCELLED_STATUSES = ['cancelled', 'failed'];

/** booking_type filter -> the stored booking types it lists. The three never overlap: "Chỉ vé phim", "Chỉ VR" and
 *  "Combo phim + VR" (a combo order is listed under combo only, not under movie or vr). */
const BOOKING_TYPE_VALUES: Record<string, string[]> = {
  movie: ['movie'],
  vr: ['vr'],
  combo: ['combo_vr']
};
export type TransactionBookingType = 'all' | 'movie' | 'vr' | 'combo';

/** Which date "Từ – Đến" reads: created = when ordered, paid = when paid (unpaid orders then drop out). '' = the old
 *  rule: paid orders by the day paid, the others by the day created (links made before the choice existed). */
export type TransactionDateField = '' | 'created' | 'paid';

/** Ticket state of an order ("Tình trạng vé"). expiring = the dashboard card "Vé sắp hết hạn" (dashboard-daily.ts). */
export type TransactionUseState = '' | 'unused' | 'used' | 'expired' | 'expiring';

/** Columns the list sorts by (the column titles of the screen); anything else sorts by the creation time */
const TRANSACTION_SORT_COLUMNS = ['created_at', 'paid_at', 'total_price', 'ticket_count'];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The SQL condition of one ticket state, or null for '' / an unknown value */
export function transactionUseStateCondition(bookings: any, useState: string | undefined, now: Date = new Date()) {
  if (useState === 'used') return isNotNull(bookings.checked_in_at);
  // The other states are about a paid ticket nobody used yet; its validity ends at expiry_date (ISO text)
  const paidUnused = [eq(bookings.payment_status, 'paid'), isNull(bookings.checked_in_at)];
  const nowIso = now.toISOString();
  if (useState === 'unused') {
    return and(...paidUnused, or(isNull(bookings.expiry_date), sql`${bookings.expiry_date} > ${nowIso}`));
  }
  if (useState === 'expired') return and(...paidUnused, sql`${bookings.expiry_date} <= ${nowIso}`);
  if (useState === 'expiring') {
    // The same rule as the dashboard card: not expired yet, expires within EXPIRING_SOON_DAYS days from now
    const limitIso = new Date(now.getTime() + EXPIRING_SOON_DAYS * DAY_MS).toISOString();
    return and(...paidUnused, sql`${bookings.expiry_date} > ${nowIso}`, sql`${bookings.expiry_date} <= ${limitIso}`);
  }
  return null;
}

/** The payment status filter: '' / 'all' = every order, 'cancelled' = cancelled or failed, else the stored status */
function transactionStatusCondition(bookings: any, status: string) {
  if (!status || status === 'all') return null;
  if (status === 'cancelled') return inArray(bookings.payment_status, CANCELLED_STATUSES);
  return eq(bookings.payment_status, status);
}

/** The date range: by the chosen date, else the old rule (see TransactionDateField) */
function transactionDateCondition(bookings: any, args: { from?: string; to?: string; status: string; date_field?: string }) {
  if (!args.from && !args.to) return null;
  const range = vnRangeFromInputs(args.from, args.to);
  if (args.date_field === 'paid') return sqlPaidInRange(bookings, range);
  if (args.date_field === 'created') return sqlCreatedInRange(bookings, range);
  if (args.status === 'paid') return sqlPaidInRange(bookings, range);
  if (args.status && args.status !== 'all') return sqlCreatedInRange(bookings, range);
  return sqlListedInRange(bookings, range);
}

/** Sort by the clicked column, the newest order first as tie-break so pages never repeat or skip a row */
function transactionOrderBy(bookings: any, sort: string, dir: 'asc' | 'desc') {
  const column = TRANSACTION_SORT_COLUMNS.includes(sort) ? bookings[sort] : bookings.created_at;
  const direction = dir === 'asc' ? asc : desc;
  return [direction(column), desc(bookings.id)];
}

export async function listTransactionsImpl(
  anyDb: any,
  tables: {
    bookings: any;
    users: any;
    accounts: any;
    movies: any;
    ticket_packages: any;
    vouchers?: any;
  },
  args: {
    page: number;
    pageSize: number;
    searchText: string;
    status: string;
    sort: string;
    dir: 'asc' | 'desc';
    payment_method: string;
    branch_id?: number | null;
    from?: string;
    to?: string;
    booking_type?: TransactionBookingType;
    date_field?: TransactionDateField;
    use_state?: TransactionUseState;
    restrictToBranchIds?: number[] | null;
    sale_staff_id?: number | string | null;
    /** The time the ticket states are read at (tests) */
    now?: Date;
  }
) {
  const {
    page,
    pageSize,
    status,
    sort,
    dir,
    payment_method,
    branch_id,
    booking_type = 'all',
    restrictToBranchIds = null
  } = args;
  // Spaces typed or pasted around a code never hide the order
  const searchText = String(args.searchText || '').trim();
  const skip = (page - 1) * pageSize;
  const whereCondition: any[] = [];

  // Filter theo status
  const statusCondition = transactionStatusCondition(tables.bookings, status);
  if (statusCondition) whereCondition.push(statusCondition);

  // Filter theo phương thức thanh toán
  if (payment_method) whereCondition.push(eq(tables.bookings.payment_method, payment_method));

  // Filter theo loại booking (movie / vr / combo)
  const bookingTypes = BOOKING_TYPE_VALUES[booking_type];
  if (bookingTypes) whereCondition.push(inArray(tables.bookings.booking_type, bookingTypes));

  // Tình trạng vé
  const useStateCondition = transactionUseStateCondition(tables.bookings, args.use_state, args.now);
  if (useStateCondition) whereCondition.push(useStateCondition);

  // Filter theo chi nhánh
  if (branch_id !== undefined && branch_id !== null) {
    whereCondition.push(eq(tables.bookings.branch_id, Number(branch_id)));
  }
  if (restrictToBranchIds !== null && restrictToBranchIds !== undefined) {
    if (restrictToBranchIds.length === 0) {
      whereCondition.push(sql`1 = 0`);
    } else {
      whereCondition.push(inArray(tables.bookings.branch_id, restrictToBranchIds));
    }
  }

  // Filter theo khoảng thời gian (giờ Việt Nam): a date alone is the whole day, both ends included.
  const dateCondition = transactionDateCondition(tables.bookings, { from: args.from, to: args.to, status, date_field: args.date_field });
  if (dateCondition) whereCondition.push(dateCondition);

  // Search
  if (searchText) {
    const isNumber = /^\d+$/.test(searchText);

    // Staff search by email, phone, booking code, pay code or voucher. A number can also be the booking's own id,
    // a phone number or part of a code, so those are all tried together. All plain ASCII columns: the text's accents
    // are dropped and one LIKE runs; only a text too long for D1's LIKE goes through matchingIds. No ranking: a
    // match is always as good as typed.
    const searchColumns = [
      tables.bookings.email,
      tables.bookings.phone,
      tables.bookings.booking_code,
      tables.bookings.pay_txt_code,
      tables.bookings.voucher_code_snapshot
    ];
    const textMatch =
      plainSearchCondition(searchColumns, searchText) ||
      matchCondition(
        tables.bookings.id,
        await matchingIds(
          anyDb,
          { from: tables.bookings, id: tables.bookings.id, plain: searchColumns, where: and(...whereCondition) },
          searchText
        )
      );
    const textMatches: any[] = [textMatch];
    if (isNumber) textMatches.push(eq(tables.bookings.id, Number(searchText)));
    whereCondition.push(or(...textMatches));
  }

  const finalWhere = and(...whereCondition);

  // Query đếm tổng số bản ghi
  const [totalRes] = await anyDb.select({ count: count() }).from(tables.bookings).where(finalWhere);

  const total = totalRes?.count || 0;

  // Only the columns the list, the screen and the exports read. The join to accounts (several per user) is gone:
  // it doubled the rows of a user with two accounts, and nothing read its email.
  const bookingColumns = {
    id: tables.bookings.id,
    booking_code: tables.bookings.booking_code,
    pay_txt_code: tables.bookings.pay_txt_code,
    branch_id: tables.bookings.branch_id,
    // The name typed on the order: the only name of a guest order (no account)
    name: tables.bookings.name,
    email: tables.bookings.email,
    phone: tables.bookings.phone,
    ticket_count: tables.bookings.ticket_count,
    is_used: sql<boolean>`${tables.bookings.checked_in_at} is not null`,
    total_price: tables.bookings.total_price,
    original_total_price: originalTotalSql(tables.bookings),
    payment_method: tables.bookings.payment_method,
    payment_status: tables.bookings.payment_status,
    created_at: tables.bookings.created_at,
    paid_at: tables.bookings.paid_at,
    updated_at: tables.bookings.updated_at,
    expiry_date: tables.bookings.expiry_date,
    booking_type: tables.bookings.booking_type,
    voucher_code_snapshot: tables.bookings.voucher_code_snapshot,
    voucher_discount_amount: tables.bookings.voucher_discount_amount
  };
  const selectFields: any = {
    booking: bookingColumns,
    user_fullname: tables.users.fullname,
    // A guest order ("khách vãng lai") has no account for its user. EXISTS, not a join: a user can have several
    // accounts, and a join would list the order once per account (see above).
    has_account: sql<number>`exists (select 1 from ${tables.accounts} where ${tables.accounts.user_id} = ${tables.bookings.user_id})`
  };

  if (tables.vouchers) {
    // The voucher description holds the sale person as JSON
    selectFields.voucher_code = tables.vouchers.code;
    selectFields.voucher_description = tables.vouchers.description;
  }

  let query = anyDb
    .select(selectFields)
    .from(tables.bookings)
    .leftJoin(tables.users, eq(tables.bookings.user_id, tables.users.id));

  if (tables.vouchers) {
    query = query.leftJoin(tables.vouchers, eq(tables.bookings.voucher_id, tables.vouchers.id));
  }

  const itemsRaw = await query
    .where(finalWhere)
    .orderBy(...transactionOrderBy(tables.bookings, sort, dir))
    .limit(pageSize)
    .offset(skip);

  // The lines of the listed orders (packages as bought)
  const linesByOrder = await loadOrderItems(
    anyDb,
    itemsRaw.map((row: any) => Number(row.booking.id))
  );

  const items = itemsRaw.map((row: any) => {
    const tx = row.booking;
    const now = new Date();
    const expiryAt = tx.expiry_date ? new Date(tx.expiry_date) : null;
    const expired = Boolean(expiryAt && now.getTime() > expiryAt.getTime());

    let sale_name = null;
    let sale_email = null;

    if (row.voucher_description) {
      try {
        const trimmed = row.voucher_description.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          const meta = JSON.parse(trimmed);
          sale_name = meta.sale_name || null;
          sale_email = meta.sale_email || null;
        }
      } catch {}
    }

    // The number of tickets is what the order itself says. Adding the VR lines on top counted them twice.
    const lines = orderLineFields(linesByOrder.get(Number(tx.id)) || []);
    const finalTicketCount = Number(tx.ticket_count || 0);

    // Only what the list screen and the exports read
    return {
      id: tx.id,
      booking_code: tx.booking_code || tx.pay_txt_code || `BK${tx.id}`,
      // Read-only: the real booking code, null until the order is paid (booking_code above falls back to other codes)
      real_booking_code: tx.booking_code || null,
      branch_id: tx.branch_id,
      email: tx.email || '',
      phone: tx.phone || '',
      // The account's name, else the name typed on the order (a guest has no account; the badge says it is a guest)
      userName: row.user_fullname || tx.name || 'Khách vãng lai',
      // False for a guest order (no account): the list shows the "Khách vãng lai" badge
      has_account: Boolean(row.has_account),
      // The lines of the order (packages as bought)
      items: lines.items,
      ticketCount: finalTicketCount,
      is_used: Boolean(tx.is_used),
      totalPrice: Number(tx.total_price),
      originalTotalPrice: Number(tx.original_total_price || 0),
      paymentMethod: tx.payment_method,
      paymentStatus: tx.payment_status,
      createdAt: tx.created_at,
      paidAt: tx.paid_at,
      updatedAt: tx.updated_at,
      expired,
      booking_type: tx.booking_type || 'movie',
      voucher_code: tx.voucher_code_snapshot || row.voucher_code || null,
      voucher_discount_amount: Number(tx.voucher_discount_amount || 0),
      sale_name,
      sale_email
    };
  });

  return { items, page, pageSize, total };
}

/**
 * The money rows of one order as the transaction detail shows them (no row ids, no staff ids). Empty when the
 * payments table is not passed.
 */
function moneyRowsForScreen(rows: any[]) {
  return rows.map((row: any) => ({
    source: row.source,
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    bank_ref: row.bank_ref,
    gateway: row.gateway,
    account_number: row.account_number,
    content: row.content,
    transfer_at: row.transfer_at,
    result: row.result,
    issue: row.issue,
    note: row.note,
    staff_name: row.staff_name,
    resolved_at: row.resolved_at,
    refund_amount: row.refund_amount === null || row.refund_amount === undefined ? null : Number(row.refund_amount),
    refunded_at: row.refunded_at || null,
    refund_bank_ref: row.refund_bank_ref || null,
    created_at: row.created_at
  }));
}

// ============================================================
// ORDER HISTORY ("Lịch sử đơn" in the transaction detail)
// ============================================================

/** One step of an order's history, oldest first. The text never holds an internal id. */
export type OrderHistoryEntry = {
  /** When it happened (ISO, UTC) */
  at: string;
  /** created | paid | money_issue | confirm_payment | cancel_payment | check_in | force_checkin | email | resolved
   *  | transfer_matched | cancelled | payment_expired */
  kind: string;
  text: string;
  staff_name: string | null;
  detail: string | null;
};

/** Staff actions on an order (or on its money rows / emails) that the history shows */
const HISTORY_AUDIT_ACTIONS = [
  'confirm_payment',
  'cancel_payment',
  'check_in',
  'force_checkin',
  'resend_booking_email',
  'action_item_resolved',
  'unmatched_transfer_matched'
];

/** Why a money row needed staff, in the words of the "Các khoản tiền của đơn" badges */
const MONEY_ISSUE_WORDS: Record<string, string> = {
  insufficient: 'Chuyển thiếu',
  overpaid: 'Chuyển dư',
  late: 'Tiền về sau hạn',
  duplicate: 'Chuyển trùng',
  unmatched: 'Chuyển khoản chưa khớp',
  ignored: 'Bỏ qua khoản tiền'
};

/** How money got matched without a staff member */
const AUTO_MATCH_WORDS: Record<string, string> = {
  sepay: 'SePay tự xác nhận',
  free: 'đơn 0 đ',
  legacy: 'dữ liệu cũ'
};

const EMAIL_STATUS_WORDS: Record<string, string> = {
  sent: 'đã gửi',
  failed: 'gửi lỗi',
  pending: 'đang gửi'
};

/** A resend audit line and the email it queued are written within this time of each other */
const RESEND_EMAIL_MATCH_MS = 5 * 60 * 1000;

/** A stored time as an instant. SQLite's CURRENT_TIMESTAMP ("2026-11-30 10:00:00") is UTC without a zone mark. */
function historyInstant(raw: unknown): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const text = String(raw).trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text) ? `${text.replace(' ', 'T')}Z` : text;
  const instant = new Date(normalized);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

const vndText = (amount: unknown) => `${Number(amount || 0).toLocaleString('vi-VN')} đ`;

/** The staff note kept in an audit line's new values (confirm / resolve / assign), or null */
function auditNote(log: { newValues?: string | null }): string | null {
  if (!log.newValues) return null;
  try {
    const values = JSON.parse(log.newValues);
    const note = typeof values?.note === 'string' ? values.note.trim() : '';
    return note || null;
  } catch {
    return null;
  }
}

const joinDetail = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' · ') || null;

/**
 * The history of one order, oldest first, from what is stored: the order itself (created, checked in, closed), its
 * money rows, the staff actions in the audit log and the emails sent for it. A staff confirmation and the money row it
 * wrote are one step; a resend and the email it queued are one step.
 */
export function buildOrderHistory(source: {
  booking: {
    created_at?: string | null;
    payment_status?: string | null;
    checked_in_at?: string | null;
    closed_at?: string | null;
    payment_expires_at?: string | null;
    email?: string | null;
    /** Orders closed before migration 0007 (30/11/2026) have no closed_at: their last change is the closing */
    updated_at?: string | null;
  };
  moneyRows: any[];
  auditLogs: Array<{ action: string; entityType: string; staffFullname: string | null; createdAt: string; newValues?: string | null }>;
  emailLogs: Array<{ email_type: string; status: string; recipient: string | null; sent_at: string | null; created_at: string }>;
}): OrderHistoryEntry[] {
  const steps: Array<OrderHistoryEntry & { instant: Date; order: number }> = [];
  const add = (rawAt: unknown, kind: string, text: string, staffName: string | null, detail: string | null) => {
    const instant = historyInstant(rawAt);
    if (!instant) return;
    steps.push({ at: instant.toISOString(), kind, text, staff_name: staffName || null, detail, instant, order: steps.length });
  };
  const { booking } = source;

  add(booking.created_at, 'created', 'Tạo đơn', null, 'khách đặt trên web');

  // Staff confirmations pair with the money row they accepted or wrote (the row keeps the staff name)
  const confirmLogs = source.auditLogs.filter((log) => log.action === 'confirm_payment');
  const claimedConfirms = new Set<number>();
  for (const row of source.moneyRows) {
    const amount = row.amount === null || row.amount === undefined ? 'không rõ số tiền' : vndText(row.amount);
    const arrivedAt = row.transfer_at || row.created_at;
    const problem = row.issue && row.issue !== 'wrong_account' ? row.issue : row.result !== 'matched' ? row.result : null;
    if (problem) {
      const waiting = row.result !== 'matched' && !row.resolved_at ? 'chờ xử lý' : null;
      add(arrivedAt, 'money_issue', `${MONEY_ISSUE_WORDS[problem] || 'Khoản tiền cần xử lý'} ${amount}`, null, waiting);
    }
    if (row.result !== 'matched') continue;

    const byStaff = row.source === 'manual' || Boolean(problem);
    if (!byStaff) {
      const wrongAccount = row.issue === 'wrong_account' ? 'sai tài khoản chi nhánh' : null;
      add(arrivedAt, 'paid', `Đã thanh toán ${amount}`, null, joinDetail(AUTO_MATCH_WORDS[row.source] || null, wrongAccount));
      continue;
    }
    const confirmIndex = confirmLogs.findIndex(
      (log, index) => !claimedConfirms.has(index) && (!row.staff_name || log.staffFullname === row.staff_name)
    );
    const confirm = confirmIndex >= 0 ? confirmLogs[confirmIndex] : null;
    if (confirm) claimedConfirms.add(confirmIndex);
    add(
      confirm?.createdAt || row.resolved_at || row.created_at,
      'paid',
      `Đã thanh toán ${amount}`,
      row.staff_name || confirm?.staffFullname || null,
      joinDetail(row.source === 'manual' ? 'xác nhận tay' : 'nhân viên nhận khoản chuyển khoản', confirm ? auditNote(confirm) : row.note)
    );
  }

  // Emails of the order; a resend in the audit log names who asked for the email sent right after it
  const resendLogs = source.auditLogs.filter((log) => log.action === 'resend_booking_email');
  const claimedResends = new Set<number>();
  const emails = [...source.emailLogs].sort(
    (first, second) => (historyInstant(first.created_at)?.getTime() || 0) - (historyInstant(second.created_at)?.getTime() || 0)
  );
  let ticketEmailCount = 0;
  for (const email of emails) {
    const isTicket = email.email_type === 'booking_confirmation';
    const queuedAt = historyInstant(email.created_at)?.getTime() || 0;
    const resendIndex = resendLogs.findIndex((log, index) => {
      const askedAt = historyInstant(log.createdAt)?.getTime();
      return !claimedResends.has(index) && askedAt !== undefined && Math.abs(queuedAt - askedAt) <= RESEND_EMAIL_MATCH_MS;
    });
    if (resendIndex >= 0) claimedResends.add(resendIndex);
    const isResend = isTicket && (resendIndex >= 0 || ticketEmailCount > 0);
    if (isTicket) ticketEmailCount += 1;
    const otherRecipient = !isResend || (email.recipient && email.recipient !== booking.email) ? email.recipient : null;
    add(
      email.sent_at || email.created_at,
      'email',
      isTicket ? (isResend ? 'Gửi lại email vé' : 'Gửi email vé') : 'Gửi email',
      resendIndex >= 0 ? resendLogs[resendIndex].staffFullname : null,
      joinDetail(otherRecipient ? `tới ${otherRecipient}` : null, EMAIL_STATUS_WORDS[email.status] || email.status)
    );
  }

  // The other staff actions
  let checkInLogged = false;
  let cancelLogged = false;
  source.auditLogs.forEach((log) => {
    const staffName = log.staffFullname || null;
    if (log.action === 'confirm_payment') {
      if (!claimedConfirms.has(confirmLogs.indexOf(log))) add(log.createdAt, 'confirm_payment', 'Xác nhận thanh toán', staffName, auditNote(log));
    } else if (log.action === 'cancel_payment') {
      cancelLogged = true;
      add(log.createdAt, 'cancel_payment', 'Hủy thanh toán', staffName, auditNote(log));
    } else if (log.action === 'check_in' || log.action === 'force_checkin') {
      checkInLogged = true;
      const forced = log.action === 'force_checkin';
      add(log.createdAt, log.action, forced ? 'Soát vé (vé đã hết hạn, vẫn cho vào)' : 'Soát vé', staffName, null);
    } else if (log.action === 'resend_booking_email') {
      if (!claimedResends.has(resendLogs.indexOf(log))) add(log.createdAt, 'email', 'Gửi lại email vé', staffName, null);
    } else if (log.action === 'action_item_resolved') {
      const what = log.entityType === 'email_log' ? 'Xử lý email lỗi' : 'Xử lý khoản tiền';
      add(log.createdAt, 'resolved', what, staffName, auditNote(log));
    } else if (log.action === 'unmatched_transfer_matched') {
      add(log.createdAt, 'transfer_matched', 'Gán chuyển khoản vào đơn', staffName, auditNote(log));
    }
  });

  // What the order itself records when no audit line tells it
  if (booking.checked_in_at && !checkInLogged) add(booking.checked_in_at, 'check_in', 'Soát vé', null, null);
  const status = String(booking.payment_status || '').toLowerCase();
  // Same time as the "Ngày hủy" cell of the detail strip: closed_at, else the order's last change (closed before 0007)
  if ((status === 'cancelled' || status === 'failed') && !cancelLogged) {
    add(booking.closed_at || booking.updated_at, 'cancelled', 'Đã hủy đơn', null, null);
  }
  if (status === 'expired') {
    add(booking.closed_at || booking.payment_expires_at || booking.updated_at, 'payment_expired', 'Hết hạn thanh toán', null, null);
  }

  return steps
    .sort((first, second) => first.instant.getTime() - second.instant.getTime() || first.order - second.order)
    .map(({ at, kind, text, staff_name, detail }) => ({ at, kind, text, staff_name, detail }));
}

export async function getTransactionByIdImpl(
  anyDb: any,
  tables: {
    bookings: any;
    users: any;
    accounts: any;
    movies: any;
    ticket_packages: any;
    branches: any;
    auditLogs: any;
    vouchers?: any;
    staffs?: any;
    payments?: any;
    /** The emails sent for the order, for its history; without it the history leaves emails out */
    email_logs?: any;
  },
  id: number,
  restrictToBranchIds: number[] | null = null
) {
  // 1. Truy vấn join
  const rows = await anyDb
    .select({
      booking: {
        id: tables.bookings.id,
        booking_type: tables.bookings.booking_type,
        name: tables.bookings.name,
        email: tables.bookings.email,
        phone: tables.bookings.phone,
        branch_id: tables.bookings.branch_id,
        ticket_count: tables.bookings.ticket_count,
        total_price: tables.bookings.total_price,
        original_total_price: originalTotalSql(tables.bookings),
        voucher_id: tables.bookings.voucher_id,
        voucher_code_snapshot: tables.bookings.voucher_code_snapshot,
        voucher_discount_amount: tables.bookings.voucher_discount_amount,
        pay_txt_code: tables.bookings.pay_txt_code,
        booking_code: tables.bookings.booking_code,
        checked_in_at: tables.bookings.checked_in_at,
        is_used: sql<boolean>`${tables.bookings.checked_in_at} is not null`,
        created_at: tables.bookings.created_at,
        updated_at: tables.bookings.updated_at,
        payment_method: tables.bookings.payment_method,
        payment_status: tables.bookings.payment_status,
        // the bank reference of the order's money (payments), D5 of docs/thiet-ke-database-dat-ve.md
        transaction_id: orderBankRefSql(tables as any),
        paid_at: tables.bookings.paid_at,
        expiry_date: tables.bookings.expiry_date,
        payment_expires_at: tables.bookings.payment_expires_at,
        confirmed_by_staff_id: tables.bookings.confirmed_by_staff_id,
        closed_at: tables.bookings.closed_at
      },
      account: {
        email: tables.accounts.email,
        is_active: tables.accounts.is_active
      },
      branch: {
        name: tables.branches.name
      }
    })
    .from(tables.bookings)
    .leftJoin(tables.users, eq(tables.bookings.user_id, tables.users.id))
    .leftJoin(tables.accounts, eq(tables.users.id, tables.accounts.user_id))
    .leftJoin(tables.branches, eq(tables.bookings.branch_id, tables.branches.id))
    .where(
      // null = Super Admin (every branch). A list, even an empty one, limits the order to those branches.
      restrictToBranchIds
        ? and(eq(tables.bookings.id, id), inArray(tables.bookings.branch_id, restrictToBranchIds))
        : eq(tables.bookings.id, id)
    );

  if (!rows || rows.length === 0) return null;

  const { booking, account, branch } = rows[0];

  // Name of the staff member who confirmed the payment (cash or manual confirmation)
  let confirmedByStaffName: string | null = null;
  if (booking.confirmed_by_staff_id && tables.staffs) {
    const [confirmedStaff] = await anyDb
      .select({ fullname: tables.staffs.fullname })
      .from(tables.staffs)
      .where(eq(tables.staffs.id, booking.confirmed_by_staff_id))
      .limit(1);
    confirmedByStaffName = confirmedStaff?.fullname || null;
  }

  // 2. Tính toán thời gian và trạng thái
  const now = new Date();
  const expiryAt = booking.expiry_date ? new Date(booking.expiry_date) : null;
  const expired = Boolean(expiryAt && now.getTime() > expiryAt.getTime());
  const daysLeft = expiryAt ? Math.ceil((expiryAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : null;

  // 4. Audit logs. Orders are created by customers on the web (no audit line); staff actions on an order are written
  // as confirm_payment / cancel_payment / check_in / force_checkin / resend_booking_email (never create / update).
  const orderLog = eq(tables.auditLogs.entityType, 'booking');
  const ofThisOrder = eq(tables.auditLogs.entityId, String(id));
  // The latest staff action on the order ("Cập nhật bởi"): on the order itself, or on one of its money rows ("Đã xử lý"
  // in Đơn cần xử lý is written for the money row, entity "payment")
  const orderMoneyRows: any[] = await loadOrderPayments(anyDb, tables, id);
  const ofThisOrderMoney =
    orderMoneyRows.length > 0
      ? and(
          eq(tables.auditLogs.entityType, 'payment'),
          // logAuditAction stores the id as text ('58'); match both forms so it works whatever the column holds
          inArray(tables.auditLogs.entityId, [...orderMoneyRows.map((row) => row.id), ...orderMoneyRows.map((row) => String(row.id))])
        )
      : undefined;
  const [lastStaffLog] = await anyDb
    .select({ staffFullname: tables.auditLogs.staffFullname, action: tables.auditLogs.action })
    .from(tables.auditLogs)
    .where(ofThisOrderMoney ? or(and(orderLog, ofThisOrder), ofThisOrderMoney) : and(orderLog, ofThisOrder))
    .orderBy(desc(tables.auditLogs.createdAt))
    .limit(1);
  // Who checked the ticket in (the order has no column for it)
  const [checkInLog] = booking.checked_in_at
    ? await anyDb
        .select({ staffFullname: tables.auditLogs.staffFullname })
        .from(tables.auditLogs)
        .where(and(orderLog, ofThisOrder, inArray(tables.auditLogs.action, ['check_in', 'force_checkin'])))
        .orderBy(desc(tables.auditLogs.createdAt))
        .limit(1)
    : [];

  // The emails of the order (ticket emails and their resends) and every staff action the history shows: on the order,
  // on its money rows and on its emails ("Đã xử lý" of a failed email is written for the email row, entity "email_log")
  const orderEmails: any[] = tables.email_logs
    ? await anyDb
        .select({
          id: tables.email_logs.id,
          email_type: tables.email_logs.email_type,
          status: tables.email_logs.status,
          recipient: tables.email_logs.recipient,
          sent_at: tables.email_logs.sent_at,
          created_at: tables.email_logs.created_at
        })
        .from(tables.email_logs)
        .where(eq(tables.email_logs.booking_id, id))
    : [];
  const ofThisOrderEmails =
    orderEmails.length > 0
      ? and(
          eq(tables.auditLogs.entityType, 'email_log'),
          inArray(tables.auditLogs.entityId, [...orderEmails.map((email) => email.id), ...orderEmails.map((email) => String(email.id))])
        )
      : undefined;
  const historyLogs = await anyDb
    .select({
      action: tables.auditLogs.action,
      entityType: tables.auditLogs.entityType,
      staffFullname: tables.auditLogs.staffFullname,
      createdAt: tables.auditLogs.createdAt,
      newValues: tables.auditLogs.newValues
    })
    .from(tables.auditLogs)
    .where(
      and(
        inArray(tables.auditLogs.action, HISTORY_AUDIT_ACTIONS),
        or(...[and(orderLog, ofThisOrder), ofThisOrderMoney, ofThisOrderEmails].filter(Boolean))
      )
    )
    .orderBy(asc(tables.auditLogs.createdAt), asc(tables.auditLogs.id));

  // 5. The lines of the order (packages as bought, with their movies)
  const bType = booking.booking_type || 'movie';
  const lines = orderLineFields((await loadOrderItems(anyDb, [Number(booking.id)])).get(Number(booking.id)) || []);

  // 6. Load voucher and sale info (the description holds the sale person as JSON; it is read here, not sent)
  let sale_name = null;
  let sale_email = null;
  let voucher_scope: string | null = null;
  let voucher_applicable_ids: any = null;

  if (booking.voucher_id && tables.vouchers) {
    try {
      const [v] = await anyDb
        .select({
          scope: tables.vouchers.scope,
          description: tables.vouchers.description
        })
        .from(tables.vouchers)
        .where(eq(tables.vouchers.id, booking.voucher_id))
        .limit(1);
      if (v) {
        voucher_scope = v.scope || 'all';
        voucher_applicable_ids = voucherInvoicePackageIds(await readVoucherScope(anyDb, booking.voucher_id));
        if (v.description) {
          const trimmed = v.description.trim();
          if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            const meta = JSON.parse(trimmed);
            sale_name = meta.sale_name || null;
            sale_email = meta.sale_email || null;
          }
        }
      }
    } catch {}
  }

  return {
    id: booking.id,
    payment_expires_at: booking.payment_expires_at || null,
    booking_type: bType,
    items: lines.items,
    user: {
      email_auth: account?.email || '',
      fullname: booking.name || 'Chưa có tên',
      email: booking.email || '',
      phone: booking.phone || '',
      is_active: account?.is_active ?? true
    },
    branch: {
      id: booking.branch_id,
      name: branch?.name || (booking.branch_id ? 'Chi nhánh đã xóa' : 'Chưa có chi nhánh')
    },
    voucher_info: {
      voucher_id: booking.voucher_id,
      voucher_code: booking.voucher_code_snapshot || null,
      voucher_discount_amount: Number(booking.voucher_discount_amount || 0),
      original_total_price: Number(booking.original_total_price || 0),
      scope: voucher_scope,
      applicable_ids: voucher_applicable_ids,
      sale_name,
      sale_email
    },
    booking_details: {
      ticket_count: booking.ticket_count,
      total_price: Number(booking.total_price),
      original_total_price: Number(booking.original_total_price || 0),
      pay_txt_code: booking?.pay_txt_code,
      booking_code: booking?.booking_code,
      confirmed_by_staff_name: confirmedByStaffName,
      checked_in_by_staff_name: checkInLog?.staffFullname || null,
      checked_in_at: booking?.checked_in_at,
      is_used: Boolean(booking?.is_used),
      created_at: booking.created_at,
      updated_at: booking.updated_at,
      // when the order was cancelled / expired / failed (empty for orders closed before migration 0007)
      closed_at: booking.closed_at || null
    },
    // Every money row of the order (reconciliation): amounts, references, what became of each
    payment_rows: moneyRowsForScreen(orderMoneyRows),
    // "Lịch sử đơn": every step of the order, oldest first (no internal ids in the text)
    history: buildOrderHistory({
      booking,
      moneyRows: orderMoneyRows,
      auditLogs: historyLogs,
      emailLogs: orderEmails
    }),
    payment_info: {
      payment_method: booking.payment_method,
      payment_status: booking.payment_status,
      transaction_id: booking.transaction_id,
      paid_at: booking.paid_at,
      expiry_date: booking.expiry_date,
      expired,
      days_left: daysLeft
    },
    tracking: {
      // Orders are placed by the customer on the web: no staff member created them
      created_by_staff_name: null,
      updated_by_staff_name: lastStaffLog?.staffFullname || null,
      updated_action: lastStaffLog?.action || null
    }
  };
}
