import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { GLOBAL_SETTINGS_KEY, getGlobalSettingsImpl, updateGlobalSettingsImpl } from './global-settings';
import { updateAdminSettingsImpl } from '../routes/admin/settings';
import { staffOtpCodeOf } from './otp-utils';

// The global settings in D1 (app_settings, migration 0013) on a real SQLite database: D1 first, the old KV entry
// only while the row does not exist, every save in D1 with a copy in KV.

const NOW = '2026-12-01T00:00:00.000Z';
const STAFF = { id: 7, email: 'root@example.com', fullname: 'Root' };

function fakeKv(initial?: unknown) {
  const store = new Map<string, string>();
  if (initial !== undefined) store.set(GLOBAL_SETTINGS_KEY, JSON.stringify(initial));
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    }
  };
}

function settingsDb(tableNames = ['staffs', 'auditLogs', 'app_settings']) {
  const { db, raw } = makeSqliteDb(tableNames);
  if (tableNames.includes('staffs')) {
    insertRows(raw, 'staffs', [
      { id: 7, email: STAFF.email, password: 'x', fullname: STAFF.fullname, created_at: NOW, updated_at: NOW }
    ]);
  }
  return { db, raw };
}

const storedRow = (raw: any) =>
  raw
    .prepare('SELECT key, value, updated_by_staff_id FROM app_settings')
    .all()
    .map((row: any) => ({ ...row }));

describe('reading the global settings', () => {
  it('reads the D1 row over the old KV entry, merged over the defaults', async () => {
    const { db, raw } = settingsDb();
    insertRows(raw, 'app_settings', [
      { key: GLOBAL_SETTINGS_KEY, value: JSON.stringify({ admin_otp_settings: { otp_length: 8 } }), updated_at: NOW }
    ]);
    const kv = fakeKv({ admin_otp_settings: { otp_length: 4 } });

    const settings: any = await getGlobalSettingsImpl(kv, db);

    expect(settings.admin_otp_settings).toMatchObject({ otp_length: 8, otp_expiry_minutes: 5, enable_2fa: true });
    expect(settings.otp_settings.otp_length).toBe(6);
  });

  it('without a row (before the copy) reads KV; without either, the defaults', async () => {
    const { db } = settingsDb();
    expect(
      (await getGlobalSettingsImpl(fakeKv({ otp_settings: { enable_2fa: true } }), db)).otp_settings.enable_2fa
    ).toBe(true);
    expect((await getGlobalSettingsImpl(fakeKv(), db)).admin_otp_settings.otp_length).toBe(6);
  });

  it('before migration 0013 (no table) reads KV instead of failing', async () => {
    const { db } = settingsDb(['staffs', 'auditLogs']);
    const settings: any = await getGlobalSettingsImpl(fakeKv({ admin_otp_settings: { enable_2fa: false } }), db);
    expect(settings.admin_otp_settings.enable_2fa).toBe(false);
  });
});

describe('saving the global settings', () => {
  it('saves in D1 with the staff member, keeps a copy in KV, and writes one audit line', async () => {
    const { db, raw } = settingsDb();
    const kv = fakeKv({ admin_otp_settings: { enable_2fa: false } });

    const result: any = await updateAdminSettingsImpl(
      kv,
      { admin_otp_settings: { otp_length: 8, otp_expiry_minutes: 10 } },
      {
        db,
        auditLogs: schema.auditLogs,
        staff: STAFF
      }
    );

    expect(result).toMatchObject({ success: true, changed: 2 });
    const [row] = storedRow(raw);
    expect(row).toMatchObject({ key: GLOBAL_SETTINGS_KEY, updated_by_staff_id: 7 });
    // the value read from KV before the first save is kept (enable_2fa false), the change is added
    expect(JSON.parse(row.value).admin_otp_settings).toMatchObject({
      enable_2fa: false,
      otp_length: 8,
      otp_expiry_minutes: 10
    });
    expect(JSON.parse(kv.store.get(GLOBAL_SETTINGS_KEY) as string)).toEqual(JSON.parse(row.value));
    expect(raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'settings'").get()).toEqual({ n: 1 });
  });

  it('a second save updates the same row; a save that changes nothing writes no audit line', async () => {
    const { db, raw } = settingsDb();
    const audit = { db, auditLogs: schema.auditLogs, staff: STAFF };
    await updateAdminSettingsImpl(fakeKv(), { otp_settings: { otp_length: 7 } }, audit);
    await updateAdminSettingsImpl(fakeKv(), { otp_settings: { otp_length: 7 } }, audit);

    expect(storedRow(raw)).toHaveLength(1);
    expect(JSON.parse(storedRow(raw)[0].value).otp_settings.otp_length).toBe(7);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'settings'").get()).toEqual({ n: 1 });
  });

  it('works without KV (D1 only); without D1 and KV nothing is saved (503)', async () => {
    const { db, raw } = settingsDb();
    await updateGlobalSettingsImpl(undefined, { admin_otp_settings: { max_otp_attempts: 9 } }, db, 7);
    expect(JSON.parse(storedRow(raw)[0].value).admin_otp_settings.max_otp_attempts).toBe(9);
    await expect(updateAdminSettingsImpl(undefined, { otp_settings: { otp_length: 6 } })).rejects.toMatchObject({
      statusCode: 503
    });
  });

  it('a refused value changes neither store', async () => {
    const { db, raw } = settingsDb();
    const kv = fakeKv();
    await expect(
      updateAdminSettingsImpl(
        kv,
        { admin_otp_settings: { otp_expiry_minutes: 31 } },
        { db, auditLogs: schema.auditLogs, staff: STAFF }
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(storedRow(raw)).toHaveLength(0);
    expect(kv.store.size).toBe(0);
  });
});

describe('staff OTP code from the settings', () => {
  it('takes the staff length and lifetime, with the defaults for missing values', () => {
    expect(staffOtpCodeOf({ admin_otp_settings: { otp_length: 8, otp_expiry_minutes: 12 } })).toEqual({
      length: 8,
      expiryMinutes: 12
    });
    expect(staffOtpCodeOf({ otp_settings: { otp_length: 4 } })).toEqual({ length: 6, expiryMinutes: 5 });
  });
});
