import { describe, it, expect } from 'vitest';
import { isPaymentReceivedLate, bookingStatusPayload } from './access';

// money_waiting: the order has money waiting for staff (late, short or too much, not handled) in payments
describe('money received for an order that closed', () => {
  it('is true only for a closed order with money waiting for staff', () => {
    expect(isPaymentReceivedLate({ payment_status: 'failed', money_waiting: 1 })).toBe(true);
    expect(isPaymentReceivedLate({ payment_status: 'EXPIRED', money_waiting: 1 })).toBe(true);
    expect(isPaymentReceivedLate({ payment_status: 'cancelled', money_waiting: true })).toBe(true);
    expect(isPaymentReceivedLate({ payment_status: 'failed', money_waiting: 0 })).toBe(false);
    expect(isPaymentReceivedLate({ payment_status: 'failed' })).toBe(false);
    expect(isPaymentReceivedLate({ payment_status: 'paid', money_waiting: 1 })).toBe(false);
    expect(isPaymentReceivedLate({ payment_status: 'pending', money_waiting: 1 })).toBe(false);
  });

  it('the status reply carries the flag only', () => {
    const payload = bookingStatusPayload({ id: 1, payment_status: 'failed', money_waiting: 1 });
    expect(payload.payment_received_late).toBe(true);
    expect(payload).not.toHaveProperty('money_waiting');
  });
});
