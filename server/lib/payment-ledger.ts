import { and, eq, getTableColumns, getTableName, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { formatDateForDb } from './date-utils';
import { vnTodayDate } from './vn-time';

/**
 * The money ledger (table payments, migrations 0007 and 0008): one row for every transfer SePay reports and every
 * manual confirmation, so "which money did this order receive" is one query (docs/thiet-ke-database-dat-ve.md).
 *
 * Payment rule: an order is paid automatically only by ONE transfer of EXACTLY its price inside its 10 minutes (bank
 * time). Short (insufficient), too much (overpaid), late, or for an order already paid (duplicate): never paid
 * automatically and never added up; the row waits for staff, who confirm by hand or refund. `issue` keeps why a row
 * needed staff and never changes; `result` is where it stands now (it becomes 'matched' when staff accept it).
 * The exact price into another account than the branch's still pays the order, but its row (issue wrong_account)
 * waits in "Đơn cần xử lý" until marked handled. Every staff decision on money carries a note (readStaffNote).
 *
 * The row of a payment that makes an order paid is written IN THE SAME BATCH as the order's status change
 * (ledgerStatementsOnPaid, used by updatePaymentImpl): an order is never paid without its row, and a row is never
 * matched for an order that did not become paid. The statements only act when the order really became paid by that
 * batch (paidByThisBatch). The rows of the other SePay reports change no order (sepayRowStatement).
 * Staff decisions that change no order (set aside, handled) are written by their screens (unmatched-transfers.ts,
 * action-items.ts). When the payments table is not passed (old tests) nothing is written.
 *
 * In this file, in order: types and constants, the fields of a SePay report, the batch statements for a paid order,
 * the rows of the other SePay reports, refunds, reading an order's money.
 */

// ==================== TYPES AND CONSTANTS ====================

/** Where a row stands now (the CHECK of the table) */
export type PaymentResult = 'matched' | 'insufficient' | 'overpaid' | 'late' | 'duplicate' | 'unmatched' | 'ignored';
/**
 * Why a row needed staff (payments.issue); never changed after the row is written. wrong_account (migration 0012):
 * the transfer paid the order automatically (result matched) but went into another account than the branch's.
 */
export type PaymentIssue = 'insufficient' | 'overpaid' | 'late' | 'duplicate' | 'unmatched' | 'wrong_account';

/** Money of an order that did not pay it automatically and that staff may accept when they confirm the order */
export const ACCEPTABLE_RESULTS: PaymentResult[] = ['late', 'insufficient', 'overpaid'];
/** The issues listed in "Đơn cần xử lý" (one item per row) */
export const ORDER_MONEY_ISSUES: PaymentIssue[] = ['late', 'insufficient', 'overpaid', 'duplicate', 'wrong_account'];

/** The note every staff decision on money must carry (confirm, cancel, assign, set aside, handled) */
export const STAFF_NOTE_MIN_LENGTH = 3;
export const STAFF_NOTE_MAX_LENGTH = 300;

/** The note on the row of a 0đ order */
export const FREE_ORDER_NOTE = 'Đơn 0đ (voucher 100%)';

const CONTENT_MAX_LENGTH = 500;
const BANK_REF_MAX_LENGTH = 100;

type LedgerTables = { payments?: any; bookings?: any } & Record<string, any>;

export interface LedgerStaff {
  id?: number;
  email?: string;
  fullname?: string;
}

/**
 * How the money of an order that becomes paid is written (passed to updatePaymentImpl).
 * sepay.issue: 'wrong_account' when the money went into another account than the branch's (the row then also waits
 * in "Đơn cần xử lý"), else none.
 * staff.accept: the ids of the rows the staff member accepts. Missing = every acceptable row of the order not yet
 * handled (the admin before step 2); [] = none (the confirmation itself becomes a 'manual' row).
 * staff.note: the staff member's note, added after the note already on each accepted row (or the note of the manual
 * row). staff.refund: the part of a too-much transfer sent back, stored on the accepted row.
 */
export type LedgerOnPaid =
  | { kind: 'sepay'; body: any; note?: string | null; issue?: PaymentIssue | null }
  | {
      kind: 'staff';
      staff: LedgerStaff;
      transaction_ref?: string | null;
      accept?: number[];
      note?: string | null;
      refund?: Partial<RefundFields>;
    }
  | { kind: 'free' };

// ==================== TRANSFER FIELDS ====================

const textOrNull = (value: unknown, maxLength = 200): string | null =>
  value === undefined || value === null || String(value).trim() === '' ? null : String(value).trim().slice(0, maxLength);

/** SePay's transactionDate ("2026-11-26 14:02:37", Vietnam time) as ISO UTC, or null when it cannot be read */
export function bankTimeIso(transactionDate: unknown): string | null {
  const match = String(transactionDate || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const time = new Date(Date.UTC(year, month - 1, day, hour - 7, minute, second));
  return isNaN(time.getTime()) ? null : formatDateForDb(time);
}

/** The ledger columns of one SePay report */
export function transferFieldsOf(body: any) {
  const amount = Number(body?.transferAmount);
  return {
    sepay_id: textOrNull(body?.id),
    // the same reference the webhook writes on the order and in its audit lines: referenceCode, else the description
    bank_ref: textOrNull(body?.referenceCode || body?.description || body?.id, BANK_REF_MAX_LENGTH),
    gateway: textOrNull(body?.gateway),
    account_number: textOrNull(body?.accountNumber),
    sub_account: textOrNull(body?.subAccount),
    amount: Number.isFinite(amount) ? Math.round(amount) : 0,
    content: textOrNull(body?.content || body?.description, CONTENT_MAX_LENGTH),
    transfer_at: bankTimeIso(body?.transactionDate)
  };
}

/** Who decided and when, on a row a staff member settles */
export const staffFields = (staff: LedgerStaff, now: string) => ({
  staff_id: staff.id ?? null,
  staff_name: staff.fullname || staff.email || null,
  resolved_at: now
});

/** The note of a staff decision on money, trimmed, or the error shown when it is too short or too long */
export function readStaffNote(value: unknown): { text: string } | { error: string } {
  const text = String(value ?? '').trim();
  if (text.length < STAFF_NOTE_MIN_LENGTH) return { error: `Vui lòng ghi chú lý do (ít nhất ${STAFF_NOTE_MIN_LENGTH} ký tự).` };
  if (text.length > STAFF_NOTE_MAX_LENGTH) return { error: `Ghi chú tối đa ${STAFF_NOTE_MAX_LENGTH} ký tự.` };
  return { text };
}

const wholeDong = (value: unknown) => Math.round(Number(value) || 0);

// ==================== BATCH STATEMENTS FOR A PAID ORDER ====================

/**
 * True only when the order is paid AND its updated_at is the time this batch wrote: the status change of the same
 * batch won. When another request paid or closed it first, the change wrote nothing and neither do these statements.
 */
function paidByThisBatch(tables: LedgerTables, bookingId: number, marker: string): SQL {
  const bookings = tables.bookings;
  return sql`exists (select 1 from ${bookings} where ${bookings.id} = ${bookingId} and lower(${bookings.payment_status}) = 'paid' and ${bookings.updated_at} = ${marker})`;
}

/**
 * INSERT INTO payments (every column) SELECT <values> WHERE <condition>, optionally skipping a SePay id already
 * stored. Built with drizzle's insert().select() so it can go in a D1 batch (a raw db.run() cannot). drizzle lists
 * every column of the table in schema order, so the SELECT gives one value per column (id NULL = next id).
 */
function insertWhen(db: any, tables: LedgerTables, values: Record<string, unknown>, condition: SQL, skipKnownSepayId: boolean) {
  const payments = tables.payments;
  const list = sql.join(
    Object.keys(getTableColumns(payments)).map((key) => sql`${values[key] ?? null}`),
    sql`, `
  );
  const insert = db.insert(payments).select(sql`select ${list} where ${condition}`);
  return skipKnownSepayId ? insert.onConflictDoNothing({ target: payments.sepay_id }) : insert;
}

/**
 * The rows a staff confirmation may accept for an order: its own money that did not pay it (late, short, too much)
 * and, when assigning, a transfer that matched no order. Never a row already handled.
 */
export function acceptableRowsCondition(payments: any, bookingId: number): SQL {
  return and(
    isNull(payments.resolved_at),
    or(
      and(eq(payments.booking_id, bookingId), inArray(payments.result, ACCEPTABLE_RESULTS)),
      and(isNull(payments.booking_id), eq(payments.result, 'unmatched'))
    )
  ) as SQL;
}

/**
 * Added to the order's change to paid when a staff member accepts chosen rows: every chosen row must still be
 * acceptable, so two staff members can never accept (or assign) the same money for two orders. When one was taken
 * meanwhile the order is not paid at all.
 */
export function chosenRowsStillOpenGuard(tables: LedgerTables, bookingId: number, ids: number[]): SQL {
  const payments = tables.payments;
  return sql`(select count(*) from ${payments} where ${inArray(payments.id, ids)} and ${acceptableRowsCondition(payments, bookingId)}) = ${ids.length}`;
}

/**
 * The statements that write the money of an order inside the batch that makes it paid. `marker` is the updated_at
 * the status change writes. Empty when the payments table is not passed.
 *  - sepay: the transfer that paid it, matched (the warning of another receiving account in the note).
 *  - staff: the accepted rows become the order's, matched, with the staff member (see LedgerOnPaid for `accept`).
 *    When the order then has no matched row, the confirmation itself is the row: source 'manual', the order's price,
 *    the reference typed.
 *  - free: a 0đ order, source 'free', amount 0.
 */
export function ledgerStatementsOnPaid(
  db: any,
  tables: LedgerTables,
  ledger: LedgerOnPaid,
  order: { id: number; total_price: unknown; marker: string }
): any[] {
  const payments = tables.payments;
  if (!payments || !tables.bookings) return [];
  const paid = paidByThisBatch(tables, order.id, order.marker);
  const now = order.marker;

  if (ledger.kind === 'sepay') {
    const values = {
      ...transferFieldsOf(ledger.body),
      booking_id: order.id,
      source: 'sepay',
      result: 'matched',
      issue: ledger.issue ?? null,
      note: ledger.note ? String(ledger.note).slice(0, CONTENT_MAX_LENGTH) : null,
      created_at: now
    };
    return [insertWhen(db, tables, values, paid, true)];
  }

  if (ledger.kind === 'free') {
    const values = { booking_id: order.id, source: 'free', amount: 0, result: 'matched', note: FREE_ORDER_NOTE, created_at: now };
    return [insertWhen(db, tables, values, paid, false)];
  }

  const accepted = { booking_id: order.id, result: 'matched', ...staffFields(ledger.staff, now) };
  const staffNote = ledger.note ? String(ledger.note).slice(0, CONTENT_MAX_LENGTH) : null;
  const statements: any[] = [];
  const which =
    ledger.accept === undefined
      ? and(eq(payments.booking_id, order.id), inArray(payments.result, ACCEPTABLE_RESULTS), isNull(payments.resolved_at))
      : ledger.accept.length > 0
        ? and(inArray(payments.id, ledger.accept), acceptableRowsCondition(payments, order.id))
        : null;
  if (which) {
    // The staff note goes after the reason already on the row (a late payment keeps why it was late)
    const changes = {
      ...accepted,
      ...(staffNote ? { note: sql`coalesce(${payments.note} || ' | ', '') || ${staffNote}` } : {}),
      ...(ledger.refund || {})
    };
    statements.push(db.update(payments).set(changes).where(and(which, paid)));
  }

  const noMatchedRowYet = sql`not exists (select 1 from ${payments} where ${payments.booking_id} = ${order.id} and ${payments.result} = 'matched')`;
  const manual = {
    ...accepted,
    note: staffNote,
    source: 'manual',
    bank_ref: textOrNull(ledger.transaction_ref, BANK_REF_MAX_LENGTH),
    amount: wholeDong(order.total_price),
    created_at: now
  };
  statements.push(insertWhen(db, tables, manual, sql`${paid} and ${noMatchedRowYet}`, false));
  return statements;
}

// ==================== ROWS OF THE OTHER SEPAY REPORTS ====================

/**
 * The insert of one SePay report that changes no order (short, too much, late, duplicate, unmatched). Its result is
 * also its issue. The SePay id is unique: the same report sent twice is stored once (the first one wins).
 */
export function sepayRowStatement(
  db: any,
  tables: LedgerTables,
  body: any,
  outcome: { booking_id: number | null; result: PaymentIssue; note?: string | null }
) {
  return db
    .insert(tables.payments)
    .values({
      ...transferFieldsOf(body),
      booking_id: outcome.booking_id,
      source: 'sepay',
      result: outcome.result,
      issue: outcome.result,
      note: outcome.note ? String(outcome.note).slice(0, CONTENT_MAX_LENGTH) : null,
      created_at: formatDateForDb(new Date())
    })
    .onConflictDoNothing({ target: tables.payments.sepay_id });
}

/** Writes the row of a SePay report that changes no order; a failure is logged and never stops the webhook */
export async function recordSePayTransfer(
  db: any,
  tables: LedgerTables,
  body: any,
  outcome: { booking_id: number | null; result: PaymentIssue; note?: string | null }
) {
  if (!tables.payments) return;
  try {
    await sepayRowStatement(db, tables, body, outcome);
  } catch (error) {
    console.error('[PaymentLedger] Record SePay transfer error:', error);
  }
}

// ==================== REFUNDS ====================

/** Longest bank reference of a refund */
const REFUND_REF_MAX_LENGTH = 100;

export type RefundFields = { refund_amount: number; refunded_at: string; refund_bank_ref: string | null };

const isCalendarDate = (text: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/**
 * A refund amount as typed: whole đồng, either digits only ("50000") or groups of exactly 3 digits after a dot, comma
 * or space ("50.000", "1,250,000"). Anything else (a decimal like 50000.5, "5.00", text) is refused: removing every dot
 * used to turn 50000.5 into 500005.
 */
function readRefundAmount(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : String(value ?? '').trim();
  if (!/^\d+$/.test(text) && !/^\d{1,3}([., ]\d{3})+$/.test(text)) return null;
  const amount = Number(text.replace(/[., ]/g, ''));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/**
 * Why a refund date cannot be used for money received at `moneyAt` (an ISO time: the bank time, else when the row was
 * written): a refund is never dated before the Vietnam day the money came in. Null = the date is fine (or unknown).
 */
export function refundDateProblem(refundedAt: string | null | undefined, moneyAt: string | null | undefined): string | null {
  if (!refundedAt || !moneyAt) return null;
  const received = new Date(moneyAt);
  if (Number.isNaN(received.getTime())) return null;
  const receivedDay = vnTodayDate(received);
  if (refundedAt >= receivedDay) return null;
  const [year, month, day] = receivedDay.split('-');
  return `Ngày hoàn không được trước ngày nhận tiền (${day}/${month}/${year}).`;
}

/**
 * The refund a staff member records when closing a money row ("Đã xử lý", "Bỏ qua"), from the form fields
 * refund_amount, refunded_at (Vietnam date yyyy-mm-dd, default today) and refund_bank_ref. No amount and no other
 * field = no refund (empty fields). The refund is a whole positive amount, never more than the money of the row (when
 * its amount is known), never dated after today nor before the day the money came in (moneyAt, when known).
 */
export function readRefund(
  input: any,
  rowAmount: number | null,
  today: string,
  moneyAt: string | null = null
): { fields: Partial<RefundFields> } | { error: string } {
  const rawAmount = String(input?.refund_amount ?? '').trim();
  const rawDate = String(input?.refunded_at ?? '').trim();
  const rawRef = String(input?.refund_bank_ref ?? '').trim();
  if (!rawAmount) return rawDate || rawRef ? { error: 'Vui lòng nhập số tiền đã hoàn.' } : { fields: {} };

  const amount = readRefundAmount(input?.refund_amount);
  if (amount === null) return { error: 'Số tiền hoàn phải là số nguyên lớn hơn 0.' };
  if (rowAmount !== null && amount > rowAmount) {
    return { error: `Số tiền hoàn không được lớn hơn số tiền đã nhận (${rowAmount.toLocaleString('vi-VN')} ₫).` };
  }
  const refundedAt = rawDate || today;
  if (!isCalendarDate(refundedAt)) return { error: 'Ngày hoàn không hợp lệ.' };
  if (refundedAt > today) return { error: 'Ngày hoàn không được sau hôm nay.' };
  const tooEarly = refundDateProblem(refundedAt, moneyAt);
  if (tooEarly) return { error: tooEarly };
  if (rawRef.length > REFUND_REF_MAX_LENGTH) return { error: `Mã giao dịch hoàn tối đa ${REFUND_REF_MAX_LENGTH} ký tự.` };
  return { fields: { refund_amount: amount, refunded_at: refundedAt, refund_bank_ref: rawRef || null } };
}

/** One line for audit logs and notes: "hoàn 50.000 ₫ ngày 2026-12-01 (mã FT123)", or '' without a refund */
export function refundText(fields: Partial<RefundFields>): string {
  if (!fields.refund_amount) return '';
  const ref = fields.refund_bank_ref ? ` (mã ${fields.refund_bank_ref})` : '';
  return `hoàn ${fields.refund_amount.toLocaleString('vi-VN')} ₫ ngày ${fields.refunded_at}${ref}`;
}

// ==================== READING AN ORDER'S MONEY ====================

/**
 * Plain SQL names for the sub-selects below. A query on bookings alone prints its columns without the table name, so
 * ${bookings.id} inside "select ... from payments" would become "id" and read payments.id instead (the customer's
 * orders never showed "money received, awaiting confirmation"). The order's id is written with its table name and the
 * payments of the sub-select get their own alias.
 */
function moneyNames(tables: { bookings: any; payments: any }) {
  return {
    order_id: sql.raw(`"${getTableName(tables.bookings)}"."id"`),
    money: sql.raw('"order_money"'),
    money_from: sql.raw(`"${getTableName(tables.payments)}" "order_money"`)
  };
}

/**
 * The bank reference shown for an order (transactions list and detail, ticket check, the customer's orders): the
 * reference of its matched money, else of its newest money still waiting for staff. Replaces bookings.transaction_id.
 */
export function orderBankRefSql(tables: { bookings: any; payments: any }): SQL<string | null> {
  const { order_id, money, money_from } = moneyNames(tables);
  return sql<string | null>`coalesce(
    (select ${money}.bank_ref from ${money_from} where ${money}.booking_id = ${order_id}
       and ${money}.result = 'matched' and ${money}.bank_ref is not null order by ${money}.id limit 1),
    (select ${money}.bank_ref from ${money_from} where ${money}.booking_id = ${order_id}
       and ${money}.result in ('late', 'insufficient', 'overpaid') and ${money}.resolved_at is null
       and ${money}.bank_ref is not null order by ${money}.id desc limit 1)
  )`;
}

/**
 * True for an order that has money still waiting for staff (late, short or too much, not handled). A closed order with
 * such money is shown to the customer as "money received, awaiting confirmation".
 */
export function orderHasWaitingMoneySql(tables: { bookings: any; payments: any }): SQL<number> {
  const { order_id, money, money_from } = moneyNames(tables);
  return sql<number>`exists (select 1 from ${money_from} where ${money}.booking_id = ${order_id}
    and ${money}.result in ('late', 'insufficient', 'overpaid') and ${money}.resolved_at is null)`;
}

/** orderHasWaitingMoneySql for one order: 1 or 0 (0 when the payments table is not passed) */
export async function hasWaitingMoney(db: any, tables: { payments?: any }, bookingId: number): Promise<number> {
  if (!tables.payments) return 0;
  const payments = tables.payments;
  const rows = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.booking_id, bookingId), inArray(payments.result, ACCEPTABLE_RESULTS), isNull(payments.resolved_at)))
    .limit(1);
  return Array.isArray(rows) && rows.length > 0 ? 1 : 0;
}

/** Every money row of one order, oldest first (transaction detail, ticket check) */
export async function loadOrderPayments(db: any, tables: { payments?: any }, bookingId: number) {
  if (!tables.payments) return [];
  const payments = tables.payments;
  return db
    .select({
      id: payments.id,
      source: payments.source,
      amount: payments.amount,
      bank_ref: payments.bank_ref,
      gateway: payments.gateway,
      account_number: payments.account_number,
      content: payments.content,
      transfer_at: payments.transfer_at,
      result: payments.result,
      issue: payments.issue,
      note: payments.note,
      staff_name: payments.staff_name,
      resolved_at: payments.resolved_at,
      refund_amount: payments.refund_amount,
      refunded_at: payments.refunded_at,
      refund_bank_ref: payments.refund_bank_ref,
      created_at: payments.created_at
    })
    .from(payments)
    .where(eq(payments.booking_id, bookingId))
    .orderBy(payments.id);
}
