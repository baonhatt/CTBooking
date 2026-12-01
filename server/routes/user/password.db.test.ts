import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { changePasswordImpl } from './password';

// Changing the password ends the account's other sessions but keeps the one that made the request, on a real
// in-memory SQLite database so the DELETE ... WHERE actually runs.

const S = schema as any;
const tables: any = { accounts: S.accounts, tokens: S.tokens };
const NOW = new Date().toISOString();

let db: any;
let raw: any;

function tokensLeft(): string[] {
  return raw
    .prepare('SELECT token FROM tokens ORDER BY id')
    .all()
    .map((row: any) => row.token);
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['accounts', 'tokens']));
  const oldHash = bcrypt.hashSync('Old-pass1', 4);
  const otherHash = bcrypt.hashSync('Other-pass1', 4);
  insertRows(raw, 'accounts', [
    { id: 9, user_id: 3, email: 'an@example.com', password: oldHash, login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW },
    { id: 10, user_id: 4, email: 'binh@example.com', password: otherHash, login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'tokens', [
    { account_id: 9, type: 'session', token: 'this-device', created_at: NOW },
    { account_id: 9, type: 'session', token: 'phone', created_at: NOW },
    { account_id: 9, type: 'session', token: 'laptop', created_at: NOW },
    { account_id: 9, type: 'reset', token: 'reset-link', created_at: NOW },
    { account_id: 10, type: 'session', token: 'someone-else', created_at: NOW }
  ]);
});

describe('changePasswordImpl sessions', () => {
  it('keeps the current session, ends the other sessions of the account and leaves other accounts alone', async () => {
    const result: any = await changePasswordImpl(db, tables, {
      accountId: 9,
      oldPassword: 'Old-pass1',
      newPassword: 'New-pass1',
      currentSessionToken: 'this-device'
    });

    expect(result.status).toBe(200);
    expect(result.message).toContain('Các thiết bị khác đã được đăng xuất');
    expect(tokensLeft()).toEqual(['this-device', 'reset-link', 'someone-else']);
    const account = raw.prepare('SELECT password FROM accounts WHERE id = 9').get();
    expect(bcrypt.compareSync('New-pass1', account.password)).toBe(true);
  });

  it('ends every session of the account when no current session is given', async () => {
    const result: any = await changePasswordImpl(db, tables, { accountId: 9, oldPassword: 'Old-pass1', newPassword: 'New-pass1' });

    expect(result.status).toBe(200);
    expect(tokensLeft()).toEqual(['reset-link', 'someone-else']);
  });

  it('a wrong current password changes nothing', async () => {
    const result: any = await changePasswordImpl(db, tables, {
      accountId: 9,
      oldPassword: 'Wrong-pass1',
      newPassword: 'New-pass1',
      currentSessionToken: 'this-device'
    });

    expect(result.status).toBe(400);
    expect(tokensLeft()).toEqual(['this-device', 'phone', 'laptop', 'reset-link', 'someone-else']);
  });
});
