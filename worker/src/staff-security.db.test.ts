import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../../server/test-utils/sqlite-db';

// Staff sessions, the forced password change and staff emails, end to end: the real admin auth and staff routers and
// the real requireStaffAuth, on a real in-memory SQLite database (drizzle-orm/d1 hands out that database).

const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock('drizzle-orm/d1', () => ({ drizzle: () => holder.db }));

import { requireStaffAuth, isPublicAdminPath, FORCE_PASSWORD_CHANGE_MESSAGE } from './middleware';
import { csrfRefusal } from './origin-policy';
import authRouter from './routes/admin/auth.router';
import staffRouter from './routes/admin/staff.router';
import { createStaffImpl, updateStaffImpl, STAFF_EMAIL_LOCKED_MESSAGE } from '../../server/routes/admin/staff-management';
import { checkEmailAvailableImpl } from '../../server/routes/user/auth';

const S = schema as any;
const NOW = '2026-12-01T00:00:00.000Z';
const ROOT_PASSWORD = 'Root-password-123';
const STAFF_PASSWORD = 'Staff-password-123';
// Stored as typed before emails were normalized: capitals and a trailing space
const LEGACY_EMAIL = 'Staff.Two@Example.com ';

let raw: any;

function makeKv(globalSettings: object) {
  const store = new Map<string, string>([['global_settings', JSON.stringify(globalSettings)]]);
  return {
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

let env: any;
const executionCtx: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };

/** The same wiring as worker/src/index.ts: a global guard on /api/admin/*, then the routers with their own guards. */
function makeApp() {
  const app = new Hono<any>();
  app.use('/api/admin/*', async (c, next) => {
    if (isPublicAdminPath(new URL(c.req.url).pathname)) return next();
    return requireStaffAuth(c, next);
  });
  app.route('/', authRouter);
  app.route('/', staffRouter);
  return app;
}

let app: Hono<any>;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await app.request(
    'http://localhost' + path,
    { method, headers, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
    executionCtx
  );
  return { status: response.status, body: (await response.json()) as any };
}

async function login(email: string, password: string) {
  return call('POST', '/api/admin/auth/login', undefined, { email, password });
}

async function signIn(email: string, password: string): Promise<string> {
  const result = await login(email, password);
  expect(result.status).toBe(200);
  return result.body.token;
}

function tokenRow(token: string) {
  return raw.prepare('SELECT revoked_at, revoke_reason FROM staff_tokens WHERE token = ?').get(token);
}

beforeEach(() => {
  ({ db: holder.db, raw } = makeSqliteDb([
    'staffs',
    'staffTokens',
    'staffRoles',
    'staffBranches',
    'roles',
    'permissions',
    'rolePermissions',
    'branches',
    'auditLogs',
    'email_logs',
    'accounts',
    'users'
  ]));
  insertRows(raw, 'branches', [{ id: 1, name: 'CN 1', code: 'CN1', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'roles', [{ id: 1, name: 'Quản lý', is_system: 0, level: 1, created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'permissions', [{ id: 1, module: 'staff', action: 'view' }]);
  insertRows(raw, 'rolePermissions', [{ role_id: 1, permission_id: 1 }]);
  insertRows(raw, 'staffs', [
    {
      id: 1,
      email: 'root@example.com',
      password: bcrypt.hashSync(ROOT_PASSWORD, 4),
      fullname: 'Root',
      is_super_admin: 1,
      is_active: 1,
      force_password_change: 0,
      created_at: NOW,
      updated_at: NOW
    },
    {
      id: 2,
      email: LEGACY_EMAIL,
      password: bcrypt.hashSync(STAFF_PASSWORD, 4),
      fullname: 'Staff Two',
      is_super_admin: 0,
      is_active: 1,
      force_password_change: 0,
      created_at: NOW,
      updated_at: NOW
    }
  ]);
  insertRows(raw, 'staffRoles', [{ staff_id: 2, role_id: 1 }]);
  insertRows(raw, 'staffBranches', [{ staff_id: 2, branch_id: 1 }]);

  // 2FA off, so a correct password gives a session straight away
  env = { cinema_db: {}, SETTINGS_KV: makeKv({ admin_otp_settings: { enable_2fa: false } }) };
  app = makeApp();
});

describe('locking a staff member', () => {
  it('revokes their sessions, and the unlock does not bring them back', async () => {
    const staffToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);
    expect((await call('GET', '/api/admin/staff', staffToken)).status).toBe(200);

    expect((await call('PUT', '/api/admin/staff/2', rootToken, { isActive: false })).status).toBe(200);
    expect(tokenRow(staffToken)).toMatchObject({ revoke_reason: 'locked' });
    expect(tokenRow(staffToken).revoked_at).not.toBeNull();
    expect((await call('GET', '/api/admin/auth/me', staffToken)).status).toBe(401);

    expect((await call('PUT', '/api/admin/staff/2', rootToken, { isActive: true })).status).toBe(200);
    expect((await call('GET', '/api/admin/auth/me', staffToken)).status).toBe(401);
    expect((await call('GET', '/api/admin/staff', staffToken)).status).toBe(401);

    // The Super Admin's own session is untouched, and the unlocked staff member can sign in again
    expect((await call('GET', '/api/admin/auth/me', rootToken)).status).toBe(200);
    const freshToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    expect((await call('GET', '/api/admin/staff', freshToken)).status).toBe(200);
  });

  it('an edit that does not lock leaves the sessions alone', async () => {
    const staffToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);

    expect((await call('PUT', '/api/admin/staff/2', rootToken, { fullname: 'Renamed' })).status).toBe(200);
    expect(tokenRow(staffToken).revoked_at).toBeNull();
    expect((await call('GET', '/api/admin/auth/me', staffToken)).status).toBe(200);
  });

  it('a session left open from a lock made before this rule is revoked at the unlock', async () => {
    const staffToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);
    raw.prepare('UPDATE staffs SET is_active = 0 WHERE id = 2').run();

    expect((await call('PUT', '/api/admin/staff/2', rootToken, { isActive: true })).status).toBe(200);
    expect((await call('GET', '/api/admin/auth/me', staffToken)).status).toBe(401);
  });
});

describe('deleting a staff member', () => {
  it('revokes their sessions, and the restore does not bring them back', async () => {
    const staffToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);

    expect((await call('DELETE', '/api/admin/staff/2', rootToken)).status).toBe(200);
    expect(tokenRow(staffToken)).toMatchObject({ revoke_reason: 'deleted' });
    expect(tokenRow(staffToken).revoked_at).not.toBeNull();

    expect((await call('POST', '/api/admin/staff/2/restore', rootToken)).status).toBe(200);
    expect((await call('GET', '/api/admin/auth/me', staffToken)).status).toBe(401);
    expect((await call('GET', '/api/admin/auth/me', rootToken)).status).toBe(200);
  });
});

describe('forced password change', () => {
  beforeEach(() => {
    raw.prepare('UPDATE staffs SET force_password_change = 1 WHERE id = 2').run();
  });

  it('refuses every other admin API with 403 until the password is changed', async () => {
    const result = await login('staff.two@example.com', STAFF_PASSWORD);
    expect(result.body.staff.forcePasswordChange).toBe(true);
    const token = result.body.token;

    const staffList = await call('GET', '/api/admin/staff', token);
    expect(staffList.status).toBe(403);
    expect(staffList.body).toMatchObject({ code: 'force_password_change', message: FORCE_PASSWORD_CHANGE_MESSAGE });
    expect((await call('GET', '/api/admin/staff/2', token)).status).toBe(403);
    // Only the forced change route is open, not the ordinary change-password route
    expect((await call('POST', '/api/admin/auth/change-password', token, {})).status).toBe(403);

    // The admin app can still read the session
    expect((await call('GET', '/api/admin/auth/me', token)).status).toBe(200);
    // ...but not edit the profile before the password is changed
    const editProfile = await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Too Early', phone: '' });
    expect(editProfile.status).toBe(403);
    expect(editProfile.body).toMatchObject({ code: 'force_password_change' });
    expect(raw.prepare('SELECT fullname FROM staffs WHERE id = 2').get().fullname).toBe('Staff Two');

    const change = await call('POST', '/api/admin/auth/force-change-password', token, { newPassword: 'Brand-new-pass-456' });
    expect(change).toMatchObject({ status: 200, body: { status: 'success' } });

    // The same session now works, and the new password signs in
    expect((await call('GET', '/api/admin/staff', token)).status).toBe(200);
    expect((await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Staff Two', phone: '' })).status).toBe(200);
    expect((await login('staff.two@example.com', 'Brand-new-pass-456')).body.staff.forcePasswordChange).toBe(false);
  });

  it('can still sign out', async () => {
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);
    expect((await call('POST', '/api/admin/auth/logout', token)).status).toBe(200);
    expect(tokenRow(token)).toMatchObject({ revoke_reason: 'logout' });
  });

  it('turning the flag on for a signed-in staff member signs them out', async () => {
    raw.prepare('UPDATE staffs SET force_password_change = 0 WHERE id = 2').run();
    const staffToken = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);

    expect((await call('PUT', '/api/admin/staff/2', rootToken, { forcePasswordChange: true })).status).toBe(200);
    expect(tokenRow(staffToken)).toMatchObject({ revoke_reason: 'force_password_change' });
  });
});

describe('staff email without case and spaces', () => {
  it('signs in whatever the case and spaces the staff member types', async () => {
    for (const email of ['staff.two@example.com', '  STAFF.TWO@EXAMPLE.COM  ', LEGACY_EMAIL]) {
      const result = await login(email, STAFF_PASSWORD);
      expect(result.status).toBe(200);
      expect(result.body.status).toBe('success');
    }
  });

  it('still refuses a wrong password and an unknown email', async () => {
    expect((await login('STAFF.TWO@example.com', 'Wrong-password-1')).status).toBe(400);
    expect((await login('nobody@example.com', STAFF_PASSWORD)).status).toBe(400);
  });

  const SUPER_ADMIN = { id: 1, email: 'root@example.com', fullname: 'Root', isSuperAdmin: true, branchIds: [] as number[] };
  const tables = { staffs: S.staffs, staffRoles: S.staffRoles, staffBranches: S.staffBranches, staffTokens: S.staffTokens, auditLogs: S.auditLogs };

  it('create: an email that differs only in case or spaces is a duplicate, and a new one is stored normalized', async () => {
    const duplicate: any = await createStaffImpl(holder.db, tables, null, { email: ' STAFF.two@example.COM', fullname: 'X', branchIds: [1] }, SUPER_ADMIN);
    expect(duplicate.status).toBe('error');
    expect(duplicate.message).toMatch(/Email đã tồn tại/);

    const created: any = await createStaffImpl(holder.db, tables, null, { email: '  New.Person@Example.COM ', fullname: 'New', branchIds: [1] }, SUPER_ADMIN);
    expect(created.status).toBe('success');
    expect(raw.prepare('SELECT email FROM staffs WHERE id = ?').get(created.staff.id).email).toBe('new.person@example.com');

    const again: any = await createStaffImpl(holder.db, tables, null, { email: 'new.person@EXAMPLE.com', fullname: 'New', branchIds: [1] }, SUPER_ADMIN);
    expect(again.status).toBe('error');

    const empty: any = await createStaffImpl(holder.db, tables, null, { email: '   ', fullname: 'Nobody', branchIds: [1] }, SUPER_ADMIN);
    expect(empty.status).toBe('error');
  });

  it('create: an email used by a customer account is refused whatever the case', async () => {
    insertRows(raw, 'users', [{ id: 3, fullname: 'Customer', phone: '0900000000', created_at: NOW, updated_at: NOW }]);
    insertRows(raw, 'accounts', [{ id: 9, user_id: 3, email: 'Cus.Tomer@Example.com', login_type: 'email', is_active: 1 }]);

    const result: any = await createStaffImpl(holder.db, tables, null, { email: 'cus.tomer@example.com', fullname: 'X', branchIds: [1] }, SUPER_ADMIN);
    expect(result.status).toBe('error');
    expect(result.message).toMatch(/khách hàng/);
  });

  it('update: nobody changes a staff email, the Super Admin included (A70): 400 with the message, the row unchanged', async () => {
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);
    const rowBefore = raw.prepare('SELECT email, fullname, updated_at FROM staffs WHERE id = 2').get();

    for (const email of [' Other.Name@Example.com', 'root@example.com', 'third@example.com']) {
      const result = await call('PUT', '/api/admin/staff/2', rootToken, { email, fullname: 'Renamed' });
      expect(result.status).toBe(400);
      expect(result.body.message).toBe(STAFF_EMAIL_LOCKED_MESSAGE);
    }
    expect(raw.prepare('SELECT email, fullname, updated_at FROM staffs WHERE id = 2').get()).toEqual(rowBefore);

    // Without the router too, and for a staff member the Super Admin has just created
    const created: any = await createStaffImpl(holder.db, tables, null, { email: 'third@example.com', fullname: 'Third', branchIds: [1] }, SUPER_ADMIN);
    const refused: any = await updateStaffImpl(holder.db, tables, null, created.staff.id, { email: 'fourth@example.com' }, SUPER_ADMIN);
    expect(refused).toMatchObject({ status: 'error', message: STAFF_EMAIL_LOCKED_MESSAGE });
    expect(raw.prepare('SELECT email FROM staffs WHERE id = ?').get(created.staff.id).email).toBe('third@example.com');
  });

  it('update: the Super Admin sending the same email in another case or with spaces is not a change, and it saves', async () => {
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);
    const result = await call('PUT', '/api/admin/staff/2', rootToken, { email: '  STAFF.two@example.COM ', fullname: 'Renamed' });
    expect(result.status).toBe(200);
    expect(raw.prepare('SELECT email, fullname FROM staffs WHERE id = 2').get()).toEqual({ email: LEGACY_EMAIL, fullname: 'Renamed' });
  });

  it('update: the edit form sending the same email in another case is not an email change', async () => {
    const manager = { id: 50, email: 'm@example.com', fullname: 'M', isSuperAdmin: false, branchIds: [1] };
    const result: any = await updateStaffImpl(holder.db, tables, null, 2, { email: 'staff.two@example.com', fullname: 'Renamed' }, manager);
    expect(result.status).toBe('success');
    expect(raw.prepare('SELECT email FROM staffs WHERE id = 2').get().email).toBe(LEGACY_EMAIL);
  });

  it('a staff email cannot be registered as a customer account, whatever the case', async () => {
    expect(await checkEmailAvailableImpl(holder.db, { accounts: S.accounts }, ' Staff.TWO@example.com')).toMatchObject({ available: false });
  });
});

describe('changing the password from the profile (old + new + OTP)', () => {
  const NEW_PASSWORD = 'Staff-new-pass-456';

  /** Asks for the OTP the way the "Gửi OTP" button does and reads the code from the database (it goes out by email) */
  async function sendOtp(token: string, oldPassword = STAFF_PASSWORD) {
    const result = await call('POST', '/api/admin/auth/request-password-change-otp', token, { oldPassword });
    const row = raw.prepare("SELECT token FROM staff_tokens WHERE staff_id = 2 AND type = 'otp'").get();
    return { result, code: row ? String(row.token).split(':')[2] : undefined };
  }

  it('the profile learns the OTP length and resend wait from the settings', async () => {
    env.SETTINGS_KV = makeKv({ admin_otp_settings: { enable_2fa: false, otp_length: 4, otp_expiry_minutes: 5, otp_resend_cooldown_seconds: 45 } });
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const me = await call('GET', '/api/admin/auth/me', thisDevice);
    expect(me.body.otp).toEqual({ length: 4, expiryMinutes: 5, resendCooldownSeconds: 45 });
    const { code } = await sendOtp(thisDevice);
    expect(code).toMatch(/^\d{4}$/);
  });

  it('keeps the session that made the change and signs out the other devices', async () => {
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const otherDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const rootToken = await signIn('root@example.com', ROOT_PASSWORD);

    const { result: sent, code } = await sendOtp(thisDevice);
    expect(sent.status).toBe(200);
    const result = await call('POST', '/api/admin/auth/change-password-with-otp', thisDevice, {
      oldPassword: STAFF_PASSWORD,
      newPassword: NEW_PASSWORD,
      otp: code
    });
    expect(result.status).toBe(200);
    expect(result.body.message).toBe('Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.');

    expect((await call('GET', '/api/admin/auth/me', thisDevice)).status).toBe(200);
    expect((await call('GET', '/api/admin/staff', thisDevice)).status).toBe(200);
    expect((await call('GET', '/api/admin/auth/me', otherDevice)).status).toBe(401);
    expect(tokenRow(otherDevice)).toMatchObject({ revoke_reason: 'password_change' });
    // Another staff member's session is untouched
    expect((await call('GET', '/api/admin/auth/me', rootToken)).status).toBe(200);

    // The new password signs in, the old one no longer does
    expect((await login('staff.two@example.com', STAFF_PASSWORD)).status).not.toBe(200);
    await signIn('staff.two@example.com', NEW_PASSWORD);
  });

  it('a wrong old password: no OTP is sent, and the change is refused with 400', async () => {
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const otherDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);

    const { result: sent, code } = await sendOtp(thisDevice, 'Wrong-password-123');
    expect(sent.status).toBe(400);
    expect(sent.body.message).toBe('Mật khẩu cũ không đúng');
    expect(code).toBeUndefined();

    const { code: realCode } = await sendOtp(thisDevice);
    const result = await call('POST', '/api/admin/auth/change-password-with-otp', thisDevice, {
      oldPassword: 'Wrong-password-123',
      newPassword: NEW_PASSWORD,
      otp: realCode
    });
    expect(result.status).toBe(400);
    expect(result.body.message).toBe('Mật khẩu cũ không đúng');
    expect((await call('GET', '/api/admin/auth/me', otherDevice)).status).toBe(200);
    await signIn('staff.two@example.com', STAFF_PASSWORD);
  });

  it('a wrong OTP: 400 and nothing changes', async () => {
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const otherDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const { code } = await sendOtp(thisDevice);
    const wrongCode = code === '000000' ? '111111' : '000000';

    const result = await call('POST', '/api/admin/auth/change-password-with-otp', thisDevice, {
      oldPassword: STAFF_PASSWORD,
      newPassword: NEW_PASSWORD,
      otp: wrongCode
    });
    expect(result.status).toBe(400);
    expect((await call('GET', '/api/admin/auth/me', otherDevice)).status).toBe(200);
    await signIn('staff.two@example.com', STAFF_PASSWORD);
  });
  it('an expired OTP: 400 and nothing changes', async () => {
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const otherDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const { code } = await sendOtp(thisDevice);
    raw.prepare("UPDATE staff_tokens SET expired_at = '2020-01-01T00:00:00.000Z' WHERE staff_id = 2 AND type = 'otp'").run();

    const result = await call('POST', '/api/admin/auth/change-password-with-otp', thisDevice, {
      oldPassword: STAFF_PASSWORD,
      newPassword: NEW_PASSWORD,
      otp: code
    });
    expect(result.status).toBe(400);
    expect(result.body.message).toBe('OTP đã hết hạn');
    expect((await call('GET', '/api/admin/auth/me', otherDevice)).status).toBe(200);
    await signIn('staff.two@example.com', STAFF_PASSWORD);
  });
  it('a second OTP inside the resend wait is refused with 400, and allowed once the wait is over', async () => {
    const thisDevice = await signIn('staff.two@example.com', STAFF_PASSWORD);
    const first = await sendOtp(thisDevice);
    expect(first.result.status).toBe(200);

    const again = await sendOtp(thisDevice);
    expect(again.result.status).toBe(400);
    expect(again.result.body.message).toMatch(/^Vui lòng chờ \d+ giây rồi gửi lại\.$/);
    expect(again.code).toBe(first.code);

    // 31 seconds later (default wait 30 seconds) a new code can be sent
    const earlier = new Date(Date.now() - 31_000).toISOString();
    raw.prepare("UPDATE staff_tokens SET created_at = ? WHERE staff_id = 2 AND type = 'otp'").run(earlier);
    expect((await sendOtp(thisDevice)).result.status).toBe(200);
  });
});

describe('own profile (GET / PATCH /api/admin/auth/me)', () => {
  function staffRow() {
    return raw.prepare('SELECT fullname, email, phone, is_super_admin FROM staffs WHERE id = 2').get();
  }

  it('GET gives the name, email and phone read fresh from the database', async () => {
    raw.prepare("UPDATE staffs SET phone = '0901234567' WHERE id = 2").run();
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);
    // Changed after sign-in: shown at once
    raw.prepare("UPDATE staffs SET fullname = 'Staff Renamed' WHERE id = 2").run();

    const me = await call('GET', '/api/admin/auth/me', token);
    expect(me.status).toBe(200);
    expect(me.body.staff).toMatchObject({ fullname: 'Staff Renamed', email: LEGACY_EMAIL, phone: '0901234567' });
  });

  it('PATCH changes only the name and phone of the signed-in staff member, and logs it', async () => {
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);

    const result = await call('PATCH', '/api/admin/auth/me', token, {
      fullname: '  Nguyễn Văn Hai  ',
      phone: ' 0912 345 678 ',
      email: 'hijack@example.com',
      isSuperAdmin: true,
      roleIds: [99],
      branchIds: [99],
      isActive: false
    });
    expect(result.status).toBe(200);
    // The phone is stored as its digits (shared/phone.ts normalizePhone)
    expect(result.body.staff).toEqual({ fullname: 'Nguyễn Văn Hai', email: LEGACY_EMAIL, phone: '0912345678' });

    expect(staffRow()).toEqual({ fullname: 'Nguyễn Văn Hai', email: LEGACY_EMAIL, phone: '0912345678', is_super_admin: 0 });
    expect(raw.prepare('SELECT role_id FROM staff_roles WHERE staff_id = 2').all().map((row: any) => row.role_id)).toEqual([1]);
    expect(raw.prepare('SELECT is_active FROM staffs WHERE id = 2').get().is_active).toBe(1);
    // Another staff member is untouched
    expect(raw.prepare('SELECT fullname FROM staffs WHERE id = 1').get().fullname).toBe('Root');

    const log = raw.prepare("SELECT action, entity_id, description FROM audit_logs WHERE action = 'update_profile'").get();
    expect(String(log.entity_id)).toBe('2');
    expect(log.description).toBe('Nguyễn Văn Hai tự cập nhật thông tin cá nhân');

    // The session still works and /me shows the new values
    expect((await call('GET', '/api/admin/auth/me', token)).body.staff.fullname).toBe('Nguyễn Văn Hai');
  });

  it('an empty phone is allowed and stored as no phone', async () => {
    raw.prepare("UPDATE staffs SET phone = '0901234567' WHERE id = 2").run();
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);
    expect((await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Staff Two', phone: '' })).status).toBe(200);
    expect(staffRow().phone).toBeNull();
  });

  it('refuses a wrong phone or an empty name with 400 and a Vietnamese message, changing nothing', async () => {
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);

    const badPhone = await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Staff Two', phone: '12345' });
    expect(badPhone.status).toBe(400);
    expect(badPhone.body.message).toBe('Số điện thoại không hợp lệ (ví dụ 0901234567)');
    // Letters are refused too, not dropped
    const lettersPhone = await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Staff Two', phone: '0901abc567' });
    expect(lettersPhone.status).toBe(400);

    const noName = await call('PATCH', '/api/admin/auth/me', token, { fullname: '   ', phone: '' });
    expect(noName.status).toBe(400);
    expect(noName.body.message).toBe('Vui lòng nhập họ và tên');

    expect(staffRow()).toMatchObject({ fullname: 'Staff Two', phone: null });
  });

  it('needs a session: 401 without one', async () => {
    expect((await call('PATCH', '/api/admin/auth/me', undefined, { fullname: 'X', phone: '' })).status).toBe(401);
  });

  it('a staff member without the staff permissions can still edit their own profile', async () => {
    raw.prepare('DELETE FROM role_permissions').run();
    const token = await signIn('staff.two@example.com', STAFF_PASSWORD);
    expect((await call('GET', '/api/admin/staff', token)).status).toBe(403);
    expect((await call('PATCH', '/api/admin/auth/me', token, { fullname: 'Staff Two', phone: '0901234567' })).status).toBe(200);
  });

  it('is a write: the CSRF rule refuses it from a foreign site with the login cookie', () => {
    const request = { method: 'PATCH', url: 'https://api.cinesphere.com.vn/api/admin/auth/me', cookie: 'staff_session=abc' };
    expect(csrfRefusal({ ...request, origin: 'https://evil.example.com' })).toBeDefined();
    expect(csrfRefusal({ ...request, origin: 'https://admin.cinesphere.com.vn' })).toBeUndefined();
  });
});
