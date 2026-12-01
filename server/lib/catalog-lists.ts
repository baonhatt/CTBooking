import { asc, eq, inArray, sql } from 'drizzle-orm';
import * as schema from '../../shared/schema';

/*
 * The lists that used to be JSON text, as their own tables (migration 0006, QĐ 21–22):
 *   GENRES          - movies.genres            -> genres + movie_genres
 *   PACKAGE FEATURES - ticket_packages.features -> package_features
 *   BRANCH BANNERS  - branches.banner_images   -> branch_banners
 *   BANK ACCOUNT    - branches.settings.payment_config -> branch_payment_accounts
 * Every route reads and writes these lists through this file. The APIs keep their shapes (genres and features as lists
 * of text, banner_images as a list of urls, settings.payment_config as an object), so only the storage changed.
 */

/** Positive whole numbers, each once. */
function ids(values: number[]): number[] {
  return [...new Set(values.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
}

/** Trimmed, non-empty texts of a list (a JSON text, an array or a comma list), each once, in order. */
export function textList(value: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string' && value.trim()) {
    const text = value.trim();
    try {
      const parsed = JSON.parse(text);
      list = Array.isArray(parsed) ? parsed : [text];
    } catch {
      list = text.split(',');
    }
  }
  const out: string[] = [];
  for (const item of list) {
    const text = String(item ?? '').trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

// ==================== GENRES ====================

/** "Hành động" -> "hanh-dong" (lowercase, no accents, dashes). */
export function genreSlug(name: string): string {
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[đĐ]/g, 'd')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'the-loai'
  );
}

/** The genre names of each movie, in their order, keyed by movie id. */
export async function loadMovieGenres(db: any, movieIds: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const list = ids(movieIds);
  if (!list.length) return result;
  const rows = await db
    .select({ movie_id: schema.movie_genres.movie_id, name: schema.genres.name })
    .from(schema.movie_genres)
    .innerJoin(schema.genres, eq(schema.genres.id, schema.movie_genres.genre_id))
    .where(inArray(schema.movie_genres.movie_id, list))
    .orderBy(asc(schema.movie_genres.movie_id), asc(schema.movie_genres.position));
  for (const row of rows) {
    const movieId = Number(row.movie_id);
    result.set(movieId, [...(result.get(movieId) || []), String(row.name)]);
  }
  return result;
}

/** Adds `genres` (list of names) to movie rows that carry id. */
export async function withMovieGenres<T extends { id: number }>(db: any, rows: T[]): Promise<Array<T & { genres: string[] }>> {
  const genres = await loadMovieGenres(
    db,
    rows.map((row) => Number(row.id))
  );
  return rows.map((row) => ({ ...row, genres: genres.get(Number(row.id)) || [] }));
}

/**
 * The writes that give a movie these genres (names, in order). Unknown names become new genres first (by slug, so
 * "Hành động" and "hành động" are one genre). Runs its own reads; returns statements for one batch.
 */
export async function movieGenresStatements(db: any, movieId: number, names: string[]): Promise<any[]> {
  const now = new Date().toISOString();
  // One name per genre: names that give the same slug ("Hành động" / "HÀNH ĐỘNG") are one genre, the first spelling kept
  const wanted = textList(names).filter(
    (name, index, list) => list.findIndex((other) => genreSlug(other) === genreSlug(name)) === index
  );
  const statements: any[] = [];
  const slugs = wanted.map(genreSlug);
  const existing = slugs.length
    ? await db.select({ id: schema.genres.id, slug: schema.genres.slug }).from(schema.genres).where(inArray(schema.genres.slug, slugs))
    : [];
  const known = new Set(existing.map((row: any) => String(row.slug)));
  wanted.forEach((name, index) => {
    if (!known.has(slugs[index])) {
      statements.push(db.insert(schema.genres).values({ name, slug: slugs[index], created_at: now, updated_at: now }).onConflictDoNothing());
      known.add(slugs[index]);
    }
  });
  statements.push(db.delete(schema.movie_genres).where(eq(schema.movie_genres.movie_id, movieId)));
  wanted.forEach((_name, index) => {
    // The genre id is looked up by slug inside the batch, so a genre created just above is found too
    statements.push(
      db.insert(schema.movie_genres).select(
        sql`SELECT ${movieId}, ${schema.genres.id}, ${index}, ${now}, ${now} FROM ${schema.genres} WHERE ${schema.genres.slug} = ${slugs[index]}`
      )
    );
  });
  return statements;
}

// ==================== PACKAGE FEATURES ====================

/** The feature lines of each package, in order, keyed by package id. */
export async function loadPackageFeatures(db: any, packageIds: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const list = ids(packageIds);
  if (!list.length) return result;
  const rows = await db
    .select({ package_id: schema.package_features.package_id, content: schema.package_features.content })
    .from(schema.package_features)
    .where(inArray(schema.package_features.package_id, list))
    .orderBy(asc(schema.package_features.package_id), asc(schema.package_features.position));
  for (const row of rows) {
    const packageId = Number(row.package_id);
    result.set(packageId, [...(result.get(packageId) || []), String(row.content)]);
  }
  return result;
}

/** Adds `features` (list of lines) to package rows that carry id. */
export async function withPackageFeatures<T extends { id: number }>(db: any, rows: T[]): Promise<Array<T & { features: string[] }>> {
  const features = await loadPackageFeatures(
    db,
    rows.map((row) => Number(row.id))
  );
  return rows.map((row) => ({ ...row, features: features.get(Number(row.id)) || [] }));
}

/** The writes that give a package these feature lines (in order). */
export function packageFeaturesStatements(db: any, packageId: number, lines: string[]): any[] {
  const now = new Date().toISOString();
  const wanted = textList(lines);
  const statements: any[] = [db.delete(schema.package_features).where(eq(schema.package_features.package_id, packageId))];
  if (wanted.length) {
    statements.push(
      db
        .insert(schema.package_features)
        .values(wanted.map((content, position) => ({ package_id: packageId, position, content, created_at: now, updated_at: now })))
    );
  }
  return statements;
}

// ==================== BRANCH BANNERS ====================

/** The banner image urls of each branch, in order, keyed by branch id. */
export async function loadBranchBanners(db: any, branchIds: number[]): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  const list = ids(branchIds);
  if (!list.length) return result;
  const rows = await db
    .select({ branch_id: schema.branch_banners.branch_id, image_url: schema.branch_banners.image_url })
    .from(schema.branch_banners)
    .where(inArray(schema.branch_banners.branch_id, list))
    .orderBy(asc(schema.branch_banners.branch_id), asc(schema.branch_banners.position));
  for (const row of rows) {
    const branchId = Number(row.branch_id);
    result.set(branchId, [...(result.get(branchId) || []), String(row.image_url)]);
  }
  return result;
}

/** The writes that give a branch these banner urls (in order). */
export function branchBannersStatements(db: any, branchId: number, urls: string[]): any[] {
  const now = new Date().toISOString();
  const wanted = textList(urls);
  const statements: any[] = [db.delete(schema.branch_banners).where(eq(schema.branch_banners.branch_id, branchId))];
  if (wanted.length) {
    statements.push(
      db
        .insert(schema.branch_banners)
        .values(wanted.map((image_url, position) => ({ branch_id: branchId, position, image_url, created_at: now, updated_at: now })))
    );
  }
  return statements;
}

// ==================== BANK ACCOUNT OF A BRANCH ====================

/** The bank account fields the admin form, the QR page and the SePay check use. */
export type PaymentConfig = {
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
};

const PAYMENT_FIELDS: Array<keyof PaymentConfig> = ['bank_code', 'bank_name', 'account_number', 'account_name'];

/** The bank account of each branch, keyed by branch id (branches without one are absent). */
export async function loadBranchPaymentAccounts(db: any, branchIds: number[]): Promise<Map<number, PaymentConfig>> {
  const result = new Map<number, PaymentConfig>();
  const list = ids(branchIds);
  if (!list.length) return result;
  const rows = await db
    .select()
    .from(schema.branch_payment_accounts)
    .where(inArray(schema.branch_payment_accounts.branch_id, list));
  for (const row of rows) {
    result.set(Number(row.branch_id), {
      bank_code: row.bank_code || '',
      bank_name: row.bank_name || '',
      account_number: row.account_number || '',
      account_name: row.account_name || ''
    });
  }
  return result;
}

/** The bank account part of a settings object or JSON text, or undefined when it holds none. */
export function paymentConfigOf(settings: unknown): PaymentConfig | undefined {
  let parsed: any = settings;
  if (typeof settings === 'string') {
    try {
      parsed = JSON.parse(settings);
    } catch {
      return undefined;
    }
  }
  const config = parsed && typeof parsed === 'object' ? parsed.payment_config : undefined;
  if (!config || typeof config !== 'object') return undefined;
  const out = {} as PaymentConfig;
  for (const field of PAYMENT_FIELDS) out[field] = String(config[field] ?? '').trim();
  return out;
}

/** The settings JSON text without its bank account part (the account lives in branch_payment_accounts). */
export function settingsWithoutPayment(settings: unknown): string | null {
  if (settings === null || settings === undefined || settings === '') return null;
  let parsed: any = settings;
  if (typeof settings === 'string') {
    try {
      parsed = JSON.parse(settings);
    } catch {
      return String(settings);
    }
  }
  if (!parsed || typeof parsed !== 'object') return JSON.stringify(parsed);
  const { payment_config: _payment, ...rest } = parsed;
  return JSON.stringify(rest);
}

/** The settings JSON text with the branch's bank account put back as payment_config (the shape the screens read). */
export function settingsWithPayment(settings: unknown, account: PaymentConfig | undefined): string | null {
  let parsed: any = {};
  if (typeof settings === 'string' && settings.trim()) {
    try {
      parsed = JSON.parse(settings);
    } catch {
      parsed = {};
    }
  } else if (settings && typeof settings === 'object') parsed = settings;
  const { payment_config: _old, ...rest } = parsed || {};
  if (!account && !Object.keys(rest).length && settings == null) return null;
  return JSON.stringify(account ? { ...rest, payment_config: account } : rest);
}

/**
 * The write that gives a branch this bank account (insert or replace the one row of the branch). An account with every
 * field empty is no account: the branch has no row (B28: touching the empty form used to write an empty row).
 */
export function branchPaymentAccountStatement(db: any, branchId: number, account: PaymentConfig) {
  if (PAYMENT_FIELDS.every((field) => !account[field])) {
    return db.delete(schema.branch_payment_accounts).where(eq(schema.branch_payment_accounts.branch_id, branchId));
  }
  const now = new Date().toISOString();
  return db
    .insert(schema.branch_payment_accounts)
    .values({ branch_id: branchId, ...account, created_at: now, updated_at: now })
    .onConflictDoUpdate({
      target: schema.branch_payment_accounts.branch_id,
      set: { ...account, updated_at: now }
    });
}

/** Adds the stored banners (banner_images as JSON text) and bank account (inside settings) to branch rows. */
export async function withBranchLists<T extends { id: number; settings?: any }>(
  db: any,
  rows: T[]
): Promise<Array<T & { banner_images: string; settings: string | null }>> {
  const branchIds = rows.map((row) => Number(row.id));
  const banners = await loadBranchBanners(db, branchIds);
  const accounts = await loadBranchPaymentAccounts(db, branchIds);
  return rows.map((row) => ({
    ...row,
    banner_images: JSON.stringify(banners.get(Number(row.id)) || []),
    settings: settingsWithPayment(row.settings, accounts.get(Number(row.id)))
  }));
}

