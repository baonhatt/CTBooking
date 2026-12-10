import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listVouchersImpl, listDeletedVouchersImpl } from './vouchers';

// The "Tình trạng" filter of the voucher list (the old on / off switch is one of its choices now) and the trimmed
// search, on an in-memory SQLite database so the SQL really runs.

const S = schema as any;
const tables = { vouchers: S.vouchers, bookings: S.bookings };

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
const STAMP = '2026-11-01T00:00:00.000Z';

let db: any;
let raw: any;

function voucher(id: number, fields: Record<string, unknown> = {}) {
  return {
    id,
    code: 'V' + id,
    name: 'Voucher ' + id,
    scope: 'all',
    discount_type: 'fixed',
    discount_value: 10000,
    used_count: 0,
    usage_limit: null,
    is_active: 1,
    all_branches: 1,
    all_packages: 1,
    valid_from: daysFromNow(-10),
    valid_until: daysFromNow(10),
    created_at: STAMP,
    updated_at: STAMP,
    ...fields
  };
}

const list = async (args: Record<string, unknown> = {}) =>
  ((await listVouchersImpl(db, tables, { page: 1, pageSize: 50, q: '', ...args })) as any).items
    .map((item: any) => item.id)
    .sort((first: number, second: number) => first - second);

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['vouchers', 'voucher_branches', 'voucher_packages', 'bookings', 'staffs']));
  insertRows(raw, 'vouchers', [
    voucher(1), // usable
    voucher(2, { is_active: 0 }), // switched off
    voucher(3, { valid_from: daysFromNow(2) }), // not started
    voucher(4, { valid_until: daysFromNow(-1) }), // expired
    voucher(5, { usage_limit: 10, used_count: 10 }), // no use left
    voucher(6, { usage_limit: 10, used_count: 9 }), // nearly out, still usable
    voucher(7, { valid_from: null, valid_until: null }), // no dates: usable
    voucher(8, { code: 'DEL', deleted_at: STAMP }) // deleted: never listed
  ]);
});

describe('voucher list: Tình trạng', () => {
  it('active / inactive read the on / off switch', async () => {
    expect(await list({ status: 'active' })).toEqual([1, 3, 4, 5, 6, 7]);
    expect(await list({ status: 'inactive' })).toEqual([2]);
  });

  it('usable: on, started, not expired, uses left', async () => {
    expect(await list({ status: 'usable' })).toEqual([1, 6, 7]);
  });

  it('the date and quota states still work', async () => {
    expect(await list({ status: 'upcoming' })).toEqual([3]);
    expect(await list({ status: 'expired' })).toEqual([4]);
    expect(await list({ status: 'out_of_quota' })).toEqual([5]);
    expect(await list({ status: 'low_quota' })).toEqual([6]);
  });

  it('no status (or an unknown one) lists every voucher that is not deleted', async () => {
    expect(await list()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(await list({ status: 'nonsense' })).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('voucher search', () => {
  it('ignores the spaces around a pasted code', async () => {
    expect(await list({ q: '  v5 ' })).toEqual([5]);
  });

  it('the deleted list too', async () => {
    const result: any = await listDeletedVouchersImpl(db, { vouchers: S.vouchers }, { search: ' del ' });
    expect(result.items.map((item: any) => item.id)).toEqual([8]);
  });
});

describe('voucher list: Nhân viên bán', () => {
  beforeEach(() => {
    raw.exec('DELETE FROM vouchers');
    insertRows(raw, 'vouchers', [
      voucher(1, { description: JSON.stringify({ desc: '', sale_staff_id: 10 }) }),
      voucher(2, { description: JSON.stringify({ desc: '', sale_staff_id: 1 }) }),
      voucher(3, { description: JSON.stringify({ desc: 'no sale', sale_staff_id: null }) }),
      voucher(4, { description: 'plain text' }),
      voucher(5, { description: null })
    ]);
  });

  it('a staff id lists the vouchers credited to that staff member only (1 never matches 10)', async () => {
    expect(await list({ sale_staff_id: '1' })).toEqual([2]);
    expect(await list({ sale_staff_id: 10 })).toEqual([1]);
  });

  it('"none" (Voucher chung) lists the vouchers with no Sale', async () => {
    expect(await list({ sale_staff_id: 'none' })).toEqual([3, 4, 5]);
  });
});
