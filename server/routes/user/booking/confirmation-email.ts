import * as schema from '../../../../shared/schema';
import { lineGross, loadOrderItems, orderLineFields, type OrderItem } from '../../../lib/order-lines';
import { getBookingEmailTemplate, originalTotalOf } from '../../../lib/booking-utils';
import { EMAIL_SUBJECTS, movieListText, type BookingEmailData } from '../../../lib/email-templates';
import type { ItemLine } from '../../../lib/email-layout';
import { mailQueue } from '../../../lib/mail-queue';
import { getPublicScheduleImpl } from '../showtimes';

/** The booking row with the fields the confirmation email needs from other tables. */
export interface BookingEmailSource {
  booking: any;
  branch_name?: string | null;
  branch_address?: string | null;
  branch_phone?: string | null;
  branch_settings?: string | null;
}

/**
 * Why the email log of a mail sent without a booking code says "failed": the mail went out (named by the transfer
 * content CS…, never by the internal id), and staff see it under "Email gửi lỗi" to check the order and send it again.
 */
export function missingBookingCodeMessage(payTxtCode: string | null | undefined): string {
  const payCode = String(payTxtCode || '').trim();
  return payCode
    ? `Đơn chưa có mã đặt vé: thư đã gửi kèm nội dung chuyển khoản ${payCode} thay cho mã đặt vé. Kiểm tra đơn rồi gửi lại thư.`
    : 'Đơn chưa có mã đặt vé và nội dung chuyển khoản: thư đã gửi không có mã. Kiểm tra đơn rồi gửi lại thư.';
}

/** The branch's opening hours from its schedule, as the booking page shows them; none when they cannot be read */
async function branch_hours(anyDb: any, branchId: unknown): Promise<{ opensAt: string | null; closesAt: string | null }> {
  const id = Number(branchId);
  if (!Number.isSafeInteger(id) || id <= 0) return { opensAt: null, closesAt: null };
  try {
    const schedule = await getPublicScheduleImpl(anyDb, { showtimes: schema.showtimes, movies: schema.movies }, id);
    return { opensAt: schedule.opens_at, closesAt: schedule.closes_at };
  } catch (error) {
    console.warn('[MailQueue] Could not read the branch hours for the confirmation email:', error);
    return { opensAt: null, closesAt: null };
  }
}

/** One row per line, at its price before the discount (the rows add up to the subtotal; discount and total follow) */
function email_line(line: OrderItem, fallbackName: string): ItemLine {
  return {
    name: String(line.package_name || fallbackName),
    quantity: line.quantity,
    unitPrice: line.unit_price,
    lineTotal: lineGross(line),
    // A movie package lists its movies under it
    detail: line.package_type === 'movie' ? movieListText(line.movies) : ''
  };
}

/**
 * Builds the "booking confirmed" email for a paid booking and puts it in the mail queue.
 * It is used when a booking becomes paid and when staff send the email again. The queue writes an email log row
 * (status pending, then sent or failed) for every call.
 * An order without a booking code still gets its mail (named by the transfer content CS…), and its log row is marked
 * failed with the reason, so staff notice it.
 */
export function queueBookingConfirmationEmail(args: {
  anyDb: any;
  tables: any;
  source: BookingEmailSource;
  /** The saved booking, for the expiry date */
  updatedBooking: any;
  bookingCode: string | null;
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>;
  getBookingEmailHtml?: (data: any) => string;
  context?: { waitUntil: (promise: Promise<any>) => void };
}) {
  const { anyDb, tables, source, updatedBooking, bookingCode, sendMailFn, getBookingEmailHtml, context } = args;
  const booking = source.booking;
  const bookingType = booking.booking_type || 'movie';
  const payTxtCode = booking.pay_txt_code || null;
  const subject = EMAIL_SUBJECTS.bookingConfirmation(bookingCode, payTxtCode);

  // Sent in the background through the mail queue, so the response is not held up
  mailQueue.add(
    async () => {
      try {
        // The lines of the order (packages as bought, with their movies)
        const lines = orderLineFields((await loadOrderItems(anyDb, [Number(booking.id)])).get(Number(booking.id)) || []);
        const packageLines = lines.items.filter((line) => line.package_type === 'movie').map((line) => email_line(line, 'Gói vé phim'));
        const vrLines = lines.items.filter((line) => line.package_type === 'vr').map((line) => email_line(line, 'Gói VR'));
        const hours = await branch_hours(anyDb, booking.branch_id);

        const templateData: BookingEmailData = {
          bookingCode: bookingCode || '',
          payTxtCode,
          customerName: booking.name || '',
          // The movies of every line, for the older template data; the lines above already carry them
          movieTitle: JSON.stringify(lines.movie_titles),
          durationMin: JSON.stringify(lines.movie_durations),
          totalPrice: Number(booking.total_price || 0),
          originalTotal: originalTotalOf(booking),
          discountAmt: Number(booking.voucher_discount_amount || 0),
          voucherCode: booking.voucher_code_snapshot || null,
          expiryDate: updatedBooking?.expiry_date,
          bookedAt: booking.created_at || null,
          paymentMethod: booking.payment_method || null,
          branchName: source.branch_name,
          branchAddress: source.branch_address,
          branchPhone: source.branch_phone,
          branchSettings: source.branch_settings,
          branchOpensAt: hours.opensAt,
          branchClosesAt: hours.closesAt,
          packageLines,
          vrLines,
          vrEmptyNotice: bookingType === 'combo_vr' && vrLines.length === 0
        };

        const html = getBookingEmailHtml ? getBookingEmailHtml(templateData) : getBookingEmailTemplate(templateData);

        if (!sendMailFn) {
          console.warn('[Payments] No mailer provided, skipping confirmation email');
          return;
        }
        await sendMailFn(booking.email, subject, html);
        console.log(`[MailQueue] Đã gửi mail xác nhận cho booking ${booking.id} (${bookingType})`);
      } catch (err) {
        console.error(`[MailQueue] Lỗi gửi mail cho booking ${booking.id}:`, err);
        throw err;
      }
      // Sent, but without a booking code: the log row says failed, with the reason, for staff to check
      if (!bookingCode) throw new Error(missingBookingCodeMessage(payTxtCode));
    },
    {
      db: anyDb,
      recipient: booking.email,
      subject,
      emailType: 'booking_confirmation',
      userId: booking.user_id || undefined,
      bookingId: booking.id,
      emailLogsTable: tables?.email_logs
    },
    context
  );
}
