import { PaymentRequest } from '@shared/api';
import { eq, and, isNull, or, sql } from 'drizzle-orm';
import { validateBookingInput } from './validate';
import { formatDateForDb } from '../../../lib/date-utils';
import { generatePayTxtCode, isPayCodeCollision } from '../../../lib/pay-code';
import { releaseVoucherForCancelledBooking } from '../../scheduled/booking-expiry';
import { runBatch } from '../../../lib/catalog-scope';
import { orderLinesStatements, priceOrderLines, withOrderLines } from '../../../lib/order-lines';
import { originalTotalOf } from '../../../lib/booking-utils';
import { normalizePhone } from '../../../../shared/phone';

/** How many fresh random pay_txt_code values are tried if one happens to collide with an existing order. */
const PAY_CODE_MAX_ATTEMPTS = 5;

export async function createPaymentImpl(
  anyDb: any,
  payload: PaymentRequest,
  tables: {
    bookings: any;
    users: any;
    accounts: any;
    movies: any;
    ticket_packages: any;
    branches: any;
    vouchers?: any;
  }
) {
  // Set once the voucher slot is taken. If anything later fails, the slot is given back.
  let lockedVoucherId: number | null = null;

  async function giveBackVoucherSlot() {
    // Clear first, so a second call cannot give the slot back twice
    const voucherId = lockedVoucherId;
    lockedVoucherId = null;
    if (voucherId && tables.vouchers) {
      try {
        await releaseVoucherForCancelledBooking(
          anyDb,
          { vouchers: tables.vouchers },
          { voucher_id: voucherId, previous_payment_status: 'pending' }
        );
      } catch (releaseError) {
        console.error('[createPayment] Could not give back the voucher slot:', releaseError);
      }
    }
  }

  try {
    const validation = await validateBookingInput(anyDb, payload, tables);
    const { user, totalPrice, voucherDiscountAmount, voucherDetails } = validation;
    // The payment reference is generated here. Any pay_txt_code sent by the browser is ignored.
    const { emailBook, phone, name, paymentMethod, voucher_code } = payload;
    const userId = user?.id ? Number(user.id) : null;
    const bookingsTable = tables.bookings;
    const nowIso = new Date();
    const now = formatDateForDb(nowIso);

    // The lines of the order with their share of the voucher discount (they add up to the order's total)
    const lines = priceOrderLines(validation.lines, voucherDetails, Number(voucherDiscountAmount || 0));
    const ticketCount = lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
    const bookingType = lines.some((line) => line.package_type === 'vr') ? 'combo_vr' : 'movie';
    // Every order belongs to a branch: the one asked for, or the default branch (never empty)
    const branchIdToSave = validation.branchId;

    // Payment expires in 10 minutes from now
    const paymentExpiresAt = formatDateForDb(new Date(nowIso.getTime() + 10 * 60 * 1000));

    // If a voucher is used, lock the usage slot NOW (atomically) before creating the booking.
    // This prevents race conditions where two users both see 'available' and both get the discount.
    // The slot will be released by the cronjob if payment is not completed within 10 minutes,
    // by the cancel endpoint if the user manually cancels, or right below if saving the order fails.
    if (voucherDetails?.id && tables.vouchers) {
      const lockResult = await anyDb
        .update(tables.vouchers)
        .set({ used_count: sql`used_count + 1`, updated_at: now })
        .where(
          and(
            eq(tables.vouchers.id, voucherDetails.id),
            or(isNull(tables.vouchers.usage_limit), sql`${tables.vouchers.used_count} < ${tables.vouchers.usage_limit}`)
          )
        )
        .returning({ used_count: tables.vouchers.used_count });

      // If 0 rows updated, another user grabbed the last slot — reject this booking
      if (!lockResult || (Array.isArray(lockResult) && lockResult.length === 0)) {
        return { status: 409, message: 'Mã giảm giá vừa hết lượt sử dụng, vui lòng đặt lại không dùng mã.' };
      }
      lockedVoucherId = Number(voucherDetails.id);
    }

    // The order and its lines in one batch: either both are stored or neither. The random pay_txt_code is the only
    // value that can collide, so only that is retried.
    let bookingRow: any = null;
    for (let attempt = 1; attempt <= PAY_CODE_MAX_ATTEMPTS && !bookingRow; attempt++) {
      const payTxtCode = generatePayTxtCode();
      try {
        const [insertedBooking] = await runBatch(anyDb, [
          anyDb
            .insert(bookingsTable)
            .values({
              user_id: userId,
              ticket_count: ticketCount,
              total_price: Number(totalPrice),
              voucher_id: voucherDetails?.id || null,
              voucher_code_snapshot: voucher_code || null,
              voucher_discount_amount: Number(voucherDiscountAmount || 0),
              booking_type: bookingType,
              payment_method: (paymentMethod || 'cash').toLowerCase(),
              // validateBookingInput already checked it; the digits only are stored ("0901 234 567" -> 0901234567)
              phone: normalizePhone(phone),
              name,
              email: emailBook,
              branch_id: branchIdToSave,
              pay_txt_code: payTxtCode,
              payment_expires_at: paymentExpiresAt,
              created_at: now,
              updated_at: now
            })
            .returning(),
          ...orderLinesStatements(anyDb, payTxtCode, lines, now)
        ]);
        bookingRow = Array.isArray(insertedBooking) ? insertedBooking[0] : insertedBooking;
      } catch (insertError) {
        if (!isPayCodeCollision(insertError) || attempt === PAY_CODE_MAX_ATTEMPTS) {
          await giveBackVoucherSlot();
          throw insertError;
        }
      }
    }

    if (!bookingRow) {
      await giveBackVoucherSlot();
      return { status: 500, message: 'Chưa tạo được đơn, vui lòng thử lại.' };
    }
    const [withLines] = await withOrderLines(anyDb, [bookingRow]);

    return {
      status: 201,
      message: 'Tạo đơn thành công',
      booking: {
        id: bookingRow.id,
        user_id: bookingRow.user_id,
        ticket_count: bookingRow.ticket_count,
        total_price: bookingRow.total_price,
        original_total_price: originalTotalOf(bookingRow),
        voucher_discount_amount: bookingRow.voucher_discount_amount,
        booking_type: bookingRow.booking_type,
        payment_method: bookingRow.payment_method,
        phone: bookingRow.phone,
        name: bookingRow.name,
        email: bookingRow.email,
        payment_status: bookingRow.payment_status,
        created_at: bookingRow.created_at,
        // The reference the customer types into the bank transfer, and the payment deadline (both set by the server)
        pay_txt_code: bookingRow.pay_txt_code,
        payment_expires_at: bookingRow.payment_expires_at,
        items: withLines.items
      }
    };
  } catch (err: any) {
    // A deliberate error (validation, voucher, branch) carries a status and a message meant for the customer.
    // Anything else is an internal failure whose text (for example a database error) must not reach the customer.
    if (typeof err?.status === 'number') {
      return { status: err.status, message: err.message || 'Lỗi máy chủ nội bộ' };
    }
    console.error('[createPayment] Unexpected error:', err);
    return { status: 500, message: 'Lỗi máy chủ nội bộ' };
  }
}
