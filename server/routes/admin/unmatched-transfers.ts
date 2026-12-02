import { and, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { formatDateForDb } from '../../lib/date-utils';
import { logAuditAction } from '../../lib/audit-logger';
import { readRefund, readStaffNote, refundText, staffFields } from '../../lib/payment-ledger';
import { vnTodayDate } from '../../lib/vn-time';
import { confirmBookingImpl, type ConfirmStaff } from './confirm-booking';
import { ACCOUNT_CHECK_FAILED, accountKey, branchAccountNumber, receivingAccountMismatch } from '../webhook/sepay';
import { loadBranchPaymentAccounts } from '../../lib/catalog-lists';

/**
 * "Chuyển khoản chưa khớp": money that reached the bank account but matched no order. Read from the money ledger
 * (payments rows whose issue is 'unmatched', docs/thiet-ke-database-dat-ve.md D3). Staff either assign it to an order
 * (the order becomes paid, like a manual confirmation that accepts this money) or set it aside with a note.
 *
 * Which transfers a staff member handles (B36): the Super Admin (restrictToBranchIds null) every one; staff of some
 * branches only money that reached the bank account of one of their branches (branch_payment_accounts, compared like
 * receivingAccountMismatch: letters and digits, upper case; the main or the sub account may match). Money into an
 * account of no branch, or with no account number from SePay, is for the Super Admin only. Rows of other branches are
 * answered "not found" (404), as if they did not exist.
 *
 * In this file, in order: branch scope, list, count of open ones (the red alert in the admin sidebar), assign, set aside.
 */

const MAX_PAGE_SIZE = 50;
const NOTE_MIN_LENGTH = 3;
const NOTE_MAX_LENGTH = 300;

/** The tabs of the screen and the payments result each one shows */
const STATUS_RESULT: Record<string, string> = { open: 'unmatched', matched: 'matched', ignored: 'ignored' };
const RESULT_STATUS: Record<string, string> = { unmatched: 'open', matched: 'matched', ignored: 'ignored' };

type Tables = { payments: any; bookings: any; auditLogs?: any } & Record<string, any>;

const unmatchedRows = (payments: any) => eq(payments.issue, 'unmatched');

// ============================================================
// BRANCH SCOPE
// ============================================================

/** The bank accounts of the staff member's branches as compare keys, or null for the Super Admin (every transfer) */
async function staffAccountKeys(db: any, restrictToBranchIds: number[] | null): Promise<string[] | null> {
  if (restrictToBranchIds === null) return null;
  const accounts = await loadBranchPaymentAccounts(db, restrictToBranchIds);
  const keys = [...accounts.values()].map((account) => accountKey(account.account_number)).filter(Boolean);
  return [...new Set(keys)];
}

/**
 * An account number column as a compare key in SQL: upper case without the separators bank systems use (space, dot,
 * dash, underscore, slash). A number with any other sign does not match and stays with the Super Admin.
 */
const sqlAccountKey = (column: any) =>
  sql`upper(replace(replace(replace(replace(replace(coalesce(${column}, ''), ' ', ''), '.', ''), '-', ''), '_', ''), '/', ''))`;

/** The rows a staff member may handle (undefined = every row, for the Super Admin) */
function scopeCondition(payments: any, keys: string[] | null) {
  if (keys === null) return undefined;
  if (!keys.length) return sql`0 = 1`;
  return or(inArray(sqlAccountKey(payments.account_number), keys), inArray(sqlAccountKey(payments.sub_account), keys));
}

/** Whether one transfer row reached an account of the staff member's branches (the exact JS compare) */
function transferInScope(row: any, keys: string[] | null): boolean {
  if (keys === null) return true;
  return [row?.account_number, row?.sub_account].map(accountKey).some((key) => key && keys.includes(key));
}

export async function listUnmatchedTransfersImpl(
  db: any,
  tables: Tables,
  args: { status?: string; q?: string; page?: number; pageSize?: number },
  restrictToBranchIds: number[] | null = null
) {
  const payments = tables.payments;
  const status = STATUS_RESULT[String(args.status)] ? String(args.status) : 'open';
  const page = Math.max(1, Number(args.page) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(args.pageSize) || 20));
  const conditions: any[] = [unmatchedRows(payments), eq(payments.result, STATUS_RESULT[status])];
  const search = String(args.q || '').trim();
  if (search) {
    // Staff look for a phone number, a name or an amount the customer wrote
    const pattern = `%${search}%`;
    conditions.push(or(like(payments.content, pattern), like(payments.bank_ref, pattern), sql`cast(${payments.amount} as text) = ${search}`));
  }
  const scope = scopeCondition(payments, await staffAccountKeys(db, restrictToBranchIds));
  if (scope) conditions.push(scope);
  const where = and(...conditions);
  const [totalRow] = await db.select({ total: count() }).from(payments).where(where);
  const rows = await db
    .select({
      id: payments.id,
      sepay_id: payments.sepay_id,
      amount: payments.amount,
      content: payments.content,
      bank_ref: payments.bank_ref,
      // the account the money reached (staff compare it with the order's branch account before assigning)
      account_number: payments.account_number,
      sub_account: payments.sub_account,
      transfer_at: payments.transfer_at,
      result: payments.result,
      booking_id: payments.booking_id,
      pay_txt_code: tables.bookings.pay_txt_code,
      note: payments.note,
      resolved_by_name: payments.staff_name,
      resolved_at: payments.resolved_at,
      refund_amount: payments.refund_amount,
      refunded_at: payments.refunded_at,
      refund_bank_ref: payments.refund_bank_ref,
      created_at: payments.created_at
    })
    .from(payments)
    .leftJoin(tables.bookings, eq(payments.booking_id, tables.bookings.id))
    .where(where)
    .orderBy(desc(payments.created_at))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const items = rows.map(({ result, ...row }: any) => ({ ...row, status: RESULT_STATUS[result] || 'open' }));
  return { status: 200, items, total: Number(totalRow?.total || 0), page, pageSize };
}

export async function countOpenUnmatchedTransfersImpl(db: any, tables: Tables, restrictToBranchIds: number[] | null = null) {
  const payments = tables.payments;
  const scope = scopeCondition(payments, await staffAccountKeys(db, restrictToBranchIds));
  const [row] = await db
    .select({ total: count() })
    .from(payments)
    .where(and(unmatchedRows(payments), eq(payments.result, 'unmatched'), scope));
  return { status: 200, open_count: Number(row?.total || 0) };
}

/** One transfer of this screen (any state) the staff member may handle, or null (also for another branch's money) */
async function readTransfer(db: any, tables: Tables, id: number, restrictToBranchIds: number[] | null) {
  const payments = tables.payments;
  const [row] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.id, id), unmatchedRows(payments)))
    .limit(1);
  if (!row) return null;
  return transferInScope(row, await staffAccountKeys(db, restrictToBranchIds)) ? row : null;
}

/**
 * Assigns the transfer to the order with the given transfer code (CS...). The order must be unpaid; short or too much
 * money is accepted when the staff member writes why (note required, like "Xác nhận vé"), and the part of too much
 * money sent back may be recorded (refund). Then the order is confirmed exactly like the manual confirmation that
 * accepts this money (ticket code, ticket email, voucher use, branch check). The money row and the order change in one batch, and the row must
 * still be open: two staff members can never assign it twice.
 */
export async function assignUnmatchedTransferImpl(
  db: any,
  tables: Tables,
  args: { id: number; pay_code?: unknown; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getBookingEmailHtml?: (data: any) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const payCode = String(args.pay_code || '').trim().toUpperCase();
  if (!/^CS\d{6,20}$/.test(payCode)) {
    return { status: 400, message: 'Vui lòng nhập nội dung chuyển khoản của đơn (dạng CS...).' };
  }

  // Money of another branch's account (or of no branch) is not found for staff of some branches; the order must also be
  // of one of their branches (checked by confirmBookingImpl, 403)
  const transfer = await readTransfer(db, tables, args.id, restrictToBranchIds);
  if (!transfer) return { status: 404, message: 'Không tìm thấy khoản chuyển.' };
  if (transfer.result !== 'unmatched') return { status: 409, message: 'Khoản chuyển này đã được xử lý.' };

  const booking = await db.query.bookings.findFirst({ where: eq(tables.bookings.pay_txt_code, payCode) });
  if (!booking) return { status: 404, message: `Không tìm thấy đơn có nội dung chuyển khoản ${payCode}.` };
  if (String(booking.payment_status || '').toLowerCase() === 'paid') {
    return { status: 409, message: `Đơn ${payCode} đã thanh toán rồi.` };
  }
  // Short or too much money is accepted like "Xác nhận vé": the staff member decides and writes why (the note is
  // checked by confirmBookingImpl, which also checks a refund of the extra part)
  const note = readStaffNote(args.note);
  if ('error' in note) return { status: 400, message: note.error };
  const accountWarning = await otherAccountWarning(db, transfer, booking.branch_id);

  const confirmed: any = await confirmBookingImpl(
    db,
    tables,
    {
      payment_id: booking.id,
      payment_status: 'paid',
      transaction_id: transfer.bank_ref || transfer.sepay_id || undefined,
      payment_ids: [transfer.id],
      note: note.text,
      refund: args.refund
    },
    staff,
    restrictToBranchIds,
    sendMailFn,
    getBookingEmailHtml,
    context
  );
  if (confirmed?.status !== 200) {
    return { status: confirmed?.status || 500, message: confirmed?.message || 'Không xác nhận được đơn.' };
  }

  await writeAudit(
    db,
    tables,
    'unmatched_transfer_matched',
    transfer.id,
    `Gán khoản chuyển ${Number(transfer.amount).toLocaleString('vi-VN')} đ (mã GD ${transfer.bank_ref || transfer.sepay_id || 'không có'}) vào đơn ${payCode} (giá ${Number(booking.total_price || 0).toLocaleString('vi-VN')} đ). Ghi chú: ${note.text}${accountWarning ? `. Cảnh báo: ${accountWarning}` : ''}`,
    staff,
    {
      booking_id: booking.id,
      pay_txt_code: payCode,
      amount: transfer.amount,
      price: booking.total_price,
      content: transfer.content,
      note: note.text,
      account_warning: accountWarning
    }
  );
  return {
    status: 200,
    message: `Đã gán vào đơn ${payCode} và xác nhận thanh toán.`,
    booking_id: booking.id,
    voucher_slot_unavailable: confirmed?.voucher_slot_unavailable === true,
    // the money reached another account than the order's branch account (the same check as the SePay webhook)
    account_warning: accountWarning
  };
}

/** Why the transfer's receiving account is not the account of the order's branch, or null when it is (or unknown). */
async function otherAccountWarning(db: any, transfer: any, branchId: unknown): Promise<string | null> {
  const receiving = { account_number: transfer.account_number || null, sub_account: transfer.sub_account || null };
  try {
    return receivingAccountMismatch(receiving, await branchAccountNumber(db, branchId));
  } catch (error) {
    console.error('[unmatched-transfers] Branch account check error:', error);
    return receiving.account_number || receiving.sub_account ? ACCOUNT_CHECK_FAILED : null;
  }
}

/**
 * Sets the transfer aside (not ticket money, or refunded to the customer). A note is required; the refund (amount,
 * day, bank reference) is recorded when money went back.
 */
export async function ignoreUnmatchedTransferImpl(
  db: any,
  tables: Tables,
  args: { id: number; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null = null
) {
  const payments = tables.payments;
  const note = String(args.note || '').trim();
  if (note.length < NOTE_MIN_LENGTH) return { status: 400, message: 'Vui lòng ghi lý do (ít nhất 3 ký tự).' };
  if (note.length > NOTE_MAX_LENGTH) return { status: 400, message: 'Lý do tối đa 300 ký tự.' };

  // Only money that reached an account of the staff member's branches (the Super Admin: every transfer)
  const row = await readTransfer(db, tables, args.id, restrictToBranchIds);
  if (!row) return { status: 404, message: 'Không tìm thấy khoản chuyển.' };
  const rowAmount = row && row.amount !== null && row.amount !== undefined ? Number(row.amount) : null;
  // never more than the money, never dated before the day it came in
  const refund = readRefund(args.refund, rowAmount, vnTodayDate(), row?.transfer_at || row?.created_at || null);
  if ('error' in refund) return { status: 400, message: refund.error };
  const refundLine = refundText(refund.fields);

  const now = formatDateForDb(new Date());
  const changed = await db
    .update(payments)
    .set({ result: 'ignored', note, ...refund.fields, ...staffFields(staff, now) })
    .where(and(eq(payments.id, args.id), unmatchedRows(payments), eq(payments.result, 'unmatched')))
    .returning({ id: payments.id, sepay_id: payments.sepay_id });
  if (!Array.isArray(changed) || changed.length === 0) {
    return { status: 409, message: 'Khoản chuyển này đã được xử lý.' };
  }
  await writeAudit(db, tables, 'unmatched_transfer_ignored', args.id, `Bỏ qua khoản chuyển ${rowAmount === null ? 'không rõ số tiền' : `${rowAmount.toLocaleString('vi-VN')} đ`} (mã GD ${row.bank_ref || row.sepay_id || 'không có'}): ${note}${refundLine ? '; ' + refundLine : ''}`, staff, {
    note,
    ...refund.fields
  });
  return { status: 200, message: 'Đã bỏ qua khoản chuyển.' };
}

async function writeAudit(
  db: any,
  tables: Tables,
  action: string,
  paymentRowId: number,
  details: string,
  staff: ConfirmStaff,
  extra: Record<string, unknown>
) {
  if (!tables.auditLogs) return;
  try {
    await logAuditAction(
      db,
      tables.auditLogs,
      action,
      'payment',
      paymentRowId,
      details,
      staff.id as number,
      staff.email || '',
      staff.fullname || '',
      undefined,
      JSON.stringify(extra)
    );
  } catch (error) {
    console.error('[UnmatchedTransfer] Audit log error:', error);
  }
}
