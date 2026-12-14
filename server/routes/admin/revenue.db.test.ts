import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { insertOrderLines } from '../../test-utils/order-rows';
import { listTransactionsImpl, getTransactionByIdImpl, buildOrderHistory } from './payments';

// These tests run the real SQL on an in-memory SQLite database, so the WHERE clauses are really exercised.

const TABLES = [
  'movies',
  'movie_branches',
  'toys',
  'users',
  'accounts',
  'bookings',
  'ticket_packages',
  'package_branches',
  'branches',
  'booking_items',
  'booking_item_movies',
  'vouchers',
  'voucher_branches',
  'voucher_packages'
];

const tables: any = {
  movies: (schema as any).movies,
  toys: (schema as any).toys,
  users: (schema as any).users,
  accounts: (schema as any).accounts,
  bookings: (schema as any).bookings,
  ticket_packages: (schema as any).ticket_packages,
  branches: (schema as any).branches,
  vouchers: (schema as any).vouchers
};

let db: any;
let raw: any;
let nextId = 1;

function booking(overrides: Record<string, unknown>) {
  return {
    id: nextId++,
    user_id: null,
    email: 'guest@example.com',
    branch_id: 1,
    booking_type: 'movie',
    payment_status: 'paid',
    payment_method: 'vietqr',
    total_price: 100000,
    ticket_count: 1,
    created_at: '2026-06-15T03:00:00.000Z',
    paid_at: '2026-06-15T03:05:00.000Z',
    ...overrides
  };
}

beforeEach(() => {
  nextId = 1;
  ({ db, raw } = makeSqliteDb(TABLES));
});

afterEach(() => {
  vi.useRealTimers();
});

// The dashboard and revenue report tests are in dashboard-metrics.db.test.ts.

describe('transaction list filters (Vietnam days)', () => {
  const baseArgs: any = { page: 1, pageSize: 100, searchText: '', status: 'all', sort: 'created_at', dir: 'asc', payment_method: '' };

  beforeEach(() => {
    insertRows(raw, 'bookings', [
      booking({ id: 401, created_at: '2026-10-31T17:00:00.000Z', paid_at: '2026-10-31T17:05:00.000Z' }), // 00:00 VN on 1 Nov
      booking({ id: 402, created_at: '2026-11-30T16:59:00.000Z', paid_at: '2026-11-30T16:59:30.000Z' }), // 23:59 VN on 30 Nov
      booking({ id: 403, created_at: '2026-10-31T16:59:00.000Z', paid_at: '2026-10-31T16:59:30.000Z' }), // 23:59 VN on 31 Oct: outside
      booking({ id: 404, created_at: '2026-11-30T17:00:00.000Z', paid_at: '2026-11-30T17:01:00.000Z' }), // 00:00 VN on 1 Dec: outside
      booking({ id: 405, payment_status: 'pending', paid_at: null, created_at: '2026-11-15T03:00:00.000Z' }),
      booking({ id: 406, created_at: '2026-10-31T10:00:00.000Z', paid_at: '2026-11-10T03:00:00.000Z' }) // created in Oct, paid in Nov
    ]);
  });

  const ids = async (extra: Record<string, unknown>) => {
    const result: any = await listTransactionsImpl(db, tables, { ...baseArgs, ...extra });
    return result.items.map((item: any) => item.id).sort((a: number, b: number) => a - b);
  };

  it('1 to 30 November shows the orders of both border days, and not the days next to them', async () => {
    expect(await ids({ from: '2026-11-01', to: '2026-11-30' })).toEqual([401, 402, 405, 406]);
  });

  it('a single day is not empty', async () => {
    expect(await ids({ from: '2026-11-01', to: '2026-11-01' })).toEqual([401]);
    expect(await ids({ from: '2026-11-30', to: '2026-11-30' })).toEqual([402]);
  });

  it('paid orders are found by the day paid, the others by the day created', async () => {
    expect(await ids({ status: 'paid', from: '2026-11-10', to: '2026-11-10' })).toEqual([406]);
    expect(await ids({ status: 'pending', from: '2026-11-15', to: '2026-11-15' })).toEqual([405]);
    expect(await ids({ status: 'pending', from: '2026-11-10', to: '2026-11-10' })).toEqual([]);
  });

  it('works with one end only', async () => {
    expect(await ids({ from: '2026-11-30' })).toEqual([402, 404]);
    expect(await ids({ to: '2026-10-31' })).toEqual([403]);
  });
});

describe('ticket count in the list', () => {
  it('shows the tickets of the order: 3 VR tickets are 3, not 6', async () => {
    insertRows(raw, 'bookings', [booking({ id: 501, booking_type: 'vr', ticket_count: 3 }), booking({ id: 502, booking_type: 'combo_vr', ticket_count: 4 })]);
    insertOrderLines(raw, [
      { booking_id: 501, package_id: 4, package_type: 'vr', package_name: 'VR 30', unit_price: 50000, quantity: 3 },
      { booking_id: 502, package_id: 1, package_type: 'movie', package_name: 'Vé', unit_price: 50000, quantity: 2 },
      { booking_id: 502, package_id: 4, package_type: 'vr', package_name: 'VR 30', unit_price: 50000, quantity: 2 }
    ]);

    const result: any = await listTransactionsImpl(db, tables, {
      page: 1,
      pageSize: 100,
      searchText: '',
      status: 'all',
      sort: 'created_at',
      dir: 'asc',
      payment_method: ''
    });

    const counts = Object.fromEntries(result.items.map((item: any) => [item.id, item.ticketCount]));
    expect(counts[501]).toBe(3);
    expect(counts[502]).toBe(4);
    const combo = result.items.find((item: any) => item.id === 502);
    expect(combo.items.map((line: any) => [line.package_name, line.quantity])).toEqual([
      ['Vé', 2],
      ['VR 30', 2]
    ]);
    expect(combo).not.toHaveProperty('ticket_package_name');
    expect(combo).not.toHaveProperty('vr_items');
    expect(combo.items.map((line: any) => line.package_type)).toEqual(['movie', 'vr']);
  });

  it('reads the VR lines of more than 100 orders without a database error', async () => {
    const orders = Array.from({ length: 150 }, (_, i) => booking({ id: 1000 + i, booking_type: 'vr', ticket_count: 1 }));
    insertRows(raw, 'bookings', orders);
    insertOrderLines(
      raw,
      orders.map((order) => ({ booking_id: order.id, package_id: 4, package_type: 'vr' as const, package_name: 'VR', unit_price: 1, quantity: 1 }))
    );

    const result: any = await listTransactionsImpl(db, tables, {
      page: 1,
      pageSize: 150,
      searchText: '',
      status: 'all',
      sort: 'created_at',
      dir: 'asc',
      payment_method: ''
    });

    expect(result.items).toHaveLength(150);
    expect(result.items.every((item: any) => item.items.length === 1)).toBe(true);
  });
});

describe('transaction list rows', () => {
  const args: any = { page: 1, pageSize: 100, searchText: '', status: 'all', sort: 'created_at', dir: 'asc', payment_method: '' };

  it('lists an order once even when its user has two accounts', async () => {
    insertRows(raw, 'users', [{ id: 7, fullname: 'Khach A' }]);
    insertRows(raw, 'accounts', [
      { id: 1, user_id: 7, email: 'a@example.com', login_type: 'email' },
      { id: 2, user_id: 7, email: 'a@gmail.example', login_type: 'google' }
    ]);
    insertRows(raw, 'bookings', [booking({ id: 601, user_id: 7 })]);

    const result: any = await listTransactionsImpl(db, tables, args);

    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].userName).toBe('Khach A');
    expect(result.items[0].has_account).toBe(true);
  });

  it('has_account is false for a guest order: no user, or a user without an account', async () => {
    insertRows(raw, 'users', [
      { id: 7, fullname: 'Khach A' },
      { id: 8, fullname: 'Khach vang lai' }
    ]);
    insertRows(raw, 'accounts', [{ id: 1, user_id: 7, email: 'a@example.com', login_type: 'email' }]);
    insertRows(raw, 'bookings', [
      booking({ id: 611, user_id: 7 }),
      booking({ id: 612, user_id: 8 }),
      booking({ id: 613, user_id: null, name: 'Tran B' }),
      booking({ id: 614, user_id: null })
    ]);

    const rows = Object.fromEntries((await listTransactionsImpl(db, tables, args)).items.map((item: any) => [item.id, item]));

    expect(rows[611].has_account).toBe(true);
    expect(rows[612].has_account).toBe(false);
    expect(rows[613].has_account).toBe(false);
    // A guest order shows the name typed on the order; with none, the generic "Khách vãng lai"
    expect(rows[613].userName).toBe('Tran B');
    expect(rows[614].userName).toBe('Khách vãng lai');
  });

  it('sends only the fields the list and the export read', async () => {
    insertRows(raw, 'vouchers', [
      {
        id: 3,
        code: 'SALE10',
        name: 'Sale',
        description: '{"sale_staff_id":9,"sale_name":"Lan","sale_email":"lan@example.com"}',
        scope: 'all',
        discount_type: 'fixed',
        discount_value: 10000,
        all_branches: 1,
        all_packages: 1,
        created_at: '2026-01-01',
        updated_at: '2026-01-01'
      }
    ]);
    insertRows(raw, 'bookings', [booking({ id: 602, voucher_id: 3, expiry_date: '2099-01-01T00:00:00.000Z' })]);

    const [item]: any[] = (await listTransactionsImpl(db, tables, args)).items;

    expect(item).toMatchObject({ id: 602, voucher_code: 'SALE10', sale_name: 'Lan', sale_email: 'lan@example.com', expired: false });
    for (const dropped of ['bookingId', 'name', 'daysLeft', 'expiryDate', 'payment_expires_at', 'voucher_id', 'sale_staff_id', 'user_id', 'transactionId']) {
      expect(item).not.toHaveProperty(dropped);
    }
  });
});

describe('transaction list: the real booking code', () => {
  const args: any = { page: 1, pageSize: 100, searchText: '', status: 'all', sort: 'created_at', dir: 'asc', payment_method: '' };

  it('real_booking_code is the booking code only, and booking_code keeps its fallbacks', async () => {
    insertRows(raw, 'bookings', [
      booking({ id: 801, booking_code: 'BK260801', pay_txt_code: 'CS801' }),
      booking({ id: 802, booking_code: null, pay_txt_code: 'CS802', payment_status: 'pending', paid_at: null }),
      booking({ id: 803, booking_code: null, pay_txt_code: null, payment_status: 'pending', paid_at: null })
    ]);

    const rows = Object.fromEntries((await listTransactionsImpl(db, tables, args)).items.map((item: any) => [item.id, item]));

    expect(rows[801]).toMatchObject({ booking_code: 'BK260801', real_booking_code: 'BK260801' });
    expect(rows[802]).toMatchObject({ booking_code: 'CS802', real_booking_code: null });
    expect(rows[803]).toMatchObject({ booking_code: 'BK803', real_booking_code: null });
  });
});

describe('transaction detail', () => {
  it('sends no raw voucher description or combo, the packages from the lines, and reads the audit names', async () => {
    const detailDb = makeSqliteDb([...TABLES, 'auditLogs', 'staffs', 'payments']);
    insertRows(detailDb.raw, 'branches', [{ id: 1, name: 'CN 1', code: 'CN1', created_at: 'x', updated_at: 'x' }]);
    insertRows(detailDb.raw, 'vouchers', [
      {
        id: 3,
        code: 'SALE10',
        name: 'Sale',
        description: '{"sale_staff_id":9,"sale_name":"Lan"}',
        scope: 'vr',
        discount_type: 'fixed',
        discount_value: 10000,
        all_branches: 1,
        all_packages: 0,
        created_at: 'x',
        updated_at: 'x'
      }
    ]);
    insertRows(detailDb.raw, 'voucher_packages', [{ voucher_id: 3, package_id: 4 }]);
    insertRows(detailDb.raw, 'bookings', [booking({ id: 701, booking_type: 'combo_vr', voucher_id: 3, total_price: 190000 })]);
    insertOrderLines(detailDb.raw, [
      {
        id: 1,
        booking_id: 701,
        package_id: 2,
        package_name: 'Vé đôi',
        unit_price: 50000,
        quantity: 2,
        movies: [
          { movie_id: 8, title: 'Phim A' },
          { movie_id: 9, title: 'Phim B' }
        ]
      },
      {
        id: 2,
        booking_id: 701,
        package_id: 4,
        package_type: 'vr',
        package_name: 'VR 30',
        unit_price: 50000,
        quantity: 2,
        voucher_discount_amount: 10000
      }
    ]);
    // Orders are placed on the web (no "create" line); staff actions on an order are confirm_payment, check_in, ...
    insertRows(detailDb.raw, 'auditLogs', [
      { id: 1, staff_fullname: 'Nhan vien A', action: 'confirm_payment', entity_type: 'booking', entity_id: '701', created_at: '2026-11-30 10:00:00' },
      { id: 2, staff_fullname: 'Nhan vien B', action: 'check_in', entity_type: 'booking', entity_id: '701', created_at: '2026-11-30 12:00:00' }
    ]);

    const detail: any = await getTransactionByIdImpl(detailDb.db, { ...tables, auditLogs: (schema as any).auditLogs, staffs: (schema as any).staffs, payments: (schema as any).payments }, 701);

    expect(detail.voucher_info).toMatchObject({ scope: 'vr', sale_name: 'Lan', applicable_ids: [4] });
    expect(detail.voucher_info).not.toHaveProperty('description');
    expect(detail.voucher_info).not.toHaveProperty('sale_staff_id');
    // The old summary fields are gone: the screens read the lines
    for (const field of ['ticket_package', 'movie_title', 'ticket_package_name', 'vr_items']) expect(detail).not.toHaveProperty(field);
    expect(detail.booking_details).not.toHaveProperty('combo');
    expect(detail.items[0].movies.map((movie: any) => movie.title)).toEqual(['Phim A', 'Phim B']);
    expect(detail.items[1]).toMatchObject({
      package_id: 4,
      package_name: 'VR 30',
      quantity: 2,
      unit_price: 50000,
      voucher_discount_amount: 10000,
      line_total: 90000
    });
    expect(detail.items.map((line: any) => line.line_total)).toEqual([100000, 90000]);
    expect(detail.items.reduce((sum: number, line: any) => sum + line.line_total, 0)).toBe(190000);
    expect(detail.tracking).toEqual({ created_by_staff_name: null, updated_by_staff_name: 'Nhan vien B', updated_action: 'check_in' });

    // "Đã xử lý" on one of the order's money rows (written for the money row, entity "payment") is the latest action;
    // a money row of another order is not
    insertRows(detailDb.raw, 'payments', [
      { id: 31, booking_id: 701, source: 'sepay', sepay_id: 'S31', amount: 190000, result: 'matched', issue: 'wrong_account', created_at: '2026-11-30 13:00:00' }
    ]);
    insertRows(detailDb.raw, 'auditLogs', [
      { id: 3, staff_fullname: 'Nhan vien C', action: 'action_item_resolved', entity_type: 'payment', entity_id: '31', created_at: '2026-11-30 14:00:00' },
      { id: 4, staff_fullname: 'Nhan vien D', action: 'action_item_resolved', entity_type: 'payment', entity_id: '32', created_at: '2026-11-30 15:00:00' }
    ]);
    // (Live D1 keeps audit_logs.entity_id as text, '31'; this SQLite copy stores a number. The lookup matches both forms;
    // the text form was checked on a local copy of the database.)
    const afterMoneyRow: any = await getTransactionByIdImpl(detailDb.db, { ...tables, auditLogs: (schema as any).auditLogs, staffs: (schema as any).staffs, payments: (schema as any).payments }, 701);
    expect(afterMoneyRow.tracking).toEqual({ created_by_staff_name: null, updated_by_staff_name: 'Nhan vien C', updated_action: 'action_item_resolved' });
  });

  it('tells the history of the order, oldest first: created, money, emails and staff actions, without internal ids', async () => {
    const detailDb = makeSqliteDb([...TABLES, 'auditLogs', 'staffs', 'payments', 'email_logs']);
    insertRows(detailDb.raw, 'branches', [{ id: 1, name: 'CN 1', code: 'CN1', created_at: 'x', updated_at: 'x' }]);
    insertRows(detailDb.raw, 'bookings', [
      booking({
        id: 702,
        email: 'khach@example.com',
        total_price: 550000,
        created_at: '2026-12-07T02:06:00.000Z',
        paid_at: '2026-12-07T02:07:00.000Z',
        checked_in_at: '2026-12-08T12:32:00.000Z'
      })
    ]);
    insertRows(detailDb.raw, 'payments', [
      {
        id: 41,
        booking_id: 702,
        source: 'sepay',
        sepay_id: 'S41',
        amount: 550000,
        result: 'matched',
        transfer_at: '2026-12-07T02:07:00.000Z',
        created_at: '2026-12-07T02:07:05.000Z'
      },
      {
        id: 42,
        booking_id: 702,
        source: 'sepay',
        sepay_id: 'S42',
        amount: 550000,
        result: 'duplicate',
        issue: 'duplicate',
        transfer_at: '2026-12-07T02:14:00.000Z',
        created_at: '2026-12-07T02:14:05.000Z'
      },
      // another order's money is not part of this history
      { id: 43, booking_id: 703, source: 'sepay', sepay_id: 'S43', amount: 1000, result: 'matched', created_at: '2026-12-07T02:20:00.000Z' }
    ]);
    insertRows(detailDb.raw, 'email_logs', [
      {
        id: 51,
        recipient: 'khach@example.com',
        subject: 'Vé',
        email_type: 'booking_confirmation',
        status: 'sent',
        booking_id: 702,
        sent_at: '2026-12-07T02:07:30.000Z',
        created_at: '2026-12-07T02:07:10.000Z',
        updated_at: 'x'
      },
      {
        id: 52,
        recipient: 'khach@example.com',
        subject: 'Vé',
        email_type: 'booking_confirmation',
        status: 'failed',
        booking_id: 702,
        sent_at: null,
        created_at: '2026-12-08T03:15:02.000Z',
        updated_at: 'x'
      }
    ]);
    insertRows(detailDb.raw, 'auditLogs', [
      { id: 11, staff_fullname: 'Lê Minh', action: 'resend_booking_email', entity_type: 'booking', entity_id: '702', created_at: '2026-12-08T03:15:00.000Z' },
      { id: 12, staff_fullname: 'Trần Thu Hà', action: 'check_in', entity_type: 'booking', entity_id: '702', created_at: '2026-12-08T12:32:00.000Z' },
      {
        id: 13,
        staff_fullname: 'Ngô Lan',
        action: 'action_item_resolved',
        entity_type: 'payment',
        entity_id: '42',
        new_values: '{"note":"đã hoàn tiền","how":"handled"}',
        created_at: '2026-12-08T13:00:00.000Z'
      },
      // a staff action that is not part of an order's history, and one on another order
      { id: 14, staff_fullname: 'Lê Minh', action: 'update', entity_type: 'booking', entity_id: '702', created_at: '2026-12-08T13:10:00.000Z' },
      { id: 15, staff_fullname: 'Lê Minh', action: 'check_in', entity_type: 'booking', entity_id: '703', created_at: '2026-12-08T13:20:00.000Z' }
    ]);
    const historyTables = {
      ...tables,
      auditLogs: (schema as any).auditLogs,
      staffs: (schema as any).staffs,
      payments: (schema as any).payments,
      email_logs: (schema as any).email_logs
    };

    const detail: any = await getTransactionByIdImpl(detailDb.db, historyTables, 702);

    expect(detail.history).toEqual([
      { at: '2026-12-07T02:06:00.000Z', kind: 'created', text: 'Tạo đơn', staff_name: null, detail: 'khách đặt trên web' },
      { at: '2026-12-07T02:07:00.000Z', kind: 'paid', text: 'Đã thanh toán 550.000 đ', staff_name: null, detail: 'SePay tự xác nhận' },
      { at: '2026-12-07T02:07:30.000Z', kind: 'email', text: 'Gửi email vé', staff_name: null, detail: 'tới khach@example.com · đã gửi' },
      { at: '2026-12-07T02:14:00.000Z', kind: 'money_issue', text: 'Chuyển trùng 550.000 đ', staff_name: null, detail: 'chờ xử lý' },
      { at: '2026-12-08T03:15:02.000Z', kind: 'email', text: 'Gửi lại email vé', staff_name: 'Lê Minh', detail: 'gửi lỗi' },
      { at: '2026-12-08T12:32:00.000Z', kind: 'check_in', text: 'Soát vé', staff_name: 'Trần Thu Hà', detail: null },
      { at: '2026-12-08T13:00:00.000Z', kind: 'resolved', text: 'Xử lý khoản tiền', staff_name: 'Ngô Lan', detail: 'đã hoàn tiền' }
    ]);
    // The old fields stay for the other screens
    expect(detail.payment_rows).toHaveLength(2);
    expect(detail.booking_details.checked_in_by_staff_name).toBe('Trần Thu Hà');

    // Without the email table the history leaves the emails out, and the resend stays a step of its own
    const { email_logs: _emailLogs, ...withoutEmailTable } = historyTables;
    const withoutEmails: any = await getTransactionByIdImpl(detailDb.db, withoutEmailTable, 702);
    expect(withoutEmails.history.filter((step: any) => step.kind === 'email')).toEqual([
      { at: '2026-12-08T03:15:00.000Z', kind: 'email', text: 'Gửi lại email vé', staff_name: 'Lê Minh', detail: null }
    ]);
  });

  it('pairs a staff confirmation with the money row it wrote, and tells a cancelled or expired order', () => {
    const paidByHand = buildOrderHistory({
      booking: { created_at: '2026-11-30 09:00:00', payment_status: 'paid' },
      moneyRows: [
        { source: 'manual', amount: 200000, result: 'matched', issue: null, staff_name: 'Nhan vien A', created_at: '2026-11-30 10:00:01' }
      ],
      auditLogs: [
        {
          action: 'confirm_payment',
          entityType: 'booking',
          staffFullname: 'Nhan vien A',
          createdAt: '2026-11-30 10:00:00',
          newValues: '{"note":"khách trả tiền mặt"}'
        }
      ],
      emailLogs: []
    });
    expect(paidByHand).toEqual([
      { at: '2026-11-30T09:00:00.000Z', kind: 'created', text: 'Tạo đơn', staff_name: null, detail: 'khách đặt trên web' },
      {
        at: '2026-11-30T10:00:00.000Z',
        kind: 'paid',
        text: 'Đã thanh toán 200.000 đ',
        staff_name: 'Nhan vien A',
        detail: 'xác nhận tay · khách trả tiền mặt'
      }
    ]);

    const cancelled = buildOrderHistory({
      booking: { created_at: '2026-11-30T09:00:00.000Z', payment_status: 'cancelled', closed_at: '2026-11-30T11:00:00.000Z' },
      moneyRows: [],
      auditLogs: [],
      emailLogs: []
    });
    expect(cancelled.map((step) => step.text)).toEqual(['Tạo đơn', 'Đã hủy đơn']);

    const expired = buildOrderHistory({
      booking: { created_at: '2026-11-30T09:00:00.000Z', payment_status: 'expired', payment_expires_at: '2026-11-30T09:15:00.000Z' },
      moneyRows: [],
      auditLogs: [],
      emailLogs: []
    });
    expect(expired.map((step) => [step.at, step.text])).toEqual([
      ['2026-11-30T09:00:00.000Z', 'Tạo đơn'],
      ['2026-11-30T09:15:00.000Z', 'Hết hạn thanh toán']
    ]);

    // Closed before migration 0007 (no closed_at): the cancel step takes the order's last change, as the strip does
    const cancelledBefore0007 = buildOrderHistory({
      booking: {
        created_at: '2026-11-30 05:29:00',
        payment_status: 'cancelled',
        closed_at: null,
        updated_at: '2026-11-30 05:30:00'
      },
      moneyRows: [],
      auditLogs: [],
      emailLogs: []
    });
    expect(cancelledBefore0007.map((step) => [step.at, step.text])).toEqual([
      ['2026-11-30T05:29:00.000Z', 'Tạo đơn'],
      ['2026-11-30T05:30:00.000Z', 'Đã hủy đơn']
    ]);
  });
});
