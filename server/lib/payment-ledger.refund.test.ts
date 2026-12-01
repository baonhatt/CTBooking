import { describe, it, expect } from 'vitest';
import { readRefund, refundDateProblem } from './payment-ledger';

// The refund a staff member types when closing a money row (B32)

const TODAY = '2026-12-01';

describe('refund amount', () => {
  it('takes whole đồng, typed bare or with groups of 3 digits', () => {
    for (const typed of ['50000', '50.000', '50,000', '50 000', '1.250.000', 50000]) {
      expect(readRefund({ refund_amount: typed }, 2000000, TODAY)).toMatchObject({ fields: { refund_amount: Number(String(typed).replace(/[., ]/g, '')) } });
    }
  });

  it('refuses a decimal or a badly grouped amount (50000.5 used to become 500005)', () => {
    for (const typed of ['50000.5', 50000.5, '5.00', '50.0000', '1,25', 'abc', '-5000', '0']) {
      expect(readRefund({ refund_amount: typed }, 2000000, TODAY)).toEqual({ error: 'Số tiền hoàn phải là số nguyên lớn hơn 0.' });
    }
  });

  it('still refuses more than the money received', () => {
    expect(readRefund({ refund_amount: '60.000' }, 50000, TODAY)).toHaveProperty('error');
  });
});

describe('refund date', () => {
  it('is never before the Vietnam day the money came in', () => {
    // 2026-11-29 18:30 UTC is 30/11 01:30 in Vietnam
    const moneyAt = '2026-11-29T18:30:00.000Z';
    expect(refundDateProblem('2026-11-29', moneyAt)).toBe('Ngày hoàn không được trước ngày nhận tiền (30/11/2026).');
    expect(refundDateProblem('2026-11-30', moneyAt)).toBeNull();
    expect(readRefund({ refund_amount: '10000', refunded_at: '2026-11-29' }, 50000, TODAY, moneyAt)).toEqual({
      error: 'Ngày hoàn không được trước ngày nhận tiền (30/11/2026).'
    });
    expect(readRefund({ refund_amount: '10000', refunded_at: '2026-11-30' }, 50000, TODAY, moneyAt)).toHaveProperty('fields');
  });

  it('is not checked when the money time is unknown', () => {
    expect(refundDateProblem('2020-01-01', null)).toBeNull();
    expect(refundDateProblem('2020-01-01', 'not a date')).toBeNull();
    expect(readRefund({ refund_amount: '10000', refunded_at: '2020-01-01' }, 50000, TODAY)).toHaveProperty('fields');
  });
});
