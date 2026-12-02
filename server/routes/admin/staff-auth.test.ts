import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import {
  staffChangePasswordImpl,
  staffChangePasswordWithOTP,
  staffExtendSessionImpl,
  staffForceChangePasswordImpl,
  staffLoginImpl,
  staffVerifyLoginOtpImpl
} from './staff-auth';
import { LOCKED_MESSAGE } from '../../lib/login-throttle';
import { STAFF_SESSION_MAX_AGE_DAYS } from '../../lib/staff-auth';
import { makeStaffOtpChallenge, makeOtpChallenge } from '../../lib/otp-challenge';

vi.mock('../../lib/audit-logger', () => ({
  logAuditAction: vi.fn(async () => undefined)
}));

vi.mock('../../lib/staff-auth', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    loadStaffPermissions: vi.fn(async () => ({ permissions: [], branchIds: [1], isSuperAdmin: false }))
  };
});

const tables = { staffs: {} as any, staffTokens: {} as any, auditLogs: {} as any };

const STAFF_ID = 7;
const futureIso = () => new Date(Date.now() + 5 * 60_000).toISOString();

function makeKv(globalSettings?: object) {
  const store = new Map<string, string>();
  if (globalSettings) store.set('global_settings', JSON.stringify(globalSettings));
  return {
    store,
    async get(key: string) {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    }
  };
}

const twoFactorOn = { admin_otp_settings: { enable_2fa: true, max_otp_attempts: 5 } };
const twoFactorOff = { admin_otp_settings: { enable_2fa: false } };

function makeDb(options: { staff?: any; otpRecord?: any }) {
  const inserted: any[] = [];
  const updated: any[] = [];
  const selectChain: any = {
    from: () => selectChain,
    where: () => selectChain,
    limit: async () => (options.staff ? [options.staff] : [])
  };
  const db: any = {
    select: () => selectChain,
    query: { staffTokens: { findFirst: vi.fn(async () => options.otpRecord) } },
    insert: () => ({ values: async (values: any) => void inserted.push(values) }),
    delete: () => ({ where: async () => undefined }),
    update: () => ({ set: (values: any) => ({ where: async () => void updated.push(values) }) })
  };
  return { db, inserted, updated };
}

const activeStaff = { id: STAFF_ID, email: 'staff@example.com', fullname: 'Staff', isActive: true, isSuperAdmin: false };
const validOtpRecord = { id: 1, expiredAt: futureIso() };
const rejectedMessage = 'Mã OTP không hợp lệ hoặc đã hết hạn';

// The OTP step only accepts the challenge signed at the password step
const SECRET = 'test-secret';
async function verifyAs(db: any, kv: any, staffId: number, otp: any) {
  const otpChallenge = await makeStaffOtpChallenge(SECRET, staffId);
  return staffVerifyLoginOtpImpl(db, tables, kv, { otpChallenge, otp }, SECRET);
}

describe('staffVerifyLoginOtpImpl', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects 123456 when no OTP was issued, and does not create a session', async () => {
    const { db, inserted } = makeDb({ staff: activeStaff, otpRecord: undefined });
    const kv = makeKv(twoFactorOn);

    const result: any = await verifyAs(db, kv, STAFF_ID, '123456');

    expect(result.status).toBe('error');
    expect(result.message).toBe(rejectedMessage);
    expect(inserted).toHaveLength(0);
  });

  it('rejects every call while 2FA is switched off, even with a matching OTP record', async () => {
    const { db, inserted } = makeDb({ staff: activeStaff, otpRecord: validOtpRecord });
    const kv = makeKv(twoFactorOff);

    const result: any = await verifyAs(db, kv, STAFF_ID, '482913');

    expect(result.status).toBe('error');
    expect(inserted).toHaveLength(0);
  });

  it('rejects the Super Admin, who skips 2FA at login', async () => {
    const superAdmin = { ...activeStaff, isSuperAdmin: true };
    const { db, inserted } = makeDb({ staff: superAdmin, otpRecord: validOtpRecord });

    const result: any = await verifyAs(db, makeKv(twoFactorOn), STAFF_ID, '123456');

    expect(result.status).toBe('error');
    expect(inserted).toHaveLength(0);
  });

  it('rejects a deactivated staff member and an unknown staff id with the same message', async () => {
    const inactive = makeDb({ staff: { ...activeStaff, isActive: false }, otpRecord: validOtpRecord });
    const unknown = makeDb({ staff: undefined, otpRecord: validOtpRecord });
    const kv = makeKv(twoFactorOn);

    const inactiveResult: any = await verifyAs(inactive.db, kv, STAFF_ID, '482913');
    const unknownResult: any = await verifyAs(unknown.db, kv, 999, '482913');

    expect(inactiveResult.message).toBe(rejectedMessage);
    expect(unknownResult.message).toBe(rejectedMessage);
  });

  it('rejects malformed input without querying the database', async () => {
    const { db } = makeDb({ staff: activeStaff, otpRecord: validOtpRecord });
    const kv = makeKv(twoFactorOn);
    const selectSpy = vi.spyOn(db, 'select');

    for (const otp of ['12ab56', '123', 123456 as any]) {
      expect(((await verifyAs(db, kv, STAFF_ID, otp)) as any).status).toBe('error');
    }
    const goodChallenge = await makeStaffOtpChallenge(SECRET, STAFF_ID);
    for (const otpChallenge of [
      undefined as any,
      '7',
      goodChallenge.replace(/^7\./, '8.'), // another staff id with the same signature
      await makeStaffOtpChallenge('other-secret', STAFF_ID),
      await makeStaffOtpChallenge(SECRET, STAFF_ID, Date.now() - 60 * 60 * 1000), // expired
      await makeOtpChallenge(SECRET, STAFF_ID) // a customer login challenge
    ]) {
      const result: any = await staffVerifyLoginOtpImpl(db, tables, kv, { otpChallenge, otp: '482913' }, SECRET);
      expect(result.status).toBe('error');
    }
    expect(selectSpy).not.toHaveBeenCalled();
  });

  it('issues a session for a correct OTP when 2FA is on', async () => {
    const { db, inserted } = makeDb({ staff: activeStaff, otpRecord: validOtpRecord });
    const kv = makeKv(twoFactorOn);

    const result: any = await verifyAs(db, kv, STAFF_ID, '482913');

    expect(result.status).toBe('success');
    expect(typeof result.token).toBe('string');
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ staffId: STAFF_ID, type: 'session' });
  });

  it('locks the staff member after too many wrong OTPs, even for the right one afterwards', async () => {
    const kv = makeKv(twoFactorOn);
    const wrong = makeDb({ staff: activeStaff, otpRecord: undefined });

    for (let attempt = 0; attempt < 5; attempt++) {
      const result: any = await verifyAs(wrong.db, kv, STAFF_ID, '111111');
      expect(result.message).toBe(rejectedMessage);
    }

    const right = makeDb({ staff: activeStaff, otpRecord: validOtpRecord });
    const locked: any = await verifyAs(right.db, kv, STAFF_ID, '482913');

    expect(locked.status).toBe('error');
    expect(locked.message).toBe(LOCKED_MESSAGE);
    expect(right.inserted).toHaveLength(0);
  });

  it('uses max_otp_attempts from settings', async () => {
    const kv = makeKv({ admin_otp_settings: { enable_2fa: true, max_otp_attempts: 2 } });
    const wrong = makeDb({ staff: activeStaff, otpRecord: undefined });

    await verifyAs(wrong.db, kv, STAFF_ID, '111111');
    await verifyAs(wrong.db, kv, STAFF_ID, '111111');
    const third: any = await verifyAs(wrong.db, kv, STAFF_ID, '111111');

    expect(third.message).toBe(LOCKED_MESSAGE);
  });
});

describe('staff password policy', () => {
  it('change password rejects a short new password before touching the database', async () => {
    const { db } = makeDb({ staff: activeStaff });
    const selectSpy = vi.spyOn(db, 'select');

    const result: any = await staffChangePasswordImpl(db, tables, undefined, STAFF_ID, {
      oldPassword: 'old-password-1',
      newPassword: 'short1'
    });

    expect(result.status).toBe('error');
    expect(selectSpy).not.toHaveBeenCalled();
  });

  it('change password rejects a new password equal to the old one', async () => {
    const { db } = makeDb({ staff: activeStaff });

    const result: any = await staffChangePasswordImpl(db, tables, undefined, STAFF_ID, {
      oldPassword: 'same-password-123',
      newPassword: 'same-password-123'
    });

    expect(result.status).toBe('error');
    expect(result.message).toMatch(/khác/);
  });

  it('change with OTP rejects a weak new password', async () => {
    const { db } = makeDb({ staff: activeStaff });

    const result: any = await staffChangePasswordWithOTP(db, tables, undefined, STAFF_ID, {
      oldPassword: 'old-password-123',
      newPassword: 'onlyletterspassword',
      otp: '482913'
    });

    expect(result.status).toBe('error');
    expect(result.message).toMatch(/chữ và số/);
  });

  it('forced change rejects a weak password', async () => {
    const staff = { ...activeStaff, forcePasswordChange: true, password: await bcrypt.hash('Initial-pass-1', 4) };
    const { db, updated } = makeDb({ staff });

    const result: any = await staffForceChangePasswordImpl(db, tables, undefined, STAFF_ID, { newPassword: 'abc123' });

    expect(result.status).toBe('error');
    expect(updated).toHaveLength(0);
  });

  it('forced change rejects reusing the current password', async () => {
    const staff = { ...activeStaff, forcePasswordChange: true, password: await bcrypt.hash('Initial-pass-1234', 4) };
    const { db, updated } = makeDb({ staff });

    const result: any = await staffForceChangePasswordImpl(db, tables, undefined, STAFF_ID, {
      newPassword: 'Initial-pass-1234'
    });

    expect(result.status).toBe('error');
    expect(result.message).toMatch(/khác/);
    expect(updated).toHaveLength(0);
  });

  it('forced change accepts a strong new password', async () => {
    const staff = { ...activeStaff, forcePasswordChange: true, password: await bcrypt.hash('Initial-pass-1234', 4) };
    const { db, updated } = makeDb({ staff });

    const result: any = await staffForceChangePasswordImpl(db, tables, undefined, STAFF_ID, {
      newPassword: 'Brand-new-pass-5678'
    });

    expect(result.status).toBe('success');
    expect(updated.some((values) => values.forcePasswordChange === false)).toBe(true);
  });
});

describe('staffExtendSessionImpl', () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  function makeSessionDb(tokenRecord: any) {
    const updated: any[] = [];
    const selectChain: any = {
      from: () => selectChain,
      where: () => selectChain,
      limit: async () => (tokenRecord ? [tokenRecord] : [])
    };
    const db: any = {
      select: () => selectChain,
      update: () => ({ set: (values: any) => ({ where: async () => void updated.push(values) }) })
    };
    return { db, updated };
  }

  it('extends a young session', async () => {
    const { db, updated } = makeSessionDb({ id: 1, staffId: 7, createdAt: daysAgo(1) });

    const result: any = await staffExtendSessionImpl(db, tables, 'token');

    expect(result.status).toBe('success');
    expect(updated.some((values) => values.expiredAt)).toBe(true);
  });

  it('refuses to extend a session older than the maximum age', async () => {
    const { db, updated } = makeSessionDb({ id: 1, staffId: 7, createdAt: daysAgo(STAFF_SESSION_MAX_AGE_DAYS + 1) });

    const result: any = await staffExtendSessionImpl(db, tables, 'token');

    expect(result.status).toBe('error');
    expect(result.message).toMatch(/đăng nhập lại/);
    expect(updated).toHaveLength(0);
  });

  it('refuses when there is no active session', async () => {
    const { db } = makeSessionDb(undefined);
    const result: any = await staffExtendSessionImpl(db, tables, 'token');
    expect(result.status).toBe('error');
  });
});

describe('staffLoginImpl with 2FA on', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('the emailed code has the length of the staff OTP settings', async () => {
    const { db } = makeDb({ staff: { ...activeStaff, password: bcrypt.hashSync('right-pass', 4) } });
    const mailer = vi.fn(async () => ({ ok: true }));
    const background: Promise<any>[] = [];

    await staffLoginImpl(
      db,
      tables,
      makeKv({ admin_otp_settings: { enable_2fa: true, otp_length: 8 } }),
      { email: activeStaff.email, password: 'right-pass' },
      SECRET,
      mailer,
      { waitUntil: (promise) => void background.push(promise) }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.all(background);

    const html = String((mailer as any).mock.calls[0][2]);
    // the email preheader names the code: 'Mã đăng nhập của bạn là 12345678.'
    expect(html.match(/Mã đăng nhập của bạn là (\d+)\./)?.[1]).toHaveLength(8);
  });

  it('emails the login OTP with the mailer it is given (before, the code was stored but never sent)', async () => {
    const { db, inserted } = makeDb({ staff: { ...activeStaff, password: bcrypt.hashSync('right-pass', 4) } });
    const mailer = vi.fn(async () => ({ ok: true }));
    const background: Promise<any>[] = [];

    const result: any = await staffLoginImpl(
      db,
      tables,
      makeKv(twoFactorOn),
      { email: activeStaff.email, password: 'right-pass' },
      SECRET,
      mailer,
      { waitUntil: (promise) => void background.push(promise) }
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.all(background);

    expect(result.status).toBe('require_otp');
    expect(inserted.some((row) => row.type === 'otp')).toBe(true);
    expect(mailer).toHaveBeenCalledTimes(1);
    expect((mailer as any).mock.calls[0][0]).toBe(activeStaff.email);
  });
});

