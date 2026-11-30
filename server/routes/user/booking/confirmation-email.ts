import { lineGross, loadOrderItems, orderLineFields, type OrderItem } from '../../../lib/order-lines';
import { getBookingEmailTemplate } from '../../../lib/booking-utils';
import { EMAIL_SUBJECTS } from '../../../lib/email-templates';
import type { ItemLine } from '../../../lib/email-layout';
import { mailQueue } from '../../../lib/mail-queue';

/** The booking row with the fields the confirmation email needs from other tables. */
export interface BookingEmailSource {
  booking: any;
  branch_name?: string | null;
  branch_address?: string | null;
  branch_phone?: string | null;
  branch_settings?: string | null;
}

/**
 * Builds the "booking confirmed" email for a paid booking and puts it in the mail queue.
 * It is used when a booking becomes paid and when staff send the email again. The queue writes an email log row
 * (status pending, then sent or failed) for every call.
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
  const result = source;
  const booking = source.booking;
    // Determine booking_type
    const bookingType = booking.booking_type || 'movie';
    const isComboVR = bookingType === 'combo_vr';

    // Sử dụng mailQueue để gửi mail ngầm, không chặn response
    mailQueue.add(
      async () => {
        try {
          // The lines of the order (packages as bought, with their movies)
          const lines = orderLineFields((await loadOrderItems(anyDb, [Number(booking.id)])).get(Number(booking.id)) || []);
          const originalTotal = Number(booking.original_total_price || booking.total_price || 0);
          const discountAmt = Number(booking.voucher_discount_amount || 0);
          const voucherCode = booking.voucher_code_snapshot || null;

          // One row per line, at its price before the discount (the rows add up to the subtotal; the discount and
          // the total follow). A line the voucher took money off carries the discount tag.
          const toEmailLine = (line: OrderItem, fallbackName: string): ItemLine => ({
            name: String(line.package_name || fallbackName),
            quantity: line.quantity,
            unitPrice: line.unit_price,
            lineTotal: lineGross(line),
            discounted: line.voucher_discount_amount > 0
          });
          const packageLines: ItemLine[] = lines.items
            .filter((line) => line.package_type === 'movie')
            .map((line) => toEmailLine(line, 'Gói vé'));
          const vrLines: ItemLine[] = lines.items
            .filter((line) => line.package_type === 'vr')
            .map((line) => toEmailLine(line, 'Gói VR'));
          const vrEmptyNotice = isComboVR && vrLines.length === 0;

          // The package summary text of the email header ("Gói A x2, Gói B x1")
          const cleanPackageName = lines.items.length
            ? lines.items.map((line) => `${line.package_name || 'Gói vé'} x${line.quantity}`).join(', ')
            : 'Vé đơn';

          // === UNIFIED EMAIL DISPATCH FOR ALL BOOKING TYPES ===
          const templateData = {
              bookingCode: bookingCode || '',
              customerName: booking.name || 'Khách hàng',
              movieTitle: JSON.stringify(lines.movie_titles),
              ticketCount: booking.ticket_count,
              totalPrice: Number(booking.total_price).toLocaleString('vi-VN'),
              durationMin: JSON.stringify(lines.movie_durations),
              ticketPackageName: cleanPackageName,
              expiryDate: updatedBooking?.expiry_date,
              branchName: result.branch_name,
              branchAddress: result.branch_address,
              branchPhone: result.branch_phone,
              branchSettings: result.branch_settings,
              packageLines,
              vrLines,
              vrEmptyNotice,
              originalTotal,
              discountAmt,
              voucherCode,
              bookingType: booking.booking_type
            };

            const emailTemplate = getBookingEmailHtml
              ? getBookingEmailHtml(templateData)
              : getBookingEmailTemplate(templateData);
            const mailer = sendMailFn;
            const effectiveOrderCode = bookingCode || booking.pay_txt_code || booking.id;
            const confirmSubject = EMAIL_SUBJECTS.bookingConfirmation(effectiveOrderCode);

            if (mailer) {
              await mailer(booking.email, confirmSubject, emailTemplate);
              console.log(`[MailQueue] Đã gửi mail xác nhận cho booking ${booking.id} (${bookingType})`);
            } else {
              console.warn('[Payments] No mailer provided, skipping confirmation email');
            }
        } catch (err) {
          console.error(`[MailQueue] Lỗi gửi mail cho booking ${booking.id}:`, err);
          throw err;
        }
      },
      {
        db: anyDb,
        recipient: booking.email,
        subject: EMAIL_SUBJECTS.bookingConfirmation(bookingCode || booking.pay_txt_code || booking.id),
        emailType: 'booking_confirmation',
        userId: booking.user_id || undefined,
        bookingId: booking.id,
        emailLogsTable: tables?.email_logs
      },
      context
    );
}
