import { and, eq, inArray } from 'drizzle-orm';
import { updatePaymentImpl } from '../user/booking/update';
import { logAuditAction } from '../../lib/audit-logger';
import { acceptableRowsCondition, readRefund, readStaffNote, refundDateProblem, refundText, type RefundFields } from '../../lib/payment-ledger';
import { vnTodayDate } from '../../lib/vn-time';

/** The only statuses a staff member can set through the confirm-booking screen. */
export const CONFIRMABLE_STATUSES = ['paid', 'failed'];

/** Longest bank transaction reference accepted from the screen. */
const TRANSACTION_ID_MAX_LENGTH = 100;
/** Most money rows one confirmation may accept */
const MAX_ACCEPTED_ROWS = 20;
/** The payment status words of the audit line (the same words as the Đơn hàng screen) */
const PAYMENT_STATUS_WORDS: Record<string, string> = {
  paid: 'Đã thanh toán',
  pending: 'Chờ thanh toán',
  failed: 'Đã hủy',
  cancelled: 'Đã hủy',
  expired: 'Hết hạn thanh toán'
};

export interface ConfirmStaff {
  id?: number;
  email?: string;
  fullname?: string;
}

/**
 * The money rows the staff member chose to accept (payments ids), or undefined when the screen sent no choice (the
 * admin before step 2: every acceptable row of the order is accepted). An error text when the list is not valid.
 */
function readChosenRows(value: unknown): { ids?: number[]; error?: string } {
  if (value === undefined || value === null) return {};
  if (!Array.isArray(value) || value.length > MAX_ACCEPTED_ROWS) return { error: 'Danh sách khoản tiền không hợp lệ.' };
  const ids = [...new Set(value.map(Number))];
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return { error: 'Danh sách khoản tiền không hợp lệ.' };
  return { ids };
}

/**
 * Staff confirm a payment by hand (for example when SePay did not report it).
 *
 * The server checks:
 *  1. the status is `paid` or `failed` (any other value is refused);
 *  2. the booking belongs to one of the staff member's branches. `restrictToBranchIds` is null for the Super Admin
 *     (no limit). A booking with no branch can only be confirmed by the Super Admin;
 *  3. who confirmed it is stored on the booking and in the audit log;
 *  4. the payment time is the server's clock. Any `paid_at` or `user_id` sent by the browser is ignored;
 *  5. `payment_ids`: the money rows (payments) the staff member accepts for this order: its own late / short / too
 *     much money, or a transfer that matched no order (assigning). Each must still be open; when one was taken
 *     meanwhile nothing is paid (409). [] = none accepted: the confirmation itself is the money row.
 *  6. `note`: required (3 to 300 characters) for a confirmation and for a cancellation; added to the note of the
 *     accepted money rows (or of the manual row) and to the audit line.
 *  7. `refund`: the part of a too-much transfer sent back to the customer (RefundFields). Only when exactly one row is
 *     accepted and it is more than the price; never more than that extra part. Stored on that row.
 */
export async function confirmBookingImpl(
  db: any,
  tables: any,
  body: {
    payment_id?: unknown;
    payment_status?: unknown;
    transaction_id?: unknown;
    payment_ids?: unknown;
    note?: unknown;
    refund?: unknown;
  },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getBookingEmailHtml?: (data: any) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const paymentId = Number(body.payment_id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return { status: 400, message: 'Chưa chọn đơn cần xác nhận.' };
  }

  const requestedStatus = String(body.payment_status ?? '')
    .trim()
    .toLowerCase();
  if (!CONFIRMABLE_STATUSES.includes(requestedStatus)) {
    return { status: 400, message: 'Trạng thái không hợp lệ: chỉ xác nhận thanh toán hoặc hủy thanh toán.' };
  }

  const chosen = readChosenRows(body.payment_ids);
  if (chosen.error) return { status: 400, message: chosen.error };

  const note = readStaffNote(body.note);
  if ('error' in note) return { status: 400, message: note.error };

  // The refund as typed (checked against the extra part of the accepted row below)
  const refundInput = readRefund(body.refund, null, vnTodayDate());
  if ('error' in refundInput) return { status: 400, message: refundInput.error };
  const refund: Partial<RefundFields> = requestedStatus === 'paid' ? refundInput.fields : {};

  const booking = await db.query.bookings.findFirst({ where: eq(tables.bookings.id, paymentId) });
  if (!booking) {
    return { status: 404, message: 'Không tìm thấy đơn.' };
  }

  if (restrictToBranchIds !== null) {
    if (booking.branch_id === null || booking.branch_id === undefined) {
      return { status: 403, message: 'Đơn này chưa có chi nhánh, chỉ siêu quản trị được xác nhận.' };
    }
    if (!restrictToBranchIds.includes(Number(booking.branch_id))) {
      return { status: 403, message: 'Bạn không có quyền xác nhận đơn thuộc chi nhánh khác.' };
    }
  }

  const previousStatus = String(booking.payment_status || '').toLowerCase();
  if (requestedStatus === 'paid' && previousStatus === 'paid') {
    return { status: 409, message: 'Đơn này đã được thanh toán.' };
  }

  // Every chosen row must be money this order may accept, still open
  let chosenAmounts: number[] = [];
  let chosenMoneyAt: string | null = null;
  if (requestedStatus === 'paid' && chosen.ids && chosen.ids.length > 0 && tables.payments) {
    const open = await db
      .select({
        id: tables.payments.id,
        amount: tables.payments.amount,
        transfer_at: tables.payments.transfer_at,
        created_at: tables.payments.created_at
      })
      .from(tables.payments)
      .where(and(inArray(tables.payments.id, chosen.ids), acceptableRowsCondition(tables.payments, booking.id)));
    if (!Array.isArray(open) || open.length !== chosen.ids.length) {
      return { status: 409, message: 'Có khoản tiền đã được xử lý hoặc không thuộc đơn này. Vui lòng tải lại.' };
    }
    chosenAmounts = open.map((row: any) => Number(row.amount || 0));
    chosenMoneyAt = open.length === 1 ? open[0].transfer_at || open[0].created_at || null : null;
  }

  // A refund only for the extra part of ONE accepted transfer that is more than the price
  if (refund.refund_amount) {
    const extra = chosenAmounts.length === 1 ? chosenAmounts[0] - Math.round(Number(booking.total_price || 0)) : 0;
    if (extra <= 0) return { status: 400, message: 'Chỉ ghi tiền hoàn khi nhận một khoản chuyển dư.' };
    if (refund.refund_amount > extra) {
      return { status: 400, message: `Số tiền hoàn không được lớn hơn phần chuyển dư (${extra.toLocaleString('vi-VN')} đ).` };
    }
    const tooEarly = refundDateProblem(refund.refunded_at, chosenMoneyAt);
    if (tooEarly) return { status: 400, message: tooEarly };
  }
  const refundLine = refundText(refund);

  const rawTransactionId = typeof body.transaction_id === 'string' ? body.transaction_id.trim() : '';
  const transactionId =
    rawTransactionId && rawTransactionId.length <= TRANSACTION_ID_MAX_LENGTH ? rawTransactionId : undefined;

  const result: any = await updatePaymentImpl(
    db,
    {
      payment_id: paymentId,
      payment_status: requestedStatus,
      confirmed_by_staff_id: staff.id,
      // the money row(s), written with the status change (payment-ledger.ts)
      ledger: { kind: 'staff', staff, transaction_ref: transactionId, accept: chosen.ids, note: note.text, refund }
    },
    sendMailFn,
    getBookingEmailHtml,
    tables,
    context
  );

  // Nothing was written by this request (B34): a chosen row was taken by someone else, or the order was paid / closed
  // by someone else (SePay, another staff member) at the same moment. The money chosen here was NOT accepted, so the
  // screens must not say "done" (assigning a transfer and "Xác nhận vé" read this answer) and no audit line is written.
  if (result?.already_processed) {
    const nowPaid = String(result?.booking?.payment_status || '').toLowerCase() === 'paid';
    return {
      status: 409,
      message:
        requestedStatus === 'paid' && !nowPaid
          ? 'Khoản tiền vừa được người khác xử lý. Vui lòng tải lại.'
          : 'Đơn đã được xử lý trước đó. Vui lòng tải lại.'
    };
  }

  if (result.status === 200 && !result.already_processed && tables.auditLogs) {
    const warnings = result.voucher_slot_unavailable
      ? ' Voucher đã hết lượt nên không giữ lại được lượt dùng.'
      : '';
    // The booking code is only made when the order becomes paid, so read it from the updated order
    const orderCode = result.booking?.booking_code || booking.booking_code || booking.pay_txt_code;
    await logAuditAction(
      db,
      tables.auditLogs,
      requestedStatus === 'paid' ? 'confirm_payment' : 'cancel_payment',
      'booking',
      paymentId,
      `Nhân viên ${requestedStatus === 'paid' ? 'xác nhận thanh toán' : 'hủy thanh toán'} đơn ${orderCode || 'chưa có mã đặt vé'} (trước đó: ${PAYMENT_STATUS_WORDS[previousStatus] || previousStatus || 'chưa có trạng thái'}). Ghi chú: ${note.text}${refundLine ? '; ' + refundLine : ''}.${warnings}`,
      staff.id || null,
      staff.email,
      staff.fullname,
      JSON.stringify({ payment_status: previousStatus }),
      JSON.stringify({
        payment_status: requestedStatus,
        confirmed_by_staff_id: staff.id || null,
        note: note.text,
        ...(chosen.ids ? { accepted_payment_ids: chosen.ids } : {}),
        ...refund
      })
    );
  }

  return result;
}
