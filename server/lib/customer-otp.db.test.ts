import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { createOTPRecord, validateOTP } from './otp-utils';
import { loginWithSessionImpl, validateOTPImpl } from '../routes/user/auth';

// Customer OTP codes on a real SQLite database (tokens.token is UNIQUE over the whole table, as in D1).

const S = schema as any;
const NOW = new Date().toISOString();
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['users', 'accounts', 'tokens', 'email_logs', 'app_settings']));
  insertRows(raw, 'users', [
    { id: 1, fullname: 'An', created_at: NOW, updated_at: NOW },
    { id: 2, fullname: 'Bình', created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'accounts', [
    { id: 11, user_id: 1, email: 'an@example.com', password: bcrypt.hashSync('right-pass', 4), login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW },
    { id: 12, user_id: 2, email: 'binh@example.com', password: 'x', login_type: 'email', is_active: 1, created_at: NOW, updated_at: NOW }
  ]);
});

describe('customer OTP (B6)', () => {
  it('two customers can hold the same 6 digits at the same time; each code works only for its account', async () => {
    await createOTPRecord(db, { tokens: S.tokens }, 11, '123456', 5);
    await createOTPRecord(db, { tokens: S.tokens }, 12, '123456', 5);

    expect(raw.prepare("SELECT count(*) AS n FROM tokens WHERE type = 'otp'").get().n).toBe(2);
    expect(await validateOTP(db, { tokens: S.tokens }, 11, '123456')).toEqual({ valid: true });
    expect(await validateOTP(db, { tokens: S.tokens }, 12, '123456')).toEqual({ valid: true });
    expect((await validateOTP(db, { tokens: S.tokens }, 11, '654321')).valid).toBe(false);
  });
});

describe('2FA login code goes to the email stored on the account', () => {
  it('typed in capitals with spaces, the code is mailed to the stored address', async () => {
    const kv = { get: async () => JSON.stringify({ otp_settings: { enable_2fa: true, otp_length: 6, otp_expiry_minutes: 5 } }) };
    const sent: string[] = [];
    const background: Promise<any>[] = [];

    const result: any = await loginWithSessionImpl(
      db,
      { accounts: S.accounts, users: S.users, tokens: S.tokens, email_logs: S.email_logs },
      { email: '  AN@Example.com ', password: 'right-pass' },
      async () => 'session-token',
      () => NOW,
      kv,
      async (to: string) => void sent.push(to),
      { waitUntil: (promise) => void background.push(promise) }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.all(background);

    expect(result).toMatchObject({ status: 200, requires_otp: true });
    expect(sent).toEqual(['an@example.com']);
  });
});

describe('2FA login code follows the customer OTP length (B5)', () => {
  for (const length of [4, 8]) {
    it(`a ${length}-digit code is made and accepted`, async () => {
      // the settings entry, and the sign-in throttle counters (nothing stored)
      const settings = JSON.stringify({ otp_settings: { enable_2fa: true, otp_length: length } });
      const kv = {
        get: async (key: string) => (key === 'global_settings' ? settings : null),
        put: async () => undefined,
        delete: async () => undefined
      };
      const background: Promise<any>[] = [];
      const login: any = await loginWithSessionImpl(
        db,
        { accounts: S.accounts, users: S.users, tokens: S.tokens, email_logs: S.email_logs },
        { email: 'an@example.com', password: 'right-pass' },
        async () => 'session-token',
        () => NOW,
        kv,
        async () => undefined,
        { waitUntil: (promise) => void background.push(promise) }
      );
      await Promise.all(background);
      expect(login).toMatchObject({ status: 200, requires_otp: true });

      // the code as the email carries it: the stored token is customer-otp:<account>:<code>
      const stored = raw.prepare("SELECT token FROM tokens WHERE type = 'otp' AND account_id = 11").get().token as string;
      const code = stored.split(':')[2];
      expect(code).toMatch(new RegExp(`^\\d{${length}}$`));

      const result: any = await validateOTPImpl(
        db,
        { accounts: S.accounts, users: S.users, tokens: S.tokens, email_logs: S.email_logs },
        { temp_account_id: 11, otp: code },
        async () => 'session-token',
        () => '2099-01-01 00:00:00',
        kv
      );
      expect(result).toMatchObject({ status: 200, token: 'session-token' });
    });
  }
});
