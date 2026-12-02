import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { bankTimeIso } from './payment-ledger';
import { handleSePayWebhookImpl } from '../routes/webhook/sepay';
import {
  assignUnmatchedTransferImpl,
  ignoreUnmatchedTransferImpl,
  listUnmatchedTransfersImpl
} from '../routes/admin/unmatched-transfers';
import { confirmBookingImpl } from '../routes/admin/confirm-booking';
import { expireStaleBookingsImpl } from '../routes/scheduled/booking-expiry';
import { updatePaymentImpl } from '../routes/user/booking/update';
import { countActionItemsImpl, listOrderIssuesImpl, resolveActionItemImpl } from '../routes/admin/action-items';
import { hasWaitingMoney } from './payment-ledger';
import { vnTodayDate } from './vn-time';

/** A refund is never dated before the day the money came in (the transfers here arrive today) */
const REFUND_DAY = vnTodayDate(new Date());

// The money ledger (payments, migration 0007) on a real in-memory SQLite database: every SePay report and every
// staff decision leaves one row, a report sent twice is stored once, and the order's closing time is kept.

const S = schema as any;
const tables: any = {
  bookings: S.bookings,
  users: S.users,
  accounts: S.accounts,
  movies: S.movies,
  ticket_packages: S.ticket_packages,
  branches: S.branches,
  vouchers: S.vouchers,
  email_logs: S.email_logs,
  auditLogs: S.auditLogs,
  payments: S.payments
};
const TABLES = [
  'users',
  'accounts',
  'staffs',
  'branches',
  'branch_payment_accounts',
  'movies',
  'ticket_packages',
  'vouchers',
  'email_logs',
  'auditLogs',
  'payments',
  'bookings',
  'booking_items',
  'booking_item_movies'
];

const STAFF = { id: 7, email: 'staff@example.test', fullname: 'Nhân viên A' };
const PAY_CODE = 'CS123456789012';

let db: any;
let raw: any;

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60 * 1000).toISOString();
/** SePay's transactionDate for "now" (Vietnam time, no zone) */
const vietnamNow = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

/** A pending order of 200.000 inside its 10 minutes */
const ORDER_ROW = {
  id: 1,
  total_price: 200000,
  ticket_count: 1,
  created_at: minutesFromNow(-2),
  updated_at: minutesFromNow(-2),
  payment_status: 'pending',
  payment_expires_at: minutesFromNow(8),
  pay_txt_code: PAY_CODE,
  name: 'Khách',
  phone: '0900000000',
  email: 'khach@example.test'
};

function addOrder(overrides: Record<string, unknown> = {}) {
  insertRows(raw, 'bookings', [{ ...ORDER_ROW, ...overrides }]);
}

const transfer = (overrides: Record<string, unknown> = {}) => ({
  id: 9001,
  gateway: 'MBBank',
  transactionDate: vietnamNow(),
  accountNumber: '0071000123',
  transferType: 'in',
  transferAmount: 200000,
  referenceCode: 'FT001',
  content: `${PAY_CODE} thanh toan`,
  ...overrides
});

const webhook = (body: any) => handleSePayWebhookImpl(db, tables, body);
const ledgerRows = () => raw.prepare('SELECT * FROM payments ORDER BY id').all();
const order = () => raw.prepare('SELECT * FROM bookings WHERE id = 1').get();

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(TABLES));
});

describe('payment ledger: SePay reports', () => {
  it('a report SePay sends again is answered as done and leaves no second row or false "duplicate"', async () => {
    addOrder();
    await webhook(transfer({ transferAmount: 150000 }));
    const again: any = await webhook(transfer({ transferAmount: 150000 }));
    expect(again).toMatchObject({ success: true, message: 'Already recorded' });
    expect(ledgerRows()).toHaveLength(1);
    // audit_logs only holds staff actions: the webhook writes the money row and nothing else
    expect(raw.prepare('SELECT count(*) AS total FROM audit_logs').get().total).toBe(0);
  });

  it('a transfer that pays the order is one matched row, and the same report sent again adds nothing', async () => {
    addOrder();
    await webhook(transfer());
    await webhook(transfer());
    const rows = ledgerRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      booking_id: 1,
      source: 'sepay',
      sepay_id: '9001',
      bank_ref: 'FT001',
      gateway: 'MBBank',
      account_number: '0071000123',
      amount: 200000,
      result: 'matched'
    });
    expect(rows[0].transfer_at).toMatch(/Z$/);
    expect(order().payment_status).toBe('paid');
  });

  it('only the exact price pays: 1đ short is insufficient, 1đ too much is overpaid, the order stays pending', async () => {
    addOrder();
    await webhook(transfer({ id: 9101, transferAmount: 199999 }));
    await webhook(transfer({ id: 9102, transferAmount: 200001 }));
    expect(ledgerRows()).toMatchObject([
      { booking_id: 1, amount: 199999, result: 'insufficient' },
      { booking_id: 1, amount: 200001, result: 'overpaid' }
    ]);
    expect(order()).toMatchObject({ payment_status: 'pending', booking_code: null, paid_at: null });
    expect(ledgerRows().map((row: any) => row.issue)).toEqual(['insufficient', 'overpaid']);
    // two transfers are never added up: a third of the exact price still pays it
    await webhook(transfer({ id: 9103 }));
    expect(order().payment_status).toBe('paid');
  });

  it('the paid order and its matched row are written together: a lost race writes neither', async () => {
    addOrder();
    // the order is cancelled between the webhook's read and its update
    const realBatch = db.batch.bind(db);
    db.batch = async (queries: any[]) => {
      raw.exec(`UPDATE bookings SET payment_status = 'cancelled' WHERE id = 1`);
      return realBatch(queries);
    };
    await webhook(transfer());
    expect(order().payment_status).toBe('cancelled');
    // no matched row: the transfer is kept as late money for staff
    expect(ledgerRows().map((row: any) => row.result)).toEqual(['late']);
  });

  it('a 0đ order is paid with a free row', async () => {
    addOrder({ total_price: 0, voucher_id: 3 });
    const { payFreeOrderNow } = await import('../routes/user/booking/free-order');
    await payFreeOrderNow(db, tables, 1);
    expect(order().payment_status).toBe('paid');
    expect(ledgerRows()).toMatchObject([{ booking_id: 1, source: 'free', amount: 0, result: 'matched', note: 'Đơn 0đ (voucher 100%)' }]);
  });

  it('money after the deadline is a late row with the reason, and the order closes with its closing time', async () => {
    addOrder({ created_at: minutesFromNow(-15), payment_expires_at: minutesFromNow(-5) });
    await webhook(transfer());
    const [row] = ledgerRows();
    expect(row).toMatchObject({ booking_id: 1, result: 'late' });
    expect(row.note).toContain('10 phút');
    expect(order()).toMatchObject({ payment_status: 'expired' });
    expect(order().closed_at).toBeTruthy();
  });

  it('a second transfer for a paid order is a duplicate row', async () => {
    addOrder();
    await webhook(transfer());
    await webhook(transfer({ id: 9002, referenceCode: 'FT002' }));
    expect(ledgerRows().map((row: any) => row.result)).toEqual(['matched', 'duplicate']);
  });

  it('a transfer with no text at all is an unmatched row, answered as done', async () => {
    const { content, ...withoutText } = transfer();
    const result: any = await webhook(withoutText);
    expect(result).toMatchObject({ success: true, message: 'No content, saved for staff' });
    expect(ledgerRows()).toMatchObject([{ booking_id: null, result: 'unmatched', issue: 'unmatched', content: null }]);
  });

  it('a transfer that names no order is an unmatched row', async () => {
    await webhook(transfer({ content: 'chuyen tien ve phim' }));
    expect(ledgerRows()).toMatchObject([{ booking_id: null, result: 'unmatched', issue: 'unmatched', amount: 200000 }]);
  });

  it('when the money row cannot be written the order is not paid either, and SePay is told to send it again', async () => {
    addOrder();
    raw.exec('DROP TABLE payments');
    const result: any = await webhook(transfer());
    expect(result.success).toBe(false);
    expect(order()).toMatchObject({ payment_status: 'pending', booking_code: null });
  });
});

describe('payment ledger: money into another account than the branch account', () => {
  const NOW = minutesFromNow(0);
  /** The order at branch 1, whose account is 0071000123 */
  function addBranchOrder() {
    insertRows(raw, 'branches', [{ id: 1, name: 'Chi nhánh 1', code: 'CN1', created_at: NOW, updated_at: NOW }]);
    insertRows(raw, 'branch_payment_accounts', [{ branch_id: 1, bank_code: 'MB', account_number: '0071000123', created_at: NOW, updated_at: NOW }]);
    addOrder({ branch_id: 1 });
  }

  it('the branch account: paid, a matched row with no issue, nothing for staff', async () => {
    addBranchOrder();
    await webhook(transfer());
    expect(order().payment_status).toBe('paid');
    expect(ledgerRows()).toMatchObject([{ result: 'matched', issue: null, note: null }]);
    expect((await listOrderIssuesImpl(db, tables, { status: 'open' }, null)).items).toHaveLength(0);
  });

  it('another account: still paid, but the row waits in "Đơn cần xử lý" until marked handled with a note', async () => {
    addBranchOrder();
    await webhook(transfer({ accountNumber: '9999999999' }));

    expect(order().payment_status).toBe('paid');
    expect(ledgerRows()).toMatchObject([{ result: 'matched', issue: 'wrong_account', resolved_at: null }]);
    expect(ledgerRows()[0].note).toContain('9999999999');
    // paid money, not money waiting for a decision on the order
    expect(await hasWaitingMoney(db, tables, 1)).toBe(0);

    const open = await listOrderIssuesImpl(db, tables, { status: 'open' }, null);
    expect(open.items).toMatchObject([{ reason: 'sepay_wrong_account', reason_label: 'Sai tài khoản chi nhánh', payment_status: 'paid' }]);

    const noNote: any = await resolveActionItemImpl(db, tables, { kind: 'order', id: open.items[0].id, note: '' }, STAFF, null);
    expect(noNote.status).toBe(400);
    // the order is paid in full with this money: no refund may be recorded on it
    const withRefund: any = await resolveActionItemImpl(
      db,
      tables,
      { kind: 'order', id: open.items[0].id, note: 'Hoàn khách', refund: { refund_amount: 100000 } },
      STAFF,
      null
    );
    expect(withRefund).toMatchObject({ status: 400, message: 'Khoản này đã nhận cho đơn, không ghi tiền hoàn.' });
    expect(ledgerRows()[0]).toMatchObject({ resolved_at: null, refund_amount: null });
    const done: any = await resolveActionItemImpl(db, tables, { kind: 'order', id: open.items[0].id, note: 'Đã chuyển nội bộ' }, STAFF, null);
    expect(done.status).toBe(200);

    expect(ledgerRows()[0]).toMatchObject({ result: 'matched', issue: 'wrong_account', staff_id: 7 });
    expect(ledgerRows()[0].resolved_at).toBeTruthy();
    expect((await listOrderIssuesImpl(db, tables, { status: 'open' }, null)).items).toHaveLength(0);
    const handled = await listOrderIssuesImpl(db, tables, { status: 'done' }, null);
    expect(handled.items).toMatchObject([{ resolved: { how: 'handled' } }]);
  });

  it('"Gán vào đơn" shows the receiving account and warns when it is not the branch account of the order (B33)', async () => {
    addBranchOrder();
    await webhook(transfer({ content: 'chuyen tien ve phim', accountNumber: '9999999999' }));
    const open = await listUnmatchedTransfersImpl(db, tables, { status: 'open' });
    expect(open.items).toMatchObject([{ account_number: '9999999999', sub_account: null }]);

    const note = 'Khách gửi ảnh chuyển khoản';
    const result: any = await assignUnmatchedTransferImpl(db, tables, { id: open.items[0].id, pay_code: PAY_CODE, note }, STAFF, null);

    expect(result.status).toBe(200);
    expect(result.account_warning).toContain('9999999999');
    expect(result.account_warning).toContain('0071000123');
    expect(order().payment_status).toBe('paid');
  });

  it('"Gán vào đơn" into the branch account: no warning', async () => {
    addBranchOrder();
    await webhook(transfer({ content: 'chuyen tien ve phim', accountNumber: '0071 000 123' }));
    const open = await listUnmatchedTransfersImpl(db, tables, { status: 'open' });

    const result: any = await assignUnmatchedTransferImpl(db, tables, { id: open.items[0].id, pay_code: PAY_CODE, note: 'Đã đối chiếu' }, STAFF, null);

    expect(result).toMatchObject({ status: 200, account_warning: null });
  });
});

describe('payment ledger: staff decisions', () => {
  /** The id of the payments row a webhook wrote (by its SePay id) */
  const rowIdOf = (sepayId: number) => raw.prepare('SELECT id FROM payments WHERE sepay_id = ?').get(String(sepayId)).id;
  const NOTE = 'Đã đối chiếu sao kê';
  const confirm = (body: Record<string, unknown>) =>
    confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid', note: NOTE, ...body }, STAFF, null);
  const assign = (id: number, payCode: string, extra: Record<string, unknown> = {}) =>
    assignUnmatchedTransferImpl(db, tables, { id, pay_code: payCode, note: NOTE, ...extra }, STAFF, null);
  const noPayCode = { content: 'chuyen tien ve phim' };

  it('lists an unmatched transfer, assigns it: its row becomes the order, matched, with the staff member', async () => {
    addOrder({ payment_status: 'expired', closed_at: minutesFromNow(-1) });
    await webhook(transfer(noPayCode));
    const open = await listUnmatchedTransfersImpl(db, tables, { status: 'open' });
    expect(open.items).toMatchObject([{ id: rowIdOf(9001), amount: 200000, status: 'open', pay_txt_code: null }]);

    const result: any = await assign(rowIdOf(9001), PAY_CODE);

    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([
      { booking_id: 1, result: 'matched', issue: 'unmatched', staff_id: 7, staff_name: 'Nhân viên A', note: NOTE }
    ]);
    // paid again: the order is no longer closed
    expect(order()).toMatchObject({ payment_status: 'paid', closed_at: null });
    const matched = await listUnmatchedTransfersImpl(db, tables, { status: 'matched' });
    expect(matched.items).toMatchObject([{ status: 'matched', pay_txt_code: PAY_CODE, resolved_by_name: 'Nhân viên A' }]);
  });

  it('refuses an assignment without a note, and an order that is already paid', async () => {
    addOrder();
    await webhook(transfer({ ...noPayCode, transferAmount: 150000 }));
    const noNote: any = await assign(rowIdOf(9001), PAY_CODE, { note: ' ' });
    expect(noNote.status).toBe(400);
    raw.exec("UPDATE bookings SET payment_status = 'paid'");
    const paid: any = await assign(rowIdOf(9001), PAY_CODE);
    expect(paid.status).toBe(409);
    expect(ledgerRows()).toMatchObject([{ result: 'unmatched', booking_id: null }]);
  });

  it('assigns short money when the staff member writes why', async () => {
    addOrder();
    await webhook(transfer({ ...noPayCode, transferAmount: 150000 }));
    const result: any = await assign(rowIdOf(9001), PAY_CODE, { note: 'Thiếu 50.000 ₫, khách trả tiền mặt' });
    expect(result.status).toBe(200);
    expect(order().payment_status).toBe('paid');
    expect(ledgerRows()).toMatchObject([{ booking_id: 1, amount: 150000, result: 'matched', note: 'Thiếu 50.000 ₫, khách trả tiền mặt' }]);
  });

  it('assigns too much money with the refund of the extra part; a refund above the extra part is refused', async () => {
    addOrder();
    await webhook(transfer({ ...noPayCode, transferAmount: 250000 }));
    const above: any = await assign(rowIdOf(9001), PAY_CODE, { refund: { refund_amount: 50001 } });
    expect(above.status).toBe(400);
    expect(order().payment_status).toBe('pending');

    const result: any = await assign(rowIdOf(9001), PAY_CODE, {
      note: 'Dư 50.000 ₫, đã hoàn',
      refund: { refund_amount: 50000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-1' }
    });
    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([
      { amount: 250000, result: 'matched', note: 'Dư 50.000 ₫, đã hoàn', refund_amount: 50000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-1' }
    ]);
  });

  it('a transfer cannot be assigned to two orders', async () => {
    addOrder();
    insertRows(raw, 'bookings', [{ ...ORDER_ROW, id: 2, pay_txt_code: 'CS999999999999' }]);
    await webhook(transfer(noPayCode));
    const first: any = await assign(rowIdOf(9001), PAY_CODE);
    const second: any = await assign(rowIdOf(9001), 'CS999999999999');
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(raw.prepare('SELECT payment_status FROM bookings WHERE id = 2').get().payment_status).toBe('pending');
  });

  it('when the chosen money is taken at the same moment, the order is not paid', async () => {
    addOrder({ payment_status: 'expired' });
    await webhook(transfer({ transferAmount: 150000 }));
    const realBatch = db.batch.bind(db);
    db.batch = async (queries: any[]) => {
      raw.exec(`UPDATE payments SET resolved_at = '${minutesFromNow(0)}'`);
      return realBatch(queries);
    };
    const result: any = await confirm({ payment_ids: [rowIdOf(9001)] });
    expect(result.status).toBe(409);
    expect(order().payment_status).toBe('expired');
    expect(ledgerRows()).toHaveLength(1);
  });

  it('sets an unmatched transfer aside with the note; a second time is refused', async () => {
    await webhook(transfer(noPayCode));
    const id = rowIdOf(9001);
    expect((await ignoreUnmatchedTransferImpl(db, tables, { id, note: 'Không phải tiền vé' }, STAFF)).status).toBe(200);
    expect((await ignoreUnmatchedTransferImpl(db, tables, { id, note: 'Không phải tiền vé' }, STAFF)).status).toBe(409);
    expect(ledgerRows()).toMatchObject([{ result: 'ignored', issue: 'unmatched', note: 'Không phải tiền vé', staff_id: 7 }]);
  });

  it('sets a transfer aside with its refund; a refund above the transfer is refused', async () => {
    await webhook(transfer(noPayCode));
    const id = rowIdOf(9001);
    const tooMuch: any = await ignoreUnmatchedTransferImpl(db, tables, { id, note: 'Hoàn khách', refund: { refund_amount: 200001 } }, STAFF);
    expect(tooMuch.status).toBe(400);

    const result: any = await ignoreUnmatchedTransferImpl(
      db,
      tables,
      { id, note: 'Khách chuyển nhầm, đã hoàn', refund: { refund_amount: 200000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-9' } },
      STAFF
    );

    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([{ result: 'ignored', refund_amount: 200000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-9' }]);
    const ignored = await listUnmatchedTransfersImpl(db, tables, { status: 'ignored' });
    expect(ignored.items).toMatchObject([{ refund_amount: 200000, refunded_at: REFUND_DAY, refund_bank_ref: 'FT-HOAN-9' }]);
  });

  it('confirming by hand accepts only the chosen money; the other money stays for staff', async () => {
    addOrder({ payment_status: 'expired' });
    await webhook(transfer({ id: 9101, transferAmount: 150000, referenceCode: 'FT-SHORT' }));
    await webhook(transfer({ id: 9102, transferAmount: 250000, referenceCode: 'FT-OVER' }));

    const result: any = await confirm({ payment_ids: [rowIdOf(9102)] });

    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([
      { amount: 150000, result: 'insufficient', resolved_at: null, note: null },
      { amount: 250000, result: 'matched', issue: 'overpaid', staff_id: 7, note: NOTE }
    ]);
  });

  it('a late payment keeps why it was late; the staff note goes after it', async () => {
    addOrder({ payment_status: 'expired', payment_expires_at: minutesFromNow(-5), created_at: minutesFromNow(-15) });
    await webhook(transfer());
    const lateNote = ledgerRows()[0].note;
    expect(lateNote).toBeTruthy();

    expect(((await confirm({ payment_ids: [rowIdOf(9001)] })) as any).status).toBe(200);

    expect(ledgerRows()[0]).toMatchObject({ result: 'matched', issue: 'late', note: `${lateNote} | ${NOTE}` });
  });

  it('confirming too much money records the refund of the extra part on that row', async () => {
    addOrder({ payment_status: 'expired' });
    await webhook(transfer({ transferAmount: 230000 }));

    const above: any = await confirm({ payment_ids: [rowIdOf(9001)], refund: { refund_amount: 30001 } });
    expect(above.status).toBe(400);

    const result: any = await confirm({ payment_ids: [rowIdOf(9001)], refund: { refund_amount: 30000, refund_bank_ref: 'FT-HOAN-2' } });
    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([{ result: 'matched', issue: 'overpaid', refund_amount: 30000, refund_bank_ref: 'FT-HOAN-2' }]);
    expect(ledgerRows()[0].refunded_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('confirming by hand with nothing chosen writes a manual row of the order price', async () => {
    addOrder();
    await webhook(transfer({ transferAmount: 150000 }));
    await confirm({ payment_ids: [], transaction_id: 'CASH-01' });
    expect(ledgerRows()).toMatchObject([
      { amount: 150000, result: 'insufficient', resolved_at: null },
      { source: 'manual', amount: 200000, bank_ref: 'CASH-01', result: 'matched', note: NOTE }
    ]);
  });

  it('refuses money that is not this order’s or is already handled', async () => {
    addOrder();
    insertRows(raw, 'bookings', [{ ...ORDER_ROW, id: 2, pay_txt_code: 'CS999999999999' }]);
    await webhook(transfer({ content: 'CS999999999999', transferAmount: 150000 }));
    const result: any = await confirm({ payment_ids: [rowIdOf(9001)] });
    expect(result.status).toBe(409);
    expect(order().payment_status).toBe('pending');
    expect((await confirm({ payment_ids: ['x'] })).status).toBe(400);
  });

  it('without a choice (the admin before step 2) every waiting money row of the order is accepted', async () => {
    addOrder({ created_at: minutesFromNow(-15), payment_expires_at: minutesFromNow(-5) });
    await webhook(transfer());
    await confirm({ transaction_id: 'FT001' });
    expect(ledgerRows()).toMatchObject([{ booking_id: 1, result: 'matched', issue: 'late', staff_id: 7 }]);
  });

  it('confirming an order that is already paid writes nothing', async () => {
    addOrder();
    await webhook(transfer());
    await confirm({});
    expect(ledgerRows()).toHaveLength(1);
  });
});

describe('"Đơn cần xử lý": receiving account and refund date (B32, B33)', () => {
  it('shows the account the money reached, and "Đã xử lý" refuses a refund dated before the money came in', async () => {
    addOrder();
    await webhook(transfer({ transferAmount: 250000, accountNumber: '0071000123', subAccount: 'VQRQ123' }));
    const [issue]: any[] = (await listOrderIssuesImpl(db, tables, { status: 'open' }, null)).items;
    expect(issue).toMatchObject({ receiving_account: '0071000123 / VQRQ123', amount_received: 250000 });
    // the screen gets no internal times it does not read
    expect(issue).not.toHaveProperty('money_at');

    // the money came in today (Vietnam): yesterday is refused
    const yesterday = vnTodayDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const [y, m, d] = REFUND_DAY.split('-');
    const early: any = await resolveActionItemImpl(
      db,
      tables,
      { kind: 'order', id: issue.id, note: 'Đã hoàn khách', refund: { refund_amount: 250000, refunded_at: yesterday } },
      STAFF,
      null
    );
    expect(early).toEqual({ status: 400, message: `Ngày hoàn không được trước ngày nhận tiền (${d}/${m}/${y}).` });
    expect(ledgerRows()[0]).toMatchObject({ resolved_at: null, refund_amount: null });

    const done: any = await resolveActionItemImpl(
      db,
      tables,
      { kind: 'order', id: issue.id, note: 'Đã hoàn khách', refund: { refund_amount: 250000, refunded_at: REFUND_DAY } },
      STAFF,
      null
    );
    expect(done.status).toBe(200);
    expect(ledgerRows()[0]).toMatchObject({ refund_amount: 250000, refunded_at: REFUND_DAY });
  });
});

describe('"Chuyển khoản chưa khớp" by branch account (B36)', () => {
  const NOW = minutesFromNow(0);
  const BRANCH_1_STAFF = [1];
  const noOrder = { content: 'chuyen tien ve phim' };

  /** Branch 1 (account 0071000123), branch 2 (virtual account VQR-222), branch 3 (no account); four transfers */
  async function setUp() {
    insertRows(raw, 'branches', [
      { id: 1, name: 'CN1', code: 'CN1', created_at: NOW, updated_at: NOW },
      { id: 2, name: 'CN2', code: 'CN2', created_at: NOW, updated_at: NOW },
      { id: 3, name: 'CN3', code: 'CN3', created_at: NOW, updated_at: NOW }
    ]);
    insertRows(raw, 'branch_payment_accounts', [
      { branch_id: 1, bank_code: 'MB', account_number: '0071000123', created_at: NOW, updated_at: NOW },
      { branch_id: 2, bank_code: 'OCB', account_number: 'VQR-222', created_at: NOW, updated_at: NOW }
    ]);
    // written as SePay sends them: spaces in the number, the branch 2 account as the virtual (sub) account
    await webhook(transfer({ ...noOrder, id: 9101, accountNumber: '0071 000 123' }));
    await webhook(transfer({ ...noOrder, id: 9102, accountNumber: '1900555', subAccount: 'vqr222' }));
    await webhook(transfer({ ...noOrder, id: 9103, accountNumber: '9999999999' }));
    await webhook(transfer({ ...noOrder, id: 9104, accountNumber: undefined }));
  }
  const rowOf = (sepayId: number) => raw.prepare('SELECT id FROM payments WHERE sepay_id = ?').get(String(sepayId)).id;
  const openIds = async (restrict: number[] | null) =>
    (await listUnmatchedTransfersImpl(db, tables, { status: 'open' }, restrict)).items.map((item: any) => item.id).sort();
  const openCount = async (restrict: number[] | null) => (await countActionItemsImpl(db, tables, restrict)).unmatched;

  it('staff of branch 1 see and count only the money into the branch 1 account; the Super Admin sees all four', async () => {
    await setUp();
    expect(await openIds(BRANCH_1_STAFF)).toEqual([rowOf(9101)]);
    expect(await openCount(BRANCH_1_STAFF)).toBe(1);
    expect(await openIds([2])).toEqual([rowOf(9102)]);
    // a branch with no account, or no branch at all: nothing
    expect(await openIds([3])).toEqual([]);
    expect(await openCount([3])).toBe(0);
    expect(await openIds([])).toEqual([]);
    // the Super Admin: also the unknown account and the transfer with no account number
    expect(await openIds(null)).toEqual([rowOf(9101), rowOf(9102), rowOf(9103), rowOf(9104)].sort());
    expect(await openCount(null)).toBe(4);
  });

  it('staff of branch 1 cannot set aside (with a refund) or assign another branch\'s money, or money of no branch', async () => {
    await setUp();
    addOrder({ branch_id: 1 });
    for (const sepayId of [9102, 9103, 9104]) {
      const ignored: any = await ignoreUnmatchedTransferImpl(
        db,
        tables,
        { id: rowOf(sepayId), note: 'Không phải tiền vé', refund: { refund_amount: 200000, refunded_at: REFUND_DAY } },
        STAFF,
        BRANCH_1_STAFF
      );
      expect(ignored).toEqual({ status: 404, message: 'Không tìm thấy khoản chuyển.' });
      const assigned: any = await assignUnmatchedTransferImpl(db, tables, { id: rowOf(sepayId), pay_code: PAY_CODE, note: 'Đã đối chiếu' }, STAFF, BRANCH_1_STAFF);
      expect(assigned.status).toBe(404);
    }
    expect(raw.prepare("SELECT count(*) AS n FROM payments WHERE result = 'unmatched'").get().n).toBe(4);
    expect(order().payment_status).toBe('pending');
  });

  it('money into the branch 1 account is assigned by branch 1 staff only to an order of branch 1', async () => {
    await setUp();
    addOrder({ branch_id: 2 });
    const otherBranch: any = await assignUnmatchedTransferImpl(db, tables, { id: rowOf(9101), pay_code: PAY_CODE, note: 'Đã đối chiếu' }, STAFF, BRANCH_1_STAFF);
    expect(otherBranch.status).toBe(403);
    expect(order().payment_status).toBe('pending');

    raw.exec('UPDATE bookings SET branch_id = 1');
    const own: any = await assignUnmatchedTransferImpl(db, tables, { id: rowOf(9101), pay_code: PAY_CODE, note: 'Đã đối chiếu' }, STAFF, BRANCH_1_STAFF);
    expect(own.status).toBe(200);
    expect(order().payment_status).toBe('paid');
    expect(await openCount(BRANCH_1_STAFF)).toBe(0);
  });

  it('the Super Admin sets aside money of no branch; branch staff set aside their own', async () => {
    await setUp();
    const superAdmin: any = await ignoreUnmatchedTransferImpl(db, tables, { id: rowOf(9104), note: 'Không rõ tài khoản' }, STAFF, null);
    expect(superAdmin.status).toBe(200);
    const own: any = await ignoreUnmatchedTransferImpl(db, tables, { id: rowOf(9101), note: 'Không phải tiền vé' }, STAFF, BRANCH_1_STAFF);
    expect(own.status).toBe(200);
    const ignored = await listUnmatchedTransfersImpl(db, tables, { status: 'ignored' }, BRANCH_1_STAFF);
    expect(ignored.items.map((item: any) => item.id)).toEqual([rowOf(9101)]);
  });
});

describe('closing time of an order', () => {
  it('the expiry run sets it', async () => {
    addOrder({ payment_expires_at: minutesFromNow(-1) });
    await expireStaleBookingsImpl(db, tables);
    expect(order().payment_status).toBe('expired');
    expect(order().closed_at).toBeTruthy();
  });

  it('a customer cancel sets it', async () => {
    addOrder();
    await updatePaymentImpl(db, { payment_id: 1, payment_status: 'cancelled' }, undefined, undefined, tables);
    expect(order().payment_status).toBe('cancelled');
    expect(order().closed_at).toBeTruthy();
  });
});

describe('bankTimeIso', () => {
  it('reads Vietnam time as UTC', () => {
    expect(bankTimeIso('2026-11-26 14:02:37')).toBe('2026-11-26T07:02:37.000Z');
  });
  it('gives null for anything else', () => {
    expect(bankTimeIso('')).toBeNull();
    expect(bankTimeIso('26/11/2026')).toBeNull();
  });
});
