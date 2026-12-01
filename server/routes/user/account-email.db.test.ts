import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { checkEmailAvailableImpl, loginImpl } from './auth';
import { forgetPassImpl } from './password';

// Customer account emails are compared without case and surrounding spaces (server/lib/account-email.ts), on a real
// in-memory SQLite database so the WHERE clause actually runs.

const S = schema as any;
const tables: any = { accounts: S.accounts, users: S.users, tokens: S.tokens, email_logs: S.email_logs };
const NOW = new Date().toISOString();

let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['accounts', 'users', 'tokens', 'email_logs']));
  insertRows(raw, 'users', [{ id: 3, fullname: 'An', phone: '0900000000', created_at: NOW, updated_at: NOW }]);
  // An older account stored with capitals (registration now stores lower case)
  insertRows(raw, 'accounts', [
    { id: 9, user_id: 3, email: 'An.Nguyen@Example.com', password: bcrypt.hashSync('right-pass', 4), login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
});

describe('customer email without case', () => {
  it('signs in whatever the case and spaces the customer types', async () => {
    for (const email of ['an.nguyen@example.com', 'AN.NGUYEN@EXAMPLE.COM', '  An.Nguyen@Example.com  ']) {
      const result: any = await loginImpl(db, tables, { email, password: 'right-pass' });
      expect(result.status).toBe(200);
    }
  });

  it('still refuses a wrong password and an unknown email the same way', async () => {
    const wrong: any = await loginImpl(db, tables, { email: 'an.nguyen@example.com', password: 'wrong' });
    const unknown: any = await loginImpl(db, tables, { email: 'someone@example.com', password: 'right-pass' });
    expect(wrong.status).toBe(400);
    expect(unknown).toEqual(wrong);
  });

  it('an email that differs only in case is not free to register', async () => {
    expect(await checkEmailAvailableImpl(db, tables, 'an.nguyen@example.com')).toMatchObject({ available: false });
  });

  it('a password reset finds the account whatever the case', async () => {
    await forgetPassImpl(db, tables, 'AN.NGUYEN@example.com', async () => ({ ok: true }), (link) => link);
    expect(raw.prepare('SELECT count(*) AS n FROM tokens WHERE account_id = 9').get().n).toBe(1);
  });
});
