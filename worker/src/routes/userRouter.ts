import { configureEmailBrand } from '../../../server/lib/email-layout';
import { Hono, Context } from 'hono';
import { z } from 'zod';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../shared/schema';
import { eq, and } from 'drizzle-orm';

import {
  isLocal,
  logSystemError,
  getWelcomeEmailTemplate,
  getResetPasswordEmailTemplate,
  generateSessionToken,
  calculateSessionExpiry,
  verifyTurnstile,
  CUSTOMER_TRY_AGAIN
} from '../utils';
import { requireAuth } from '../middleware';

import {
  loginWithSessionImpl,
  validateOTPImpl,
  resendOTPImpl,
  registerImpl,
  checkEmailAvailableImpl,
  LOGIN_FAILED_MESSAGE
} from '../../../server/routes/user/auth';
import {
  LOCKED_MESSAGE,
  clearCustomerLoginFailures,
  isCustomerLoginLocked,
  recordCustomerLoginFailure
} from '../../../server/lib/login-throttle';

import { forgetPassImpl, resetPasswordImpl, changePasswordImpl, checkResetTokenImpl } from '../../../server/routes/user/password';

import {
  getUserProfileByAccountIdImpl,
  updateUserProfileImpl,
  listUserTransactionsImpl
} from '../../../server/routes/user/users';

import { sendMail } from '../../../server/routes/mail-service';
import { resolveOrderTokenSecret, makeOrderToken } from '../../../server/lib/order-token';
import {
  makeOtpChallenge,
  readOtpChallenge,
  makeRegisterChallenge,
  readRegisterChallenge
} from '../../../server/lib/otp-challenge';
import {
  startRegistrationImpl,
  verifyRegistrationImpl,
  resendRegistrationImpl
} from '../../../server/routes/user/register-otp';
import { clampPage } from '../../../server/lib/paging';
import { isStrongPassword, PASSWORD_RULE_MESSAGE } from '../../../server/lib/password-rule';

type Variables = {
  accountId?: number;
};

const userRouter = new Hono<{ Bindings: any; Variables: Variables }>();

function getMailer(c: Context) {
  configureEmailBrand(c.env);
  return async (to: string, subject: string, html: string) => {
    const res = await sendMail(to, subject, html, c.env);
    if (res.ok) {
      console.log(`[Mailer] Sent email to ${to} via ${res.provider}`);
    }
    return res;
  };
}

const loginSchema = z.object({
  email: z.string().email('Email không hợp lệ'),
  password: z.string().min(1, 'Mật khẩu không được để trống'),
  turnstileToken: z.string().min(1, 'Chưa hoàn tất bước kiểm tra bảo mật, vui lòng thử lại.'),
}).passthrough();

userRouter.post('/api/login', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));
    
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ status: 'error', message: parsed.error.issues[0].message }, 400);
    }

    // Cloudflare Turnstile Verification
    const turnstileToken = parsed.data.turnstileToken;
    const turnstileCheck = await verifyTurnstile(c.env, turnstileToken, c.req.url, c.req.header('CF-Connecting-IP'));
    if (!turnstileCheck.ok) {
      return c.json({ status: 'error', message: turnstileCheck.message }, turnstileCheck.status);
    }

    // Too many wrong passwords from this email and IP, or from this IP overall: refuse before checking credentials
    const clientIp = c.req.header('CF-Connecting-IP') || '127.0.0.1';
    const loginEmail = parsed.data.email;
    if (await isCustomerLoginLocked(c.env.SETTINGS_KV, loginEmail, clientIp)) {
      return c.json({ status: 'error', message: LOCKED_MESSAGE }, 400);
    }

    const mailer = getMailer(c);

    const r = await loginWithSessionImpl(
      db,

      { accounts: schema.accounts, users: schema.users, tokens: schema.tokens, email_logs: schema.email_logs },

      { ...parsed.data, days: 30 },

      generateSessionToken,

      calculateSessionExpiry,

      c.env.SETTINGS_KV,

      mailer,

      { waitUntil: (promise) => c.executionCtx.waitUntil(promise) }
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    if ((r as any).message === LOGIN_FAILED_MESSAGE) {
      await recordCustomerLoginFailure(c.env.SETTINGS_KV, loginEmail, clientIp);
    } else if (status === 200) {
      // Password was correct: forget earlier failures for this email and IP
      await clearCustomerLoginFailures(c.env.SETTINGS_KV, loginEmail, clientIp);
    }

    if (status === 200 && (r as any).requires_otp) {
      // The OTP step gets a signed, short-lived challenge instead of the raw account id (see otp-challenge.ts)
      const otpChallenge = await makeOtpChallenge(resolveOrderTokenSecret(c.env, c.req.url), (r as any).temp_account_id);
      return c.json(
        {
          status: 'success',
          requires_otp: true,
          message: (r as any).message,
          otp_challenge: otpChallenge,
          email: (r as any).email
        },
        200
      );
    }

    if (status === 200 && (r as any).user) {
      // Set httpOnly cookie

      const isLocalEnv = isLocal(c.req.url);

      const cookieOptions = isLocalEnv
        ? 'Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' // 30 days
        : 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000';

      c.header('Set-Cookie', `session_token=${(r as any).token}; ${cookieOptions}`);

      return c.json(
        {
          status: 'success',
          message: (r as any).message,
          user: (r as any).user,
          token: (r as any).token
        },
        200
      );
    }

    const payload = {
      ...(r as any),
      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload as any, status as any);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

// Tables used by the three registration routes (register-otp.ts)
const registrationTables = {
  accounts: schema.accounts,
  users: schema.users,
  tokens: schema.tokens,
  email_logs: schema.email_logs,
  register_pending: schema.register_pending,
  // orders this email made before registering are given to the new account (server/lib/order-account.ts)
  bookings: schema.bookings
};

// REGISTRATION STEP 2: the code from the email creates the account and signs the customer in
userRouter.post('/api/register/verify', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const body = await c.req.json().catch(() => ({}));
    const challenge = await readRegisterChallenge(resolveOrderTokenSecret(c.env, c.req.url), (body as any)?.otp_challenge);
    if (!challenge) {
      return c.json({ status: 'error', message: 'Phiên đăng ký đã hết hạn, vui lòng đăng ký lại.' }, 401);
    }
    const appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
    const r: any = await verifyRegistrationImpl(
      db,
      registrationTables,
      c.env.SETTINGS_KV,
      { email: challenge.email, registration_id: challenge.registrationId, otp: String((body as any)?.otp || '') },
      generateSessionToken,
      calculateSessionExpiry,
      getMailer(c),
      (data: { customerName: string; email: string }) => getWelcomeEmailTemplate(appBaseUrl, data),
      { waitUntil: (promise) => c.executionCtx.waitUntil(promise) }
    );
    const status = typeof r.status === 'number' ? r.status : 200;
    if (status !== 200) {
      return c.json({ status: 'error', message: r.message }, status as any);
    }
    const cookieOptions = isLocal(c.req.url)
      ? 'Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'
      : 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000';
    c.header('Set-Cookie', `session_token=${r.token}; ${cookieOptions}`);
    return c.json({ status: 'success', message: r.message, user: r.user, token: r.token }, 200);
  } catch (err: any) {
    logSystemError('register-verify', err);
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

// REGISTRATION: mail a new code (CAPTCHA like the other mail-sending routes)
userRouter.post('/api/register/resend', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const body = await c.req.json().catch(() => ({}));
    const turnstileCheck = await verifyTurnstile(
      c.env,
      (body as any)?.turnstileToken,
      c.req.url,
      c.req.header('CF-Connecting-IP')
    );
    if (!turnstileCheck.ok) {
      return c.json({ status: 'error', message: turnstileCheck.message }, turnstileCheck.status);
    }
    const challenge = await readRegisterChallenge(resolveOrderTokenSecret(c.env, c.req.url), (body as any)?.otp_challenge);
    if (!challenge) {
      return c.json({ status: 'error', message: 'Phiên đăng ký đã hết hạn, vui lòng đăng ký lại.' }, 401);
    }
    const r: any = await resendRegistrationImpl(
      db,
      registrationTables,
      c.env.SETTINGS_KV,
      { email: challenge.email, registration_id: challenge.registrationId },
      getMailer(c),
      { waitUntil: (promise) => c.executionCtx.waitUntil(promise) }
    );
    const status = typeof r.status === 'number' ? r.status : 200;
    return c.json({ ...r, status: status >= 400 ? 'error' : 'success' }, status as any);
  } catch (err: any) {
    logSystemError('register-resend', err);
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

// Shown when the OTP challenge is missing, forged or older than OTP_CHALLENGE_LIFETIME_MS
const OTP_CHALLENGE_EXPIRED_MESSAGE = 'Mã OTP đã hết hạn, vui lòng đăng nhập lại.';

userRouter.post('/api/validate-otp', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    // The account comes only from the signed challenge issued at login, never from an id in the body
    const accountId = await readOtpChallenge(resolveOrderTokenSecret(c.env, c.req.url), (body as any)?.otp_challenge);
    if (!accountId) {
      return c.json({ status: 'error', message: OTP_CHALLENGE_EXPIRED_MESSAGE }, 401);
    }

    const r = await validateOTPImpl(
      db,

      { accounts: schema.accounts, users: schema.users, tokens: schema.tokens, email_logs: schema.email_logs },

      { temp_account_id: accountId, otp: String((body as any)?.otp || ''), days: 30 },

      generateSessionToken,

      calculateSessionExpiry,

      c.env.SETTINGS_KV
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    if (status === 200 && (r as any).user) {
      // Set httpOnly cookie

      const isLocalEnv = isLocal(c.req.url);

      const cookieOptions = isLocalEnv
        ? 'Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' // 30 days
        : 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000';

      c.header('Set-Cookie', `session_token=${(r as any).token}; ${cookieOptions}`);

      return c.json(
        {
          status: 'success',

          message: (r as any).message,

          user: (r as any).user,

          token: (r as any).token
        },
        200
      );
    }

    const payload = {
      ...(r as any),

      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload as any, status as any);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/resend-otp', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    // Cloudflare Turnstile Verification
    const turnstileToken = (body as any)?.turnstileToken;
    const turnstileCheck = await verifyTurnstile(c.env, turnstileToken, c.req.url, c.req.header('CF-Connecting-IP'));
    if (!turnstileCheck.ok) {
      return c.json({ status: 'error', message: turnstileCheck.message }, turnstileCheck.status);
    }

    // The account comes only from the signed challenge issued at login; the code goes to that account's own email
    const accountId = await readOtpChallenge(resolveOrderTokenSecret(c.env, c.req.url), (body as any)?.otp_challenge);
    if (!accountId) {
      return c.json({ status: 'error', message: OTP_CHALLENGE_EXPIRED_MESSAGE }, 401);
    }

    const mailer = getMailer(c);

    const r = await resendOTPImpl(
      db,

      { accounts: schema.accounts, users: schema.users, tokens: schema.tokens, email_logs: schema.email_logs },

      { temp_account_id: accountId },

      c.env.SETTINGS_KV,

      mailer,

      { waitUntil: (promise) => c.executionCtx.waitUntil(promise) }
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    const payload = {
      ...(r as any),

      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload as any, status as any);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

const registerSchema = z.object({
  email: z.string().email('Email không hợp lệ').max(254, 'Email quá dài'),
  password: z.string().refine((value) => isStrongPassword(value), PASSWORD_RULE_MESSAGE),
  name: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập họ và tên')
    .max(100, 'Họ và tên tối đa 100 ký tự')
    .refine((value) => !/[<>]/.test(value), 'Họ và tên không được chứa ký tự < hoặc >'),
  phone: z.string().optional(),
  gender: z.string().optional(),
  dob: z.string().optional(),
  turnstileToken: z.string().min(1, 'Chưa hoàn tất bước kiểm tra bảo mật, vui lòng thử lại.'),
}).passthrough();

// CHECK EMAIL (register form: "is this email still free?")
// No CAPTCHA, so the customer hears about a taken email on the first step, not after filling in the whole form. To keep it
// from being used to list the customers' emails, each IP may ask only CHECK_EMAIL_LIMIT times per CHECK_EMAIL_WINDOW_MS.
// The counters live in this worker instance only, so this is a brake, not a hard limit; /api/register still has its CAPTCHA.
const CHECK_EMAIL_LIMIT = 20;
const CHECK_EMAIL_WINDOW_MS = 60 * 1000;
const checkEmailHits = new Map<string, { count: number; windowStart: number }>();

function isCheckEmailLimited(ip: string): boolean {
  const now = Date.now();
  const hit = checkEmailHits.get(ip);
  if (!hit || now - hit.windowStart >= CHECK_EMAIL_WINDOW_MS) {
    // Old windows are dropped now and then so the map does not grow without end
    if (checkEmailHits.size > 5000) checkEmailHits.clear();
    checkEmailHits.set(ip, { count: 1, windowStart: now });
    return false;
  }
  hit.count += 1;
  return hit.count > CHECK_EMAIL_LIMIT;
}

const checkEmailSchema = z.object({ email: z.string().email('Email không hợp lệ') });

userRouter.post('/api/check-email', async (c) => {
  try {
    const clientIp = c.req.header('CF-Connecting-IP') || 'unknown';
    if (isCheckEmailLimited(clientIp)) {
      return c.json({ status: 'error', message: 'Bạn thử quá nhiều lần, vui lòng đợi một phút rồi thử lại.' }, 429);
    }

    const body = await c.req.json().catch(() => ({}));
    const parsed = checkEmailSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ status: 'error', message: parsed.error.issues[0].message }, 400);
    }

    const db = drizzle(c.env.cinema_db, { schema });
    const result = await checkEmailAvailableImpl(db, { accounts: schema.accounts }, parsed.data.email);
    return c.json({ status: 'success', ...result });
  } catch (err: any) {
    logSystemError('check-email', err, {});
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/register', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));
    
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ status: 'error', message: parsed.error.issues[0].message }, 400);
    }

    // Cloudflare Turnstile Verification
    const turnstileToken = parsed.data.turnstileToken;
    const turnstileCheck = await verifyTurnstile(c.env, turnstileToken, c.req.url, c.req.header('CF-Connecting-IP'));
    if (!turnstileCheck.ok) {
      return c.json({ status: 'error', message: turnstileCheck.message }, turnstileCheck.status);
    }

    // Step 1 of 2: no account yet. The form is kept and a code is mailed; /api/register/verify creates the account.
    // (Before, the account was created at once without proving the email belongs to the person registering.)
    const r: any = await startRegistrationImpl(
      db,
      registrationTables,
      c.env.SETTINGS_KV,
      parsed.data as any,
      getMailer(c),
      { waitUntil: (promise) => c.executionCtx.waitUntil(promise) }
    );

    const status = typeof r.status === 'number' ? r.status : 200;
    if (status !== 200) {
      return c.json({ status: 'error', message: r.message, seconds_remaining: r.seconds_remaining }, status as any);
    }
    const payload = {
      status: 'success',
      requires_otp: true,
      message: r.message,
      email: r.email,
      otp_challenge: await makeRegisterChallenge(resolveOrderTokenSecret(c.env, c.req.url), r.email, r.registration_id)
    };

    return c.json(payload, status);
  } catch (err: any) {
    const body = await c.req.json().catch(() => ({}));

    // The details go to the system log only, never to the browser (they could show database or code internals)
    logSystemError('register', err, { email: (body as any)?.email });

    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/forget-password', async (c) => {
  let body: any = {};

  try {
    const db = drizzle(c.env.cinema_db, { schema });

    body = await c.req.json().catch(() => ({}));

    // Cloudflare Turnstile Verification
    const turnstileToken = (body as any)?.turnstileToken;
    const turnstileCheck = await verifyTurnstile(c.env, turnstileToken, c.req.url, c.req.header('CF-Connecting-IP'));
    if (!turnstileCheck.ok) {
      return c.json({ status: 'error', message: turnstileCheck.message }, turnstileCheck.status);
    }

    const email = String((body as any)?.email || '');

    const mailer = getMailer(c);

    let appBaseUrl = '';

    const origin = c.req.header('Origin');

    const allowHost = (host: string) =>
      host === 'cinesphere.com.vn' ||
      host === 'www.cinesphere.com.vn' ||
      host === 'preview.cinesphere.com.vn' ||
      host === 'cinema-pages.pages.dev' ||
      host.endsWith('.cinema-pages.pages.dev');

    if (origin) {
      try {
        const u = new URL(origin);

        if (allowHost(u.hostname)) {
          appBaseUrl = origin;
        }
      } catch {}
    }

    if (!appBaseUrl) {
      appBaseUrl = c.env.VITE_CLIENT_BASE_URL || 'https://cinesphere.com.vn';
    }

    const renderReset = (link: string) => {

      const path = link.startsWith('/') ? link : `/${link}`;

      const fullLink = `${appBaseUrl}${path}`;

      return getResetPasswordEmailTemplate(appBaseUrl, fullLink);
    };

    const r = await forgetPassImpl(
      db,

      { accounts: schema.accounts, tokens: schema.tokens, email_logs: schema.email_logs },

      email,

      mailer,

      renderReset,

      c.executionCtx
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    const payload = {
      ...(r as any),

      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload, status as any);
  } catch (err: any) {
    logSystemError('forget-password', err, body);

    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/reset-password/check', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    const body: any = await c.req.json().catch(() => ({}));
    const result = await checkResetTokenImpl(
      db,
      { accounts: schema.accounts, tokens: schema.tokens },
      String(body?.token || '')
    );
    return c.json({ status: 'success', ...result });
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/reset-password', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));

    const r = await resetPasswordImpl(
      db,

      { accounts: schema.accounts, tokens: schema.tokens },

      body as any
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    const payload = {
      ...(r as any),

      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload, status as any);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/logout', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    // Same sources as requireAuth: the cookie, or the Bearer header the site sends. Both end the session in the database.
    const bearer = c.req.header('Authorization')?.replace('Bearer ', '').trim();
    const token = c.req.header('cookie')?.match(/session_token=([^;]+)/)?.[1] || bearer;

    if (token) {
      await db.delete(schema.tokens).where(and(eq(schema.tokens.token, token), eq(schema.tokens.type, 'session')));
    }

    const isLocalEnv = isLocal(c.req.url);

    const cookieOptions = isLocalEnv
      ? 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
      : 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

    c.header('Set-Cookie', `session_token=; ${cookieOptions}`);

    return c.json({ status: 'success', message: 'Đăng xuất thành công' });
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.get('/api/user/profile', requireAuth, async (c) => {
  try {
    const accountId = c.get('accountId');
    const db = drizzle(c.env.cinema_db, { schema });

    const r: any = await getUserProfileByAccountIdImpl(db, { accounts: schema.accounts, users: schema.users }, accountId);

    const status = typeof r.status === 'number' ? r.status : 200;
    if (status >= 400) return c.json({ status: 'error', message: r.message }, status as any);

    // Only what the account page fills its form with (no ids, account flags or audit dates)
    return c.json({
      status: 'success',
      fullname: r.fullname,
      phone: r.phone,
      email: r.email,
      gender: r.gender,
      dob: r.dob
    });
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/user/profile', requireAuth, async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));
    body.accountId = c.get('accountId');

    const r = await updateUserProfileImpl(
      db,

      { accounts: schema.accounts, users: schema.users },

      body as any
    );

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    // The account page shows its own form values after saving, so the saved row is not sent back
    if (status >= 400) return c.json({ status: 'error', message: (r as any).message }, status as any);
    return c.json({ status: 'success', message: 'Cập nhật thông tin thành công' });
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.post('/api/user/password', requireAuth, async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const body = await c.req.json().catch(() => ({}));
    body.accountId = c.get('accountId');
    // The session this request signed in with (same sources and order as requireAuth): it stays valid, the others end
    body.currentSessionToken =
      c.req.header('cookie')?.match(/session_token=([^;]+)/)?.[1] || c.req.header('Authorization')?.replace('Bearer ', '');

    const r = await changePasswordImpl(db, { accounts: schema.accounts, tokens: schema.tokens }, body as any);

    const status = typeof (r as any).status === 'number' ? (r as any).status : 200;

    const payload = {
      ...(r as any),

      status: status >= 400 ? 'error' : 'success'
    };

    return c.json(payload, status);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

userRouter.get('/api/user/transactions', requireAuth, async (c) => {
  try {
    const accountId = c.get('accountId');
    const email = String(c.req.query('email') || '');
    const status = String(c.req.query('status') || 'all');

    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize } = clampPage(c.req.query('page'), c.req.query('pageSize'), { defaultPageSize: 10 });

    const sort = String(c.req.query('sort') || 'created_at');

    const dir = String(c.req.query('dir') || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

    const payment_method = String(c.req.query('payment_method') || '');

    const from = String(c.req.query('from') || '');

    const to = String(c.req.query('to') || '');

    const db = drizzle(c.env.cinema_db, { schema });

    // Tokens for unpaid orders. If the secret is missing the history still works, just without them.
    let orderTokenSecret: string | null = null;
    try {
      orderTokenSecret = resolveOrderTokenSecret(c.env, c.req.url);
    } catch (err) {
      logSystemError('order-token-secret', err);
    }

    const r = await listUserTransactionsImpl(
      db,

      {
        accounts: schema.accounts,

        branches: schema.branches,

        bookings: schema.bookings,

        vouchers: schema.vouchers,

        // money waiting for staff on a closed order ("money received, awaiting confirmation")
        payments: schema.payments
      },

      {
        accountId,
        email,
        status,
        page,
        pageSize,
        sort,
        dir,
        payment_method,
        from,
        to,
        getOrderToken: orderTokenSecret
          ? (booking) => makeOrderToken(orderTokenSecret as string, booking.id, booking.pay_txt_code)
          : undefined
      }
    );

    return c.json(r, 200);
  } catch {
    return c.json({ status: 'error', message: CUSTOMER_TRY_AGAIN }, 500);
  }
});

export default userRouter;
