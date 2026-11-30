import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleSePayWebhookImpl, receivingAccountMismatch, receivingAccountOf } from './sepay';
import { updatePaymentImpl } from '../user/booking/update';
import { loadBranchPaymentAccounts } from '../../lib/catalog-lists';

vi.mock('../user/booking/update', () => ({
  updatePaymentImpl: vi.fn()
}));
vi.mock('../../lib/catalog-lists', () => ({
  loadBranchPaymentAccounts: vi.fn()
}));

// QĐ 19: the account that received the money is written on the order's audit line. A transfer to another account than
// the branch's still pays the order (never blocked) and leaves a sepay_account_mismatch warning for reconciliation.

const auditLogsTable = { name: 'audit_logs' };
const bookingsTable = { name: 'bookings', id: 'id', transaction_id: 'transaction_id' };
const webhookTables: any = { bookings: bookingsTable, auditLogs: auditLogsTable };

/** The bank account of branch 2 (Vạn Hạnh): an OCB virtual account, letters and digits. */
const BRANCH_ACCOUNT = 'VRVPTH65408';

function makeWebhookDb() {
  const inserts: Array<{ table: any; values: any }> = [];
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
    insert: (table: any) => ({
      values: async (values: any) => {
        inserts.push({ table, values });
      }
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) })
  };
  return { db, inserts };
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

/** The audit lines written for the order: action and the JSON details. */
const auditLines = (inserts: Array<{ table: any; values: any }>) =>
  inserts
    .filter((entry) => entry.table === auditLogsTable)
    .map((entry) => ({ action: entry.values.action, details: JSON.parse(entry.values.newValues) }));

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
  it('the branch account: the order is paid and the audit line says which account received it', async () => {
    const { db, inserts } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: 'VRVPTH65408' }));

    expect(result.message).toBe('Payment updated');
    expect((updatePaymentImpl as any).mock.calls[0][1]).toMatchObject({ payment_id: 55, payment_status: 'paid' });
    const lines = auditLines(inserts);
    expect(lines.map((line) => line.action)).toEqual(['sepay_paid']);
    expect(lines[0].details).toMatchObject({ gateway: 'OCB', account_number: 'VRVPTH65408', amount_received: 100000 });
    expect(lines[0].details).not.toHaveProperty('warning');
  });

  it('another account: the order is STILL paid, with a sepay_account_mismatch warning', async () => {
    const { db, inserts } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: '1071994439' }));

    expect(result.message).toBe('Payment updated');
    expect((updatePaymentImpl as any).mock.calls[0][1].payment_status).toBe('paid');
    const lines = auditLines(inserts);
    expect(lines.map((line) => line.action)).toEqual(['sepay_account_mismatch']);
    expect(lines[0].details).toMatchObject({ gateway: 'OCB', account_number: '1071994439' });
    expect(lines[0].details.warning).toContain('1071994439');
  });

  it('SePay sends no account number: paid, no warning', async () => {
    const { db, inserts } = makeWebhookDb();

    await handleSePayWebhookImpl(db, webhookTables, transfer());

    expect((updatePaymentImpl as any).mock.calls[0][1].payment_status).toBe('paid');
    expect(auditLines(inserts).map((line) => line.action)).toEqual(['sepay_paid']);
    expect(auditLines(inserts)[0].details.account_number).toBeNull();
  });

  it('reading the branch account fails: the order is still paid (no warning can be judged)', async () => {
    (loadBranchPaymentAccounts as any).mockRejectedValue(new Error('D1 down'));
    const { db, inserts } = makeWebhookDb();

    const result: any = await handleSePayWebhookImpl(db, webhookTables, transfer({ accountNumber: '1071994439' }));

    expect(result.message).toBe('Payment updated');
    expect(auditLines(inserts).map((line) => line.action)).toEqual(['sepay_paid']);
  });
});
