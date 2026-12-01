import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleSePayWebhookImpl } from './sepay';
import { updatePaymentImpl } from '../user/booking/update';

vi.mock('../user/booking/update', () => ({
  updatePaymentImpl: vi.fn()
}));

/** The money ledger the webhook writes every transfer to (payments): lookups find nothing, writes succeed */
const ledgerTables: any = { bookings: {}, payments: { id: 'id', sepay_id: 'sepay_id' } };
const withLedger = (db: any) => ({
  ...db,
  select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
  insert: () => ({ values: () => ({ onConflictDoNothing: async () => undefined }) })
});

describe('SePay Webhook Logic (Auth removed to route)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  
  it('Should reject and not update payment when content is missing', async () => {
    const result = await handleSePayWebhookImpl(
      withLedger({}), // db
      ledgerTables,
      {}, // empty body, no content
      undefined, 
      undefined, 
      undefined, 
      undefined, 
      undefined, 
      undefined
    );
    
    // stored as an unmatched transfer for staff, so SePay is told it is done
    expect(result.success).toBe(true);
    expect(result.message).toBe('No content, saved for staff');
    expect(updatePaymentImpl).not.toHaveBeenCalled(); // Critical assertion retained
  });

  it('Should reject and not update payment when amount is insufficient', async () => {
    const mockDb = {
      query: {
        bookings: {
          findFirst: vi.fn().mockResolvedValue({ id: 1, pay_txt_code: 'CS123456789012', total_price: 100000, user_id: 1, payment_status: 'pending' })
        }
      }
    };
    const body = {
      content: 'Thanh toan CS123456789012',
      transferAmount: 50000 // Less than total_price (100000)
    };

    const result = await handleSePayWebhookImpl(
      withLedger(mockDb),
      ledgerTables,
      body,
      undefined,
      undefined,
      undefined
    );

    expect(result.success).toBe(true);
    expect(result.message).toBe('Insufficient amount');
    expect(updatePaymentImpl).not.toHaveBeenCalled(); // Critical assertion retained
  });

  // A booking row as the webhook reads it; created now, so the payment window is still open
  const bookingDb = (paymentStatus: string) => ({
    query: {
      bookings: {
        findFirst: vi.fn().mockResolvedValue({
          id: 1,
          pay_txt_code: 'CS123456789012',
          total_price: 100000,
          user_id: 1,
          payment_status: paymentStatus,
          created_at: new Date().toISOString()
        })
      }
    }
  });

  it('a missing or non-numeric amount is never enough to mark the order paid', async () => {
    for (const transferAmount of [undefined, 'abc', '']) {
      const body = { content: 'Thanh toan CS123456789012', transferAmount };
      const result = await handleSePayWebhookImpl(withLedger(bookingDb('pending')), ledgerTables, body);
      expect(result.message).toBe('Insufficient amount');
    }
    expect(updatePaymentImpl).not.toHaveBeenCalled();
  });

  it('enough money for a booking that was cancelled is not paid: it goes to staff', async () => {
    const body = { content: 'Thanh toan CS123456789012', transferAmount: 100000 };
    const result = await handleSePayWebhookImpl(withLedger(bookingDb('cancelled')), ledgerTables, body);
    expect(result.message).toBe('Late payment - left for staff');
    expect(updatePaymentImpl).not.toHaveBeenCalled();
  });
});
