import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { validateVoucherForVRImpl, voucherInvoicePackageIds } from './vouchers';

// The voucher check runs on a real in-memory SQLite database: the voucher, where it applies (all_branches /
// voucher_branches), on what (all_packages / voucher_packages), the default branch and the Sales person.
const TABLES = ['branches', 'vouchers', 'voucher_branches', 'voucher_packages', 'staffs', 'ticket_packages', 'bookings'];
const NOW = '2026-09-01T00:00:00.000Z';
const voucherTables: any = {
  vouchers: schema.vouchers,
  ticket_packages: schema.ticket_packages,
  bookings: schema.bookings
};

/** A database with one default branch, the voucher (every branch, every package unless overridden) and the staff rows. */
function makeVoucherDb(voucher: Record<string, unknown>, staffRows: Array<Record<string, unknown>> = []) {
  const { db, raw } = makeSqliteDb(TABLES);
  insertRows(raw, 'branches', [{ id: 1, name: 'HN', code: 'HN', is_default: 1, created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'vouchers', [
    {
      name: String(voucher.code),
      used_count: 0,
      all_branches: 1,
      all_packages: 1,
      created_at: NOW,
      updated_at: NOW,
      ...voucher
    }
  ]);
  insertRows(raw, 'staffs', staffRows);
  return db;
}

describe('Voucher Backend Validation', () => {
  beforeAll(() => {
    vi.useFakeTimers();
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  it('Case 7: Backend API reject voucher khi gọi lúc 00:01 VN (hết hạn)', async () => {
    // Thời điểm 00:01 VN ngày 22/09 -> Bản chất UTC là 17:01 21/09
    vi.setSystemTime(new Date('2026-09-21T17:01:00.000Z'));

    // Giả lập DB trả về voucher có valid_until = 23:59 21/09 VN -> UTC là 16:59:59 21/09
    const db = makeVoucherDb({
      id: 1,
      code: 'TEST',
      is_active: true,
      valid_until: '2026-09-21T16:59:59.000Z',
      scope: 'vr'
    });

    const result = await validateVoucherForVRImpl(db, voucherTables, { code: 'TEST' });

    expect(result.valid).toBe(false);
    expect(result.error_code).toBe('VOUCHER_EXPIRED');
  });

  it('Case 6: Backend API duyệt voucher khi gọi lúc 23:58 VN (chưa hết hạn)', async () => {
    // Thời điểm 23:58 VN ngày 21/09 -> Bản chất UTC là 16:58 21/09
    vi.setSystemTime(new Date('2026-09-21T16:58:00.000Z'));

    const db = makeVoucherDb({
      id: 1,
      code: 'TEST2',
      is_active: true,
      valid_until: '2026-09-21T16:59:59.000Z',
      scope: 'vr',
      all_packages: 1 // Không block package nào
    });

    const result = await validateVoucherForVRImpl(db, voucherTables, {
      code: 'TEST2', 
      vr_subtotal: 100, 
      vr_items: [{ vr_package_id: 1, quantity: 1 }],
      vr_price_map: new Map([[1, 100]]) // Bỏ qua DB call
    });

    // Test chủ yếu là voucher KHÔNG BỊ BÁO VOUCHER_EXPIRED.
    // Kết quả sau cùng có thể valid: true hoặc lỗi khác tuỳ mock, quan trọng nhất vòng lặp datetime pass an toàn.
    expect(result.valid).toBe(true);
    expect(result.error_code).not.toBe('VOUCHER_EXPIRED');
  });

  it('a voucher that starts later names its start in Vietnam time (C9)', async () => {
    vi.setSystemTime(new Date('2026-09-21T10:00:00.000Z'));
    // 08:00 on 22/09 in Vietnam = 01:00 UTC
    const db = makeVoucherDb({ id: 1, code: 'LATER', is_active: true, valid_from: '2026-09-22T01:00:00.000Z', scope: 'vr' });

    const result = await validateVoucherForVRImpl(db, voucherTables, { code: 'LATER' });

    expect(result).toMatchObject({ valid: false, error_code: 'VOUCHER_NOT_YET_VALID' });
    expect(result.message).toContain('08:00');
    expect(result.message).toContain('22/9/2026');
  });
});

describe('vouchers that take the whole price off', () => {
  const baseVoucher = { id: 3, code: 'FREE', is_active: true, scope: 'vr', all_packages: 1 };
  const run = (voucher: any, saleStaff: any) =>
    validateVoucherForVRImpl(
      makeVoucherDb(
        voucher,
        saleStaff
          ? [
              {
                id: saleStaff.id,
                email: `staff${saleStaff.id}@example.com`,
                password: 'x',
                fullname: 'Root',
                is_super_admin: saleStaff.isSuperAdmin,
                is_active: saleStaff.isActive,
                created_at: NOW,
                updated_at: NOW
              }
            ]
          : []
      ),
      voucherTables,
      { code: voucher.code, vr_subtotal: 100, vr_items: [{ vr_package_id: 1, quantity: 1 }], vr_price_map: new Map([[1, 100]]) }
    );
  const superAdminSales = JSON.stringify({ note: '', sale_staff_id: 1, sale_name: 'Root' });

  it('a 100% voucher whose Sales person is a Super Admin makes the order 0đ', async () => {
    const result = await run({ ...baseVoucher, discount_type: 'percent', discount_value: 100, description: superAdminSales }, {
      id: 1,
      isSuperAdmin: true,
      isActive: true
    });
    expect(result.valid).toBe(true);
    expect(result.order_total_after).toBe(0);
  });

  it('a 100% voucher whose Sales person is not (or no longer) a Super Admin is refused', async () => {
    const result = await run({ ...baseVoucher, discount_type: 'percent', discount_value: 100, description: superAdminSales }, {
      id: 1,
      isSuperAdmin: false,
      isActive: true
    });
    expect(result.valid).toBe(false);
  });

  it('the description shown to the customer is the note only, never the JSON with the Sales person', async () => {
    const description = JSON.stringify({ sale_staff_id: 9, sale_name: 'Lan', sale_email: 'lan@example.com' });
    const result: any = await run({ ...baseVoucher, discount_type: 'fixed', discount_value: 10, description }, undefined);

    expect(result.valid).toBe(true);
    expect(result.voucher_details.description).toBe('');
    // the message reaches the browser too: no Sales person in it
    expect(result.message).not.toContain('Lan');
    expect(result.message).toBe('Áp dụng thành công: Tiết kiệm 10₫');
  });

  it('a plain-text description is still shown as the note', async () => {
    const result: any = await run({ ...baseVoucher, discount_type: 'fixed', discount_value: 10, description: 'Giảm 10đ' }, undefined);

    expect(result.voucher_details.description).toBe('Giảm 10đ');
  });

  it('a fixed voucher larger than the order cannot make it free', async () => {
    const result = await run({ ...baseVoucher, discount_type: 'fixed', discount_value: 500 }, undefined);
    expect(result.valid).toBe(false);
    expect(result.message).toBe('Mã này không áp dụng cho đơn có giá trị bằng hoặc thấp hơn mức giảm.');
  });
});

describe('the packages a voucher discounts', () => {
  it('voucherInvoicePackageIds: every package -> [], the chosen ones -> their ids, none or unknown -> [0] (never every package)', () => {
    expect(voucherInvoicePackageIds({ all_packages: true, package_ids: [] })).toEqual([]);
    expect(voucherInvoicePackageIds({ all_packages: false, package_ids: [4, 5] })).toEqual([4, 5]);
    expect(voucherInvoicePackageIds({ all_packages: false, package_ids: [] })).toEqual([0]);
    expect(voucherInvoicePackageIds(null)).toEqual([0]);
  });

  it('a voucher with no package chosen discounts no cart', async () => {
    const db = makeVoucherDb({ id: 1, code: 'NOPKG', is_active: true, scope: 'all', discount_type: 'fixed', discount_value: 10, all_packages: 0 });
    for (const cart of [
      { vr_subtotal: 100, vr_items: [{ vr_package_id: 1, quantity: 1 }], vr_price_map: new Map([[1, 100]]) },
      { movie_items: [{ package_id: 2, price: 100, quantity: 1 }] }
    ]) {
      const result = await validateVoucherForVRImpl(db, voucherTables, { code: 'NOPKG', ...cart } as any);
      expect(result.valid).toBe(false);
      expect(result.error_code).toBe('VOUCHER_PACKAGE_NOT_APPLICABLE');
    }
  });

  it('a voucher of chosen packages discounts a cart with one of them only', async () => {
    const db = makeVoucherDb({ id: 1, code: 'PKG4', is_active: true, scope: 'vr', discount_type: 'fixed', discount_value: 10, all_packages: 0 });
    await db.insert(schema.voucher_packages).values({ voucher_id: 1, package_id: 4 });
    const other = await validateVoucherForVRImpl(db, voucherTables, {
      code: 'PKG4', vr_subtotal: 100, vr_items: [{ vr_package_id: 1, quantity: 1 }], vr_price_map: new Map([[1, 100]])
    } as any);
    expect(other.error_code).toBe('VOUCHER_PACKAGE_NOT_APPLICABLE');
    const chosen = await validateVoucherForVRImpl(db, voucherTables, {
      code: 'PKG4', vr_subtotal: 100, vr_items: [{ vr_package_id: 4, quantity: 1 }], vr_price_map: new Map([[4, 100]])
    } as any);
    expect(chosen.valid).toBe(true);
  });
});

describe('uses per customer (per_user_limit)', () => {
  // Counted from the orders (docs/thiet-ke-database-dat-ve.md, D7): the customer's paid orders with the voucher, plus
  // the ones still waiting for payment inside their 10 minutes. Expired or failed orders never count.
  const order = (overrides: Record<string, unknown>) => ({
    voucher_id: 5,
    total_price: 100,
    ticket_count: 1,
    created_at: NOW,
    updated_at: NOW,
    email: 'khach@example.com',
    ...overrides
  });
  const check = (db: any, who: Record<string, unknown>) =>
    validateVoucherForVRImpl(db, voucherTables, {
      code: 'ONCE',
      vr_subtotal: 100,
      vr_items: [{ vr_package_id: 1, quantity: 1 }],
      vr_price_map: new Map([[1, 100]]),
      ...who
    } as any);

  function voucherDb(orders: Array<Record<string, unknown>>) {
    const { db, raw } = makeSqliteDb(TABLES);
    insertRows(raw, 'branches', [{ id: 1, name: 'HN', code: 'HN', is_default: 1, created_at: NOW, updated_at: NOW }]);
    insertRows(raw, 'vouchers', [
      { id: 5, code: 'ONCE', name: 'Once', is_active: 1, scope: 'vr', per_user_limit: 1, used_count: 0, all_branches: 1, all_packages: 1, created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'bookings', orders.map((row, index) => order({ id: index + 1, ...row })));
    return db;
  }

  it('refuses a customer (account or email) with a paid order that used it', async () => {
    const byAccount = await check(voucherDb([{ user_id: 3, payment_status: 'paid' }]), { user_id: 3 });
    const byEmail = await check(voucherDb([{ payment_status: 'paid' }]), { email: 'KHACH@example.com' });
    expect(byAccount.error_code).toBe('VOUCHER_PER_USER_LIMIT_REACHED');
    expect(byEmail.error_code).toBe('VOUCHER_PER_USER_LIMIT_REACHED');
  });

  it('counts an order still waiting for payment, not an expired one', async () => {
    const waiting = await check(
      voucherDb([{ user_id: 3, payment_status: 'pending', payment_expires_at: '2999-01-01T00:00:00.000Z' }]),
      { user_id: 3 }
    );
    const expired = await check(voucherDb([{ user_id: 3, payment_status: 'expired' }]), { user_id: 3 });
    expect(waiting.error_code).toBe('VOUCHER_PER_USER_LIMIT_REACHED');
    expect(expired.valid).toBe(true);
  });
});
