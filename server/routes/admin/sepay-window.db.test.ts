import { describe, it, expect } from 'vitest';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { sepayCheckWindowImpl } from './sepay';

// The SePay check looks around the order's time, read from the database (never from the browser).

function setup() {
  const { db, raw } = makeSqliteDb(['bookings']);
  const order = (id: number, branch_id: number | null, pay_txt_code: string, booking_code: string | null) => ({
    id,
    branch_id,
    pay_txt_code,
    booking_code,
    email: 'guest@example.com',
    booking_type: 'movie',
    payment_status: 'pending',
    total_price: 100000,
    ticket_count: 1,
    created_at: '2026-12-02T03:15:00.000Z',
    updated_at: '2026-12-02T03:15:00.000Z'
  });
  insertRows(raw, 'bookings', [order(1, 1, 'CS111', null), order(2, 2, 'CS222', 'BK222')]);
  return db;
}

describe('sepayCheckWindowImpl', () => {
  it('finds the order by its transfer content and gives its creation time', async () => {
    expect(await sepayCheckWindowImpl(setup(), 'CS111')).toEqual({ orderCreatedAt: '2026-12-02T03:15:00.000Z' });
  });

  it('also by booking code', async () => {
    expect(await sepayCheckWindowImpl(setup(), 'BK222')).toEqual({ orderCreatedAt: '2026-12-02T03:15:00.000Z' });
  });

  it('an unknown or empty code gives no window', async () => {
    const db = setup();
    expect(await sepayCheckWindowImpl(db, 'CS999')).toEqual({});
    expect(await sepayCheckWindowImpl(db, '  ')).toEqual({});
  });
});
