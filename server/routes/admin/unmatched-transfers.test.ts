import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { digitEdits, listUnmatchedTransfersImpl, rankSuggestion, suggestOrdersForTransferImpl, transferNumbers } from './unmatched-transfers';

// The orders suggested in the "Gán chuyển khoản vào đơn" dialog, on an in-memory SQLite database so the branch rules,
// the order states and the time window are really run.

const tables: any = {
  auditLogs: (schema as any).auditLogs,
  bookings: (schema as any).bookings,
  payments: (schema as any).payments,
  branches: (schema as any).branches
};

/** The bank time of the transfer; orders are placed relative to it */
const TRANSFER_AT = '2026-12-07T02:20:00.000Z';
const minutesBefore = (minutes: number) => new Date(Date.parse(TRANSFER_AT) - minutes * 60 * 1000).toISOString();

let db: any;
let raw: any;

function order(id: number, payCode: string, fields: Record<string, unknown> = {}) {
  return {
    id,
    pay_txt_code: payCode,
    name: 'ZZ Khách ' + id,
    phone: '098700' + String(id).padStart(4, '0'),
    email: `zz${id}@example.com`,
    payment_status: 'pending',
    total_price: 350000,
    branch_id: 3,
    created_at: minutesBefore(30),
    updated_at: minutesBefore(30),
    ...fields
  };
}

function transfer(id: number, fields: Record<string, unknown> = {}) {
  return {
    id,
    source: 'sepay',
    sepay_id: 'ZZ-U' + id,
    amount: 350000,
    content: 'ZZ CS90000000029 thanh toan ve',
    bank_ref: 'ZZREF' + id,
    account_number: '1071994439',
    result: 'unmatched',
    issue: 'unmatched',
    transfer_at: TRANSFER_AT,
    created_at: TRANSFER_AT,
    ...fields
  };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['auditLogs', 'bookings', 'payments', 'branches', 'branch_payment_accounts']));
  insertRows(raw, 'branches', [
    { id: 1, name: 'HN | CN AEON MALL Hà Đông', code: 'HN1' },
    { id: 3, name: 'BD | CN AEON MALL Bình Dương', code: 'BD1' }
  ]);
  insertRows(raw, 'branch_payment_accounts', [
    { branch_id: 1, account_number: 'VRVPTH65408' },
    { branch_id: 3, account_number: '1071 994 439' }
  ]);
});

describe('transfer text helpers', () => {
  it('counts the digits added, missing or changed', () => {
    expect(digitEdits('900000000202', '900000000202')).toBe(0);
    expect(digitEdits('90000000202', '900000000202')).toBe(1);
    expect(digitEdits('900000000203', '900000000202')).toBe(1);
    expect(digitEdits('90000000029', '900000000202')).toBe(2);
  });

  it('reads the numbers of the text, also when split by spaces or dots', () => {
    expect(transferNumbers('ZZ CS 9000 0000 0202 sdt 0901.234.567')).toEqual(
      expect.arrayContaining(['900000000202', '0901234567'])
    );
  });

  it('names how the code differs, the amount difference and the time before the transfer', () => {
    const ranked = rankSuggestion({
      transfer: { amount: 350000, content: 'CS90000000202', money_at: TRANSFER_AT },
      receivingBranchIds: [3],
      order: { pay_txt_code: 'CS900000000202', phone: '0911111111', total_price: 450000, branch_id: 3, created_at: minutesBefore(8) }
    });
    expect(ranked.reasons.map((reason) => reason.label)).toEqual([
      'Mã gần giống (thiếu 1 số)',
      'Lệch tiền: thiếu 100.000 đ',
      'Cùng chi nhánh',
      'Đặt 8 phút trước khi chuyển'
    ]);
    expect(ranked.strong).toBe(true);
  });

  it('finds the customer phone in the text; an order of another branch with nothing else is not suggested', () => {
    const withPhone = rankSuggestion({
      transfer: { amount: 100000, content: 'chuyen tien ve 0901 234 567', money_at: TRANSFER_AT },
      receivingBranchIds: [3],
      order: { pay_txt_code: 'CS111111111111', phone: '+84901234567', total_price: 200000, branch_id: 1, created_at: minutesBefore(600) }
    });
    const nothing = rankSuggestion({
      transfer: { amount: 100000, content: 'tien hang', money_at: TRANSFER_AT },
      receivingBranchIds: [3],
      order: { pay_txt_code: 'CS111111111111', phone: '0909999999', total_price: 200000, branch_id: 1, created_at: minutesBefore(5) }
    });
    expect(withPhone.reasons.map((reason) => reason.kind)).toEqual(['phone', 'amount_diff', 'other_branch']);
    expect(withPhone.strong).toBe(true);
    expect(nothing.strong).toBe(false);
  });

  it('an order made shortly before at the right branch is suggested only for about its price', () => {
    const rank = (amount: number) =>
      rankSuggestion({
        transfer: { amount, content: 'chuyen tien', money_at: TRANSFER_AT },
        receivingBranchIds: [3],
        order: { pay_txt_code: 'CS111111111111', phone: '0909999999', total_price: 450000, branch_id: 3, created_at: minutesBefore(20) }
      });
    expect(rank(300000).strong).toBe(true);
    expect(rank(1500000).strong).toBe(false);
  });
});

describe('suggested orders of a transfer', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      // near code, short money, same branch, 60 minutes before
      order(1, 'CS900000000202', { total_price: 450000, created_at: minutesBefore(60) }),
      // same amount, same branch, 8 minutes before
      order(2, 'CS123456789012', { created_at: minutesBefore(8) }),
      // paid, too old, or with nothing speaking for it: never suggested without a search
      order(3, 'CS900000000203', { payment_status: 'paid' }),
      order(4, 'CS900000000204', { created_at: minutesBefore(5 * 24 * 60) }),
      order(5, 'CS555555555555', { total_price: 120000, branch_id: 1, created_at: minutesBefore(600), phone: '0912345678' })
    ]);
    insertRows(raw, 'payments', [transfer(67), transfer(68, { result: 'matched', booking_id: 3 })]);
  });

  it('ranks the unpaid orders of the last days, best first, with the reasons and no internal id', async () => {
    const result: any = await suggestOrdersForTransferImpl(db, tables, { id: 67 }, null);

    expect(result.status).toBe(200);
    expect(result.receiving_branches).toEqual(['BD | CN AEON MALL Bình Dương']);
    expect(result.items.map((item: any) => item.pay_txt_code)).toEqual(['CS900000000202', 'CS123456789012']);
    expect(result.items[0]).toMatchObject({ total_price: 450000, payment_status: 'pending', branch_name: 'BD | CN AEON MALL Bình Dương' });
    expect(result.items[0].reasons.map((reason: any) => reason.kind)).toEqual(['code_near', 'amount_diff', 'same_branch', 'recent']);
    expect(result.items[1].reasons.map((reason: any) => reason.label)).toContain('Cùng số tiền');
    expect(result.items[0]).not.toHaveProperty('id');
    expect(result.items[0]).not.toHaveProperty('branch_id');
  });

  it('a search finds any unpaid order of the last weeks by phone, code or name, never a paid one', async () => {
    const byPhone: any = await suggestOrdersForTransferImpl(db, tables, { id: 67, q: '0912 345 678' }, null);
    const byCode: any = await suggestOrdersForTransferImpl(db, tables, { id: 67, q: 'cs9' + '0'.repeat(8) }, null);

    expect(byPhone.items.map((item: any) => item.pay_txt_code)).toEqual(['CS555555555555']);
    expect(byPhone.searched).toBe(true);
    expect(byCode.items.map((item: any) => item.pay_txt_code).sort()).toEqual(['CS900000000202', 'CS900000000204']);
  });

  it('branch staff: only transfers into their branches accounts, only their branches orders', async () => {
    const otherBranch: any = await suggestOrdersForTransferImpl(db, tables, { id: 67 }, [1]);
    const ownBranch: any = await suggestOrdersForTransferImpl(db, tables, { id: 67, q: 'ZZ' }, [3]);

    expect(otherBranch.status).toBe(404);
    expect(ownBranch.items.map((item: any) => item.pay_txt_code).sort()).toEqual(['CS123456789012', 'CS900000000202', 'CS900000000204']);
  });

  it('a transfer already handled has no suggestions', async () => {
    const result: any = await suggestOrdersForTransferImpl(db, tables, { id: 68 }, null);
    expect(result.status).toBe(409);
  });
});

describe('list: "Từ – Đến" on the time the money arrived', () => {
  beforeEach(() => {
    insertRows(raw, 'payments', [
      // 23:59:59 on 6/12 in Vietnam
      transfer(81, { transfer_at: '2026-12-06T16:59:59.000Z', created_at: '2026-12-06T16:59:59.000Z' }),
      // 00:00 on 7/12 in Vietnam
      transfer(82, { transfer_at: '2026-12-06T17:00:00.000Z', created_at: '2026-12-06T17:00:00.000Z' }),
      // no bank time: the time the row was written counts (23:30 on 7/12 in Vietnam)
      transfer(83, { transfer_at: null, created_at: '2026-12-07T16:30:00.000Z' }),
      // the bank time wins over the time written: 00:00 on 8/12 in Vietnam, written on 6/12
      transfer(84, { transfer_at: '2026-12-07T17:00:00.000Z', created_at: '2026-12-06T10:00:00.000Z' })
    ]);
  });

  const listIds = async (args: { from?: string; to?: string }, restrictToBranchIds: number[] | null = null) => {
    const result: any = await listUnmatchedTransfersImpl(db, tables, { status: 'open', ...args }, restrictToBranchIds);
    return { ids: result.items.map((item: any) => item.id).sort(), total: result.total };
  };

  it('one Vietnam day, both ends included; the total counts only those', async () => {
    expect(await listIds({ from: '2026-12-07', to: '2026-12-07' })).toEqual({ ids: [82, 83], total: 2 });
  });

  it('only "from" or only "to"', async () => {
    expect((await listIds({ from: '2026-12-07' })).ids).toEqual([82, 83, 84]);
    expect((await listIds({ to: '2026-12-06' })).ids).toEqual([81]);
  });

  it('no day or a text that is not a day lists every transfer', async () => {
    expect((await listIds({})).ids).toEqual([81, 82, 83, 84]);
    expect((await listIds({ from: 'abc', to: '' })).ids).toEqual([81, 82, 83, 84]);
  });

  it('keeps the branch limit of the staff member', async () => {
    expect((await listIds({ from: '2026-12-07', to: '2026-12-07' }, [3])).ids).toEqual([82, 83]);
    expect((await listIds({ from: '2026-12-07', to: '2026-12-07' }, [1])).ids).toEqual([]);
  });
});
