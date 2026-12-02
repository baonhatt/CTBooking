import { describe, it, expect } from 'vitest';
import { generateBookingCode, BOOKING_CODE_CHARS } from './booking-utils';

/** A database where no code is taken yet */
function emptyDb() {
  return { query: { bookings: { findFirst: async () => undefined } } };
}

describe('generateBookingCode', () => {
  it('never uses 0, O, 1 or I, which are easy to mix up when read out at the counter (C25)', async () => {
    expect(BOOKING_CODE_CHARS).not.toMatch(/[0O1I]/);
    expect(new Set(BOOKING_CODE_CHARS).size).toBe(BOOKING_CODE_CHARS.length);
    for (let round = 0; round < 300; round += 1) {
      expect(await generateBookingCode(emptyDb())).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    }
  });

  it('tries again when a code is already taken', async () => {
    let asked = 0;
    const db = { query: { bookings: { findFirst: async () => (++asked < 3 ? { id: asked } : undefined) } } };
    expect(await generateBookingCode(db)).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(asked).toBe(3);
  });
});
