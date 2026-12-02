import { eq, and, gte, lt, isNull } from 'drizzle-orm';
import { mailQueue } from './mail-queue';
import {
  EMAIL_SUBJECTS,
  getOTPEmailTemplate,
  getStaffPasswordChangeOTPTemplate,
  getStaffLoginOTPTemplate,
  otpSubjectOf,
  type OtpPurpose
} from './email-templates';
import { formatDateForDb } from './date-utils';

// Digits come from crypto.getRandomValues (a cryptographic source), not Math.random(), whose next values can be predicted.
// A 32-bit number modulo 10 has a bias of about 1 in 400 million, too small to matter for a one-time code.
export function generateOTP(length: number = 6): string {
  const randomNumbers = new Uint32Array(length);
  crypto.getRandomValues(randomNumbers);
  let otp = '';
  for (const randomNumber of randomNumbers) {
    otp += String(randomNumber % 10);
  }
  return otp;
}

/** The customer OTP numbers when a setting is missing or out of range (the settings screen allows the same ranges) */
export const DEFAULT_CUSTOMER_OTP_CODE = { otp_length: 6, otp_expiry_minutes: 5, otp_resend_cooldown_seconds: 30 };

/** A whole number from min to max, else the fallback */
function wholeIn(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

/**
 * The customer OTP numbers out of the global settings (otp_settings): code length 4 to 8 digits, lifetime 1 to 30
 * minutes, wait 10 to 300 seconds between two code emails. Used by sign-in 2FA, registration and GET /api/otp/settings
 * (the only part of the settings the customer site may read: nothing of the staff settings).
 */
export function customerOtpCodeOf(settings: any): typeof DEFAULT_CUSTOMER_OTP_CODE {
  const otp = settings?.otp_settings || {};
  return {
    otp_length: wholeIn(otp.otp_length, 4, 8, DEFAULT_CUSTOMER_OTP_CODE.otp_length),
    otp_expiry_minutes: wholeIn(otp.otp_expiry_minutes, 1, 30, DEFAULT_CUSTOMER_OTP_CODE.otp_expiry_minutes),
    otp_resend_cooldown_seconds: wholeIn(otp.otp_resend_cooldown_seconds, 10, 300, DEFAULT_CUSTOMER_OTP_CODE.otp_resend_cooldown_seconds)
  };
}

/** The length and lifetime of a staff OTP: from the staff OTP settings (admin_otp_settings, staffOtpCodeOf) */
export type StaffOtpCode = { expiryMinutes: number; length: number };
export const DEFAULT_STAFF_OTP_CODE: StaffOtpCode = { expiryMinutes: 5, length: 6 };

/** The staff OTP code settings out of the global settings (admin_otp_settings); a missing value keeps its default */
export function staffOtpCodeOf(settings: any): StaffOtpCode {
  const admin = settings?.admin_otp_settings || {};
  return {
    expiryMinutes: Number(admin.otp_expiry_minutes) || DEFAULT_STAFF_OTP_CODE.expiryMinutes,
    length: Number(admin.otp_length) || DEFAULT_STAFF_OTP_CODE.length
  };
}

/** Why an OTP email failed when no mail sender was passed (shown in the email log) */
const NO_MAILER_MESSAGE = 'Chưa có cấu hình gửi email cho mã OTP.';

/**
 * Puts a customer OTP mail in the mail queue. purpose says what the code is for: 'login' (two-step sign-in, the
 * default) or 'register' (confirming a new account); the subject and the wording differ (C25).
 */
export async function sendOTPEmail(
  anyDb: any,
  tables: { email_logs?: any },
  to: string,
  customerName: string,
  otp: string,
  expiryMinutes: number,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void },
  purpose: OtpPurpose = 'login'
) {
  const html = getOTPEmailTemplate({
    customerName,
    email: to,
    otp,
    expiryMinutes,
    purpose
  });
  const subject = otpSubjectOf(purpose);

  try {
    await mailQueue.add(
      async () => {
        try {
          if (!sendMailFn) throw new Error(NO_MAILER_MESSAGE);
          await sendMailFn(to, subject, html);
          console.log(`[OTP] Sent OTP to ${to}`);
        } catch (e) {
          console.error(`[OTP] Failed to send OTP to ${to}`, e);
          throw e;
        }
      },
      {
        db: anyDb,
        recipient: to,
        subject,
        emailType: 'otp',
        emailLogsTable: tables.email_logs
      },
      context
    );
    return { success: true };
  } catch (error) {
    console.error('[OTP] Error adding to mail queue:', error);
    return { success: false, error };
  }
}

/**
 * How a customer OTP is stored in tokens.token. The column is UNIQUE over the whole table (sessions, reset links,
 * codes), so the bare 6 digits of two customers could collide and the second insert failed (500). With the account
 * id in front the value is unique per account; a code is still looked up by account and code.
 */
export function customerOtpKey(accountId: number, otp: string): string {
  return `customer-otp:${accountId}:${String(otp).trim()}`;
}

export async function createOTPRecord(
  anyDb: any,
  tables: { tokens: any },
  accountId: number,
  otp: string,
  expiryMinutes: number
) {
  const expiredAt = new Date();
  expiredAt.setMinutes(expiredAt.getMinutes() + expiryMinutes);

  // Delete existing OTP tokens for this account (invalidate old OTPs)
  await anyDb.delete(tables.tokens).where(and(eq(tables.tokens.account_id, accountId), eq(tables.tokens.type, 'otp')));

  // Insert new OTP token
  const inserted = await anyDb
    .insert(tables.tokens)
    .values({
      account_id: accountId,
      type: 'otp',
      token: customerOtpKey(accountId, otp),
      expired_at: formatDateForDb(expiredAt),
      created_at: formatDateForDb(new Date())
    })
    .returning();

  return inserted[0];
}

export async function validateOTP(
  anyDb: any,
  tables: { tokens: any },
  accountId: number,
  otp: string
): Promise<{ valid: boolean; attempts?: number; error?: string }> {
  const tokenRecord = await anyDb.query.tokens.findFirst({
    where: and(
      eq(tables.tokens.account_id, accountId),
      eq(tables.tokens.type, 'otp'),
      eq(tables.tokens.token, customerOtpKey(accountId, otp))
    )
  });

  if (!tokenRecord) {
    return { valid: false, error: 'Mã OTP không đúng, vui lòng kiểm tra lại.' };
  }

  // Check expiry
  if (tokenRecord.expired_at) {
    const expiredAt = new Date(tokenRecord.expired_at);
    if (expiredAt < new Date()) {
      // Delete expired OTP
      await anyDb.delete(tables.tokens).where(eq(tables.tokens.id, tokenRecord.id));
      return { valid: false, error: 'Mã OTP đã hết hạn, vui lòng bấm "Gửi lại OTP" để nhận mã mới.' };
    }
  }

  return { valid: true };
}

export async function deleteOTP(anyDb: any, tables: { tokens: any }, accountId: number) {
  await anyDb.delete(tables.tokens).where(and(eq(tables.tokens.account_id, accountId), eq(tables.tokens.type, 'otp')));
}

export async function canResendOTP(
  anyDb: any,
  tables: { tokens: any },
  accountId: number,
  cooldownSeconds: number
): Promise<{ canResend: boolean; secondsRemaining?: number }> {
  const tokenRecord = await anyDb.query.tokens.findFirst({
    where: and(eq(tables.tokens.account_id, accountId), eq(tables.tokens.type, 'otp')),
    orderBy: (tokens: any, { desc }) => [desc(tokens.created_at)]
  });

  if (!tokenRecord) {
    return { canResend: true };
  }

  const createdAt = new Date(tokenRecord.created_at);
  const now = new Date();
  const elapsedSeconds = Math.floor((now.getTime() - createdAt.getTime()) / 1000);

  if (elapsedSeconds >= cooldownSeconds) {
    return { canResend: true };
  }

  return {
    canResend: false,
    secondsRemaining: cooldownSeconds - elapsedSeconds
  };
}

/**
 * How a staff OTP is kept in staff_tokens.token. The column is unique, so a bare 6-digit code could clash between two
 * staff members; the prefix also makes the row useless as a session token (the middleware only accepts type 'session').
 */
export function staffOtpKey(staffId: number, otp: string): string {
  return `otp:${staffId}:${otp}`;
}

// Staff OTP functions for password change
export async function sendStaffPasswordChangeOTP(
  anyDb: any,
  tables: { staffTokens: any; email_logs?: any },
  staffId: number,
  staffName: string,
  staffEmail: string,
  code: StaffOtpCode = DEFAULT_STAFF_OTP_CODE,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const { expiryMinutes, length } = code;
  const otp = generateOTP(length);
  const expiredAt = new Date();
  expiredAt.setMinutes(expiredAt.getMinutes() + expiryMinutes);

  // One OTP per staff member: drop every earlier one (used or not)
  await anyDb
    .delete(tables.staffTokens)
    .where(and(eq(tables.staffTokens.staffId, staffId), eq(tables.staffTokens.type, 'otp')));

  // Insert new OTP token
  await anyDb.insert(tables.staffTokens).values({
    staffId,
    type: 'otp',
    token: staffOtpKey(staffId, otp),
    expiredAt: expiredAt.toISOString(),
    createdAt: new Date().toISOString()
  });

  // Send OTP email
  const html = getStaffPasswordChangeOTPTemplate({
    staffName,
    email: staffEmail,
    otp,
    expiryMinutes
  });

  try {
    await mailQueue.add(
      async () => {
        try {
          const mailer = sendMailFn;
          // No mailer = the email cannot go out: fail, so the email log says "failed" instead of "sent"
          if (!mailer) throw new Error(NO_MAILER_MESSAGE);
          const mailRes = await mailer(staffEmail, EMAIL_SUBJECTS.staffPasswordChangeOtp, html);
          console.log(`[Staff OTP] Sent OTP to ${staffEmail}`, mailRes);
        } catch (e: any) {
          console.error(`[Staff OTP] Failed to send OTP to ${staffEmail}:`, e?.message || e);
          throw e;
        }
      },
      {
        db: anyDb,
        recipient: staffEmail,
        subject: EMAIL_SUBJECTS.staffPasswordChangeOtp,
        emailType: 'staff_otp',
        recipientType: 'staff',
        staffId: staffId,
        emailLogsTable: tables.email_logs
      },
      context
    );
    return { success: true };
  } catch (error) {
    console.error('[Staff OTP] Error adding to mail queue:', error);
    return { success: false, error };
  }
}

export async function sendStaffLoginOTP(
  anyDb: any,
  tables: { staffTokens: any; email_logs?: any },
  staffId: number,
  staffName: string,
  staffEmail: string,
  code: StaffOtpCode = DEFAULT_STAFF_OTP_CODE,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const { expiryMinutes, length } = code;
  const otp = generateOTP(length);
  const expiredAt = new Date();
  expiredAt.setMinutes(expiredAt.getMinutes() + expiryMinutes);

  // One OTP per staff member: drop every earlier one (used or not)
  await anyDb
    .delete(tables.staffTokens)
    .where(and(eq(tables.staffTokens.staffId, staffId), eq(tables.staffTokens.type, 'otp')));

  // Insert new OTP token
  await anyDb.insert(tables.staffTokens).values({
    staffId,
    type: 'otp',
    token: staffOtpKey(staffId, otp),
    expiredAt: expiredAt.toISOString(),
    createdAt: new Date().toISOString()
  });

  // Send OTP email
  const html = getStaffLoginOTPTemplate({
    staffName,
    email: staffEmail,
    otp,
    expiryMinutes
  });

  try {
    await mailQueue.add(
      async () => {
        try {
          const mailer = sendMailFn;
          // No mailer = the email cannot go out: fail, so the email log says "failed" instead of "sent"
          if (!mailer) throw new Error(NO_MAILER_MESSAGE);
          const mailRes = await mailer(staffEmail, EMAIL_SUBJECTS.staffLoginOtp, html);
          console.log(`[Staff Login OTP] Sent to ${staffEmail}`, mailRes);
        } catch (e: any) {
          console.error(`[Staff Login OTP] Failed to send OTP to ${staffEmail}:`, e?.message || e);
          throw e;
        }
      },
      {
        db: anyDb,
        recipient: staffEmail,
        subject: EMAIL_SUBJECTS.staffLoginOtp,
        emailType: 'staff_otp',
        recipientType: 'staff',
        staffId: staffId,
        emailLogsTable: tables.email_logs
      },
      context
    );
    return { success: true };
  } catch (error) {
    console.error('[Staff Login OTP] Error adding to mail queue:', error);
    return { success: false, error };
  }
}

export async function validateStaffOTP(
  anyDb: any,
  tables: { staffTokens: any },
  staffId: number,
  otp: string
): Promise<{ valid: boolean; error?: string }> {
  const tokenRecord = await anyDb.query.staffTokens.findFirst({
    where: and(
      eq(tables.staffTokens.staffId, staffId),
      eq(tables.staffTokens.type, 'otp'),
      eq(tables.staffTokens.token, staffOtpKey(staffId, otp)),
      isNull(tables.staffTokens.revokedAt)
    )
  });

  if (!tokenRecord) {
    return { valid: false, error: 'OTP không đúng' };
  }

  // Check expiry
  if (tokenRecord.expiredAt) {
    const expiredAt = new Date(tokenRecord.expiredAt);
    if (expiredAt < new Date()) {
      // Revoke expired OTP
      await anyDb
        .update(tables.staffTokens)
        .set({ revokedAt: new Date().toISOString(), revokeReason: 'expired' })
        .where(eq(tables.staffTokens.id, tokenRecord.id));
      return { valid: false, error: 'OTP đã hết hạn' };
    }
  }

  return { valid: true };
}

export async function deleteStaffOTP(anyDb: any, tables: { staffTokens: any }, staffId: number) {
  // A used code is removed, so it can never be tried again
  await anyDb
    .delete(tables.staffTokens)
    .where(and(eq(tables.staffTokens.staffId, staffId), eq(tables.staffTokens.type, 'otp')));
}
