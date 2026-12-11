import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { countActionItemsImpl, listEmailIssuesImpl, listOrderIssuesImpl, resolveActionItemImpl } from './action-items';
import { listUnmatchedTransfersImpl, parseMoneySearch } from './unmatched-transfers';
import { vnTodayDate } from '../../lib/vn-time';

/** A refund is never dated before the day the money came in (the money rows here arrive now) */
const REFUND_DAY = vnTodayDate(new Date());

// The real SQL on an in-memory SQLite database, so the branch rules and the D1 limits are really run.
// The money items of "Đơn cần xử lý" are payments rows (issue late / short / too much / duplicate).

const tables: any = {
  auditLogs: (schema as any).auditLogs,
  bookings: (schema as any).bookings,
  email_logs: (schema as any).email_logs,
  payments: (schema as any).payments,
  staff_branches: (schema as any).staffBranches
};

const STAFF = { id: 7, email: 'staff@example.com', fullname: 'Nhân viên A' };

let db: any;
let raw: any;

const recent = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

/** A transfer for an order that did not pay it automatically */
function moneyRow(id: number, bookingId: number, issue = 'late') {
  return {
    id,
    booking_id: bookingId,
    source: 'sepay',
    sepay_id: 'S' + id,
    amount: 100000,
    bank_ref: 'FT' + id,
    result: issue,
    issue,
    note: issue === 'late' ? 'ngân hàng ghi nhận chuyển khoản sau 10 phút thanh toán' : null,
    created_at: recent()
  };
}

/** A failed email; the staff_* kinds go to a staff member (recipient_type 'staff'), as the mailer writes them */
function failedEmail(id: number, bookingId: number | null, emailType = 'booking_confirmation') {
  return {
    id,
    recipient: 'khach' + id + '@example.com',
    subject: 'Vé',
    email_type: emailType,
    recipient_type: emailType.startsWith('staff_') ? 'staff' : 'user',
    status: 'failed',
    error_message: 'timeout',
    booking_id: bookingId,
    created_at: recent(),
    updated_at: recent()
  };
}

/** D1 refuses a query with more than 100 bound values; SQLite does not, so the test checks it. */
const D1_MAX_BOUND_VALUES = 100;
let largestBinding = 0;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['auditLogs', 'bookings', 'email_logs', 'payments', 'branch_payment_accounts', 'staffBranches']));
  largestBinding = 0;
  const prepare = raw.prepare.bind(raw);
  raw.prepare = (sqlText: string) => {
    const statement = prepare(sqlText);
    largestBinding = Math.max(largestBinding, (sqlText.match(/\?/g) || []).length);
    return statement;
  };
});

describe('action items count', () => {
  it('counts 250 open money rows without a too-many-values error; a paid order does not settle its money', async () => {
    const bookings = Array.from({ length: 250 }, (_, index) => ({
      id: index + 1,
      branch_id: 1,
      payment_status: 'expired',
      total_price: 100000,
      pay_txt_code: 'CS' + String(index).padStart(12, '0')
    }));
    insertRows(raw, 'bookings', bookings);
    insertRows(raw, 'payments', bookings.map((booking) => moneyRow(1000 + booking.id, booking.id)));
    // Two of them were handled; one order became paid some other way: its late money still needs a decision
    raw.prepare('UPDATE payments SET resolved_at = ? WHERE id IN (1001, 1002)').run(recent());
    raw.prepare('UPDATE bookings SET payment_status = ? WHERE id = ?').run('paid', 3);

    const result = await countActionItemsImpl(db, tables, null);

    expect(result.orders).toBe(248);
    expect(largestBinding).toBeLessThanOrEqual(D1_MAX_BOUND_VALUES);
  });

  it('matches the open list, by branch, and counts unmatched transfers', async () => {
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 1, payment_status: 'expired', total_price: 100000 },
      { id: 2, branch_id: 2, payment_status: 'expired', total_price: 100000 }
    ]);
    insertRows(raw, 'payments', [
      moneyRow(11, 1),
      moneyRow(12, 2),
      // money of no order: into the branch 1 account (counted for branch 1 staff) and into another account (not, B36)
      { ...moneyRow(13, 1), booking_id: null, issue: 'unmatched', result: 'unmatched', account_number: '0071000123' },
      { ...moneyRow(14, 1), booking_id: null, issue: 'unmatched', result: 'unmatched', account_number: '9999999999' }
    ]);
    insertRows(raw, 'branch_payment_accounts', [{ branch_id: 1, bank_code: 'MB', account_number: '0071000123' }]);
    insertRows(raw, 'email_logs', [failedEmail(21, 1), failedEmail(22, null, 'staff_credentials')]);

    const count = await countActionItemsImpl(db, tables, [1]);
    const orders = await listOrderIssuesImpl(db, tables, { status: 'open' }, [1]);
    const emails = await listEmailIssuesImpl(db, tables, { status: 'open' }, [1]);

    expect(count).toMatchObject({ unmatched: 1, orders: 1, emails: 1, total: 3 });
    expect(orders.total).toBe(1);
    expect(emails.total).toBe(1);
  });
});

describe('failed emails and branches (the email log rule, plan 7.5)', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 1, payment_status: 'paid', total_price: 100000 },
      { id: 2, branch_id: 2, payment_status: 'paid', total_price: 100000 }
    ]);
    insertRows(raw, 'staffBranches', [
      { staff_id: 7, branch_id: 1 },
      { staff_id: 8, branch_id: 2 }
    ]);
    insertRows(raw, 'email_logs', [
      // tied to an order of branch 1 / of branch 2
      failedEmail(21, 1),
      failedEmail(24, 2),
      // to a staff member of branch 1 / of branch 2 / no longer known (staff_id cleared)
      { ...failedEmail(22, null, 'staff_credentials'), staff_id: 7 },
      { ...failedEmail(25, null, 'staff_otp'), staff_id: 8 },
      { ...failedEmail(26, null, 'staff_otp'), staff_id: null },
      // customer account mails tied to no order, one stored without a recipient type
      failedEmail(23, null, 'otp'),
      { ...failedEmail(27, null, 'reset_password'), recipient_type: null }
    ]);
  });

  /** The open list and the sidebar count of one caller: they must always agree */
  async function seenBy(restrictToBranchIds: number[] | null) {
    const list = await listEmailIssuesImpl(db, tables, { status: 'open' }, restrictToBranchIds);
    const count = await countActionItemsImpl(db, tables, restrictToBranchIds);
    return { ids: list.items.map((item: any) => item.id).sort(), total: list.total, count: count.emails };
  }

  it('branch staff: the orders of their branches, the staff of their branches, every customer account mail', async () => {
    expect(await seenBy([1])).toEqual({ ids: [21, 22, 23, 27], total: 4, count: 4 });
    expect(await seenBy([2])).toEqual({ ids: [23, 24, 25, 27], total: 4, count: 4 });
    expect(await seenBy([1, 2])).toEqual({ ids: [21, 22, 23, 24, 25, 27], total: 6, count: 6 });
  });

  it('a mail to a staff member no longer known is for the Super Admin only', async () => {
    expect((await seenBy([1, 2])).ids).not.toContain(26);
    expect((await seenBy(null)).ids).toContain(26);
  });

  it('staff without a branch see only the customer account mails', async () => {
    expect(await seenBy([])).toEqual({ ids: [23, 27], total: 2, count: 2 });
  });

  it('the Super Admin sees every one', async () => {
    expect(await seenBy(null)).toEqual({ ids: [21, 22, 23, 24, 25, 26, 27], total: 7, count: 7 });
  });

  it('the same rule for "Đã xử lý": a mail of another branch is not found, a customer account mail can be closed', async () => {
    const otherBranch = await resolveActionItemImpl(db, tables, { kind: 'email', id: 25, note: 'Đã gửi lại' }, STAFF, [1]);
    const customerMail = await resolveActionItemImpl(db, tables, { kind: 'email', id: 23, note: 'Khách đã đăng nhập' }, STAFF, [1]);

    expect(otherBranch.status).toBe(404);
    expect(customerMail.status).toBe(200);
    expect(await seenBy([2])).toEqual({ ids: [24, 25, 27], total: 3, count: 3 });
  });

  it('without the staff_branches table no staff mail is shown to branch staff, never every one', async () => {
    const { staff_branches: _left_out, ...withoutStaffBranches } = tables;
    const list = await listEmailIssuesImpl(db, withoutStaffBranches, { status: 'open' }, [1]);
    expect(list.items.map((item: any) => item.id).sort()).toEqual([21, 23, 27]);
  });

  it('sends only the fields the screen reads', async () => {
    const [item]: any[] = (await listEmailIssuesImpl(db, tables, { status: 'open' }, null)).items;
    expect(Object.keys(item).sort()).toEqual(['can_resend', 'created_at', 'email_type', 'error_message', 'id', 'recipient', 'resolved']);
  });
});

describe('failed emails settled by a later send', () => {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const sentEmail = (id: number, recipient: string, bookingId: number | null, createdAt: string, emailType = 'booking_confirmation') => ({
    ...failedEmail(id, bookingId, emailType),
    recipient,
    status: 'sent',
    error_message: null,
    created_at: createdAt,
    updated_at: createdAt
  });

  beforeEach(() => {
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 1, payment_status: 'paid', total_price: 100000 },
      { id: 2, branch_id: 1, payment_status: 'paid', total_price: 100000 }
    ]);
  });

  it('a ticket of another order to the same customer does not settle a failed ticket', async () => {
    insertRows(raw, 'email_logs', [
      { ...failedEmail(21, 1), recipient: 'khach@example.com', created_at: hoursAgo(3) },
      sentEmail(22, 'khach@example.com', 2, hoursAgo(1))
    ]);

    const open = await listEmailIssuesImpl(db, tables, { status: 'open' }, null);
    const count = await countActionItemsImpl(db, tables, null);

    expect(open.items.map((item: any) => item.id)).toEqual([21]);
    expect(count.emails).toBe(1);
  });

  it('a later ticket of the same order settles it, even to a corrected address', async () => {
    insertRows(raw, 'email_logs', [
      { ...failedEmail(21, 1), recipient: 'khach@exmple.com', created_at: hoursAgo(3) },
      sentEmail(22, 'khach@example.com', 1, hoursAgo(1))
    ]);

    const done: any[] = (await listEmailIssuesImpl(db, tables, { status: 'done' }, null)).items;
    const count = await countActionItemsImpl(db, tables, null);

    expect(done.map((item) => item.id)).toEqual([21]);
    expect(done[0].resolved).toMatchObject({ how: 'sent_later', note: 'Đã gửi lại thành công' });
    expect(count.emails).toBe(0);
  });

  it('an email tied to no order is still settled by a later send of the same kind to the same recipient', async () => {
    insertRows(raw, 'email_logs', [
      { ...failedEmail(21, null, 'otp'), recipient: 'khach@example.com', created_at: hoursAgo(3) },
      sentEmail(22, 'khach@example.com', null, hoursAgo(1), 'otp'),
      { ...failedEmail(23, null, 'otp'), recipient: 'khac@example.com', created_at: hoursAgo(3) }
    ]);

    const open = await listEmailIssuesImpl(db, tables, { status: 'open' }, null);
    const done = await listEmailIssuesImpl(db, tables, { status: 'done' }, null);

    expect(open.items.map((item: any) => item.id)).toEqual([23]);
    expect(done.items.map((item: any) => item.id)).toEqual([21]);
  });
});

describe('failed emails older than the lookback window', () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  beforeEach(() => {
    insertRows(raw, 'bookings', [{ id: 1, branch_id: 1, payment_status: 'paid', total_price: 100000 }]);
  });

  it('an open failure shows however old it is; an old handled one is not listed', async () => {
    insertRows(raw, 'email_logs', [
      { ...failedEmail(21, 1), created_at: daysAgo(90) },
      { ...failedEmail(22, 1), created_at: daysAgo(120) },
      { ...failedEmail(23, null, 'otp'), created_at: daysAgo(100) },
      { ...failedEmail(24, null, 'otp'), recipient: 'khach23@example.com', status: 'sent', created_at: daysAgo(99) },
      failedEmail(25, 1)
    ]);
    await resolveActionItemImpl(db, tables, { kind: 'email', id: 22, note: 'Khách đã nhận vé tại quầy' }, STAFF, null);

    const open = await listEmailIssuesImpl(db, tables, { status: 'open' }, null);
    const done = await listEmailIssuesImpl(db, tables, { status: 'done' }, null);
    const count = await countActionItemsImpl(db, tables, null);
    const branchOpen = await listEmailIssuesImpl(db, tables, { status: 'open' }, [1]);

    expect(open.items.map((item: any) => item.id)).toEqual([25, 21]);
    expect(done.items).toEqual([]);
    expect(count.emails).toBe(2);
    expect(branchOpen.items.map((item: any) => item.id)).toEqual([25, 21]);
  });

  it('marking an old open failure handled works and keeps the bound values within the D1 limit', async () => {
    const bookings = Array.from({ length: 150 }, (_, index) => ({ id: 100 + index, branch_id: 1, payment_status: 'paid', total_price: 100000 }));
    insertRows(raw, 'bookings', bookings);
    insertRows(raw, 'email_logs', bookings.map((booking) => ({ ...failedEmail(booking.id, booking.id), created_at: daysAgo(80) })));

    const before = await countActionItemsImpl(db, tables, [1]);
    const result = await resolveActionItemImpl(db, tables, { kind: 'email', id: 100, note: 'Đã gọi khách' }, STAFF, [1]);
    const after = await countActionItemsImpl(db, tables, [1]);

    expect(before.emails).toBe(150);
    expect(result.status).toBe(200);
    expect(after.emails).toBe(149);
    expect(largestBinding).toBeLessThanOrEqual(D1_MAX_BOUND_VALUES);
  });
});

describe('order money rows', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [{ id: 1, branch_id: 1, payment_status: 'expired', total_price: 100000, booking_code: 'ABCD2345', pay_txt_code: 'CS000000000001' }]);
  });

  it('send only the fields the screen reads, with the old reason names', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1), moneyRow(12, 1, 'overpaid')]);

    const items: any[] = (await listOrderIssuesImpl(db, tables, { status: 'open' }, null)).items;
    const late = items.find((item) => item.id === 11);

    expect(late).toMatchObject({ reason: 'sepay_late_payment', reason_label: 'Tiền về sau hạn', amount_received: 100000, bank_ref: 'FT11' });
    // the reason column shows only why the money waits: no order code, amounts or reference repeated
    expect(late.details).toBe('ngân hàng ghi nhận chuyển khoản sau 10 phút thanh toán');
    expect(items.find((item) => item.id === 12)).toMatchObject({ reason: 'sepay_overpaid', reason_label: 'Chuyển dư tiền', details: '' });
    for (const dropped of ['booking_id', 'booking_code', 'branch_id']) expect(late).not.toHaveProperty(dropped);
  });

  it('"Đã xử lý" keeps the result, adds the note after the reason and moves the row to the done tab', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1)]);

    const result = await resolveActionItemImpl(db, tables, { kind: 'order', id: 11, note: 'Đã hoàn tiền' }, STAFF, null);
    const again = await resolveActionItemImpl(db, tables, { kind: 'order', id: 11, note: 'Đã hoàn tiền' }, STAFF, null);

    expect(result.status).toBe(200);
    expect(again.status).toBe(409);
    const row = raw.prepare('SELECT result, note, staff_id, resolved_at FROM payments WHERE id = 11').get();
    expect(row).toMatchObject({ result: 'late', staff_id: 7 });
    expect(row.note).toBe('ngân hàng ghi nhận chuyển khoản sau 10 phút thanh toán | Đã hoàn tiền');
    const done: any[] = (await listOrderIssuesImpl(db, tables, { status: 'done' }, null)).items;
    // the staff note shows once, in the result; the reason stays next to the label
    expect(done[0].resolved).toMatchObject({ by: 'Nhân viên A', how: 'handled', note: 'Đã hoàn tiền' });
    expect(done[0].details).toBe('ngân hàng ghi nhận chuyển khoản sau 10 phút thanh toán');
  });

  it('a duplicate and a wrong account get a short note; a closed row without a reason keeps the whole note as staff note', async () => {
    const wrongAccount = 'tiền vào tài khoản 1071994439, khác tài khoản của chi nhánh (VRVPTH65408)';
    insertRows(raw, 'payments', [
      moneyRow(11, 1, 'duplicate'),
      { ...moneyRow(12, 1, 'wrong_account'), result: 'matched', note: wrongAccount },
      { ...moneyRow(13, 1, 'overpaid'), note: 'Hoàn phần dư | khách nhận đủ', resolved_at: recent(), staff_name: 'Nhân viên A' }
    ]);

    const open: any[] = (await listOrderIssuesImpl(db, tables, { status: 'open' }, null)).items;
    const done: any[] = (await listOrderIssuesImpl(db, tables, { status: 'done' }, null)).items;

    expect(open.find((item) => item.id === 11)).toMatchObject({ reason_label: 'Chuyển trùng', details: 'đơn đã thanh toán' });
    expect(open.find((item) => item.id === 12)).toMatchObject({ details: 'TK chi nhánh: VRVPTH65408' });
    expect(done[0]).toMatchObject({ details: '', resolved: { note: 'Hoàn phần dư | khách nhận đủ' } });
  });

  it('"Đã xử lý" with a refund stores amount, day and bank reference, and the done tab shows them', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1, 'overpaid')]);

    const result = await resolveActionItemImpl(
      db,
      tables,
      { kind: 'order', id: 11, note: 'Hoàn phần chuyển dư', refund: { refund_amount: '50.000', refunded_at: REFUND_DAY, refund_bank_ref: ' FT-HOAN-1 ' } },
      STAFF,
      null
    );

    expect(result.status).toBe(200);
    const row = raw.prepare('SELECT result, refund_amount, refunded_at, refund_bank_ref FROM payments WHERE id = 11').get();
    expect({ ...row }).toEqual({ result: 'overpaid', refund_amount: 50000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-1' });
    const done: any[] = (await listOrderIssuesImpl(db, tables, { status: 'done' }, null)).items;
    expect(done[0].resolved.refund).toEqual({ amount: 50000, at: REFUND_DAY, bank_ref: 'FT-HOAN-1' });
    const audit = raw.prepare('SELECT old_values FROM audit_logs').get();
    expect(audit.old_values).toContain(`hoàn 50.000 ₫ ngày ${REFUND_DAY} (mã FT-HOAN-1)`);
  });

  it('a refund above the money received, in the future or without an amount is refused and the row stays open', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1)]);
    const resolve = (refund: unknown) => resolveActionItemImpl(db, tables, { kind: 'order', id: 11, note: 'Đã hoàn tiền', refund }, STAFF, null);

    expect(await resolve({ refund_amount: 100001 })).toMatchObject({ status: 400 });
    expect(await resolve({ refund_amount: 1000, refunded_at: '2999-01-01' })).toMatchObject({ status: 400 });
    expect(await resolve({ refund_amount: 1000, refunded_at: '2026-02-30' })).toMatchObject({ status: 400 });
    expect(await resolve({ refund_amount: 0 })).toMatchObject({ status: 400 });
    expect(await resolve({ refund_bank_ref: 'FT1' })).toMatchObject({ status: 400 });
    expect(raw.prepare('SELECT resolved_at, refund_amount FROM payments WHERE id = 11').get()).toMatchObject({ resolved_at: null, refund_amount: null });
  });

  it('a refund without a day is dated today (Vietnam); no refund fields leaves the refund empty', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1), moneyRow(12, 1, 'insufficient')]);
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

    await resolveActionItemImpl(db, tables, { kind: 'order', id: 11, note: 'Đã hoàn tiền', refund: { refund_amount: 100000 } }, STAFF, null);
    await resolveActionItemImpl(db, tables, { kind: 'order', id: 12, note: 'Khách bù tiền mặt' }, STAFF, null);

    expect({ ...raw.prepare('SELECT refund_amount, refunded_at, refund_bank_ref FROM payments WHERE id = 11').get() }).toEqual({
      refund_amount: 100000,
      refunded_at: today,
      refund_bank_ref: null
    });
    expect({ ...raw.prepare('SELECT refund_amount, refunded_at FROM payments WHERE id = 12').get() }).toEqual({ refund_amount: null, refunded_at: null });
  });

  it('branch staff cannot act on another branch', async () => {
    insertRows(raw, 'payments', [moneyRow(11, 1)]);
    const result = await resolveActionItemImpl(db, tables, { kind: 'order', id: 11, note: 'Đã hoàn tiền' }, STAFF, [2]);
    expect(result.status).toBe(404);
  });

  it('caps the page size', async () => {
    const result = await listOrderIssuesImpl(db, tables, { status: 'open', pageSize: 100000 }, null);
    expect(result.pageSize).toBe(50);
  });
});

describe('search in "Việc cần xử lý"', () => {
  beforeEach(() => {
    insertRows(raw, 'bookings', [
      { id: 1, branch_id: 1, payment_status: 'expired', total_price: 120000, pay_txt_code: 'CS000000000001', booking_code: 'AB12CD34', name: 'Lan', phone: '0901111222', email: 'lan@example.com' },
      { id: 2, branch_id: 1, payment_status: 'expired', total_price: 100000, pay_txt_code: 'CS000000000002', name: 'Minh', phone: '0903333444', email: 'minh@example.com' }
    ]);
    insertRows(raw, 'payments', [{ ...moneyRow(11, 1), amount: 120000 }, moneyRow(12, 2)]);
    insertRows(raw, 'email_logs', [failedEmail(21, 1), failedEmail(22, 2)]);
  });

  const orderIds = async (q: string) => (await listOrderIssuesImpl(db, tables, { status: 'open', q }, null)).items.map((item: any) => item.id);

  it('orders: by transfer code, booking code, name, phone, email, bank reference; spaces and case do not matter', async () => {
    expect(await orderIds(' cs000000000002 ')).toEqual([12]);
    expect(await orderIds('ab12cd34')).toEqual([11]);
    expect(await orderIds('minh')).toEqual([12]);
    expect(await orderIds('0901111')).toEqual([11]);
    expect(await orderIds('lan@example')).toEqual([11]);
    expect(await orderIds('FT12')).toEqual([12]);
    expect(await orderIds('')).toEqual([11, 12]);
  });

  it('orders: an amount as staff type it ("120.000", "120k") finds the money received or the price', async () => {
    expect(await orderIds('120.000')).toEqual([11]);
    expect(await orderIds('120k')).toEqual([11]);
    expect(await orderIds('100,000')).toEqual([12]);
  });

  it('orders: a name found with or without accents, in any case; "120.000 đ" is still an amount', async () => {
    insertRows(raw, 'bookings', [
      { id: 3, branch_id: 1, payment_status: 'expired', total_price: 90000, pay_txt_code: 'CS000000000003', name: 'Trần Thị Hồng', phone: '0905555666', email: 'hong@example.com' }
    ]);
    insertRows(raw, 'payments', [moneyRow(13, 3)]);
    expect(await orderIds('tran thi hong')).toEqual([13]);
    expect(await orderIds('TRẦN THỊ')).toEqual([13]);
    expect(await orderIds('120.000 đ')).toEqual([11]);
  });

  it('orders: the total counts only the rows found', async () => {
    const result = await listOrderIssuesImpl(db, tables, { status: 'open', q: 'lan' }, null);
    expect(result.total).toBe(1);
  });

  it('emails: by recipient', async () => {
    const result = await listEmailIssuesImpl(db, tables, { status: 'open', q: ' KHACH22@ ' }, null);
    expect(result.items.map((item: any) => item.id)).toEqual([22]);
    expect(result.total).toBe(1);
  });

  it('unmatched transfers: "120.000" and "120k" find the 120 000 đ transfer', async () => {
    insertRows(raw, 'payments', [
      { ...moneyRow(31, 1), booking_id: null, issue: 'unmatched', result: 'unmatched', amount: 120000, content: 'chuyen tien', bank_ref: 'X1' },
      { ...moneyRow(32, 1), booking_id: null, issue: 'unmatched', result: 'unmatched', amount: 50000, content: 'abc', bank_ref: 'X2' }
    ]);
    const found = async (q: string) => (await listUnmatchedTransfersImpl(db, tables, { status: 'open', q })).items.map((item: any) => item.id);
    expect(await found('120.000')).toEqual([31]);
    expect(await found('120k')).toEqual([31]);
    expect(await found('120000')).toEqual([31]);
    expect(await found('chuyen')).toEqual([31]);
    // The transfer text typed with accents still finds the one written without
    expect(await found('CHUYỂN TIỀN')).toEqual([31]);
  });
});

describe('amounts typed in a search box', () => {
  it('reads the usual ways of writing an amount', () => {
    expect(parseMoneySearch('120000')).toBe(120000);
    expect(parseMoneySearch('120.000')).toBe(120000);
    expect(parseMoneySearch('120,000')).toBe(120000);
    expect(parseMoneySearch(' 120.000 đ ')).toBe(120000);
    expect(parseMoneySearch('1.200.000vnd')).toBe(1200000);
    expect(parseMoneySearch('120k')).toBe(120000);
    expect(parseMoneySearch('1,5k')).toBe(1500);
  });

  it('is not an amount for a name or a code', () => {
    expect(parseMoneySearch('Lan')).toBeNull();
    expect(parseMoneySearch('CS000000000001')).toBeNull();
    expect(parseMoneySearch('12.5')).toBeNull();
    expect(parseMoneySearch('')).toBeNull();
  });
});
