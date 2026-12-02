import { and, eq, isNull, or } from 'drizzle-orm';
import * as schema from '../../../../shared/schema';
import { lineGross, loadOrderItems, orderLineFields, type OrderItem } from '../../../lib/order-lines';
import { generateBookingCode, getBookingEmailTemplate, originalTotalOf } from '../../../lib/booking-utils';
import { EMAIL_SUBJECTS, movieListText, type BookingEmailData } from '../../../lib/email-templates';
import type { ItemLine } from '../../../lib/email-layout';
import { formatDateForDb } from '../../../lib/date-utils';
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
 * The booking code the mail shows. A paid order always gets one when it becomes paid (update.ts); should one still be
 * missing, a code is made and saved now, only into an empty column (a code another request saved first wins and is
 * used), so the mail never goes out without the real code.
 */
export async function ensureBookingCode(anyDb: any, booking: any, bookingCode: string | null | undefined): Promise<string> {
  const known = String(bookingCode || booking?.booking_code || '').trim();
  if (known) return known;

  const newCode = await generateBookingCode(anyDb);
  const saved = await anyDb
    .update(schema.bookings)
    .set({ booking_code: newCode, updated_at: formatDateForDb(new Date()) })
    .where(
      and(
        eq(schema.bookings.id, Number(booking.id)),
        or(isNull(schema.bookings.booking_code), eq(schema.bookings.booking_code, ''))
      )
    )
    .returning({ booking_code: schema.bookings.booking_code });
  if (Array.isArray(saved) && saved.length > 0) {
    console.warn(`[MailQueue] Đơn ${booking.id} đã thanh toán nhưng chưa có mã đặt vé: đã tạo mã mới trước khi gửi thư vé.`);
    return newCode;
  }

  // Another request saved a code in the meantime: use that one
  const rows = await anyDb
    .select({ booking_code: schema.bookings.booking_code })
    .from(schema.bookings)
    .where(eq(schema.bookings.id, Number(booking.id)))
    .limit(1);
  const stored = String(rows?.[0]?.booking_code || '').trim();
  if (!stored) throw new Error('Không lưu được mã đặt vé cho đơn, thư vé chưa gửi.');
  return stored;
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
 * It is used when a booking becomes paid and when staff send the email again (same subject, same content). The queue
 * writes an email log row (status pending, then sent or failed) for every call.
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
  // No booking code in the subject: it is the ticket, and a subject shows on a locked screen
  const subject = EMAIL_SUBJECTS.bookingConfirmation(source.branch_name);

  // Sent in the background through the mail queue, so the response is not held up
  mailQueue.add(
    async () => {
      try {
        const code = await ensureBookingCode(anyDb, booking, bookingCode);
        // The lines of the order (packages as bought, with their movies)
        const lines = orderLineFields((await loadOrderItems(anyDb, [Number(booking.id)])).get(Number(booking.id)) || []);
        const packageLines = lines.items.filter((line) => line.package_type === 'movie').map((line) => email_line(line, 'Gói vé phim'));
        const vrLines = lines.items.filter((line) => line.package_type === 'vr').map((line) => email_line(line, 'Gói VR'));
        const hours = await branch_hours(anyDb, booking.branch_id);

        const templateData: BookingEmailData = {
          bookingCode: code,
          customerName: booking.name || '',
          hasAccount: Boolean(booking.user_id),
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
