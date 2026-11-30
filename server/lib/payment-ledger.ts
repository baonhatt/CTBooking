import { and, eq, getTableColumns, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { formatDateForDb } from './date-utils';

/**
 * The money ledger (table payments, migration 0007): one row for every transfer SePay reports and every manual
 * confirmation, so "which money did this order receive" is one query (docs/thiet-ke-database-dat-ve.md, step 1).
 *
 * Payment rule: an order is paid automatically only by ONE transfer of EXACTLY its price inside its 10 minutes (bank
 * time). Short (insufficient), too much (overpaid), late, or for an order already paid (duplicate): never paid
 * automatically and never added up; the row waits for staff, who confirm by hand or refund.
 *
 * Two kinds of writes:
 *  - The row of a payment that makes an order paid is written IN THE SAME BATCH as the order's status change
 *    (ledgerStatementsOnPaid, used by updatePaymentImpl): an order is never paid without its row, and a row is never
 *    matched for an order that did not become paid. The statements only act when the order really became paid by
 *    that batch (paidByThisBatch).
 *  - Every other row (short, too much, late, duplicate, unmatched, set aside, handled) changes no order: it is written
 *    on its own and a failure there never stops the caller.
 * When the payments table is not passed (old tests, code before the migration) nothing is written.
 *
 * In this file, in order: types and constants, the fields of a SePay report, the batch statements for a paid order,
 * the rows that change no order.
 */

// ==================== TYPES AND CONSTANTS ====================

/** What a row can end as (the CHECK of the table) */
export type PaymentResult = 'matched' | 'insufficient' | 'overpaid' | 'late' | 'duplicate' | 'unmatched' | 'ignored';

/** Results a staff confirmation turns into 'matched': money of this order that did not pay it automatically */
const ACCEPTABLE_RESULTS: PaymentResult[] = ['late', 'insufficient', 'overpaid'];
/** Results a staff member can mark as handled ("Đã xử lý", for example after a refund) */
const HANDLED_RESULTS: PaymentResult[] = ['late', 'insufficient', 'overpaid', 'duplicate'];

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

/** The transfer as the unmatched_transfers table keeps it (for assigning one to an order) */
export interface StoredTransfer {
  sepay_id?: string | null;
  amount?: number | null;
  content?: string | null;
  bank_ref?: string | null;
  transfer_at?: string | null;
}

/** How the money of an order that becomes paid is written (passed to updatePaymentImpl) */
export type LedgerOnPaid =
  | { kind: 'sepay'; body: any; note?: string | null }
  | { kind: 'staff'; staff: LedgerStaff; transaction_ref?: string | null; transfer?: StoredTransfer }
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

const staffFields = (staff: LedgerStaff, now: string) => ({
  staff_id: staff.id ?? null,
  staff_name: staff.fullname || staff.email || null,
  resolved_at: now
});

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
 * The statements that write the money of an order inside the batch that makes it paid. `marker` is the updated_at
 * the status change writes. Empty when the payments table is not passed.
 *  - sepay: the transfer that paid it, matched (the warning of another receiving account in the note).
 *  - staff with a transfer (assigning an unmatched one): that transfer's row now belongs to the order, matched; a
 *    transfer saved before the ledger existed (no row) is written now.
 *  - staff without: the order's money that did not pay it automatically (late, short, too much) and is not handled
 *    yet is accepted, matched (ALL such rows: staff cannot pick one row before step 2); when there is none, the
 *    confirmation itself is the row: source 'manual', the order's price, the reference typed.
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
  const transfer = ledger.transfer;
  if (transfer) {
    const sepayId = transfer.sepay_id ? String(transfer.sepay_id) : null;
    const values = {
      ...accepted,
      source: 'sepay',
      sepay_id: sepayId,
      bank_ref: transfer.bank_ref || null,
      amount: wholeDong(transfer.amount),
      content: transfer.content || null,
      transfer_at: bankTimeIso(transfer.transfer_at),
      created_at: now
    };
    if (!sepayId) return [insertWhen(db, tables, values, paid, false)];
    return [
      db.update(payments).set(accepted).where(and(eq(payments.sepay_id, sepayId), paid)),
      insertWhen(db, tables, values, paid, true)
    ];
  }

  const noMatchedRowYet = sql`not exists (select 1 from ${payments} where ${payments.booking_id} = ${order.id} and ${payments.result} = 'matched')`;
  const manual = {
    ...accepted,
    source: 'manual',
    bank_ref: textOrNull(ledger.transaction_ref, BANK_REF_MAX_LENGTH),
    amount: wholeDong(order.total_price),
    created_at: now
  };
  return [
    db
      .update(payments)
      .set(accepted)
      // only money still waiting for staff: a row already marked "Đã xử lý" (for example refunded) stays as it is
      .where(
        and(eq(payments.booking_id, order.id), inArray(payments.result, ACCEPTABLE_RESULTS), isNull(payments.resolved_at), paid)
      ),
    insertWhen(db, tables, manual, sql`${paid} and ${noMatchedRowYet}`, false)
  ];
}

// ==================== ROWS THAT CHANGE NO ORDER ====================

async function safely(label: string, work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    console.error(`[PaymentLedger] ${label} error:`, error);
  }
}

/** The insert of one SePay report that changes no order (short, too much, late, duplicate, unmatched) */
export function sepayRowStatement(
  db: any,
  tables: LedgerTables,
  body: any,
  outcome: { booking_id: number | null; result: PaymentResult; note?: string | null }
) {
  return db
    .insert(tables.payments)
    .values({
      ...transferFieldsOf(body),
      booking_id: outcome.booking_id,
      source: 'sepay',
      result: outcome.result,
      note: outcome.note ? String(outcome.note).slice(0, CONTENT_MAX_LENGTH) : null,
      created_at: formatDateForDb(new Date())
    })
    .onConflictDoNothing({ target: tables.payments.sepay_id });
}

/**
 * One row for a SePay report that did not pay an order. The SePay id is unique: the same report sent twice is stored
 * once (the first one wins).
 */
export async function recordSePayTransfer(
  db: any,
  tables: LedgerTables,
  body: any,
  outcome: { booking_id: number | null; result: PaymentResult; note?: string | null }
) {
  if (!tables.payments) return;
  await safely('Record SePay transfer', async () => {
    await sepayRowStatement(db, tables, body, outcome);
  });
}

/** A staff member set an unmatched transfer aside ("Chuyển khoản chưa khớp" -> Bỏ qua) */
export async function recordTransferIgnored(
  db: any,
  tables: LedgerTables,
  args: { transfer: StoredTransfer; note: string; staff: LedgerStaff }
) {
  if (!tables.payments || !args.transfer.sepay_id) return;
  const table = tables.payments;
  await safely('Record transfer ignored', async () => {
    await db
      .update(table)
      .set({ result: 'ignored', note: args.note, ...staffFields(args.staff, formatDateForDb(new Date())) })
      .where(and(eq(table.sepay_id, String(args.transfer.sepay_id)), eq(table.result, 'unmatched')));
  });
}

/**
 * A staff member marked a money problem of an order as handled ("Đơn cần xử lý" -> Đã xử lý, for example after a
 * refund). The order's open late / short / too-much / duplicate rows with the same bank reference get the note (after
 * the reason already there) and who did it; their result stays (the money was not accepted).
 */
export async function recordIssueHandled(
  db: any,
  tables: LedgerTables,
  args: { booking_id: number; bank_ref?: string | null; note: string; staff: LedgerStaff }
) {
  if (!tables.payments) return;
  const table = tables.payments;
  const conditions = [eq(table.booking_id, args.booking_id), inArray(table.result, HANDLED_RESULTS), isNull(table.resolved_at)];
  if (args.bank_ref) conditions.push(eq(table.bank_ref, String(args.bank_ref)));
  await safely('Record issue handled', async () => {
    await db
      .update(table)
      .set({
        note: sql`coalesce(${table.note} || ' | ', '') || ${args.note}`,
        ...staffFields(args.staff, formatDateForDb(new Date()))
      })
      .where(and(...conditions));
  });
}
