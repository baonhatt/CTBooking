import { describe, it, expect, vi, beforeEach } from 'vitest';
import userRouter from './userRouter';
import { loginWithSessionImpl, LOGIN_FAILED_MESSAGE } from '../../../server/routes/user/auth';
import { changePasswordImpl } from '../../../server/routes/user/password';
import { LOCKED_MESSAGE, LOGIN_MAX_FAILS_PER_PAIR } from '../../../server/lib/login-throttle';

vi.mock('../../../server/routes/user/auth', async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, loginWithSessionImpl: vi.fn() };
});

vi.mock('../../../server/routes/user/password', async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, changePasswordImpl: vi.fn() };
});

// The signed-in customer is account 9 (the real requireAuth reads the tokens table)
vi.mock('../middleware', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    requireAuth: async (c: any, next: any) => {
      c.set('accountId', 9);
      await next();
    }
  };
});

function makeKv() {
  const store = new Map<string, string>();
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

function makeEnv() {
  return { cinema_db: {}, SETTINGS_KV: makeKv() };
}

const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };

// The test URL is localhost, so the Turnstile check is skipped (verifyTurnstile)
function loginRequest(env: any, email: string, ip = '1.1.1.1') {
  return userRouter.request(
    '/api/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
      body: JSON.stringify({ email, password: 'whatever', turnstileToken: 'ok' })
    },
    env,
    executionContext
  );
}

async function messageOf(response: Response): Promise<string> {
  return ((await response.json()) as any).message;
}

const WRONG = { status: 400, message: LOGIN_FAILED_MESSAGE };
const CORRECT = { status: 200, message: 'Đăng nhập thành công!', user: { username: 'An' }, token: 'new-session' };

describe('customer login throttle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses further attempts after too many wrong passwords, without checking credentials', async () => {
    const env = makeEnv();
    (loginWithSessionImpl as any).mockResolvedValue(WRONG);

    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR; attempt++) {
      const response = await loginRequest(env, 'an@example.com');
      expect(response.status).toBe(400);
      expect(await messageOf(response)).toBe(LOGIN_FAILED_MESSAGE);
    }
    expect(loginWithSessionImpl).toHaveBeenCalledTimes(LOGIN_MAX_FAILS_PER_PAIR);

    // Even the right password is refused while locked, and the email case does not matter
    (loginWithSessionImpl as any).mockResolvedValue(CORRECT);
    const blocked = await loginRequest(env, 'AN@example.com');
    expect(blocked.status).toBe(400);
    expect(await messageOf(blocked)).toBe(LOCKED_MESSAGE);
    expect(loginWithSessionImpl).toHaveBeenCalledTimes(LOGIN_MAX_FAILS_PER_PAIR);
  });

  it('a correct password resets the pair counter', async () => {
    const env = makeEnv();
    (loginWithSessionImpl as any).mockResolvedValue(WRONG);
    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR - 1; attempt++) {
      await loginRequest(env, 'an@example.com');
    }

    (loginWithSessionImpl as any).mockResolvedValue(CORRECT);
    const success = await loginRequest(env, 'an@example.com');
    expect(success.status).toBe(200);

    (loginWithSessionImpl as any).mockResolvedValue(WRONG);
    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR - 1; attempt++) {
      const response = await loginRequest(env, 'an@example.com');
      expect(await messageOf(response)).toBe(LOGIN_FAILED_MESSAGE);
    }
  });

  it('a correct password that leads to the OTP step also resets the counter', async () => {
    const env = makeEnv();
    (loginWithSessionImpl as any).mockResolvedValue(WRONG);
    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR - 1; attempt++) {
      await loginRequest(env, 'an@example.com');
    }

    (loginWithSessionImpl as any).mockResolvedValue({ status: 200, requires_otp: true, message: 'OTP', temp_account_id: 9 });
    expect((await loginRequest(env, 'an@example.com')).status).toBe(200);

    (loginWithSessionImpl as any).mockResolvedValue(WRONG);
    expect(await messageOf(await loginRequest(env, 'an@example.com'))).toBe(LOGIN_FAILED_MESSAGE);
  });

  it('does not count other refusals, such as a locked account', async () => {
    const env = makeEnv();
    (loginWithSessionImpl as any).mockResolvedValue({ status: 403, message: 'Tài khoản đã bị khóa, vui lòng liên hệ hỗ trợ' });

    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR + 2; attempt++) {
      await loginRequest(env, 'an@example.com');
    }
    expect(loginWithSessionImpl).toHaveBeenCalledTimes(LOGIN_MAX_FAILS_PER_PAIR + 2);
  });

  it('does not lock the same email when the wrong passwords came from another IP', async () => {
    const env = makeEnv();
    (loginWithSessionImpl as any).mockResolvedValue(WRONG);
    for (let attempt = 0; attempt < LOGIN_MAX_FAILS_PER_PAIR; attempt++) {
      await loginRequest(env, 'an@example.com', '9.9.9.9');
    }

    expect(await messageOf(await loginRequest(env, 'an@example.com', '1.1.1.1'))).toBe(LOGIN_FAILED_MESSAGE);
  });
});

describe('customer change password route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (changePasswordImpl as any).mockResolvedValue({ status: 200, message: 'ok' });
  });

  function changePasswordRequest(headers: Record<string, string>, body: Record<string, unknown> = {}) {
    return userRouter.request(
      '/api/user/password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ oldPassword: 'Old-pass1', newPassword: 'New-pass1', ...body })
      },
      makeEnv(),
      executionContext
    );
  }

  it('passes the session cookie of the request as the session to keep', async () => {
    const response = await changePasswordRequest({ cookie: 'theme=dark; session_token=cookie-token; other=1' });
    expect(response.status).toBe(200);
    expect((changePasswordImpl as any).mock.calls[0][2]).toMatchObject({ accountId: 9, currentSessionToken: 'cookie-token' });
  });

  it('falls back to the Bearer header, and never takes the token from the body', async () => {
    await changePasswordRequest({ Authorization: 'Bearer header-token' }, { currentSessionToken: 'from-body' });
    expect((changePasswordImpl as any).mock.calls[0][2]).toMatchObject({ currentSessionToken: 'header-token' });
  });
});
