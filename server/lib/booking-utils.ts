import { bookings } from '../../shared/schema';
import { eq, sql } from 'drizzle-orm';
import 'dotenv/config';
export * from './email-templates';

/**
 * Generate unique booking code (8 random alphanumeric characters)
 * Check database to avoid duplicates
 * Format: XXXXXXXX (e.g., A7K9M2B5)
 */
export async function generateBookingCode(anyDb: any): Promise<string> {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let isUnique = false;
  let bookingCode = '';

  while (!isUnique) {
    // Generate random string (8 chars)
    bookingCode = '';
    for (let i = 0; i < 8; i++) {
      bookingCode += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    // Check if code already exists in database
    const existing = await anyDb.query.bookings.findFirst({
      where: eq(bookings.booking_code, bookingCode)
    });

    if (!existing) {
      isUnique = true;
    }
  }

  return bookingCode;
}

/**
 * What an order cost before its voucher: its total plus the voucher discount. It is not stored (migration 0010
 * dropped bookings.original_total_price, which always held this sum).
 */
export function originalTotalOf(order: { total_price?: unknown; voucher_discount_amount?: unknown }): number {
  return Number(order?.total_price || 0) + Number(order?.voucher_discount_amount || 0);
}

/** originalTotalOf as a column of a select. */
export function originalTotalSql(bookingsTable: any) {
  return sql<number>`coalesce(${bookingsTable.total_price}, 0) + coalesce(${bookingsTable.voucher_discount_amount}, 0)`;
}
