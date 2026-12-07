import { eq } from 'drizzle-orm';
import { verifyOrderToken } from '../../../lib/order-token';
import { formatDateForDb } from '../../../lib/date-utils';
import { normalizeAccountEmail } from '../../../lib/account-email';

/**
 * Finds a booking only for the person who placed it. Returns null otherwise, so the reply for "not yours" is the same
 * as for "does not exist" and booking ids cannot be probed.
 *
 * Two ways to prove it is your booking:
 *  - the per-order token (guests and customers alike, it is kept in the browser that placed the order), or
 *  - a signed-in account that owns the booking. This follows the same rule as the transaction history:
 *    the account's user id matches the booking, or the account email matches the booking email.
 */
export async function findBookingForOwner(
  anyDb: any,
  tables: { bookings: any; accounts: any },
  args: { bookingId: number; orderToken?: unknown; secret: string; accountId?: number | null }
): Promise<any | null> {
  const { bookingId, orderToken, secret, accountId } = args;
  if (!Number.isInteger(bookingId) || bookingId <= 0) return null;

  const booking = await anyDb.query.bookings.findFirst({ where: eq(tables.bookings.id, bookingId) });
  if (!booking) return null;

  if (await verifyOrderToken(secret, booking.id, booking.pay_txt_code, orderToken)) {
    return booking;
  }

  if (accountId) {
    const account = await anyDb.query.accounts.findFirst({ where: eq(tables.accounts.id, accountId) });
    if (account) {
      const ownsByUser = booking.user_id != null && account.user_id != null && booking.user_id === account.user_id;
      // the same email rule as everywhere else: no case, no surrounding spaces (server/lib/account-email.ts)
      const ownsByEmail =
        !!normalizeAccountEmail(booking.email) && normalizeAccountEmail(booking.email) === normalizeAccountEmail(account.email);
      if (ownsByUser || ownsByEmail) return booking;
    }
  }

  return null;
}

/**
 * The only booking data the payment page may read: the payment state and the deadline, plus the server clock so the
 * browser can count down against the server's time instead of its own.
 * It never includes a name, phone, email or any other personal data.
 * The ticket code (booking_code) is added only once the order is paid. Callers reach this payload only after
 * findBookingForOwner proved they placed the order (order token or owning account), and the same code goes to them
 * by email, so the result page can show it.
 */
/**
 * True when the order is closed (failed, cancelled or expired) and money for it is waiting for staff: a transfer that
 * came late, short or too much and that no one has handled yet (payments, `money_waiting` read with
 * orderHasWaitingMoneySql / hasWaitingMoney). The customer is then told "money received, awaiting confirmation"
 * instead of "cancelled". Only this yes/no goes to the customer, never an amount or the bank reference.
 */
export function isPaymentReceivedLate(booking: { payment_status?: string | null; money_waiting?: unknown }): boolean {
  const paymentStatus = String(booking.payment_status || '').toLowerCase();
  const isClosed = paymentStatus === 'failed' || paymentStatus === 'cancelled' || paymentStatus === 'expired';
  return isClosed && Boolean(Number(booking.money_waiting));
}

export function bookingStatusPayload(booking: {
  id: number;
  payment_status?: string | null;
  payment_expires_at?: string | null;
  booking_code?: string | null;
  money_waiting?: unknown;
  user_id?: number | null;
  expiry_date?: string | null;
}) {
  const paymentStatus = String(booking.payment_status || 'pending').toLowerCase();
  const payload: Record<string, unknown> = {
    status: 'success',
    id: booking.id,
    payment_status: paymentStatus,
    payment_expires_at: booking.payment_expires_at || null,
    server_now: formatDateForDb(new Date())
  };
  // Present only when true, so the usual reply keeps exactly its fields
  if (isPaymentReceivedLate(booking)) {
    payload.payment_received_late = true;
  }
  if (paymentStatus === 'paid' && booking.booking_code) {
    payload.booking_code = booking.booking_code;
  }
  // A paid order of an account: the result page offers "Xem vé của tôi" instead of "Tạo tài khoản" (same rule as the
  // ticket email, confirmation-email.ts). Only this yes/no is sent, never the account itself.
  if (paymentStatus === 'paid') {
    payload.has_account = booking.user_id != null;
    // "Dùng được tới" on the result page (the ticket email says it too); only when the order has one
    if (booking.expiry_date) payload.expiry_date = booking.expiry_date;
  }
  return payload;
}
