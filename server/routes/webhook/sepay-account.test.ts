import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ACCOUNT_CHECK_FAILED, handleSePayWebhookImpl, receivingAccountMismatch, receivingAccountOf } from './sepay';
import { updatePaymentImpl } from '../user/booking/update';
import { loadBranchPaymentAccounts } from '../../lib/catalog-lists';
import { transferFieldsOf } from '../../lib/payment-ledger';

vi.mock('../user/booking/update', () => ({
  updatePaymentImpl: vi.fn()
}));
vi.mock('../../lib/catalog-lists', () => ({
  loadBranchPaymentAccounts: vi.fn()
}));

// QĐ 19: the account that received the money is on the order's money row (payments). A transfer to another account than
// the branch's still pays the order (never blocked) and leaves a warning in the row's note for reconciliation.

const bookingsTable = { name: 'bookings', id: 'id' };
const webhookTables: any = { bookings: bookingsTable, payments: { name: 'payments', id: 'id', sepay_id: 'sepay_id' } };

/** The bank account of branch 2 (Vạn Hạnh): an OCB virtual account, letters and digits. */
const BRANCH_ACCOUNT = 'VRVPTH65408';

function makeWebhookDb() {
  const booking = {
    id: 55,
    pay_txt_code: 'CS123456789012',
    total_price: 100000,
    user_id: null,
    branch_id: 2,
    payment_status: 'pending',
    created_at: new Date(Date.now() - 2 * 60 * 1000).toISOString()
  };
  const db: any = {
    query: { bookings: { findFirst: vi.fn().mockResolvedValue(booking) } },
    // the ledger lookup of a report sent again: none stored yet
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    update: () => ({ set: () => ({ where: async () => undefined }) })
  };
  return { db };
}

const transfer = (overrides: Record<string, any> = {}) => ({
  gateway: 'OCB',
  content: 'Thanh toan CS123456789012',
  transferAmount: 100000,
  transferType: 'in',
  referenceCode: 'FT26313000123',
  id: 9001,
  ...overrides
});

beforeEach(() => {
  vi.clearAllMocks();
  (updatePaymentImpl as any).mockResolvedValue({ status: 200 });
  (loadBranchPaymentAccounts as any).mockResolvedValue(new Map([[2, { account_number: BRANCH_ACCOUNT }]]));
});

describe('receivingAccountMismatch', () => {
  it('a virtual account with letters matches itself, in any case and with spaces', () => {
    expect(receivingAccountMismatch({ account_number: 'VRVPTH65408', sub_account: null }, BRANCH_ACCOUNT)).toBeNull();
    expect(receivingAccountMismatch({ account_number: 'vrvpth 65408', sub_account: null }, BRANCH_ACCOUNT)).toBeNull();
  });

  it('the letters count: "65408" is not the virtual account "VRVPTH65408"', () => {
    expect(receivingAccountMismatch({ account_number: '65408', sub_account: null }, BRANCH_ACCOUNT)).toContain('65408');
  });

  it('the sub account (virtual account) may be the one that matches', () => {
    expect(receivingAccountMismatch({ account_number: '0071000123456', sub_account: 'VRVPTH65408' }, BRANCH_ACCOUNT)).toBeNull();
  });

  it('another account is reported with both numbers', () => {
    const reason = receivingAccountMismatch({ account_number: '1071994439', sub_account: null }, BRANCH_ACCOUNT);
    expect(reason).toContain('1071994439');
    expect(reason).toContain(BRANCH_ACCOUNT);
  });

  it('no account number from SePay: nothing to compare, no warning', () => {
    expect(receivingAccountMismatch({ account_number: null, sub_account: null }, BRANCH_ACCOUNT)).toBeNull();
    expect(receivingAccountMismatch(receivingAccountOf({ accountNumber: '  ' }), BRANCH_ACCOUNT)).toBeNull();
  });

  it('a branch without an account is reported when SePay names one', () => {
    expect(receivingAccountMismatch({ account_number: '123', sub_account: null }, null)).toBe('chi nhánh của đơn chưa có tài khoản nhận tiền');
  });
});

describe('SePay webhook: receiving account on the order', () => {
  /** The money row the webhook hands to the update that pays the order (written in the same batch) */
  const paidLedger = () => (updatePaymentImpl as any).mock.calls[0][1].ledger;

  it('the branch account: the order is paid and its money row says which account received it, no warning', async () => {
    const { db } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: 'VRVPTH65408' }));

    expect(result.message).toBe('Payment updated');
    expect((updatePaymentImpl as any).mock.calls[0][1]).toMatchObject({ payment_id: 55, payment_status: 'paid' });
    expect(paidLedger()).toMatchObject({ kind: 'sepay', note: null, issue: null });
    expect(transferFieldsOf(paidLedger().body)).toMatchObject({ gateway: 'OCB', account_number: 'VRVPTH65408', amount: 100000 });
  });

  it('another account: the order is STILL paid, with the warning in the note and the issue wrong_account', async () => {
    const { db } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: '1071994439' }));

    expect(result.message).toBe('Payment updated');
    expect((updatePaymentImpl as any).mock.calls[0][1].payment_status).toBe('paid');
    expect(transferFieldsOf(paidLedger().body)).toMatchObject({ gateway: 'OCB', account_number: '1071994439' });
    expect(paidLedger().note).toContain('1071994439');
    expect(paidLedger().issue).toBe('wrong_account');
  });

  it('SePay sends no account number: paid, no warning', async () => {
    const { db } = makeWebhookDb();

    await handleSePayWebhookImpl(db, webhookTables, transfer());

    expect((updatePaymentImpl as any).mock.calls[0][1].payment_status).toBe('paid');
    expect(paidLedger().note).toBeNull();
    expect(transferFieldsOf(paidLedger().body).account_number).toBeNull();
  });

  it('reading the branch account fails: the order is still paid, and the row waits for staff as wrong_account (B33)', async () => {
    (loadBranchPaymentAccounts as any).mockRejectedValue(new Error('D1 down'));
    const { db } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: '1071994439' }));

    expect(result.message).toBe('Payment updated');
    expect((updatePaymentImpl as any).mock.calls[0][1].payment_status).toBe('paid');
    expect(paidLedger().note).toBe(ACCOUNT_CHECK_FAILED);
    expect(paidLedger().issue).toBe('wrong_account');
  });

  it('reading the branch account fails but SePay sent no account number: paid, nothing to check', async () => {
    (loadBranchPaymentAccounts as any).mockRejectedValue(new Error('D1 down'));
    const { db } = makeWebhookDb();

    await handleSePayWebhookImpl(db, webhookTables, transfer());

    expect(paidLedger()).toMatchObject({ note: null, issue: null });
  });
});
