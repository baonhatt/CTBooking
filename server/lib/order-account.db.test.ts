import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { claimGuestOrders, findOrderAccount, withVoucherCustomer } from './order-account';

// The account of an order and the orders a new account takes over (server/lib/order-account.ts), on real SQLite.

const S = schema as any;
const NOW = '2026-12-01T00:00:00.000Z';
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['users', 'accounts', 'bookings']));
  insertRows(raw, 'users', [{ id: 21, fullname: 'Bình', phone: '0911111111', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'accounts', [
    { id: 31, user_id: 21, email: 'Binh@Example.com', password: 'x', login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
});

const tables = { accounts: S.accounts, users: S.users };

describe('findOrderAccount', () => {
  it('the signed-in account wins over the typed email', async () => {
    expect(await findOrderAccount(db, tables, { signedInAccountId: 31, email: 'someone@example.com' })).toMatchObject({ user_id: 21 });
  });

  it('nobody signed in: the typed email, ignoring case and spaces', async () => {
    expect(await findOrderAccount(db, tables, { email: '  binh@EXAMPLE.com ' })).toMatchObject({ user_id: 21, fullname: 'Bình' });
    expect(await findOrderAccount(db, tables, { email: 'new@example.com' })).toBeNull();
    expect(await findOrderAccount(db, tables, { email: '' })).toBeNull();
  });
});

describe('claimGuestOrders', () => {
  it('gives the new account only the orders of its email that have no account', async () => {
    insertRows(raw, 'bookings', [
      { id: 1, user_id: null, email: 'BINH@example.com', total_price: 1, created_at: NOW, updated_at: NOW },
      { id: 2, user_id: null, email: 'other@example.com', total_price: 1, created_at: NOW, updated_at: NOW },
      { id: 3, user_id: 99, email: 'binh@example.com', total_price: 1, created_at: NOW, updated_at: NOW }
    ]);
    await claimGuestOrders(db, S.bookings, 21, ' Binh@Example.com ');
    expect(raw.prepare('SELECT id, user_id FROM bookings ORDER BY id').all()).toEqual([
      { id: 1, user_id: 21 },
      { id: 2, user_id: null },
      { id: 3, user_id: 99 }
    ]);
  });
});

describe('registering takes over the earlier orders of the email', () => {
  it('registerImpl gives the new account the orders made with its email before it existed', async () => {
    const { registerImpl } = await import('../routes/user/auth');
    const { db: freshDb, raw: freshRaw } = makeSqliteDb(['users', 'accounts', 'bookings', 'staffs', 'email_logs']);
    insertRows(freshRaw, 'bookings', [
      { id: 1, user_id: null, email: 'New.Customer@example.com', total_price: 1, created_at: NOW, updated_at: NOW },
      { id: 2, user_id: null, email: 'someone@example.com', total_price: 1, created_at: NOW, updated_at: NOW }
    ]);
    const result: any = await registerImpl(
      freshDb,
      { accounts: S.accounts, users: S.users, email_logs: S.email_logs, bookings: S.bookings, staffs: S.staffs } as any,
      { email: 'new.customer@example.com', password_hash: 'hash', name: 'Khách mới' } as any
    );
    expect(result.status).toBe(200);
    const userId = freshRaw.prepare("SELECT user_id FROM accounts WHERE email = 'new.customer@example.com'").get().user_id;
    expect(freshRaw.prepare('SELECT id, user_id FROM bookings ORDER BY id').all()).toEqual([
      { id: 1, user_id: userId },
      { id: 2, user_id: null }
    ]);
  });
});

describe('withVoucherCustomer (the per-customer limit when a code is applied)', () => {
  beforeEach(() => {
    insertRows(raw, 'users', [{ id: 22, fullname: 'Chi', phone: '0922222222', created_at: NOW, updated_at: NOW }]);
    insertRows(raw, 'accounts', [
      { id: 32, user_id: 22, email: 'chi@example.com', password: 'x', login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
    ]);
  });

  it('a user_id sent by the browser is replaced by the signed-in account', async () => {
    const input = await withVoucherCustomer(db, tables, 31, { code: 'X', user_id: 22, email: 'chi@example.com' });
    expect(input).toMatchObject({ code: 'X', user_id: 21 });
  });

  it('nobody signed in: the account of the typed email (any case); a new email keeps only the email', async () => {
    expect(await withVoucherCustomer(db, tables, null, { code: 'X', user_id: 21, email: ' CHI@example.com' })).toMatchObject({ user_id: 22 });
    const fresh = await withVoucherCustomer(db, tables, null, { code: 'X', user_id: 21, email: 'new@example.com' });
    expect(fresh.user_id).toBeUndefined();
    expect(fresh.email).toBe('new@example.com');
  });
});

