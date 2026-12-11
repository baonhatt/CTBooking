import { eq, desc, asc, count, and, sql, isNull, isNotNull, gte, inArray } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds, type SearchMatch } from '../../lib/text-search';
import { formatDateForDb } from '../../lib/date-utils';
import { logAuditAction } from '../../lib/audit-logger';
import { buildAuditPayload } from '../../lib/audit-utils';
import { branchUsage, runBatch, sqlCountServedAt } from '../../lib/catalog-scope';
import { badRequest, isUniqueViolation } from '../../lib/db-errors';
import { normalizeTicketExpiryDays } from '../../lib/ticket-expiry';
import { contactPhoneError } from '../../../shared/phone';
import {
  branchBannersStatements,
  branchPaymentAccountStatement,
  paymentConfigOf,
  settingsWithoutPayment,
  textList,
  withBranchLists
} from '../../lib/catalog-lists';

/** The answer to a branch code another branch already has (deleted branches keep their code too). */
function duplicateBranchCodeError(code: unknown) {
  return badRequest(`Mã chi nhánh "${String(code ?? '')}" đã được chi nhánh khác sử dụng, vui lòng chọn mã khác`);
}

/**
 * Refuses a code another branch has, before anything is written (making a branch the default first takes the flag off
 * the old default, which must not happen for a save that then fails). The UNIQUE constraint still guards two saves at once.
 */
async function assertBranchCodeFree(anyDb: any, branchesTable: any, code: unknown, exceptId?: number) {
  if (code === undefined || code === null || code === '') return;
  const taken = await anyDb.query.branches.findFirst({ where: eq(branchesTable.code, String(code)) });
  if (taken && Number(taken.id) !== Number(exceptId)) throw duplicateBranchCodeError(code);
}

// ==================== WHAT A BRANCH EDITOR WHO IS NOT THE SUPER ADMIN MAY CHANGE ====================
// Staff with branches:edit (Quản trị chi nhánh) change the display details of their own branches only. The server does
// not trust the other fields from the client: they are ignored (the admin form sends every field, so this is not an
// error), and the settings are never replaced by the client's: only the display keys below are copied onto the stored
// settings. The code, default flag, hidden / open state, bank account, ticket validity and legal details stay as stored.

/** Settings keys a branch editor may change: text keys and on/off keys */
const DISPLAY_SETTINGS_TEXT_KEYS = ['hotline', 'map_query', 'map_coords', 'description'];
const DISPLAY_SETTINGS_SWITCH_KEYS = ['show_zalo_button', 'show_phone_button'];

/** Branch columns a branch editor may change */
const DISPLAY_COLUMNS = ['name', 'address', 'phone', 'email'] as const;

/** A settings value read safely: an object, or {} for anything else (empty, 'null', broken JSON, a list) */
export function parseBranchSettings(settings: unknown): Record<string, any> {
  let parsed: unknown = settings;
  if (typeof settings === 'string') {
    try {
      parsed = JSON.parse(settings);
    } catch {
      return {};
    }
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { ...(parsed as Record<string, any>) } : {};
}

/**
 * The stored settings with the display keys of `sent` copied onto them (sent may be anything; a key of the wrong type is
 * ignored). Every other key keeps its stored value.
 */
export function mergeDisplaySettings(stored: unknown, sent: unknown): string {
  const merged = parseBranchSettings(stored);
  const incoming = parseBranchSettings(sent);
  for (const key of DISPLAY_SETTINGS_TEXT_KEYS) {
    if (typeof incoming[key] === 'string') merged[key] = incoming[key];
  }
  for (const key of DISPLAY_SETTINGS_SWITCH_KEYS) {
    if (typeof incoming[key] === 'boolean') merged[key] = incoming[key];
  }
  const { payment_config: _account, ...withoutAccount } = merged;
  return JSON.stringify(withoutAccount);
}

/** What a branch editor's save may write: the display columns, the banners and the merged settings. Nothing else. */
export function displayOnlyBranchArgs(
  existing: { settings?: unknown },
  args: Record<string, any>
): { name?: string; address?: string; phone?: string; email?: string; banner_images?: string; settings?: string } {
  const allowed: Record<string, any> = {};
  for (const column of DISPLAY_COLUMNS) {
    if (typeof args[column] === 'string') allowed[column] = args[column];
  }
  if (typeof allowed.name === 'string' && !allowed.name.trim()) delete allowed.name; // a branch keeps a name
  if (args.banner_images !== undefined) allowed.banner_images = args.banner_images;
  if (args.settings !== undefined) allowed.settings = mergeDisplaySettings(existing.settings, args.settings);
  return allowed;
}

/** Settings as the Super Admin saves them: no bank account (its own table) and a valid ticket validity when one is set. */
function cleanBranchSettings(settings: unknown): string | null {
  const text = settingsWithoutPayment(settings);
  if (text === null) return null;
  const parsed = parseBranchSettings(text);
  if (parsed.ticket_expiry_days === undefined) return text;
  parsed.ticket_expiry_days = normalizeTicketExpiryDays(parsed.ticket_expiry_days);
  return JSON.stringify(parsed);
}
export async function listBranchesImpl(
  anyDb: any,
  tables: { branches: any; movies: any; ticket_packages: any; bookings: any },
  args: {
    page: number;
    pageSize: number;
    q: string;
    includeInactive?: boolean;
    onlyOpen?: boolean;
    /** 'active' / 'inactive' (deleted branches never); anything else = as includeInactive says */
    status?: string;
    /** 'open' / 'closed' (is_open, customers can book or not); anything else = both */
    open?: string;
    /** Column title clicked last (BRANCH_SORTS); unknown = default branch first, then oldest */
    sort?: string;
    dir?: string;
    /** No longer used: the unused ticket codes are read on demand (listBranchUnusedCodesImpl). Kept so old callers compile. */
    codesForBranchIds?: number[] | null;
    /** The staff member's branches (null = Super Admin, every branch) */
    restrictToBranchIds?: number[] | null;
  }
) {
  const { page, pageSize, includeInactive = false, onlyOpen = false, sort, dir } = args;
  const q = String(args.q || '').trim();
  const restrictToBranchIds = args.restrictToBranchIds ?? null;
  // The list's "Trạng thái" select; without it, includeInactive decides as before (old callers)
  const status = args.status === 'active' || args.status === 'inactive' ? args.status : includeInactive ? '' : 'active';

  let whereCondition: any = isNull(tables.branches.deleted_at);
  if (status) whereCondition = and(whereCondition, eq(tables.branches.is_active, status === 'active'));

  // Staff of some branches see only their own branches
  if (restrictToBranchIds) {
    const scopeCondition = restrictToBranchIds.length ? inArray(tables.branches.id, restrictToBranchIds) : sql`1 = 0`;
    whereCondition = and(whereCondition, scopeCondition);
  }

  if (onlyOpen || args.open === 'open') whereCondition = and(whereCondition, eq(tables.branches.is_open, true));
  if (args.open === 'closed' && !onlyOpen) whereCondition = and(whereCondition, eq(tables.branches.is_open, false));

  // The code is plain ASCII; the name and address may carry accents. Read among the branches the filters keep.
  const match = await matchingIds(
    anyDb,
    {
      from: tables.branches,
      id: tables.branches.id,
      text: [tables.branches.name, tables.branches.address],
      plain: [tables.branches.code],
      where: whereCondition
    },
    q
  );
  const searchCondition = matchCondition(tables.branches.id, match);
  if (searchCondition) whereCondition = and(whereCondition, searchCondition);

  // A click on a column title sorts by it; ties (and no click) keep the default branch first, then the oldest
  const BRANCH_SORTS: Record<string, any> = { name: tables.branches.name, code: tables.branches.code };
  const sortColumn = BRANCH_SORTS[String(sort || '')];
  // No click: branches matching the search text as typed come first, like a web search
  const sortOrder = sortColumn ? [dir === 'desc' ? desc(sortColumn) : asc(sortColumn)] : idsRankOrder(tables.branches.id, match);

  const [totalResArray, branchList] = await Promise.all([
    anyDb.select({ count: count() }).from(tables.branches).where(whereCondition),
    anyDb
      .select()
      .from(tables.branches)
      .where(whereCondition)
      .orderBy(...sortOrder, desc(tables.branches.is_default), asc(tables.branches.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
  ]);

  const totalResult = totalResArray[0];
  const branches = branchList;
  const total = totalResult ? Number(totalResult.count) : 0;

  if (branches.length === 0) {
    return {
      items: [],
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize)
    };
  }

  const branchIds = branches.map((b: any) => b.id);
  const now = new Date();
  const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);
  const fifteenMinutesAgoStr = formatDateForDb(fifteenMinutesAgo);

  // Tối ưu hóa triệt để: Gom 6N queries riêng lẻ thành 3 truy vấn batch GROUP BY
  // (the unused ticket codes are read on demand, when the close-branch dialog opens)
  // The outer branch row, written out in full: drizzle prints a column of the single table of a select without its
  // table name, and inside the sub-select a bare "id" would mean the movie's / package's own id
  const outerBranchId = sql.raw('"branches"."id"');
  // Paid orders not used yet
  const unusedPaidSql = sql`${tables.bookings.payment_status} = 'paid' AND ${tables.bookings.checked_in_at} IS NULL`;
  const [catalogStats, bookingStats] = await Promise.all([
    // 1-2. Active movies and packages each branch shows, the same rule as the customer site (server/lib/catalog-scope.ts)
    anyDb
      .select({
        branch_id: tables.branches.id,
        movie_count: sqlCountServedAt('movie', outerBranchId),
        package_count: sqlCountServedAt('package', outerBranchId)
      })
      .from(tables.branches)
      .where(inArray(tables.branches.id, branchIds)),

    // 3. Tổng hợp toàn bộ số liệu booking trong 1 truy vấn duy nhất
    anyDb
      .select({
        branch_id: tables.bookings.branch_id,
        booking_count: count(),
        pending_bookings_count: sql<number>`SUM(CASE WHEN ${tables.bookings.payment_status} = 'pending' AND ${tables.bookings.created_at} >= ${fifteenMinutesAgoStr} THEN 1 ELSE 0 END)`,
        paid_unused_count: sql<number>`SUM(CASE WHEN ${unusedPaidSql} THEN 1 ELSE 0 END)`
      })
      .from(tables.bookings)
      .where(inArray(tables.bookings.branch_id, branchIds))
      .groupBy(tables.bookings.branch_id)
  ]);

  const movieMap = new Map<number, number>(catalogStats.map((r: any) => [r.branch_id, Number(r.movie_count || 0)]));
  const packageMap = new Map<number, number>(catalogStats.map((r: any) => [r.branch_id, Number(r.package_count || 0)]));
  const bookingMap = new Map<number, any>(bookingStats.map((r: any) => [r.branch_id, r]));

  const itemsWithStats = (await withBranchLists(anyDb, branches)).map((branch: any) => {
    const bStat = bookingMap.get(branch.id);
    return {
      ...branch,
      movie_count: movieMap.get(branch.id) || 0,
      package_count: packageMap.get(branch.id) || 0,
      booking_count: Number(bStat?.booking_count || 0),
      pending_bookings_count: Number(bStat?.pending_bookings_count || 0),
      paid_unused_count: Number(bStat?.paid_unused_count || 0)
    };
  });

  return {
    items: itemsWithStats,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize)
  };
}

export async function listBranchOptionsImpl(
  anyDb: any,
  tables: { branches: any },
  args?: { includeInactive?: boolean; onlyOpen?: boolean; restrictToBranchIds?: number[] | null }
) {
  const { includeInactive = false, onlyOpen = false, restrictToBranchIds = null } = args || {};

  let whereCondition = includeInactive
    ? isNull(tables.branches.deleted_at)
    : and(eq(tables.branches.is_active, true), isNull(tables.branches.deleted_at));

  if (onlyOpen) {
    const openCondition = eq(tables.branches.is_open, true);
    whereCondition = whereCondition ? and(whereCondition, openCondition) : openCondition;
  }

  // Filter to only branches the staff can access
  if (restrictToBranchIds !== null && restrictToBranchIds !== undefined) {
    if (restrictToBranchIds.length === 0) {
      return { items: [] };
    }
    const branchFilter = inArray(tables.branches.id, restrictToBranchIds);
    whereCondition = whereCondition ? and(whereCondition, branchFilter) : branchFilter;
  }

  const branches = await anyDb
    .select({
      branch_id: tables.branches.id,
      id: tables.branches.id,
      name: tables.branches.name,
      code: tables.branches.code,
      address: tables.branches.address,
      phone: tables.branches.phone,
      email: tables.branches.email,
      is_default: tables.branches.is_default,
      is_open: tables.branches.is_open,
      is_active: tables.branches.is_active,
      settings: tables.branches.settings
    })
    .from(tables.branches)
    .where(whereCondition)
    .orderBy(desc(tables.branches.is_default), asc(tables.branches.name));

  // Banners and bank account come from their tables (branch_banners, branch_payment_accounts)
  return {
    items: await withBranchLists(anyDb, branches)
  };
}

/** The most unused ticket codes the close-branch dialog lists for one branch. */
export const UNUSED_CODES_LIMIT = 50;

/**
 * Paid tickets of one branch that were never used, for the close-branch warning: their booking codes (newest first,
 * at most UNUSED_CODES_LIMIT) and how many there are in all.
 */
export async function listBranchUnusedCodesImpl(
  anyDb: any,
  tables: { bookings: any },
  branchId: number,
  limit: number = UNUSED_CODES_LIMIT
) {
  const bookings = tables.bookings;
  const unusedPaid = and(
    eq(bookings.branch_id, branchId),
    eq(bookings.payment_status, 'paid'),
    isNull(bookings.checked_in_at)
  );
  const [rows, [countRow]] = await Promise.all([
    anyDb
      .select({ code: bookings.booking_code })
      .from(bookings)
      .where(and(unusedPaid, isNotNull(bookings.booking_code)))
      .orderBy(desc(bookings.id))
      .limit(limit),
    anyDb.select({ count: count() }).from(bookings).where(unusedPaid)
  ]);
  return { codes: rows.map((row: any) => row.code as string), total: Number(countRow?.count || 0) };
}

/** Branch choices of the admin screens: only the fields the pickers and filters read. */
export async function listAdminBranchOptionsImpl(
  anyDb: any,
  tables: { branches: any },
  args?: { includeInactive?: boolean; onlyOpen?: boolean; restrictToBranchIds?: number[] | null }
) {
  const { includeInactive = false, onlyOpen = false, restrictToBranchIds = null } = args || {};
  const conditions: any[] = [isNull(tables.branches.deleted_at)];
  if (!includeInactive) conditions.push(eq(tables.branches.is_active, true));
  if (onlyOpen) conditions.push(eq(tables.branches.is_open, true));
  if (restrictToBranchIds) {
    if (restrictToBranchIds.length === 0) return { items: [] };
    conditions.push(inArray(tables.branches.id, restrictToBranchIds));
  }

  const items = await anyDb
    .select({
      id: tables.branches.id,
      name: tables.branches.name,
      code: tables.branches.code,
      address: tables.branches.address,
      is_default: tables.branches.is_default,
      is_open: tables.branches.is_open,
      is_active: tables.branches.is_active
    })
    .from(tables.branches)
    .where(and(...conditions))
    .orderBy(desc(tables.branches.is_default), asc(tables.branches.name));

  return { items };
}

export async function getBranchImpl(anyDb: any, tables: { branches: any; auditLogs: any }, id: number) {
  const [item] = await anyDb.select().from(tables.branches).where(eq(tables.branches.id, id)).limit(1);
  if (!item) return null;

  // Get tracking data from audit logs
  const [createLog] = await anyDb
    .select()
    .from(tables.auditLogs)
    .where(
      and(
        eq(tables.auditLogs.entityType, 'branch'),
        eq(tables.auditLogs.entityId, String(id)),
        eq(tables.auditLogs.action, 'create')
      )
    )
    .orderBy(tables.auditLogs.createdAt)
    .limit(1);

  const [updateLog] = await anyDb
    .select()
    .from(tables.auditLogs)
    .where(
      and(
        eq(tables.auditLogs.entityType, 'branch'),
        eq(tables.auditLogs.entityId, String(id)),
        eq(tables.auditLogs.action, 'update')
      )
    )
    .orderBy(desc(tables.auditLogs.createdAt))
    .limit(1);

  const [withLists] = await withBranchLists(anyDb, [item]);
  return {
    ...withLists,
    created_by_staff_name: createLog?.staffFullname || null,
    updated_by_staff_name: updateLog?.staffFullname || null
  };
}

export async function getDefaultBranchImpl(anyDb: any, tables: { branches: any }) {
  const [item] = await anyDb
    .select()
    .from(tables.branches)
    .where(
      and(
        eq(tables.branches.is_default, true),
        eq(tables.branches.is_active, true),
        eq(tables.branches.is_open, true),
        isNull(tables.branches.deleted_at)
      )
    )
    .limit(1);
  if (!item) return null;
  const [withLists] = await withBranchLists(anyDb, [item]);
  return withLists;
}

/**
 * The writes that store a branch's banners and bank account in their tables: banners only when sent, the bank account
 * only when the settings sent hold a payment_config (settings without one leave the account as it is).
 */
function branchListStatements(anyDb: any, branchId: number, bannerImages: unknown, settings: unknown): any[] {
  const statements: any[] = [];
  if (bannerImages !== undefined) statements.push(...branchBannersStatements(anyDb, branchId, textList(bannerImages)));
  const account = settings !== undefined ? paymentConfigOf(settings) : undefined;
  if (account) statements.push(branchPaymentAccountStatement(anyDb, branchId, account));
  return statements;
}

/** The message when a change would leave the default branch hidden (QĐ 18, A6): the default must stay active. */
export const DEFAULT_BRANCH_HIDDEN_MESSAGE =
  'Chi nhánh mặc định không ngừng hoạt động được. Hãy đặt chi nhánh khác làm mặc định trước.';

/** A 400 error for a default branch that would be hidden. */
function defaultBranchHiddenError() {
  const err: any = new Error(DEFAULT_BRANCH_HIDDEN_MESSAGE);
  err.statusCode = 400;
  return err;
}

/** An error with the HTTP status the routes answer with (400 refused change, 404 no such branch). */
function branchError(message: string, statusCode: 400 | 404) {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * Refuses a branch phone or settings hotline that breaks the contact-number rule (shared/phone.ts) with a 400.
 * On an edit only a number that changes is checked, so an older stored value never blocks an unrelated save.
 */
function assertContactNumbers(phone: unknown, settings: unknown, existing?: { phone?: unknown; settings?: unknown }) {
  const phoneChanged = phone !== undefined && phone !== null && String(phone) !== String(existing?.phone ?? '');
  const phoneProblem = phoneChanged ? contactPhoneError(phone) : '';
  if (phoneProblem) throw branchError(`Số điện thoại chi nhánh: ${phoneProblem}`, 400);
  if (settings === undefined || settings === null) return;
  const hotline = String(parseBranchSettings(settings).hotline ?? '');
  const oldHotline = String(parseBranchSettings(existing?.settings).hotline ?? '');
  const hotlineProblem = hotline !== oldHotline || !existing ? contactPhoneError(hotline) : '';
  if (hotlineProblem) throw branchError(`Hotline hỗ trợ: ${hotlineProblem}`, 400);
}

/** How far back an unpaid order still counts as a customer paying right now (the payment window is 10 minutes) */
const PAYING_NOW_MINUTES = 15;

/**
 * Refuses (400) closing or hiding a branch while customers are paying there: orders still pending that were placed in
 * the last 15 minutes. Closing and hiding both stop new orders, so they share this check (B4: hiding had none).
 */
async function assertNoOneIsPaying(anyDb: any, bookings: any, branchId: number, change: 'close' | 'hide', now: Date) {
  const since = new Date(now.getTime() - PAYING_NOW_MINUTES * 60 * 1000);
  const [pending] = await anyDb
    .select({ count: count() })
    .from(bookings)
    .where(and(eq(bookings.branch_id, branchId), eq(bookings.payment_status, 'pending'), gte(bookings.created_at, formatDateForDb(since))));
  const paying = Number(pending?.count || 0);
  if (paying > 0) {
    throw branchError(
      `Chưa ${change === 'close' ? 'đóng cửa' : 'ngừng hoạt động'} được: còn ${paying} đơn đang chờ khách thanh toán. Hãy thử lại sau ít phút.`,
      400
    );
  }
}

export async function createBranchImpl(
  anyDb: any,
  tables: { branches: any; auditLogs: any },
  args: {
    name: string;
    code: string;
    address?: string;
    phone?: string;
    email?: string;
    is_default?: boolean;
    is_active?: boolean;
    is_open?: boolean;
    banner_images?: string;
    settings?: string;
  },
  staffInfo?: { id: number; email: string; fullname: string },
  options: { superAdmin?: boolean } = { superAdmin: true }
) {
  const { name, address, phone, email, is_default, is_active, is_open, banner_images, settings } = args;
  const code = String(args.code ?? '').trim();
  // The router lets only the Super Admin create a branch; even so, nobody else sets the default flag or the bank account
  const creatorIsSuperAdmin = options.superAdmin !== false;
  const now = new Date();

  // Check if this is the first branch
  const [existingCount] = await anyDb
    .select({ count: count() })
    .from(tables.branches)
    .where(isNull(tables.branches.deleted_at));
  const finalIsDefault = existingCount?.count === 0 ? true : creatorIsSuperAdmin && is_default === true;
  // The default branch is always active (customers without a branch are served by it)
  if (finalIsDefault && is_active === false) throw defaultBranchHiddenError();
  assertContactNumbers(phone, settings);
  await assertBranchCodeFree(anyDb, tables.branches, code);

  let inserted: any;
  try {
    inserted = await anyDb
      .insert(tables.branches)
      .values({
        name,
        code,
        address: address || null,
        phone: phone || null,
        email: email || null,
        is_default: false,
        is_active: is_active ?? true,
        is_open: is_open ?? true,
        settings: cleanBranchSettings(settings),
        created_at: formatDateForDb(now),
        updated_at: formatDateForDb(now)
      })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err, 'branches.code')) throw duplicateBranchCodeError(code);
    throw err;
  }

  const created = Array.isArray(inserted) ? inserted[0] : inserted;
  if (!created) throw new Error('Không tạo được chi nhánh');

  // Only once the new branch exists does it take the default flag from the old default (both in one batch)
  if (finalIsDefault) {
    await runBatch(anyDb, [
      anyDb
        .update(tables.branches)
        .set({ is_default: false, updated_at: formatDateForDb(now) })
        .where(and(eq(tables.branches.is_default, true), sql`${tables.branches.id} <> ${created.id}`)),
      anyDb.update(tables.branches).set({ is_default: true }).where(eq(tables.branches.id, created.id))
    ]);
    created.is_default = true;
  }
  await runBatch(anyDb, branchListStatements(anyDb, created.id, banner_images ?? [], creatorIsSuperAdmin ? settings : undefined));
  const [item] = await withBranchLists(anyDb, [created]);

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'create',
      'branch',
      item.id,
      `Tạo chi nhánh: ${name} (${code})`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname
    );
  }

  return { item };
}

export async function updateBranchImpl(
  anyDb: any,
  tables: { branches: any; auditLogs: any; bookings: any },
  id: number,
  args: {
    name?: string;
    code?: string;
    address?: string;
    phone?: string;
    email?: string;
    is_default?: boolean;
    is_active?: boolean;
    is_open?: boolean;
    banner_images?: string;
    settings?: string;
  },
  staffInfo?: { id: number; email: string; fullname: string },
  options: { superAdmin?: boolean } = { superAdmin: true }
) {
  const existing = await anyDb.query.branches.findFirst({ where: eq(tables.branches.id, id) });
  if (!existing) {
    return null;
  }

  // Staff who are not the Super Admin write the display details only; every other field sent is ignored and the settings
  // are merged onto the stored ones (displayOnlyBranchArgs), so a hand-made request cannot change what is locked
  const editorIsSuperAdmin = options.superAdmin !== false;
  const input: Record<string, any> = editorIsSuperAdmin ? args : displayOnlyBranchArgs(existing, args);

  const { name, address, phone, email, is_default, is_active, is_open, banner_images, settings } = input;
  const code = input.code === undefined ? undefined : String(input.code).trim();
  const now = new Date();
  const data: any = { updated_at: formatDateForDb(now) };

  // The default branch is always active: it cannot be hidden, and a hidden branch cannot become the default
  const willBeDefault = is_default === true || Boolean(existing.is_default);
  const willBeActive = is_active !== undefined ? Boolean(is_active) : Boolean(existing.is_active);
  if (willBeDefault && !willBeActive) throw defaultBranchHiddenError();
  assertContactNumbers(phone, settings, existing);

  if (name !== undefined) data.name = name;
  if (code !== undefined) data.code = code;
  if (address !== undefined) data.address = address;
  if (phone !== undefined) data.phone = phone;
  if (email !== undefined) data.email = email;
  if (is_active !== undefined) {
    if (is_active === false && existing.is_active) await assertNoOneIsPaying(anyDb, tables.bookings, id, 'hide', now);
    data.is_active = is_active;
  }
  if (is_open !== undefined) {
    if (is_open === false) {
      if (existing.is_default) {
        throw branchError('Chi nhánh mặc định không đóng cửa được. Hãy đặt chi nhánh khác làm mặc định trước.', 400);
      }
      if (existing.is_open) await assertNoOneIsPaying(anyDb, tables.bookings, id, 'close', now);
    }
    data.is_open = is_open;
  }
  if (settings !== undefined) data.settings = editorIsSuperAdmin ? cleanBranchSettings(settings) : settings;

  if (code !== undefined) await assertBranchCodeFree(anyDb, tables.branches, code, id);
  const takesDefault = is_default !== undefined && is_default === true;
  if (takesDefault) data.is_default = true;

  // The row, its banners and its bank account change together; the old default loses its flag in the same batch,
  // so a save that fails never leaves the site without a default branch
  const [existingWithLists] = await withBranchLists(anyDb, [existing]);
  try {
    await runBatch(anyDb, [
      ...(takesDefault
        ? [
            anyDb
              .update(tables.branches)
              .set({ is_default: false, updated_at: formatDateForDb(now) })
              .where(and(eq(tables.branches.is_default, true), sql`${tables.branches.id} <> ${id}`))
          ]
        : []),
      anyDb.update(tables.branches).set(data).where(eq(tables.branches.id, id)),
      // The bank account is written only by the Super Admin
      ...branchListStatements(anyDb, id, banner_images, editorIsSuperAdmin ? settings : undefined)
    ]);
  } catch (err) {
    if (isUniqueViolation(err, 'branches.code')) throw duplicateBranchCodeError(code);
    throw err;
  }
  const updated = await anyDb.query.branches.findFirst({ where: eq(tables.branches.id, id) });
  if (!updated) return null;
  const [item] = await withBranchLists(anyDb, [updated]);

  const auditOld = buildAuditPayload(existingWithLists);
  const auditNew = buildAuditPayload(item);

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'branch',
      id,
      `Cập nhật chi nhánh: ${item.name} (${item.code})`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return item;
}

export async function deleteBranchImpl(
  anyDb: any,
  tables: { branches: any; movies: any; ticket_packages: any; bookings: any; staff_branches: any; auditLogs: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const existing = await anyDb.query.branches.findFirst({
    where: eq(tables.branches.id, id)
  });

  if (!existing) return null;

  if (existing.is_default) {
    throw branchError('Không xóa được chi nhánh mặc định', 400);
  }

  // Movies, packages, vouchers, posts and media still linked to the branch (records of every branch do not count:
  // they simply stop showing there). The admin first takes the branch off them.
  const usage = await branchUsage(anyDb, id);
  const linked = [
    usage.movies ? `${usage.movies} phim` : '',
    usage.packages ? `${usage.packages} gói vé` : '',
    usage.vouchers ? `${usage.vouchers} voucher` : '',
    usage.posts ? `${usage.posts} bài viết` : '',
    usage.media ? `${usage.media} ảnh/video` : ''
  ].filter(Boolean);
  if (linked.length > 0) {
    throw branchError(
      `Không xóa được chi nhánh vì còn ${linked.join(', ')} gắn với chi nhánh này. Hãy bỏ chi nhánh khỏi các mục đó trước.`,
      400
    );
  }

  const [bookings] = await anyDb
    .select({ count: count() })
    .from(tables.bookings)
    .where(eq(tables.bookings.branch_id, id));

  if (bookings?.count > 0) {
    throw branchError(`Không xóa được chi nhánh vì có ${bookings.count} đơn trong lịch sử`, 400);
  }

  // Check if any staff is assigned to this branch
  const [staffCount] = await anyDb
    .select({ count: count() })
    .from(tables.staff_branches)
    .where(eq(tables.staff_branches.branchId, id));

  if (staffCount?.count > 0) {
    throw new Error(`Không xóa được chi nhánh vì có ${staffCount.count} nhân viên đang phụ trách chi nhánh này`);
  }

  const deletionTimestamp = new Date().toISOString();

  // Soft delete by setting is_active = false and deleted_at
  await anyDb
    .update(tables.branches)
    .set({ is_active: false, deleted_at: deletionTimestamp, deleted_by_staff_id: staffInfo?.id })
    .where(eq(tables.branches.id, id));

  const auditOld = buildAuditPayload(existing);
  const auditNew = buildAuditPayload({
    ...existing,
    is_active: false,
    deleted_at: deletionTimestamp,
    deleted_by_staff_id: staffInfo?.id
  });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'delete',
      'branch',
      id,
      `Xóa chi nhánh: ${existing.name} (${existing.code})`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return { ok: true };
}

export async function restoreBranchImpl(
  anyDb: any,
  tables: { branches: any; auditLogs: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const existing = await anyDb.query.branches.findFirst({
    where: eq(tables.branches.id, id)
  });

  if (!existing) {
    const err: any = new Error('Không tìm thấy chi nhánh');
    err.statusCode = 404;
    throw err;
  }

  // Restore by setting is_active = true and deleted_at = null
  await anyDb.update(tables.branches).set({ is_active: true, deleted_at: null }).where(eq(tables.branches.id, id));

  const auditOld = buildAuditPayload(existing);
  const auditNew = buildAuditPayload({ ...existing, is_active: true, deleted_at: null });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'restore',
      'branch',
      id,
      `Khôi phục chi nhánh: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return { ok: true };
}

export async function toggleBranchOpenImpl(
  anyDb: any,
  tables: { branches: any; auditLogs: any; bookings: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const [existing] = await anyDb.select().from(tables.branches).where(eq(tables.branches.id, id)).limit(1);
  if (!existing) throw branchError('Không tìm thấy chi nhánh', 404);

  const newStatus = !existing.is_open;
  const now = new Date();
  if (newStatus === false) {
    if (existing.is_default) throw branchError('Chi nhánh mặc định không đóng cửa được.', 400);
    await assertNoOneIsPaying(anyDb, tables.bookings, id, 'close', now);
  }

  await anyDb
    .update(tables.branches)
    .set({ is_open: newStatus, updated_at: formatDateForDb(now) })
    .where(eq(tables.branches.id, id));

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'branch',
      id,
      `${newStatus ? 'Mở cửa' : 'Đóng cửa'} chi nhánh: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname
    );
  }

  return { ok: true, is_open: newStatus };
}

export async function toggleBranchStatusImpl(
  anyDb: any,
  tables: { branches: any; auditLogs: any; staff_branches: any; bookings: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const [existing] = await anyDb.select().from(tables.branches).where(eq(tables.branches.id, id)).limit(1);
  if (!existing) throw branchError('Không tìm thấy chi nhánh', 404);

  const newStatus = !existing.is_active;
  const now = new Date();
  if (!newStatus) {
    if (existing.is_default) throw defaultBranchHiddenError();
    await assertNoOneIsPaying(anyDb, tables.bookings, id, 'hide', now);
  }

  await anyDb
    .update(tables.branches)
    .set({ is_active: newStatus, updated_at: formatDateForDb(now) })
    .where(eq(tables.branches.id, id));

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'branch',
      id,
      `${newStatus ? 'Kích hoạt' : 'Ngừng hoạt động'} chi nhánh: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname
    );
  }

  return { ok: true, is_active: newStatus };
}

/** Order of the deleted branch list: a clicked column (name, code) or the deletion time, newest first by default */
function deletedBranchOrder(branches: any, sort: string | undefined, dir: string | undefined) {
  const columns: Record<string, any> = { name: branches.name, code: branches.code, deleted_at: branches.deleted_at };
  const column = columns[String(sort || '')] || branches.deleted_at;
  return dir === 'asc' ? asc(column) : desc(column);
}

/** The default order (latest deleted first) puts branches matching the search text as typed first */
function deletedBranchRank(branches: any, sort: string | undefined, dir: string | undefined, match: SearchMatch | undefined) {
  const isDefaultOrder = sort !== 'name' && sort !== 'code' && dir !== 'asc';
  return isDefaultOrder ? idsRankOrder(branches.id, match) : [];
}

export async function listDeletedBranchesImpl(
  anyDb: any,
  tables: { branches: any; staffs: any },
  options: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: string;
    dir?: string;
    /** The staff member's branches (null = Super Admin, every branch) */
    restrictToBranchIds?: number[] | null;
  } = {}
) {
  const { branches, staffs } = tables;
  const { page = 1, pageSize = 10, sort, dir } = options;
  const restrictToBranchIds = options.restrictToBranchIds ?? null;

  const conditions = [];
  conditions.push(isNotNull(branches.deleted_at));
  if (restrictToBranchIds) {
    conditions.push(restrictToBranchIds.length ? inArray(branches.id, restrictToBranchIds) : sql`1 = 0`);
  }
  // The page says "Tên, mã hoặc địa chỉ": all three are searched, in any case and with or without accents
  const match = await matchingIds(
    anyDb,
    { from: branches, id: branches.id, text: [branches.name, branches.address], plain: [branches.code], where: and(...conditions) },
    options.search
  );
  const searchCondition = matchCondition(branches.id, match);
  if (searchCondition) conditions.push(searchCondition);

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const items = await anyDb
    .select({
      id: branches.id,
      name: branches.name,
      code: branches.code,
      address: branches.address,
      phone: branches.phone,
      email: branches.email,
      is_default: branches.is_default,
      deleted_at: branches.deleted_at,
      deleted_by_staff_name: staffs.fullname
    })
    .from(branches)
    .leftJoin(staffs, eq(branches.deleted_by_staff_id, staffs.id))
    .where(whereClause)
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .orderBy(
      ...deletedBranchRank(branches, sort, dir, match),
      deletedBranchOrder(branches, sort, dir),
      desc(branches.id)
    );

  const [countResult] = await anyDb.select({ count: count() }).from(branches).where(whereClause);

  return {
    status: 'success',
    items,
    total: countResult?.count || 0,
    page,
    pageSize
  };
}
