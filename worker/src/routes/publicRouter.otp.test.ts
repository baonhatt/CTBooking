import { describe, it, expect, vi, beforeEach } from 'vitest';
import publicRouter from './publicRouter';
import { CUSTOMER_TRY_AGAIN } from '../utils';
import { getGlobalSettingsImpl } from '../../../server/lib/global-settings';

// GET /api/otp/settings (B5): the customer OTP dialog reads its code length and timers. Only those three numbers of
// the customer settings leave the server; nothing of the staff settings, 2FA or the attempt limit.

vi.mock('drizzle-orm/d1', () => ({ drizzle: () => ({}) }));
vi.mock('../../../server/lib/global-settings', () => ({ getGlobalSettingsImpl: vi.fn() }));

const env = { cinema_db: {}, SETTINGS_KV: {} };
const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };
const read = async () => {
  const response = await publicRouter.request('/api/otp/settings', {}, env, executionContext);
  return { status: response.status, body: (await response.json()) as any };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/otp/settings', () => {
  it('sends the three customer OTP numbers and nothing else', async () => {
    (getGlobalSettingsImpl as any).mockResolvedValue({
      otp_settings: { enable_2fa: true, otp_length: 8, otp_expiry_minutes: 10, otp_resend_cooldown_seconds: 60, max_otp_attempts: 3 },
      admin_otp_settings: { enable_2fa: true, otp_length: 4, otp_expiry_minutes: 2 }
    });

    const { status, body } = await read();

    expect(status).toBe(200);
    expect(body).toEqual({ status: 'success', otp_length: 8, otp_expiry_minutes: 10, otp_resend_cooldown_seconds: 60 });
  });

  it('a value out of range falls back to its default (6 digits, 5 minutes, 30 seconds)', async () => {
    (getGlobalSettingsImpl as any).mockResolvedValue({ otp_settings: { otp_length: 12, otp_expiry_minutes: 0, otp_resend_cooldown_seconds: 'x' } });

    expect((await read()).body).toEqual({ status: 'success', otp_length: 6, otp_expiry_minutes: 5, otp_resend_cooldown_seconds: 30 });
  });

  it('a failed read is a 500 with no detail, in words the customer understands', async () => {
    (getGlobalSettingsImpl as any).mockRejectedValue(new Error('D1 down'));

    expect(await read()).toEqual({ status: 500, body: { status: 'error', message: CUSTOMER_TRY_AGAIN } });
  });
});
