import { describe, it, expect } from 'vitest';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { sepayCheckWindowImpl } from './sepay';

// The SePay check looks in the order's branch account from the order's time: both read from the database.

function setup() {
  const { db, raw } = makeSqliteDb(['bookings', 'branch_payment_accounts']);
  insertRows(raw, 'branch_payment_accounts', [
    { branch_id: 1, bank_code: 'VCB', bank_name: 'Vietcombank', account_number: '0071000123456', account_name: 'CN 1', created_at: 'x', updated_at: 'x' }
  ]);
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
  it('finds the order by its transfer content and gives its branch account and creation time', async () => {
    expect(await sepayCheckWindowImpl(setup(), 'CS111')).toEqual({
      accountNumber: '0071000123456',
      orderCreatedAt: '2026-12-02T03:15:00.000Z'
    });
  });

  it('also by booking code; a branch without an account gives only the time', async () => {
    expect(await sepayCheckWindowImpl(setup(), 'BK222')).toEqual({ accountNumber: null, orderCreatedAt: '2026-12-02T03:15:00.000Z' });
  });

  it('an unknown or empty code gives no window', async () => {
    const db = setup();
    expect(await sepayCheckWindowImpl(db, 'CS999')).toEqual({});
    expect(await sepayCheckWindowImpl(db, '  ')).toEqual({});
  });
});
