import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { bankTimeIso, recordIssueHandled, recordSePayTransfer, recordTransferIgnored } from './payment-ledger';
import { handleSePayWebhookImpl } from '../routes/webhook/sepay';
import { assignUnmatchedTransferImpl, ignoreUnmatchedTransferImpl } from '../routes/admin/unmatched-transfers';
import { confirmBookingImpl } from '../routes/admin/confirm-booking';
import { expireStaleBookingsImpl } from '../routes/scheduled/booking-expiry';
import { updatePaymentImpl } from '../routes/user/booking/update';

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
  voucher_redemption_logs: S.voucher_redemption_logs,
  email_logs: S.email_logs,
  auditLogs: S.auditLogs,
  unmatched_transfers: S.unmatched_transfers,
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
  'voucher_redemption_logs',
  'email_logs',
  'auditLogs',
  'unmatched_transfers',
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

function addOrder(overrides: Record<string, unknown> = {}) {
  insertRows(raw, 'bookings', [
    {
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
      email: 'khach@example.test',
      ...overrides
    }
  ]);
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
    const actions = raw.prepare('SELECT action FROM audit_logs').all().map((row: any) => row.action);
    expect(actions).toEqual(['sepay_insufficient']);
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
    const actions = raw.prepare('SELECT action FROM audit_logs ORDER BY id').all().map((row: any) => row.action);
    expect(actions).toEqual(['sepay_insufficient', 'sepay_overpaid']);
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

  it('a transfer that names no order is an unmatched row next to the unmatched_transfers row', async () => {
    await webhook(transfer({ content: 'chuyen tien ve phim' }));
    expect(ledgerRows()).toMatchObject([{ booking_id: null, result: 'unmatched', amount: 200000 }]);
    expect(raw.prepare('SELECT count(*) AS total FROM unmatched_transfers').get().total).toBe(1);
  });

  it('when the money row cannot be written the order is not paid either, and SePay is told to send it again', async () => {
    addOrder();
    raw.exec('DROP TABLE payments');
    const result: any = await webhook(transfer());
    expect(result.success).toBe(false);
    expect(order()).toMatchObject({ payment_status: 'pending', booking_code: null });
  });
});

describe('payment ledger: staff decisions', () => {
  it('assigning an unmatched transfer moves its row to the order, matched, with the staff member', async () => {
    addOrder({ payment_status: 'expired', closed_at: minutesFromNow(-1) });
    await webhook(transfer({ content: 'chuyen tien ve phim' }));
    const [stored] = raw.prepare('SELECT id FROM unmatched_transfers').all();
    const result: any = await assignUnmatchedTransferImpl(db, tables, { id: stored.id, pay_code: PAY_CODE }, STAFF, null);
    expect(result.status).toBe(200);
    const rows = ledgerRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ booking_id: 1, result: 'matched', staff_id: 7, staff_name: 'Nhân viên A' });
    // paid again: the order is no longer closed
    expect(order()).toMatchObject({ payment_status: 'paid', closed_at: null });
  });

  it('setting an unmatched transfer aside marks its row ignored with the note', async () => {
    await webhook(transfer({ content: 'chuyen tien ve phim' }));
    const [stored] = raw.prepare('SELECT id FROM unmatched_transfers').all();
    await ignoreUnmatchedTransferImpl(db, tables, { id: stored.id, note: 'Không phải tiền vé' }, STAFF);
    expect(ledgerRows()).toMatchObject([{ result: 'ignored', note: 'Không phải tiền vé', staff_id: 7 }]);
  });

  it('confirming an order with late money accepts that money instead of adding a second row', async () => {
    addOrder({ created_at: minutesFromNow(-15), payment_expires_at: minutesFromNow(-5) });
    await webhook(transfer());
    const result: any = await confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid', transaction_id: 'FT001' }, STAFF, null);
    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([{ booking_id: 1, result: 'matched', staff_id: 7 }]);
  });

  it('confirming by hand leaves a short row already handled (refunded) as it is and writes a manual row', async () => {
    addOrder();
    await webhook(transfer({ transferAmount: 150000, referenceCode: 'FT-SHORT' }));
    await recordIssueHandled(db, tables, { booking_id: 1, bank_ref: 'FT-SHORT', note: 'Đã hoàn tiền', staff: STAFF });
    await confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid', transaction_id: 'CASH-02' }, STAFF, null);
    expect(ledgerRows()).toMatchObject([
      { amount: 150000, result: 'insufficient', note: 'Đã hoàn tiền' },
      { source: 'manual', amount: 200000, bank_ref: 'CASH-02', result: 'matched', staff_id: 7 }
    ]);
  });

  it('confirming an order with no reported money writes a manual row of the order price', async () => {
    addOrder();
    await confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid', transaction_id: 'CASH-01' }, STAFF, null);
    expect(ledgerRows()).toMatchObject([{ booking_id: 1, source: 'manual', amount: 200000, bank_ref: 'CASH-01', result: 'matched' }]);
  });

  it('confirming an order that is already paid writes nothing', async () => {
    addOrder();
    await webhook(transfer());
    await confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid' }, STAFF, null);
    expect(ledgerRows()).toHaveLength(1);
  });

  it('marking a duplicate as handled adds the note and keeps the result', async () => {
    addOrder();
    await webhook(transfer());
    await webhook(transfer({ id: 9002, referenceCode: 'FT002' }));
    await recordIssueHandled(db, tables, { booking_id: 1, bank_ref: 'FT002', note: 'Đã hoàn tiền', staff: STAFF });
    const rows = ledgerRows();
    expect(rows[0]).toMatchObject({ result: 'matched', resolved_at: null });
    expect(rows[1]).toMatchObject({ result: 'duplicate', note: 'Đã hoàn tiền', staff_id: 7 });
  });

  it('assigning a transfer saved before the ledger existed writes its row', async () => {
    addOrder();
    insertRows(raw, 'unmatched_transfers', [
      { id: 5, sepay_id: '777', amount: 250000, bank_ref: 'OLD-1', content: 'tien ve', transfer_at: '2026-11-26 14:02:37', status: 'open', created_at: minutesFromNow(-60) }
    ]);
    const result: any = await assignUnmatchedTransferImpl(db, tables, { id: 5, pay_code: PAY_CODE }, STAFF, null);
    expect(result.status).toBe(200);
    expect(ledgerRows()).toMatchObject([
      { booking_id: 1, source: 'sepay', sepay_id: '777', amount: 250000, bank_ref: 'OLD-1', result: 'matched', transfer_at: '2026-11-26T07:02:37.000Z' }
    ]);
  });

  it('confirming an order with short or extra money accepts that row', async () => {
    addOrder();
    await webhook(transfer({ transferAmount: 250000 }));
    await confirmBookingImpl(db, tables, { payment_id: 1, payment_status: 'paid' }, STAFF, null);
    expect(ledgerRows()).toMatchObject([{ amount: 250000, result: 'matched', staff_id: 7 }]);
    expect(order().payment_status).toBe('paid');
  });

  it('setting aside a transfer without a SePay id changes nothing', async () => {
    await recordSePayTransfer(db, tables, transfer({ id: undefined }), { booking_id: null, result: 'unmatched' });
    await recordTransferIgnored(db, tables, { transfer: { sepay_id: null }, note: 'x', staff: STAFF });
    expect(ledgerRows()).toMatchObject([{ result: 'unmatched' }]);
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
