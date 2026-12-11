import type { Login, Register } from '@shared/api';
import { eq, desc, and, sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { mailQueue } from '../../lib/mail-queue';
import { EMAIL_SUBJECTS, getWelcomeEmailTemplate } from '../../lib/booking-utils';
import { formatDateForDb } from '../../lib/date-utils';
import { generateOTP, sendOTPEmail, createOTPRecord, validateOTP, deleteOTP, canResendOTP, customerOtpCodeOf } from '../../lib/otp-utils';
import { getGlobalSettingsImpl } from '../../lib/global-settings';
import {
  isCustomerOtpLocked,
  recordCustomerOtpFailure,
  clearCustomerOtpFailures,
  OTP_DEFAULT_MAX_FAILS,
  LOCKED_MESSAGE
} from '../../lib/login-throttle';
import { accountEmailIs, staffEmailIs } from '../../lib/account-email';
import { claimGuestOrders } from '../../lib/order-account';
import { isValidVnPhone, normalizePhone, PHONE_INVALID_MESSAGE } from '../../../shared/phone';

// Shown when a staff member has locked the customer account (accounts.is_active = false)
export const ACCOUNT_LOCKED_MESSAGE = 'Tài khoản đã bị khóa, vui lòng liên hệ hỗ trợ';

// One answer for an unknown email and for a wrong password, so the login form cannot be used to find out
// which emails have an account
export const LOGIN_FAILED_MESSAGE = 'Email hoặc mật khẩu không đúng';

export async function loginImpl(anyDb: any, tables: { accounts: any; users: any }, payload: Partial<Login>) {
  const email = payload.email || '';
  const password = payload.password || '';
  const useracc = await anyDb.query.accounts.findFirst({
    where: accountEmailIs(tables.accounts.email, email)
  });
  if (!useracc) {
    return { status: 400, message: LOGIN_FAILED_MESSAGE };
  }
  const isPasswordValid = await bcrypt.compare(password, useracc.password || '');
  if (!isPasswordValid) {
    return { status: 400, message: LOGIN_FAILED_MESSAGE };
  }
  // Locked accounts cannot sign in (checked after the password so the lock state is not leaked to strangers)
  if (useracc.is_active === false) {
    return { status: 403, message: ACCOUNT_LOCKED_MESSAGE };
  }
  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, useracc.user_id)
  });
  return {
    status: 200,
    message: 'Đăng nhập thành công',
    user: { username: user?.fullname, email, phone: user?.phone }
  };
}

export async function loginWithSessionImpl(
  anyDb: any,
  tables: { accounts: any; users: any; tokens: any; email_logs?: any },
  payload: Partial<Login> & { days?: number },
  generateTokenFn: () => Promise<string>,
  calculateExpiryFn: (days: number) => string,
  kv?: any,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const email = payload.email || '';
  const password = payload.password || '';
  const days = payload.days || 30;

  const useracc = await anyDb.query.accounts.findFirst({
    where: accountEmailIs(tables.accounts.email, email)
  });
  if (!useracc) {
    return { status: 400, message: LOGIN_FAILED_MESSAGE };
  }
  const isPasswordValid = await bcrypt.compare(password, useracc.password || '');
  if (!isPasswordValid) {
    return { status: 400, message: LOGIN_FAILED_MESSAGE };
  }
  // Locked accounts cannot sign in (checked after the password so the lock state is not leaked to strangers)
  if (useracc.is_active === false) {
    return { status: 403, message: ACCOUNT_LOCKED_MESSAGE };
  }
  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, useracc.user_id)
  });

  // Check 2FA settings
  const settingsResult = await getGlobalSettingsImpl(kv, anyDb);
  const settings = (settingsResult as any) || {};
  const enable2FA = settings.otp_settings?.enable_2fa === true;
  const { otp_expiry_minutes: otpExpiryMinutes, otp_length: otpLength } = customerOtpCodeOf(settings);

  if (enable2FA) {
    // Generate OTP
    const otp = generateOTP(otpLength);
    await createOTPRecord(anyDb, { tokens: tables.tokens }, useracc.id, otp, otpExpiryMinutes);
    // To the address stored on the account (the typed one may differ in case or spaces)
    const accountEmail = useracc.email || email;
    await sendOTPEmail(
      anyDb,
      { email_logs: tables.email_logs },
      accountEmail,
      user?.fullname || accountEmail.split('@')[0],
      otp,
      otpExpiryMinutes,
      sendMailFn,
      context
    );

    return {
      status: 200,
      requires_otp: true,
      message: 'OTP đã gửi đến email của bạn',
      temp_account_id: useracc.id,
      email: email
    };
  }

  // Tạo session token
  const token = await generateTokenFn();
  const expiredAt = calculateExpiryFn(days);

  await anyDb.insert(tables.tokens).values({
    account_id: useracc.id,
    type: 'session',
    token,
    expired_at: expiredAt,
    created_at: formatDateForDb(new Date())
  });

  return {
    status: 200,
    message: 'Đăng nhập thành công',
    user: { username: user?.fullname, email, phone: user?.phone },
    token
  };
}

export async function validateSessionTokenImpl(
  anyDb: any,
  tables: { tokens: any },
  token: string
): Promise<{ valid: boolean; accountId?: number; userId?: number; locked?: boolean }> {
  if (!token) return { valid: false };

  const tokenRecord = await anyDb.query.tokens.findFirst({
    where: and(eq(tables.tokens.token, token), eq(tables.tokens.type, 'session')),
    with: {
      account: true
    }
  });
  if (!tokenRecord) return { valid: false };

  // Check expiry
  if (tokenRecord.expired_at) {
    const expiredAt = new Date(tokenRecord.expired_at);
    if (expiredAt < new Date()) {
      // Delete expired token
      await anyDb.delete(tables.tokens).where(eq(tables.tokens.id, tokenRecord.id));
      return { valid: false };
    }
  }

  // A locked account has no valid session (its tokens are also deleted when the account is locked)
  if (tokenRecord.account?.is_active === false) {
    return { valid: false, locked: true };
  }

  return {
    valid: true,
    accountId: tokenRecord.account_id,
    userId: tokenRecord.account?.user_id
  };
}

export async function validateOTPImpl(
  anyDb: any,
  tables: { accounts: any; users: any; tokens: any; email_logs?: any },
  payload: { temp_account_id: number; otp: string; days?: number },
  generateTokenFn: () => Promise<string>,
  calculateExpiryFn: (days: number) => string,
  kv?: any,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const { temp_account_id, otp, days = 30 } = payload;

  const useracc = await anyDb.query.accounts.findFirst({
    where: eq(tables.accounts.id, temp_account_id)
  });
  if (!useracc) {
    return { status: 404, message: 'Tài khoản không tồn tại' };
  }
  if (useracc.is_active === false) {
    return { status: 403, message: ACCOUNT_LOCKED_MESSAGE };
  }

  // Wrong codes are limited per account (max_otp_attempts from the settings), so a 6-digit code cannot be guessed
  const settingsForOtp = await getGlobalSettingsImpl(kv, anyDb);
  const maxFails = Number(settingsForOtp.otp_settings?.max_otp_attempts) || OTP_DEFAULT_MAX_FAILS;
  if (await isCustomerOtpLocked(kv, temp_account_id, maxFails)) {
    return { status: 429, message: LOCKED_MESSAGE };
  }

  const validation = await validateOTP(anyDb, { tokens: tables.tokens }, temp_account_id, otp);
  if (!validation.valid) {
    await recordCustomerOtpFailure(kv, temp_account_id);
    return { status: 400, message: validation.error || 'Mã OTP không đúng, vui lòng kiểm tra lại.' };
  }
  await clearCustomerOtpFailures(kv, temp_account_id);

  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, useracc.user_id)
  });

  // Delete OTP after successful validation
  await deleteOTP(anyDb, { tokens: tables.tokens }, temp_account_id);

  // Create session token
  const token = await generateTokenFn();
  const expiredAt = calculateExpiryFn(days);

  await anyDb.insert(tables.tokens).values({
    account_id: useracc.id,
    type: 'session',
    token,
    expired_at: expiredAt,
    created_at: formatDateForDb(new Date())
  });

  return {
    status: 200,
    message: 'Xác thực OTP thành công',
    user: { username: user?.fullname, email: useracc.email, phone: user?.phone },
    token
  };
}

// The new code always goes to the account's own email. The caller passes only the account id, which the router
// takes from a signed OTP challenge (otp-challenge.ts), never an email or an id typed by the client.
export async function resendOTPImpl(
  anyDb: any,
  tables: { accounts: any; users: any; tokens: any; email_logs?: any },
  payload: { temp_account_id: number },
  kv?: any,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const { temp_account_id } = payload;

  const useracc = await anyDb.query.accounts.findFirst({
    where: eq(tables.accounts.id, temp_account_id)
  });
  if (!useracc) {
    return { status: 404, message: 'Tài khoản không tồn tại' };
  }
  if (useracc.is_active === false) {
    return { status: 403, message: ACCOUNT_LOCKED_MESSAGE };
  }

  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, useracc.user_id)
  });
  const email: string = useracc.email || '';
  if (!email) {
    return { status: 400, message: 'Tài khoản chưa có email để nhận OTP' };
  }

  // Get settings for cooldown
  const settingsResult = await getGlobalSettingsImpl(kv, anyDb);
  const settings = (settingsResult as any) || {};
  console.log('[RESEND OTP] Settings loaded:', JSON.stringify(settings));
  const {
    otp_resend_cooldown_seconds: cooldownSeconds,
    otp_expiry_minutes: otpExpiryMinutes,
    otp_length: otpLength
  } = customerOtpCodeOf(settings);

  // Check cooldown
  const cooldownCheck = await canResendOTP(anyDb, { tokens: tables.tokens }, temp_account_id, cooldownSeconds);
  if (!cooldownCheck.canResend) {
    return {
      status: 429,
      message: `Vui lòng đợi ${cooldownCheck.secondsRemaining} giây trước khi gửi lại OTP`,
      seconds_remaining: cooldownCheck.secondsRemaining
    };
  }

  // Generate new OTP
  const otp = generateOTP(otpLength);
  console.log('[RESEND OTP] Generated OTP for account:', temp_account_id);
  await createOTPRecord(anyDb, { tokens: tables.tokens }, temp_account_id, otp, otpExpiryMinutes);
  console.log('[RESEND OTP] Sending email for account:', temp_account_id);
  await sendOTPEmail(
    anyDb,
    { email_logs: tables.email_logs },
    email,
    user?.fullname || email.split('@')[0],
    otp,
    otpExpiryMinutes,
    sendMailFn,
    context
  );
  console.log('[RESEND OTP] Email sent successfully');

  return {
    status: 200,
    message: 'OTP mới đã được gửi đến email của bạn'
  };
}

// Whether an email can still be registered. Used by the register step ("is this email free?") and by registerImpl, so both
// give the same answer and the same message.
export async function checkEmailAvailableImpl(
  anyDb: any,
  tables: { accounts: any },
  email: string
): Promise<{ available: true } | { available: false; message: string }> {
  const existing = await anyDb.query.accounts.findFirst({ where: accountEmailIs(tables.accounts.email, email) });
  if (existing) {
    return { available: false, message: 'Email này đã có tài khoản. Hãy đăng nhập hoặc dùng email khác.' };
  }

  // The email of a staff member cannot be used for a customer account
  const { staffs } = await import('../../../shared/schema');
  const staffExist = await anyDb.query.staffs.findFirst({
    where: staffEmailIs(staffs.email, email)
  });
  if (staffExist) {
    // The same answer as for a customer: nobody can use this form to find out who works here
    return { available: false, message: 'Email này đã có tài khoản. Hãy đăng nhập hoặc dùng email khác.' };
  }

  return { available: true };
}

export async function registerImpl(
  anyDb: any,
  tables: { accounts: any; users: any; email_logs?: any; bookings?: any },
  // password_hash: given by register-otp.ts after the email code was checked (the plain password is not kept)
  payload: Partial<Register> & { gender?: string; dob?: string; phone?: string; name?: string; password_hash?: string },
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getWelcomeEmailHtml?: (data: { customerName: string; email: string }) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  try {
    const { email, password, password_hash } = payload;
    const gender = payload.gender;
    const dobStr = payload.dob;
    // The phone is optional; when given it follows the one phone rule (shared/phone.ts) and is stored as its digits
    const phoneText = String(payload.phone ?? '').trim();
    const phone = phoneText ? normalizePhone(phoneText) : undefined;

    if (!email || (!password && !password_hash)) {
      return { status: 400, message: 'Email và mật khẩu không được để trống' };
    }
    if (phoneText && !isValidVnPhone(phoneText)) {
      return { status: 400, message: PHONE_INVALID_MESSAGE };
    }

    const emailCheck = await checkEmailAvailableImpl(anyDb, tables, email);
    if (emailCheck.available === false) {
      return { status: 400, message: emailCheck.message };
    }

    const hashedPassword = password_hash || (await bcrypt.hash(password as string, 10));

    let fullname = payload.name;
    if (!fullname || fullname.trim() === '') {
      fullname = email.split('@')[0];
    }

    let dob: string | undefined | Date;
    if (dobStr && typeof dobStr === 'string' && dobStr.trim()) {
      dob = formatDateForDb(dobStr);
    }

    // D1/SQLite có thể không hỗ trợ transaction đầy đủ như Postgres
    // Nên tách ra thành các bước riêng, nhưng vẫn đảm bảo thứ tự: USER → ACCOUNT

    const nowIso = new Date();
    // Step 1: Tạo USER trước (vì account cần user_id - foreign key constraint)
    // Try to use .returning() to obtain the created user when supported; fallback to previous selection otherwise.
    const insertedUserRes = await anyDb
      .insert(tables.users)
      .values({
        fullname: fullname,
        phone: phone,
        gender: gender,
        dob: dob,
        created_at: formatDateForDb(nowIso),
        updated_at: formatDateForDb(nowIso)
      })
      .returning();

    let user: any = Array.isArray(insertedUserRes) ? insertedUserRes[0] : insertedUserRes;

    if (!user) throw new Error('Không thể tạo thông tin người dùng (Insert failed)');

    // Step 2: Tạo ACCOUNT sau (với user_id từ user vừa tạo)
    await anyDb.insert(tables.accounts).values({
      user_id: user.id,
      email,
      password: hashedPassword,
      login_type: 'email',
      is_active: true,
      created_at: formatDateForDb(nowIso),
      updated_at: formatDateForDb(nowIso)
    });

    const newUser = user;

    // Orders this email made before the account existed now belong to it (the admin counts them by account). A failure
    // here never stops the registration: the customer still sees those orders by email.
    try {
      await claimGuestOrders(anyDb, tables.bookings, Number(newUser.id), email);
    } catch (claimError) {
      console.error('[Register] Could not give earlier orders to the new account:', claimError);
    }

    try {
      let html = '';
      const templateData = {
        customerName: fullname || email.split('@')[0],
        email
      };

      if (getWelcomeEmailHtml) {
        html = getWelcomeEmailHtml(templateData);
      } else {
        html = getWelcomeEmailTemplate(templateData);
      }

      const mailer = sendMailFn;
      // Sử dụng mailQueue để gửi mail ngầm
      mailQueue.add(
        async () => {
          try {
            if (mailer) {
              await mailer(email, EMAIL_SUBJECTS.welcome, html);
              console.log(`[MailQueue] Sent welcome email to ${email}`);
            } else {
              console.warn('[Register] No mailer provided, skipping welcome email');
            }
          } catch (e) {
            console.error(`[MailQueue] Failed to send welcome email to ${email}`, e);
            throw e;
          }
        },
        {
          db: anyDb,
          recipient: email,
          subject: EMAIL_SUBJECTS.welcome,
          emailType: 'welcome',
          recipientType: 'user',
          userId: newUser.id,
          emailLogsTable: tables.email_logs
        },
        context
      );
    } catch (mailErr: any) {
      // Mail queue handles errors, so this catch block might be less relevant for the queue add itself,
      // but kept for safety if queue logic throws synchronously.
      console.error('Mail queue error:', mailErr);
    }

    return {
      status: 200,
      message: 'Đăng ký thành công',
      user: { id: newUser.id, email },
      account_id: (await anyDb.query.accounts.findFirst({ where: eq(tables.accounts.email, email) }))?.id,
      emailSent: true
    };
  } catch (err: any) {
    // The customer reads a plain sentence; the real error goes to the logs
    console.error('[Register] error:', err);
    return { status: 500, message: 'Chưa đăng ký được, vui lòng thử lại sau ít phút.' };
  }
}
