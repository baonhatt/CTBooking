import { eq, and, gte, ne } from 'drizzle-orm';
// import crypto from "crypto";
import bcrypt from 'bcryptjs';
import { mailQueue } from '../../lib/mail-queue';
import 'dotenv/config';
import { EMAIL_SUBJECTS, getResetPasswordEmailTemplate } from '../../lib/booking-utils';
import { formatDateForDb } from '../../lib/date-utils';
import { ACCOUNT_LOCKED_MESSAGE } from './auth';
import { isStrongPassword, PASSWORD_RULE_MESSAGE } from '../../lib/password-rule';
import { accountEmailIs } from '../../lib/account-email';

// The one answer to a reset request, whether or not the email has an account
export const FORGET_PASSWORD_MESSAGE = 'Nếu email đã được đăng ký, chúng tôi đã gửi liên kết đặt lại mật khẩu. Vui lòng kiểm tra hộp thư.';

// Error saved in the email log when no mailer was given, so the log says "failed" instead of "sent"
const NO_MAILER_MESSAGE = 'Chưa gửi được email, vui lòng gọi hotline để được hỗ trợ.';

function randomToken() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function forgetPassImpl(
  anyDb: any,
  tables: { accounts: any; tokens: any; email_logs?: any },
  email: string,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getResetPasswordEmailHtml?: (link: string) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const useracc = await anyDb.query.accounts.findFirst({
    where: accountEmailIs(tables.accounts.email, email)
  });
  // An unknown email gets the same answer as a known one, so this form cannot be used to find out who has an account
  if (!useracc) {
    return { status: 200, message: FORGET_PASSWORD_MESSAGE };
  }
  const token = randomToken();
  const expired_at_dt = new Date(Date.now() + 60 * 60 * 1000);
  await anyDb.insert(tables.tokens).values({
    account_id: useracc.id,
    type: 'reset_password',
    token: token,
    expired_at: formatDateForDb(expired_at_dt),
    created_at: formatDateForDb(new Date())
  });

  let contentMail = '';
  if (getResetPasswordEmailHtml) {
    // Khi caller (Worker hoặc server khác) cung cấp renderer, ưu tiên để caller quyết định base URL.
    // Ở môi trường Node (Express), vẫn có thể dùng env để tạo link đầy đủ.
    let resetLink = `/reset-password?token=${token}`;
    if (typeof process !== 'undefined' && process.env?.VITE_CLIENT_BASE_URL) {
      resetLink = `${process.env.VITE_CLIENT_BASE_URL}/reset-password?token=${token}`;
    }
    contentMail = getResetPasswordEmailHtml(resetLink);
  } else {
    const baseUrl = process.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
    const resetLink = `${baseUrl}/reset-password?token=${token}`;
    contentMail = getResetPasswordEmailTemplate(resetLink);
  }

  const mailer = sendMailFn;
  // The account's stored address, not what was typed (the lookup ignores case and surrounding spaces)
  const recipient = String(useracc.email);
  mailQueue.add(
    async () => {
      try {
        // No mailer = the email cannot go out: fail, so the email log says "failed" instead of "sent"
        if (!mailer) throw new Error(NO_MAILER_MESSAGE);
        await mailer(recipient, EMAIL_SUBJECTS.resetPassword, contentMail);
        console.log(`[MailQueue] Sent password reset email to ${recipient}`);
      } catch (e) {
        console.error(`[MailQueue] Failed to send password reset email to ${recipient}`, e);
        throw e;
      }
    },
    {
      db: anyDb,
      recipient,
      subject: EMAIL_SUBJECTS.resetPassword,
      emailType: 'reset_password',
      // email_logs.user_id refers to users.id, not accounts.id
      userId: useracc.user_id,
      emailLogsTable: tables.email_logs
    },
    context
  );

  return { status: 200, message: FORGET_PASSWORD_MESSAGE };
}

// Turns "nguyenvan@gmail.com" into "ng***@gmail.com", so the reset page can say whose password is being changed
// without printing the whole address
function maskEmail(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex < 1) return '';
  const localPart = email.slice(0, atIndex);
  return `${localPart.slice(0, Math.min(2, localPart.length))}***${email.slice(atIndex)}`;
}

// Whether a reset link can still be used, checked when the reset page opens (nothing is changed or used up).
// The link is a 64-character random code, so asking about it cannot be used to guess anything.
export async function checkResetTokenImpl(
  anyDb: any,
  tables: { accounts: any; tokens: any },
  token: string
): Promise<{ valid: boolean; maskedEmail: string }> {
  if (!token) return { valid: false, maskedEmail: '' };
  const tokenRecord = await anyDb.query.tokens.findFirst({
    where: and(
      eq(tables.tokens.token, token),
      eq(tables.tokens.type, 'reset_password'),
      gte(tables.tokens.expired_at, formatDateForDb(new Date()))
    )
  });
  if (!tokenRecord) return { valid: false, maskedEmail: '' };
  const account = await anyDb.query.accounts.findFirst({ where: eq(tables.accounts.id, tokenRecord.account_id) });
  if (!account || account.is_active === false) return { valid: false, maskedEmail: '' };
  return { valid: true, maskedEmail: maskEmail(String(account.email || '')) };
}

export async function resetPasswordImpl(
  anyDb: any,
  tables: { accounts: any; tokens: any },
  payload: { token?: string; newPassword?: string }
) {
  const { token, newPassword } = payload;
  if (!isStrongPassword(newPassword)) {
    return { status: 400, message: PASSWORD_RULE_MESSAGE };
  }
  const now = new Date();
  const tokenRecord = await anyDb.query.tokens.findFirst({
    where: and(
      eq(tables.tokens.token, token || ''),
      eq(tables.tokens.type, 'reset_password'),
      gte(tables.tokens.expired_at, formatDateForDb(now))
    )
  });
  if (!tokenRecord) {
    return { status: 400, message: 'Liên kết đặt lại mật khẩu đã được dùng hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.' };
  }

  // Lấy thông tin tài khoản để kiểm tra mật khẩu cũ
  const account = await anyDb.query.accounts.findFirst({
    where: eq(tables.accounts.id, tokenRecord.account_id)
  });

  if (!account) {
    return { status: 400, message: 'Tài khoản không tồn tại' };
  }

  // A locked customer cannot complete a reset (the reset email is still sent, so a lock is not revealed by the request step)
  if (account.is_active === false) {
    return { status: 403, message: ACCOUNT_LOCKED_MESSAGE };
  }

  // Kiểm tra nếu mật khẩu mới trùng với mật khẩu cũ
  const isMatch = await bcrypt.compare(String(newPassword), account.password);
  if (isMatch) {
    console.log(`[Security] User ${account.email} attempted to reset password with the same password.`);
    return { status: 400, message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại' };
  }

  const hashedPassword = await bcrypt.hash(String(newPassword), 10);
  await anyDb
    .update(tables.accounts)
    .set({ password: hashedPassword, updated_at: formatDateForDb(now) })
    .where(eq(tables.accounts.id, tokenRecord.account_id));

  // Xóa token reset hiện tại và toàn bộ session token cũ của tài khoản
  await anyDb.delete(tables.tokens).where(eq(tables.tokens.id, tokenRecord.id));
  await anyDb.delete(tables.tokens).where(
    and(
      eq(tables.tokens.account_id, tokenRecord.account_id),
      eq(tables.tokens.type, 'session')
    )
  );

  return { status: 200, message: 'Mật khẩu đã được đặt lại thành công' };
}

export async function changePasswordImpl(
  anyDb: any,
  tables: { accounts: any; tokens?: any },
  payload: {
    accountId?: number;
    email?: string;
    oldPassword?: string;
    newPassword?: string;
    // Session token of the request (set by the route, never by the client): kept when the other sessions are ended
    currentSessionToken?: string;
  }
) {
  const { accountId, oldPassword, newPassword } = payload;
  if (!accountId || !oldPassword || !newPassword) {
    return { status: 400, message: 'Thiếu thông tin đổi mật khẩu' };
  }
  if (!isStrongPassword(newPassword)) {
    return { status: 400, message: PASSWORD_RULE_MESSAGE };
  }
  const account = await anyDb.query.accounts.findFirst({ where: eq(tables.accounts.id, accountId) });
  if (!account || !account.password) {
    return { status: 404, message: 'Không tìm thấy tài khoản' };
  }
  const ok = await bcrypt.compare(oldPassword, account.password);
  if (!ok) return { status: 400, message: 'Mật khẩu hiện tại không đúng' };

  // Kiểm tra nếu mật khẩu mới trùng với mật khẩu cũ
  const isSamePassword = await bcrypt.compare(newPassword, account.password);
  if (isSamePassword) {
    return { status: 400, message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại' };
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  const now = new Date();
  await anyDb
    .update(tables.accounts)
    .set({ password: hashed, updated_at: formatDateForDb(now) })
    .where(eq(tables.accounts.id, account.id));

  // End the account's other sessions (other devices). The session that made this request is kept, so the customer
  // stays signed in here instead of hitting "session expired" on the next request.
  const currentSessionToken = String(payload.currentSessionToken || '').trim();
  if (tables.tokens) {
    try {
      const sameAccountSessions = and(eq(tables.tokens.account_id, account.id), eq(tables.tokens.type, 'session'));
      await anyDb
        .delete(tables.tokens)
        .where(currentSessionToken ? and(sameAccountSessions, ne(tables.tokens.token, currentSessionToken)) : sameAccountSessions);
    } catch (e) {
      console.warn('[ChangePassword] Could not invalidate old sessions:', e);
    }
  }

  if (!currentSessionToken) return { status: 200, message: 'Đổi mật khẩu thành công' };
  return { status: 200, message: 'Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất.' };
}
