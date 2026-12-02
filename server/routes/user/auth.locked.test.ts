import { describe, it, expect, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import {
  loginImpl,
  loginWithSessionImpl,
  validateOTPImpl,
  resendOTPImpl,
  validateSessionTokenImpl,
  ACCOUNT_LOCKED_MESSAGE
} from './auth';
import { resetPasswordImpl, forgetPassImpl } from './password';

const tables: any = { accounts: {}, users: {}, tokens: {} };
const hash = bcrypt.hashSync('right-pass', 4);

function makeDb(parts: { account?: any; token?: any }) {
  const inserted: any[] = [];
  const updated: any[] = [];
  const deleted: any[] = [];
  const db: any = {
    query: {
      accounts: { findFirst: async () => parts.account },
      users: { findFirst: async () => ({ fullname: 'An', phone: '0900000000' }) },
      tokens: { findFirst: async () => parts.token }
    },
    insert: () => ({ values: async (values: any) => void inserted.push(values) }),
    update: () => ({ set: (values: any) => ({ where: async () => void updated.push(values) }) }),
    delete: (table: any) => ({ where: async () => void deleted.push(table) })
  };
  return { db, inserted, updated, deleted };
}

const account = (isActive: boolean | undefined) => ({
  id: 9,
  user_id: 3,
  email: 'a@b.co',
  password: hash,
  is_active: isActive
});

describe('loginImpl with a locked account', () => {
  it('right password: 403 with the lock message', async () => {
    const { db } = makeDb({ account: account(false) });
    const result: any = await loginImpl(db, tables, { email: 'a@b.co', password: 'right-pass' });
    expect(result).toEqual({ status: 403, message: ACCOUNT_LOCKED_MESSAGE });
  });

  it('wrong password: a normal failed login, the lock is not revealed', async () => {
    const { db } = makeDb({ account: account(false) });
    const result: any = await loginImpl(db, tables, { email: 'a@b.co', password: 'wrong' });
    expect(result.status).toBe(400);
    expect(result.message).not.toBe(ACCOUNT_LOCKED_MESSAGE);
  });

  it('an active account (true or never set) still logs in', async () => {
    for (const flag of [true, undefined]) {
      const { db } = makeDb({ account: account(flag) });
      expect(((await loginImpl(db, tables, { email: 'a@b.co', password: 'right-pass' })) as any).status).toBe(200);
    }
  });
});

describe('validateSessionTokenImpl with a locked account', () => {
  const tokenFor = (isActive: boolean) => ({
    id: 1,
    account_id: 9,
    expired_at: null,
    account: { user_id: 3, is_active: isActive }
  });

  it('returns valid:false, locked:true', async () => {
    const { db } = makeDb({ token: tokenFor(false) });
    expect(await validateSessionTokenImpl(db, tables, 'tok')).toEqual({ valid: false, locked: true });
  });

  it('an active account is valid', async () => {
    const { db } = makeDb({ token: tokenFor(true) });
    expect(await validateSessionTokenImpl(db, tables, 'tok')).toMatchObject({ valid: true, accountId: 9, userId: 3 });
  });
});

describe('password reset with a locked account', () => {
  const resetToken = { id: 5, account_id: 9 };

  it('a valid reset token on a locked account: 403 and the password is not changed', async () => {
    const { db, updated } = makeDb({ account: account(false), token: resetToken });
    const result: any = await resetPasswordImpl(db, tables, { token: 'good', newPassword: 'new-pass-123' });
    expect(result).toEqual({ status: 403, message: ACCOUNT_LOCKED_MESSAGE });
    expect(updated).toHaveLength(0);
  });

  it('an invalid token on a locked account still looks like any invalid token (400)', async () => {
    const { db } = makeDb({ account: account(false), token: undefined });
    expect(((await resetPasswordImpl(db, tables, { token: 'bad', newPassword: 'x' })) as any).status).toBe(400);
  });

  it('an active account can reset', async () => {
    const { db, updated } = makeDb({ account: account(true), token: resetToken });
    const result: any = await resetPasswordImpl(db, tables, { token: 'good', newPassword: 'new-pass-123' });
    expect(result.status).toBe(200);
    expect(updated).toHaveLength(1);
  });

  it('the request step answers a locked account exactly like an active one (no lock leak)', async () => {
    const locked = makeDb({ account: account(false) });
    const active = makeDb({ account: account(true) });
    const lockedResult = await forgetPassImpl(locked.db, tables, 'a@b.co');
    const activeResult = await forgetPassImpl(active.db, tables, 'a@b.co');
    expect(lockedResult).toEqual(activeResult);
  });
});

// The 2FA login, the OTP check and the OTP resend each refuse a locked account before any session, OTP or email is made
describe('loginWithSessionImpl with a locked account', () => {
  const login = (db: any, password: string) => {
    const generateToken = vi.fn(async () => 'new-session');
    const sendMail = vi.fn(async () => undefined);
    const run = loginWithSessionImpl(
      db,
      tables,
      { email: 'a@b.co', password },
      generateToken,
      () => '2099-01-01 00:00:00',
      undefined,
      sendMail
    );
    return { run, generateToken, sendMail };
  };

  it('right password: 403 with the lock message, no session, no OTP email', async () => {
    const { db, inserted } = makeDb({ account: account(false) });
    const { run, generateToken, sendMail } = login(db, 'right-pass');
    expect(await run).toEqual({ status: 403, message: ACCOUNT_LOCKED_MESSAGE });
    expect(generateToken).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });

  it('wrong password: a normal failed login, the lock is not revealed', async () => {
    const { db, inserted } = makeDb({ account: account(false) });
    const result: any = await login(db, 'wrong').run;
    expect(result.status).toBe(400);
    expect(result.message).not.toBe(ACCOUNT_LOCKED_MESSAGE);
    expect(inserted).toHaveLength(0);
  });
});

describe('validateOTPImpl with a locked account', () => {
  it('403 with the lock message: no session is made and the OTP is not used up', async () => {
    const { db, inserted, deleted } = makeDb({ account: account(false) });
    const generateToken = vi.fn(async () => 'new-session');
    const result = await validateOTPImpl(
      db,
      tables,
      { temp_account_id: 9, otp: '123456' },
      generateToken,
      () => '2099-01-01 00:00:00'
    );
    expect(result).toEqual({ status: 403, message: ACCOUNT_LOCKED_MESSAGE });
    expect(generateToken).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
    expect(deleted).toHaveLength(0);
  });
});

describe('resendOTPImpl with a locked account', () => {
  it('403 with the lock message: no new OTP and no email', async () => {
    const { db, inserted } = makeDb({ account: account(false) });
    const sendMail = vi.fn(async () => undefined);
    const result = await resendOTPImpl(db, tables, { temp_account_id: 9 }, undefined, sendMail);
    expect(result).toEqual({ status: 403, message: ACCOUNT_LOCKED_MESSAGE });
    expect(sendMail).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });
});
