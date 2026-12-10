import { and, count, desc, eq, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { logAuditAction } from '../../lib/audit-logger';
import { confirmBookingImpl, type ConfirmStaff } from './confirm-booking';
import { resendBookingEmailImpl } from './resend-booking-email';
import { countOpenUnmatchedTransfersImpl, parseMoneySearch } from './unmatched-transfers';
import { ORDER_MONEY_ISSUES, readRefund, refundText, staffFields } from '../../lib/payment-ledger';
import { formatDateForDb } from '../../lib/date-utils';
import { vnTodayDate } from '../../lib/vn-time';
import { chunk, clampPage, IN_QUERY_CHUNK } from '../../lib/paging';

/**
 * "Đơn cần xử lý": what staff must handle by hand, on one admin page with one red alert.
 *  - Unmatched transfers: payments rows whose issue is 'unmatched' (unmatched-transfers.ts).
 *  - Money of orders not confirmed automatically: payments rows whose issue is late (after the 10 minutes, or the
 *    order was cancelled / expired), insufficient (short), overpaid (more than the price) or duplicate (the order was
 *    already paid). One item per row; it is handled when the row has resolved_at: staff accepted it when confirming
 *    the order, or marked it "Đã xử lý" (for example after a refund). An order that became paid some other way does
 *    NOT settle it: that money still needs a decision (docs/thiet-ke-database-dat-ve.md, D2).
 *    Also wrong_account (migration 0012): the exact price paid the order automatically but went into another account
 *    than the branch's; the row is already matched and only needs "Đã xử lý" with a note.
 *  - Emails that failed: the email_logs rows with status 'failed'; handled when an audit line
 *    'action_item_resolved' points at it, or a later email of the same kind went out (for the same order when the
 *    email is tied to one, else to the same recipient). Open failures show however old they are.
 *
 * In this file, in order: constants, reading the items, the count for the sidebar, the actions.
 */

/** Handled items older than this are not listed (open ones always are). */
const LOOKBACK_DAYS = 60;
/** Most rows read at once (failed emails: per part, see readFailedEmails); far above what a cinema produces in LOOKBACK_DAYS. */
const MAX_SCAN_ROWS = 1000;
const MAX_PAGE_SIZE = 50;
const NOTE_MIN_LENGTH = 3;
const NOTE_MAX_LENGTH = 300;

const RESOLVED_ACTION = 'action_item_resolved';
const EMAIL_ENTITY = 'email_log';

/** The one customer email that can be sent again: the ticket (the codes in OTP / reset emails have expired). */
const RESENDABLE_EMAIL_TYPE = 'booking_confirmation';

type Tables = {
  auditLogs: any;
  bookings: any;
  email_logs: any;
  payments: any;
  branches?: any;
} & Record<string, any>;

const sinceIso = () => new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();

/**
 * Ids per "IN (...)" when the query binds a few other values too (D1 allows only a limited number of bound values).
 * The resolution lookup binds each id twice (number and text), so it takes half of this.
 */
const IN_CHUNK_WITH_FILTERS = IN_QUERY_CHUNK - 10;

function parseJson(text: unknown): any {
  try {
    return typeof text === 'string' && text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

/** The money sent back when the row was closed (money rows only) */
type Refund = { amount: number; at: string; bank_ref: string | null };
type Resolution = { by: string; at: string; note: string; how: string; refund?: Refund | null };

/** Runs one select per piece of `ids` and joins the rows. */
async function selectInChunks<T>(ids: T[], size: number, readPiece: (piece: T[]) => Promise<any[]>) {
  const rows: any[] = [];
  for (const piece of chunk(ids, size)) rows.push(...(await readPiece(piece)));
  return rows;
}

/** The "marked handled" audit lines of the given items, with the given columns */
function readResolutionLines(db: any, tables: Tables, entityType: string, ids: number[], columns: Record<string, any>) {
  return selectInChunks(ids, Math.floor(IN_CHUNK_WITH_FILTERS / 2), (piece) =>
    db
      .select(columns)
      .from(tables.auditLogs)
      .where(
        and(
          eq(tables.auditLogs.action, RESOLVED_ACTION),
          eq(tables.auditLogs.entityType, entityType),
          // logAuditAction stores the id as text ('356'); match both forms so it works whatever the column holds
          inArray(tables.auditLogs.entityId, [...piece, ...piece.map(String)] as any)
        )
      )
  );
}

/** Which items of one kind were marked handled, with who / when / note */
async function readResolutions(db: any, tables: Tables, entityType: string, ids: number[]) {
  const resolved = new Map<number, Resolution>();
  if (ids.length === 0) return resolved;
  const rows = await readResolutionLines(db, tables, entityType, ids, {
    entityId: tables.auditLogs.entityId,
    staffFullname: tables.auditLogs.staffFullname,
    staffEmail: tables.auditLogs.staffEmail,
    createdAt: tables.auditLogs.createdAt,
    newValues: tables.auditLogs.newValues
  });
  for (const row of rows) {
    const extra = parseJson(row.newValues);
    resolved.set(Number(row.entityId), {
      by: row.staffFullname || row.staffEmail || '',
      at: row.createdAt,
      note: String(extra.note || ''),
      how: String(extra.how || 'handled')
    });
  }
  return resolved;
}

/** Only the ids that were marked handled (the sidebar count needs no names or notes) */
async function readResolvedIds(db: any, tables: Tables, entityType: string, ids: number[]) {
  if (ids.length === 0) return new Set<number>();
  const rows = await readResolutionLines(db, tables, entityType, ids, { entityId: tables.auditLogs.entityId });
  return new Set<number>(rows.map((row: any) => Number(row.entityId)));
}

const bookingIdsOf = (rows: any[], key: string) =>
  [...new Set(rows.map((row: any) => Number(row[key])).filter((id: number) => id > 0))] as number[];

/** The orders with the given ids, keyed by id, with the given columns */
async function readBookingsById(db: any, tables: Tables, ids: number[], columns: Record<string, any>) {
  const rows = await selectInChunks(ids, IN_QUERY_CHUNK, (piece) =>
    db.select(columns).from(tables.bookings).where(inArray(tables.bookings.id, piece))
  );
  return new Map<number, any>(rows.map((booking: any) => [Number(booking.id), booking]));
}

const isOutsideBranches = (branchId: unknown, restrictToBranchIds: number[] | null) =>
  restrictToBranchIds !== null && !restrictToBranchIds.includes(Number(branchId));

// ============================================================
// MONEY OF ORDERS NOT CONFIRMED AUTOMATICALLY
// ============================================================

/**
 * One money row of "Đơn cần xử lý" (a payments row whose issue is late / short / too much / duplicate) as the server
 * uses it. The list sends only the fields the screen reads (see toOrderRow).
 */
export interface OrderIssue {
  id: number; // the payments row id
  reason: string; // the old audit action name of the issue (REASON_OF_ISSUE): the screen's labels and colours use it
  reason_label: string;
  /** A short note next to the label, '' when the label says it all (never the code, amounts or reference again) */
  details: string;
  created_at: string;
  booking_id: number;
  pay_txt_code: string;
  /** Searched, not sent: staff may type the code the customer holds */
  booking_code: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  payment_status: string;
  amount_received: number | null;
  amount_needed: number | null;
  bank_ref: string;
  /** The account the money reached, main / virtual account ('' when SePay sent none) */
  receiving_account: string;
  /** When the money came in: the bank time, else when the row was written (a refund is never dated before it) */
  money_at: string | null;
  resolved: Resolution | null;
}

/** payments.issue -> the name the screen knows (the audit action the webhook writes for it) */
const REASON_OF_ISSUE: Record<string, string> = {
  late: 'sepay_late_payment',
  insufficient: 'sepay_insufficient',
  overpaid: 'sepay_overpaid',
  duplicate: 'sepay_duplicate',
  wrong_account: 'sepay_wrong_account'
};

const REASON_LABELS: Record<string, string> = {
  sepay_late_payment: 'Tiền về sau hạn',
  sepay_insufficient: 'Chuyển thiếu tiền',
  sepay_overpaid: 'Chuyển dư tiền',
  sepay_duplicate: 'Chuyển trùng',
  sepay_wrong_account: 'Sai tài khoản chi nhánh'
};

/** Issues whose row note starts with why the webhook left it for staff (a staff note is added after " | ") */
const ISSUES_WITH_REASON_NOTE = ['late', 'wrong_account'];
const STAFF_NOTE_SEPARATOR = ' | ';

/**
 * The row note split into why the money waits (written by the webhook) and the staff member's note (added when the row
 * was closed), so the list shows each once: the reason next to the label, the staff note in the result.
 */
function splitRowNote(row: { issue: string; note: unknown; resolved_at: unknown }) {
  const note = String(row.note || '').trim();
  if (!row.resolved_at) return { reason: note, staff: '' };
  const separator = ISSUES_WITH_REASON_NOTE.includes(row.issue) ? note.indexOf(STAFF_NOTE_SEPARATOR) : -1;
  if (separator < 0) return { reason: '', staff: note };
  return { reason: note.slice(0, separator), staff: note.slice(separator + STAFF_NOTE_SEPARATOR.length) };
}

/** The webhook's reason shortened for the list: the branch account of a wrong-account row, else the reason as it is */
function shortReason(issue: string, reason: string): string {
  if (issue === 'duplicate') return 'đơn đã thanh toán';
  const branchAccount = issue === 'wrong_account' ? reason.match(/khác tài khoản của chi nhánh \(([^)]+)\)/) : null;
  return branchAccount ? `TK chi nhánh: ${branchAccount[1]}` : reason;
}

/** The money rows of "Đơn cần xử lý" a staff member may see: open ones, and those handled in the lookback window */
function orderMoneyConditions(tables: Tables, restrictToBranchIds: number[] | null, onlyOpen: boolean) {
  const payments = tables.payments;
  const conditions: any[] = [inArray(payments.issue, ORDER_MONEY_ISSUES)];
  conditions.push(onlyOpen ? isNull(payments.resolved_at) : or(isNull(payments.resolved_at), gte(payments.resolved_at, sinceIso())));
  if (restrictToBranchIds !== null) conditions.push(inArray(tables.bookings.branch_id, restrictToBranchIds.length ? restrictToBranchIds : [-1]));
  return and(...conditions);
}

async function readOrderIssues(db: any, tables: Tables, restrictToBranchIds: number[] | null): Promise<OrderIssue[]> {
  const payments = tables.payments;
  const rows = await db
    .select({
      id: payments.id,
      issue: payments.issue,
      result: payments.result,
      amount: payments.amount,
      bank_ref: payments.bank_ref,
      note: payments.note,
      staff_name: payments.staff_name,
      resolved_at: payments.resolved_at,
      refund_amount: payments.refund_amount,
      refunded_at: payments.refunded_at,
      refund_bank_ref: payments.refund_bank_ref,
      // the account the money reached (the cinema's own account, admin screens only) and the bank time
      account_number: payments.account_number,
      sub_account: payments.sub_account,
      transfer_at: payments.transfer_at,
      created_at: payments.created_at,
      booking_id: tables.bookings.id,
      payment_status: tables.bookings.payment_status,
      pay_txt_code: tables.bookings.pay_txt_code,
      booking_code: tables.bookings.booking_code,
      name: tables.bookings.name,
      email: tables.bookings.email,
      phone: tables.bookings.phone,
      total_price: tables.bookings.total_price
    })
    .from(payments)
    .innerJoin(tables.bookings, eq(payments.booking_id, tables.bookings.id))
    .where(orderMoneyConditions(tables, restrictToBranchIds, false))
    .orderBy(desc(payments.created_at))
    .limit(MAX_SCAN_ROWS);

  return rows.map((row: any) => {
    const reason = REASON_OF_ISSUE[row.issue] || String(row.issue);
    const note = splitRowNote(row);
    return {
      id: Number(row.id),
      reason,
      reason_label: REASON_LABELS[reason] || reason,
      details: shortReason(row.issue, note.reason),
      created_at: row.created_at,
      booking_id: Number(row.booking_id),
      pay_txt_code: row.pay_txt_code || '',
      booking_code: row.booking_code || '',
      customer_name: row.name || '',
      customer_email: row.email || '',
      customer_phone: row.phone || '',
      payment_status: String(row.payment_status || ''),
      amount_received: row.amount === null || row.amount === undefined ? null : Number(row.amount),
      amount_needed: Number(row.total_price || 0),
      bank_ref: row.bank_ref || '',
      receiving_account: [row.account_number, row.sub_account].filter((value: any) => value && String(value).trim()).join(' / '),
      money_at: row.transfer_at || row.created_at || null,
      resolved: row.resolved_at
        ? {
            by: row.staff_name || '',
            at: row.resolved_at,
            note: note.staff,
            // a wrong-account row is matched from the start: closing it is always "handled"
            how: row.result === 'matched' && row.issue !== 'wrong_account' ? 'confirmed' : 'handled',
            refund: row.refund_amount ? { amount: Number(row.refund_amount), at: row.refunded_at, bank_ref: row.refund_bank_ref || null } : null
          }
        : null
    };
  });
}

/** How many money rows of "Đơn cần xử lý" are still open (no names, notes or amounts read) */
async function countOpenOrderIssues(db: any, tables: Tables, restrictToBranchIds: number[] | null) {
  const [row] = await db
    .select({ total: count() })
    .from(tables.payments)
    .innerJoin(tables.bookings, eq(tables.payments.booking_id, tables.bookings.id))
    .where(orderMoneyConditions(tables, restrictToBranchIds, true));
  return Number(row?.total || 0);
}

/** The fields of an order issue the "Đơn cần xử lý" screen reads */
const toOrderRow = (issue: OrderIssue) => ({
  id: issue.id,
  reason: issue.reason,
  reason_label: issue.reason_label,
  details: issue.details,
  created_at: issue.created_at,
  pay_txt_code: issue.pay_txt_code,
  customer_name: issue.customer_name,
  customer_email: issue.customer_email,
  customer_phone: issue.customer_phone,
  payment_status: issue.payment_status,
  amount_received: issue.amount_received,
  amount_needed: issue.amount_needed,
  bank_ref: issue.bank_ref,
  receiving_account: issue.receiving_account,
  resolved: issue.resolved
});

// ============================================================
// EMAILS THAT FAILED
// ============================================================

/** One failed email as the server uses it. The list sends only the fields the screen reads (see toEmailRow). */
export interface EmailIssue {
  id: number;
  recipient: string;
  email_type: string;
  error_message: string;
  booking_id: number | null;
  created_at: string;
  can_resend: boolean;
  resolved: Resolution | null;
}

/**
 * The failed emails, newest first: those of the lookback window, then the older ones (an open failure always shows;
 * the older ones that turn out handled are dropped by the caller). Each part reads at most MAX_SCAN_ROWS rows.
 * The error text is read only when asked.
 */
async function readFailedEmails(db: any, tables: Tables, since: string, withDetails: boolean): Promise<any[]> {
  const columns: Record<string, any> = {
    id: tables.email_logs.id,
    recipient: tables.email_logs.recipient,
    email_type: tables.email_logs.email_type,
    booking_id: tables.email_logs.booking_id,
    created_at: tables.email_logs.created_at
  };
  if (withDetails) columns.error_message = tables.email_logs.error_message;
  const readPart = (when: any) =>
    db
      .select(columns)
      .from(tables.email_logs)
      .where(and(eq(tables.email_logs.status, 'failed'), when))
      .orderBy(desc(tables.email_logs.created_at))
      .limit(MAX_SCAN_ROWS);
  const recentRows = await readPart(gte(tables.email_logs.created_at, since));
  const olderRows = await readPart(lt(tables.email_logs.created_at, since));
  return [...recentRows, ...olderRows];
}

const orderIdOf = (row: any) => Number(row.booking_id) || 0;

/**
 * What a later successful send is matched on: an email tied to an order matches only the same order (a ticket of
 * another order to the same customer does not settle it); an email tied to no order matches the same recipient.
 */
const sentKeyOf = (row: any) =>
  orderIdOf(row) > 0 ? `order:${orderIdOf(row)}|${row.email_type}` : `to:${row.recipient}|${row.email_type}`;

/**
 * For the given failed emails, the newest successful send per sentKeyOf that is newer than the oldest of them.
 * A sent email tied to an order is also kept under its recipient key: an email tied to no order still matches any
 * later send of the same kind to the same recipient.
 */
async function readLatestSends(db: any, tables: Tables, failed: any[]) {
  const emailLogs = tables.email_logs;
  let oldest = failed[0].created_at;
  for (const row of failed) if (row.created_at < oldest) oldest = row.created_at;

  const sentColumns = {
    recipient: emailLogs.recipient,
    email_type: emailLogs.email_type,
    booking_id: emailLogs.booking_id,
    created_at: emailLogs.created_at
  };
  const readSent = (match: any) =>
    db.select(sentColumns).from(emailLogs).where(and(eq(emailLogs.status, 'sent'), match, gt(emailLogs.created_at, oldest)));

  const recipients = [...new Set(failed.filter((row: any) => orderIdOf(row) === 0).map((row: any) => row.recipient))] as string[];
  const orderIds = [...new Set(failed.map(orderIdOf).filter((id: number) => id > 0))] as number[];
  const sentRows = [
    ...(await selectInChunks(recipients, IN_CHUNK_WITH_FILTERS, (piece) => readSent(inArray(emailLogs.recipient, piece)))),
    ...(await selectInChunks(orderIds, IN_CHUNK_WITH_FILTERS, (piece) => readSent(inArray(emailLogs.booking_id, piece))))
  ];

  const latest = new Map<string, any>();
  const keep = (key: string, sent: any) => {
    const known = latest.get(key);
    if (!known || sent.created_at > known.created_at) latest.set(key, sent);
  };
  for (const sent of sentRows) {
    keep(sentKeyOf(sent), sent);
    if (orderIdOf(sent) > 0) keep(`to:${sent.recipient}|${sent.email_type}`, sent);
  }
  return latest;
}

/**
 * The failed emails a staff member may see, each with the later successful send that settles it (if any).
 * Branch limits: a mail tied to an order follows that order's branch. A mail tied to no order (staff credentials, OTP,
 * password reset) is seen only by the Super Admin.
 */
async function readVisibleFailedEmails(db: any, tables: Tables, restrictToBranchIds: number[] | null, since: string, withDetails: boolean) {
  const failed = await readFailedEmails(db, tables, since, withDetails);
  if (failed.length === 0) return [];

  let visible = failed;
  if (restrictToBranchIds !== null) {
    const bookingById = await readBookingsById(db, tables, bookingIdsOf(failed, 'booking_id'), {
      id: tables.bookings.id,
      branch_id: tables.bookings.branch_id
    });
    visible = failed.filter((row: any) => {
      const booking = bookingById.get(Number(row.booking_id));
      return !!booking && !isOutsideBranches(booking.branch_id, restrictToBranchIds);
    });
  }
  if (visible.length === 0) return [];

  // A later email of the same kind that went out (same order, or same person when tied to no order) settles the failure
  const latestSends = await readLatestSends(db, tables, visible);
  return visible.map((row: any) => {
    const latest = latestSends.get(sentKeyOf(row));
    return { row, laterSuccess: latest && latest.created_at > row.created_at ? latest : undefined };
  });
}

async function readEmailIssues(db: any, tables: Tables, restrictToBranchIds: number[] | null): Promise<EmailIssue[]> {
  const since = sinceIso();
  const visible = await readVisibleFailedEmails(db, tables, restrictToBranchIds, since, true);
  const resolutions = await readResolutions(db, tables, EMAIL_ENTITY, visible.map(({ row }) => Number(row.id)));
  const issues = visible.map(({ row, laterSuccess }) => {
    const bookingId = Number(row.booking_id) || null;
    return {
      id: Number(row.id),
      recipient: row.recipient,
      email_type: row.email_type,
      error_message: row.error_message || '',
      booking_id: bookingId,
      created_at: row.created_at,
      can_resend: row.email_type === RESENDABLE_EMAIL_TYPE && !!bookingId,
      resolved:
        resolutions.get(Number(row.id)) ||
        (laterSuccess ? { by: '', at: laterSuccess.created_at, note: 'Đã gửi lại thành công', how: 'sent_later' } : null)
    };
  });
  // Open failures always show; handled ones only when they failed within the lookback window
  return issues.filter((issue) => !issue.resolved || issue.created_at >= since);
}

/** How many failed emails are still open */
async function countOpenEmailIssues(db: any, tables: Tables, restrictToBranchIds: number[] | null) {
  const visible = await readVisibleFailedEmails(db, tables, restrictToBranchIds, sinceIso(), false);
  const unsettled = visible.filter(({ laterSuccess }) => !laterSuccess).map(({ row }) => Number(row.id));
  const resolvedIds = await readResolvedIds(db, tables, EMAIL_ENTITY, unsettled);
  return unsettled.filter((id) => !resolvedIds.has(id)).length;
}

/** The fields of a failed email the "Đơn cần xử lý" screen reads */
const toEmailRow = (issue: EmailIssue) => ({
  id: issue.id,
  recipient: issue.recipient,
  email_type: issue.email_type,
  error_message: issue.error_message,
  created_at: issue.created_at,
  can_resend: issue.can_resend,
  resolved: issue.resolved
});

// ============================================================
// LISTS AND COUNT
// ============================================================

/** The search text in lower case, trimmed ('' = no search) */
const searchTextOf = (q: unknown) => String(q ?? '').trim().toLowerCase();

/** Whether one of the texts holds the search */
const anyTextHas = (search: string, texts: unknown[]) => texts.some((text) => String(text ?? '').toLowerCase().includes(search));

/**
 * An order item matches by its transfer code (CS…), booking code, customer name, email or phone, bank reference, or an
 * amount typed like "120.000" / "120k" (the money received or the order's price). The rows are already in memory.
 */
export function orderIssueMatches(issue: OrderIssue, q: unknown): boolean {
  const search = searchTextOf(q);
  if (!search) return true;
  const amount = parseMoneySearch(search);
  if (amount !== null && (issue.amount_received === amount || issue.amount_needed === amount)) return true;
  return anyTextHas(search, [
    issue.pay_txt_code,
    issue.booking_code,
    issue.customer_name,
    issue.customer_email,
    issue.customer_phone,
    issue.bank_ref
  ]);
}

/** A failed email matches by its recipient */
export function emailIssueMatches(issue: EmailIssue, q: unknown): boolean {
  const search = searchTextOf(q);
  return !search || anyTextHas(search, [issue.recipient]);
}

function page<T>(items: T[], args: { page?: number; pageSize?: number }) {
  const { page: pageNo, pageSize } = clampPage(args.page, args.pageSize, { maxPageSize: MAX_PAGE_SIZE });
  return { items: items.slice((pageNo - 1) * pageSize, pageNo * pageSize), total: items.length, page: pageNo, pageSize };
}

export async function listOrderIssuesImpl(
  db: any,
  tables: Tables,
  args: { status?: string; q?: string; page?: number; pageSize?: number },
  restrictToBranchIds: number[] | null
) {
  const wantDone = args.status === 'done';
  const issues = (await readOrderIssues(db, tables, restrictToBranchIds)).filter(
    (issue) => !!issue.resolved === wantDone && orderIssueMatches(issue, args.q)
  );
  const result = page(issues, args);
  return { status: 200, ...result, items: result.items.map(toOrderRow) };
}

export async function listEmailIssuesImpl(
  db: any,
  tables: Tables,
  args: { status?: string; q?: string; page?: number; pageSize?: number },
  restrictToBranchIds: number[] | null
) {
  const wantDone = args.status === 'done';
  const issues = (await readEmailIssues(db, tables, restrictToBranchIds)).filter(
    (issue) => !!issue.resolved === wantDone && emailIssueMatches(issue, args.q)
  );
  const result = page(issues, args);
  return { status: 200, ...result, items: result.items.map(toEmailRow) };
}

/**
 * The numbers behind the red alert in the admin sidebar (asked every minute). Reads only ids, states and branches,
 * never the notes, the error texts or whole rows.
 */
export async function countActionItemsImpl(db: any, tables: Tables, restrictToBranchIds: number[] | null) {
  // only the transfers into an account of the staff member's branches (B36)
  const unmatched = (await countOpenUnmatchedTransfersImpl(db, tables as any, restrictToBranchIds)).open_count;
  const orders = await countOpenOrderIssues(db, tables, restrictToBranchIds);
  const emails = await countOpenEmailIssues(db, tables, restrictToBranchIds);
  return { status: 200, unmatched, orders, emails, total: unmatched + orders + emails };
}

// ============================================================
// ACTIONS
// ============================================================

async function markResolved(
  db: any,
  tables: Tables,
  entityType: string,
  id: number,
  staff: ConfirmStaff,
  note: string,
  how: string
) {
  await logAuditAction(
    db,
    tables.auditLogs,
    RESOLVED_ACTION,
    entityType,
    id,
    `Đã xử lý (${how}): ${note}`,
    staff.id as number,
    staff.email || '',
    staff.fullname || '',
    undefined,
    JSON.stringify({ note, how })
  );
}

const checkNote = (note: unknown) => {
  const text = String(note || '').trim();
  if (text.length < NOTE_MIN_LENGTH) return { error: 'Vui lòng ghi chú cách đã xử lý (ít nhất 3 ký tự).' };
  if (text.length > NOTE_MAX_LENGTH) return { error: 'Ghi chú tối đa 300 ký tự.' };
  return { text };
};

/** One open money row of "Đơn cần xử lý" the staff member may act on, or an error reply */
async function readOpenOrderMoney(db: any, tables: Tables, id: number, restrictToBranchIds: number[] | null) {
  const issue = (await readOrderIssues(db, tables, restrictToBranchIds)).find((item) => item.id === Number(id));
  if (!issue) return { error: { status: 404, message: 'Không tìm thấy mục cần xử lý.' } };
  if (issue.resolved) return { error: { status: 409, message: 'Mục này đã được xử lý.' } };
  return { issue };
}

/** "Đã xử lý" on an order's money (with the refund, when money went back) or an email, with the staff member's note */
export async function resolveActionItemImpl(
  db: any,
  tables: Tables,
  args: { kind: 'order' | 'email'; id: number; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null
) {
  const note = checkNote(args.note);
  if (note.error) return { status: 400, message: note.error };

  if (args.kind === 'email') {
    const issue = (await readEmailIssues(db, tables, restrictToBranchIds)).find((item) => item.id === Number(args.id));
    if (!issue) return { status: 404, message: 'Không tìm thấy mục cần xử lý.' };
    if (issue.resolved) return { status: 409, message: 'Mục này đã được xử lý.' };
    await markResolved(db, tables, EMAIL_ENTITY, issue.id, staff, note.text as string, 'handled');
    return { status: 200, message: 'Đã đánh dấu đã xử lý.' };
  }

  const found = await readOpenOrderMoney(db, tables, args.id, restrictToBranchIds);
  if (found.error) return found.error;
  // never more than the money, never dated before the day it came in (as in "Chuyển khoản chưa khớp")
  const refund = readRefund(args.refund, found.issue.amount_received, vnTodayDate(), found.issue.money_at);
  if ('error' in refund) return { status: 400, message: refund.error };
  // Money into another account than the branch's already paid the order in full: a refund would unbalance the books
  if (found.issue.reason === REASON_OF_ISSUE.wrong_account && refund.fields.refund_amount) {
    return { status: 400, message: 'Khoản này đã nhận cho đơn, không ghi tiền hoàn.' };
  }
  const refundLine = refundText(refund.fields);
  // The note goes after the reason already there (a late payment keeps why it was late); the result stays: the money
  // was not accepted
  const payments = tables.payments;
  const changed = await db
    .update(payments)
    .set({
      note: sql`coalesce(${payments.note} || ' | ', '') || ${note.text}`,
      ...refund.fields,
      ...staffFields(staff, formatDateForDb(new Date()))
    })
    .where(and(eq(payments.id, found.issue.id), isNull(payments.resolved_at)))
    .returning({ id: payments.id });
  if (!Array.isArray(changed) || changed.length === 0) return { status: 409, message: 'Mục này đã được xử lý.' };
  await logAuditAction(
    db,
    tables.auditLogs,
    RESOLVED_ACTION,
    'payment',
    found.issue.id,
    `Đã xử lý (${found.issue.reason_label}, đơn ${found.issue.pay_txt_code}): ${note.text}${refundLine ? '; ' + refundLine : ''}`,
    staff.id as number,
    staff.email || '',
    staff.fullname || '',
    undefined,
    JSON.stringify({ note: note.text, how: 'handled', booking_id: found.issue.booking_id, ...refund.fields })
  );
  return { status: 200, message: 'Đã đánh dấu đã xử lý.' };
}

/**
 * "Xác nhận vé" on an order's money: the manual confirmation that accepts exactly this money row (not the order's
 * other money, which stays for its own decision), with the staff member's note (required) and, for a transfer of too
 * much, the part sent back (checked by confirmBookingImpl).
 */
export async function confirmOrderIssueImpl(
  db: any,
  tables: Tables,
  args: { id: number; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getBookingEmailHtml?: (data: any) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const found = await readOpenOrderMoney(db, tables, args.id, restrictToBranchIds);
  if (found.error) return found.error;
  const issue = found.issue;
  if (issue.payment_status.toLowerCase() === 'paid') {
    return { status: 409, message: 'Đơn đã thanh toán. Hãy kiểm tra và đánh dấu đã xử lý (ví dụ sau khi hoàn tiền phần chuyển trùng).' };
  }
  const confirmed: any = await confirmBookingImpl(
    db,
    tables,
    {
      payment_id: issue.booking_id,
      payment_status: 'paid',
      transaction_id: issue.bank_ref || undefined,
      payment_ids: [issue.id],
      note: args.note,
      refund: args.refund
    },
    staff,
    restrictToBranchIds,
    sendMailFn,
    getBookingEmailHtml,
    context
  );
  if (confirmed?.status !== 200) return { status: confirmed?.status || 500, message: confirmed?.message || 'Không xác nhận được đơn.' };
  return { status: 200, message: `Đã xác nhận vé cho đơn ${issue.pay_txt_code}.`, voucher_slot_unavailable: confirmed?.voucher_slot_unavailable === true };
}

/** "Gửi lại mail vé" on a failed ticket email */
export async function resendEmailIssueImpl(
  db: any,
  tables: Tables,
  args: { id: number },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getBookingEmailHtml?: (data: any) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const issue = (await readEmailIssues(db, tables, restrictToBranchIds)).find((item) => item.id === Number(args.id));
  if (!issue) return { status: 404, message: 'Không tìm thấy mục cần xử lý.' };
  if (!issue.can_resend) return { status: 400, message: 'Loại email này không gửi lại được. Hãy đánh dấu đã xử lý.' };
  const resent: any = await resendBookingEmailImpl(
    db,
    tables,
    { booking_id: issue.booking_id },
    staff as any,
    restrictToBranchIds,
    sendMailFn,
    getBookingEmailHtml,
    context
  );
  if (resent?.status !== 200) return { status: resent?.status || 500, message: resent?.message || 'Không gửi lại được email.' };
  await markResolved(db, tables, EMAIL_ENTITY, issue.id, staff, 'Đã gửi lại email vé', 'resent');
  return { status: 200, message: 'Đã gửi lại email vé.' };
}
