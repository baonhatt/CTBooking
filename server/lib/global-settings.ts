import { eq } from 'drizzle-orm';
import { app_settings } from '../../shared/schema';

/*
 * The global settings (OTP for customers and for staff, 2FA), read by sign-in, OTP and registration, changed on the
 * settings screen (server/routes/admin/settings.ts).
 *
 * Where they live (migration 0013): the row 'global_settings' of the table app_settings (D1). D1 is in the database
 * backups and Time Travel and a saved change applies at once; KV is neither. The KV key 'global_settings' is read
 * only when the row does not exist yet (before the copy of the current value into D1), and every save still writes
 * it too, so a backend rolled back to the KV code reads the same values. KV keeps only short-lived data (sign-in
 * throttling counters, permission cache).
 *
 * In this file, in order: defaults, reading, saving.
 */

// ==================== DEFAULTS ====================

/** The key of the one settings row (app_settings.key) and of the old KV entry */
export const GLOBAL_SETTINGS_KEY = 'global_settings';

export const DEFAULT_SETTINGS = {
  enable_2fa: false,
  otp_expiry_minutes: 5,
  otp_length: 6,
  otp_resend_cooldown_seconds: 30,
  max_otp_attempts: 5
};

export const DEFAULT_ADMIN_SETTINGS = {
  enable_2fa: true, // Mặc định bật 2FA cho Admin để bảo mật
  otp_expiry_minutes: 5,
  otp_length: 6,
  otp_resend_cooldown_seconds: 30,
  max_otp_attempts: 5
};

/** The stored settings (JSON text or object) merged over the defaults, so a missing key keeps its default */
function withDefaults(stored: any) {
  return {
    otp_settings: { ...DEFAULT_SETTINGS, ...(stored?.otp_settings || {}) },
    admin_otp_settings: { ...DEFAULT_ADMIN_SETTINGS, ...(stored?.admin_otp_settings || {}) }
  };
}

function parseStored(text: unknown): any | null {
  if (typeof text !== 'string' || !text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// ==================== READING ====================

/** The settings row of D1, or null when there is none yet (or the table does not exist yet: before migration 0013) */
async function readFromDatabase(db: any): Promise<any | null> {
  try {
    const [row] = await db
      .select({ value: app_settings.value })
      .from(app_settings)
      .where(eq(app_settings.key, GLOBAL_SETTINGS_KEY))
      .limit(1);
    return row ? parseStored(row.value) : null;
  } catch (error) {
    console.warn('[Settings] Could not read app_settings, using KV', error);
    return null;
  }
}

async function readFromKv(kv: any): Promise<any | null> {
  if (!kv) return null;
  try {
    return parseStored(await kv.get(GLOBAL_SETTINGS_KEY));
  } catch (error) {
    console.warn('[Settings] Could not read global_settings from KV', error);
    return null;
  }
}

/** The global settings: the D1 row, else the old KV entry, else the defaults */
export async function getGlobalSettingsImpl(kv?: any, db?: any) {
  const stored = (db ? await readFromDatabase(db) : null) ?? (await readFromKv(kv));
  return withDefaults(stored);
}

// ==================== SAVING ====================

/**
 * Saves a change (each group merged key by key, so changing one value keeps the others) in D1 and, as a copy for a
 * rolled-back backend, in KV. With a database, the D1 write must succeed; the KV copy may fail (logged).
 * Without a database (old callers, tests) only KV is written.
 */
export async function updateGlobalSettingsImpl(kv: any, newSettings: any, db?: any, staffId?: number | null) {
  if (!kv && !db) return null;
  const current: any = await getGlobalSettingsImpl(kv, db);
  const updated: any = { ...current };
  for (const group of Object.keys(newSettings || {})) {
    updated[group] = { ...(current[group] || {}), ...(newSettings[group] || {}) };
  }
  const text = JSON.stringify(updated);

  if (db) {
    const now = new Date().toISOString();
    const values = { value: text, updated_at: now, updated_by_staff_id: staffId ?? null };
    await db
      .insert(app_settings)
      .values({ key: GLOBAL_SETTINGS_KEY, ...values })
      .onConflictDoUpdate({ target: app_settings.key, set: values });
  }
  if (kv) {
    try {
      await kv.put(GLOBAL_SETTINGS_KEY, text);
    } catch (error) {
      if (!db) throw error;
      console.warn('[Settings] Saved in D1, but the KV copy failed', error);
    }
  }
  return updated;
}
