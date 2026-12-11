import { eq, and, isNull, gt, inArray, ne, desc } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import {
  hashPassword,
  verifyPassword,
  generateToken,
  getStaffSessionExpiry,
  invalidateStaffPermissionCache,
  validateStaffPasswordStrength,
  STAFF_SESSION_MAX_AGE_DAYS
} from '../../lib/staff-auth';
import { logAuditAction } from '../../lib/audit-logger';
import { staffEmailIs } from '../../lib/account-email';
import { buildAuditPayload } from '../../lib/audit-utils';
import { isValidVnPhone, normalizePhone, PHONE_INVALID_MESSAGE } from '../../../shared/phone';
import { sendStaffPasswordChangeOTP, validateStaffOTP, deleteStaffOTP, staffOtpCodeOf } from '../../lib/otp-utils';
import { getGlobalSettingsImpl } from '../../lib/global-settings';
import { makeStaffOtpChallenge, readStaffOtpChallenge } from '../../lib/otp-challenge';
import {
  LOCKED_MESSAGE,
  OTP_DEFAULT_MAX_FAILS,
  clearStaffOtpFailures,
  isStaffOtpLocked,
  recordStaffOtpFailure
} from '../../lib/login-throttle';

export async function staffLoginImpl(
  db: any,
  tables: any,
  kv: any,
  body: { email: string; password: string },
  otpSecret: string = '',
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const { staffs, staffTokens } = tables;
  const { email, password } = body;

  // Find staff by email, ignoring case and surrounding spaces (older rows may hold the email as it was typed)
  const [staff] = await db.select().from(staffs).where(staffEmailIs(staffs.email, email)).limit(1);
  if (!staff) {
    return { status: 'error', code: 'invalid_credentials', message: 'Email hoặc mật khẩu không đúng' };
  }

  // Check if staff is active
  if (!staff.isActive) {
    return { status: 'error', code: 'invalid_credentials', message: 'Tài khoản đã ngừng hoạt động' };
  }

  // Verify password
  const isValid = await verifyPassword(password, staff.password);
  if (!isValid) {
    return { status: 'error', code: 'invalid_credentials', message: 'Email hoặc mật khẩu không đúng' };
  }

  // Fetch global settings to check if Admin 2FA is enabled
  const { getGlobalSettingsImpl } = await import('../../lib/global-settings');
  const globalSettings = await getGlobalSettingsImpl(kv, db);
  const is2FAEnabled = globalSettings.admin_otp_settings?.enable_2fa ?? true;
  
  if (is2FAEnabled && !staff.isSuperAdmin) {
    const { sendStaffLoginOTP, staffOtpCodeOf } = await import('../../lib/otp-utils');
    
    // Generate an OTP and send it by email (sendStaffLoginOTP stores the token). The mailer must be passed: without it
    // the code was stored but never emailed, so a staff member with 2FA on could not sign in
    const result = await sendStaffLoginOTP(
      db,
      { staffTokens: tables.staffTokens, email_logs: tables.email_logs ?? tables.emailLogs },
      staff.id,
      staff.fullname,
      staff.email,
      staffOtpCodeOf(globalSettings),
      sendMailFn,
      context
    );

    if (!result.success) {
      return { status: 'error', message: 'Không gửi được mã OTP, vui lòng thử lại sau.' };
    }

    // A fresh OTP was issued after a correct password, so earlier wrong OTP guesses no longer count
    await clearStaffOtpFailures(kv, staff.id);

    // The browser gets a signed, short-lived challenge for this staff member, not the bare id:
    // nobody can ask to try codes for a staff member whose password they do not know
    return {
      status: 'require_otp',
      message: 'Nhập mã xác thực đã gửi tới email của bạn.',
      otpChallenge: await makeStaffOtpChallenge(otpSecret, staff.id),
      email: staff.email
    };
  }

  // === FALLBACK: If 2FA is disabled, proceed as normal ===
  const token = generateToken();
  const expiredAt = getStaffSessionExpiry();
  const now = new Date().toISOString();

  await db.insert(staffTokens).values({
    staffId: staff.id,
    token,
    type: 'session',
    expiredAt,
    createdAt: now
  });

  await db.update(staffs).set({ lastLoginAt: now }).where(eq(staffs.id, staff.id));

  await logAuditAction(
    db,
    tables.auditLogs,
    'login',
    'staff',
    staff.id,
    'Nhân viên đăng nhập (không qua xác thực 2 lớp)',
    staff.id,
    staff.email,
    staff.fullname
  );

  // Load permissions and branches
  const { loadStaffPermissions } = await import('../../lib/staff-auth');
  const { permissions, branchIds, isSuperAdmin } = await loadStaffPermissions(db, tables, kv, staff.id);

  return {
    status: 'success',
    staff: {
      id: staff.id,
      email: staff.email,
      fullname: staff.fullname,
      isSuperAdmin: staff.isSuperAdmin,
      forcePasswordChange: Boolean(staff.forcePasswordChange)
    },
    permissions,
    branchIds,
    token,
    expiresAt: expiredAt
  };
}

export async function staffVerifyLoginOtpImpl(
  db: any,
  tables: any,
  kv: any,
  body: { otpChallenge: string; otp: string },
  otpSecret: string = ''
) {
  const { staffs, staffTokens } = tables;
  const { otp } = body;

  // One generic message for every rejection, so the reply does not reveal which check failed
  const rejected = { status: 'error' as const, message: 'Mã OTP không hợp lệ hoặc đã hết hạn' };

  // The staff id only comes from the challenge signed at the password step
  const staffId = await readStaffOtpChallenge(otpSecret, body.otpChallenge);

  // Reject malformed input before touching the database
  if (!staffId || typeof otp !== 'string' || !/^\d{4,8}$/.test(otp)) {
    return rejected;
  }

  const [staff] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!staff || !staff.isActive) {
    return rejected;
  }

  // This step only exists for staff who were sent an OTP after a correct password.
  // With 2FA off, or for the Super Admin (who skips 2FA), there is nothing to verify.
  const globalSettings = await getGlobalSettingsImpl(kv, db);
  const adminOtpSettings = globalSettings.admin_otp_settings;
  const is2FAEnabled = adminOtpSettings?.enable_2fa ?? true;
  if (!is2FAEnabled || staff.isSuperAdmin) {
    return rejected;
  }

  const maxFails = Number(adminOtpSettings?.max_otp_attempts) || OTP_DEFAULT_MAX_FAILS;
  if (await isStaffOtpLocked(kv, staffId, maxFails)) {
    return { status: 'error', message: LOCKED_MESSAGE };
  }

  const otpValidation = await validateStaffOTP(db, { staffTokens }, staffId, otp);
  if (!otpValidation.valid) {
    await recordStaffOtpFailure(kv, staffId);
    return rejected;
  }

  await clearStaffOtpFailures(kv, staffId);

  // Delete used OTP
  await deleteStaffOTP(db, { staffTokens }, staffId);

  // Generate session token
  const token = generateToken();
  const expiredAt = getStaffSessionExpiry();
  const now = new Date().toISOString();

  await db.insert(staffTokens).values({
    staffId: staff.id,
    token,
    type: 'session',
    expiredAt,
    createdAt: now
  });

  await db.update(staffs).set({ lastLoginAt: now }).where(eq(staffs.id, staff.id));

  await logAuditAction(
    db,
    tables.auditLogs,
    'login',
    'staff',
    staff.id,
    'Nhân viên đăng nhập (có xác thực 2 lớp)',
    staff.id,
    staff.email,
    staff.fullname
  );

  const { loadStaffPermissions } = await import('../../lib/staff-auth');
  const { permissions, branchIds, isSuperAdmin } = await loadStaffPermissions(db, tables, kv, staff.id);

  return {
    status: 'success',
    staff: {
      id: staff.id,
      email: staff.email,
      fullname: staff.fullname,
      isSuperAdmin: staff.isSuperAdmin,
      forcePasswordChange: Boolean(staff.forcePasswordChange)
    },
    permissions,
    branchIds,
    token,
    expiresAt: expiredAt
  };
}

export async function staffLogoutImpl(db: any, tables: any, token: string) {
  const { staffTokens } = tables;
  const now = new Date().toISOString();

  // Soft revoke token
  await db
    .update(staffTokens)
    .set({ revokedAt: now, revokeReason: 'logout' })
    .where(and(eq(staffTokens.token, token), eq(staffTokens.type, 'session')));

  return { status: 'success', message: 'Đã đăng xuất' };
}

export async function staffExtendSessionImpl(db: any, tables: any, token: string) {
  const { staffTokens, staffs } = tables;
  const now = new Date().toISOString();

  // Find active token
  const [tokenRecord] = await db
    .select()
    .from(staffTokens)
    .where(
      and(
        eq(staffTokens.token, token),
        eq(staffTokens.type, 'session'),
        isNull(staffTokens.revokedAt),
        gt(staffTokens.expiredAt, now)
      )
    )
    .limit(1);

  if (!tokenRecord) {
    return { status: 'error', message: 'Phiên làm việc không tồn tại hoặc đã hết hạn' };
  }

  // Extending is capped, so a token cannot live forever just because someone keeps pressing "extend"
  const sessionStartedAt = new Date(tokenRecord.createdAt).getTime();
  const sessionAgeMs = Date.now() - sessionStartedAt;
  if (Number.isFinite(sessionAgeMs) && sessionAgeMs > STAFF_SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) {
    return {
      status: 'error',
      message: `Phiên làm việc đã đạt thời hạn tối đa ${STAFF_SESSION_MAX_AGE_DAYS} ngày. Vui lòng đăng nhập lại.`
    };
  }

  // Generate new expiry (extend by 24h from now)
  const newExpiredAt = getStaffSessionExpiry();

  // Update token expiration
  await db
    .update(staffTokens)
    .set({ expiredAt: newExpiredAt })
    .where(eq(staffTokens.id, tokenRecord.id));

  // Update last active / last login
  await db.update(staffs).set({ lastLoginAt: now }).where(eq(staffs.id, tokenRecord.staffId));

  return {
    status: 'success',
    message: 'Đã gia hạn phiên làm việc',
    expiresAt: newExpiredAt
  };
}

export async function staffGetMeImpl(db: any, tables: any, kv: any, staffId: number) {
  const { staffs } = tables;

  const [staff] = await db
    .select({
      id: staffs.id,
      fullname: staffs.fullname,
      email: staffs.email,
      phone: staffs.phone,
      createdAt: staffs.createdAt,
      lastLoginAt: staffs.lastLoginAt
    })
    .from(staffs)
    .where(eq(staffs.id, staffId))
    .limit(1);
  if (!staff) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  // The branches the staff member is assigned to
  const { loadStaffPermissions } = await import('../../lib/staff-auth');
  const { branchIds } = await loadStaffPermissions(db, tables, kv, staff.id);

  // Names of the roles the staff member holds (shown on the profile page)
  let roleNames: string[] = [];
  if (tables.staffRoles && tables.roles) {
    const roleRows = await db
      .select({ name: tables.roles.name })
      .from(tables.staffRoles)
      .innerJoin(tables.roles, eq(tables.roles.id, tables.staffRoles.roleId))
      // A deleted role gives no permission (loadStaffPermissions), so it is not shown either
      .where(and(eq(tables.staffRoles.staffId, staff.id), isNull(tables.roles.deleted_at)));
    roleNames = roleRows.map((row: { name: string }) => row.name);
  }

  // Names of the branches the staff member is assigned to (shown on the profile page)
  let branchNames: string[] = [];
  if (tables.branches && branchIds.length > 0) {
    const branchRows = await db
      .select({ name: tables.branches.name })
      .from(tables.branches)
      .where(inArray(tables.branches.id, branchIds));
    branchNames = branchRows.map((row: { name: string }) => row.name);
  }

  // Only what the profile page reads. The signed-in staff member, the permissions and the branch ids come with the
  // login reply and are kept by the staff store, so they are not sent again here.
  // The profile's password form draws one box per OTP digit, says how long the code lasts and counts down before
  // it can be sent again. Only these numbers leave the settings.
  const settings: any = await getGlobalSettingsImpl(kv, db);
  const staffOtpCode = staffOtpCodeOf(settings);
  const otp = {
    length: staffOtpCode.length,
    expiryMinutes: staffOtpCode.expiryMinutes,
    resendCooldownSeconds: Number(settings?.admin_otp_settings?.otp_resend_cooldown_seconds) || 30
  };

  return {
    status: 'success',
    roleNames,
    branchNames,
    // Read fresh, so a name, email or phone changed after sign-in shows at once (the login reply has no phone)
    staff: {
      fullname: staff.fullname,
      email: staff.email,
      phone: staff.phone ?? null,
      createdAt: staff.createdAt,
      lastLoginAt: staff.lastLoginAt ?? null
    },
    otp
  };
}

/**
 * A staff member edits their own profile (PATCH /api/admin/auth/me): only the name and the phone. Everything else in
 * the body (email, roles, branches, flags, status) is ignored; the email is the sign-in and OTP address, so only a
 * siêu quản trị changes it, from the staff screen.
 */
export async function staffUpdateOwnProfileImpl(
  db: any,
  tables: any,
  staffId: number,
  body: { fullname?: unknown; phone?: unknown }
) {
  const { staffs } = tables;
  const fullname = typeof body?.fullname === 'string' ? body.fullname.trim() : '';
  const phoneText = typeof body?.phone === 'string' ? body.phone.trim() : '';
  if (!fullname) {
    return { status: 'error', message: 'Vui lòng nhập họ và tên' };
  }
  // The one phone rule (shared/phone.ts); stored as its digits, an empty box clears it
  if (phoneText && !isValidVnPhone(phoneText)) {
    return { status: 'error', message: PHONE_INVALID_MESSAGE };
  }
  const phone = phoneText ? normalizePhone(phoneText) : '';

  const [existing] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  const now = new Date().toISOString();
  const updated = { ...existing, fullname, phone: phone || null, updatedAt: now };
  await db
    .update(staffs)
    .set({ fullname, phone: phone || null, updatedAt: now })
    .where(eq(staffs.id, staffId));

  await logAuditAction(
    db,
    tables.auditLogs,
    'update_profile',
    'staff',
    staffId,
    `${fullname} tự cập nhật thông tin cá nhân`,
    staffId,
    existing.email,
    fullname,
    buildAuditPayload(existing, 'staff'),
    buildAuditPayload(updated, 'staff')
  );

  return {
    status: 'success',
    message: 'Đã cập nhật thông tin cá nhân',
    staff: { fullname, email: existing.email, phone: phone || null }
  };
}

export async function staffChangePasswordImpl(
  db: any,
  tables: any,
  kv: any,
  staffId: number,
  body: { oldPassword: string; newPassword: string },
  currentSessionToken?: string
) {
  const { staffs, staffTokens } = tables;
  const { oldPassword, newPassword } = body;

  const strengthError = validateStaffPasswordStrength(newPassword);
  if (strengthError) {
    return { status: 'error', message: strengthError };
  }
  if (newPassword === oldPassword) {
    return { status: 'error', message: 'Mật khẩu mới phải khác mật khẩu cũ' };
  }

  // Get staff
  const [staff] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!staff) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  // Verify old password
  const isValid = await verifyPassword(oldPassword, staff.password);
  if (!isValid) {
    return { status: 'error', message: 'Mật khẩu cũ không đúng' };
  }

  // Hash new password
  const hashedPassword = await hashPassword(newPassword);
  const now = new Date().toISOString();

  // Update password
  await db
    .update(staffs)
    .set({
      password: hashedPassword,
      forcePasswordChange: false,
      updatedAt: now
    })
    .where(eq(staffs.id, staffId));

  // Sign out the other devices but keep the session that made the change, so the staff member stays signed in here
  const keepCurrent = currentSessionToken ? ne(staffTokens.token, currentSessionToken) : undefined;
  await db
    .update(staffTokens)
    .set({ revokedAt: now, revokeReason: 'password_change' })
    .where(and(eq(staffTokens.staffId, staffId), isNull(staffTokens.revokedAt), keepCurrent));

  const auditOld = buildAuditPayload(staff, 'staff');
  const auditNew = buildAuditPayload({ ...staff, forcePasswordChange: false, updatedAt: now }, 'staff');

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'change_password',
    'staff',
    staffId,
    'Nhân viên đổi mật khẩu',
    staffId,
    staff.email,
    staff.fullname,
    auditOld,
    auditNew
  );

  return { status: 'success', message: 'Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.' };
}

/** Seconds left before a new staff OTP may be sent (0 = now), counted from the last code sent to this staff member */
async function staffOtpSecondsToWait(db: any, staffTokens: any, staffId: number, settings: any): Promise<number> {
  const cooldownSeconds = Number(settings?.admin_otp_settings?.otp_resend_cooldown_seconds) || 30;
  const [lastCode] = await db
    .select({ createdAt: staffTokens.createdAt })
    .from(staffTokens)
    .where(and(eq(staffTokens.staffId, staffId), eq(staffTokens.type, 'otp')))
    .orderBy(desc(staffTokens.createdAt))
    .limit(1);
  const sentAt = lastCode?.createdAt ? new Date(lastCode.createdAt).getTime() : NaN;
  if (Number.isNaN(sentAt)) return 0;
  const secondsSince = (Date.now() - sentAt) / 1000;
  return secondsSince >= cooldownSeconds ? 0 : Math.ceil(cooldownSeconds - secondsSince);
}

export async function staffRequestPasswordChangeOTP(
  db: any,
  tables: any,
  staffId: number,
  body: { oldPassword: string },
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void },
  kv?: any
) {
  const { staffs } = tables;
  const { oldPassword } = body;

  // Get staff
  const [staff] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!staff) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  // Verify old password
  const isValid = await verifyPassword(oldPassword, staff.password);
  if (!isValid) {
    return { status: 'error', message: 'Mật khẩu cũ không đúng' };
  }

  // One code per resend wait (otp_resend_cooldown_seconds), so the API cannot be used to flood the mailbox
  const settings: any = await getGlobalSettingsImpl(kv, db);
  const secondsToWait = await staffOtpSecondsToWait(db, tables.staffTokens, staffId, settings);
  if (secondsToWait > 0) {
    return { status: 'error', message: `Vui lòng chờ ${secondsToWait} giây rồi gửi lại.` };
  }

  // Send OTP
  const result = await sendStaffPasswordChangeOTP(
    db,
    { staffTokens: tables.staffTokens, email_logs: tables.email_logs },
    staffId,
    staff.fullname,
    staff.email,
    // the same code length and lifetime as the sign-in OTP (staff OTP settings)
    staffOtpCodeOf(settings),
    sendMailFn,
    context
  );

  if (!result.success) {
    return { status: 'error', message: 'Không gửi được mã OTP, vui lòng thử lại sau' };
  }

  return { status: 'success', message: 'Đã gửi mã OTP tới email của bạn' };
}

export async function staffChangePasswordWithOTP(
  db: any,
  tables: any,
  kv: any,
  staffId: number,
  body: { oldPassword: string; newPassword: string; otp: string },
  currentSessionToken?: string
) {
  const { staffs, staffTokens } = tables;
  const { oldPassword, newPassword, otp } = body;

  const strengthError = validateStaffPasswordStrength(newPassword);
  if (strengthError) {
    return { status: 'error', message: strengthError };
  }
  if (newPassword === oldPassword) {
    return { status: 'error', message: 'Mật khẩu mới phải khác mật khẩu cũ' };
  }

  // Get staff
  const [staff] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!staff) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  // Verify old password
  const isValid = await verifyPassword(oldPassword, staff.password);
  if (!isValid) {
    return { status: 'error', message: 'Mật khẩu cũ không đúng' };
  }

  // Validate OTP
  const otpValidation = await validateStaffOTP(db, { staffTokens }, staffId, otp);
  if (!otpValidation.valid) {
    return { status: 'error', message: otpValidation.error || 'Mã OTP không hợp lệ' };
  }

  // Hash new password
  const hashedPassword = await hashPassword(newPassword);
  const now = new Date().toISOString();

  // Update password
  await db
    .update(staffs)
    .set({
      password: hashedPassword,
      forcePasswordChange: false,
      updatedAt: now
    })
    .where(eq(staffs.id, staffId));

  // Delete used OTP
  await deleteStaffOTP(db, { staffTokens }, staffId);

  // Sign out the other devices but keep the session that made the change, so the staff member stays signed in here
  const keepCurrent = currentSessionToken ? ne(staffTokens.token, currentSessionToken) : undefined;
  await db
    .update(staffTokens)
    .set({ revokedAt: now, revokeReason: 'password_change' })
    .where(and(eq(staffTokens.staffId, staffId), isNull(staffTokens.revokedAt), keepCurrent));

  // Invalidate permission cache
  await invalidateStaffPermissionCache(kv, staffId);

  const auditOld = buildAuditPayload(staff, 'staff');
  const auditNew = buildAuditPayload({ ...staff, forcePasswordChange: false, updatedAt: now }, 'staff');

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'change_password',
    'staff',
    staffId,
    'Nhân viên đổi mật khẩu bằng mã OTP',
    staffId,
    staff.email,
    staff.fullname,
    auditOld,
    auditNew
  );

  return { status: 'success', message: 'Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.' };
}

export async function staffForceChangePasswordImpl(
  db: any,
  tables: any,
  kv: any,
  staffId: number,
  body: { newPassword: string }
) {
  const { staffs, staffTokens } = tables;
  const { newPassword } = body;
  const now = new Date().toISOString();

  // Get staff
  const [staff] = await db.select().from(staffs).where(eq(staffs.id, staffId)).limit(1);
  if (!staff) {
    return { status: 'error', message: 'Không tìm thấy tài khoản nhân viên' };
  }

  // Double check if force change is required
  if (!staff.forcePasswordChange) {
    return { status: 'error', message: 'Tài khoản này không cần đổi mật khẩu lần đầu' };
  }

  const strengthError = validateStaffPasswordStrength(newPassword);
  if (strengthError) {
    return { status: 'error', message: strengthError };
  }
  if (await verifyPassword(newPassword, staff.password)) {
    return { status: 'error', message: 'Mật khẩu mới phải khác mật khẩu hiện tại' };
  }

  const auditOld = buildAuditPayload(staff, 'staff');

  // Hash new password
  const hashedPassword = await hashPassword(newPassword);

  // Update password
  await db
    .update(staffs)
    .set({
      password: hashedPassword,
      forcePasswordChange: false,
      updatedAt: now
    })
    .where(eq(staffs.id, staffId));

  // Invalidate permission cache
  await invalidateStaffPermissionCache(kv, staffId);

  const auditNew = buildAuditPayload({ ...staff, forcePasswordChange: false, updatedAt: now }, 'staff');

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'force_change_password',
    'staff',
    staffId,
    'Nhân viên đổi mật khẩu lần đầu',
    staffId,
    staff.email,
    staff.fullname,
    auditOld,
    auditNew
  );

  return { status: 'success', message: 'Đổi mật khẩu thành công' };
}
