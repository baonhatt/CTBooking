import { eq, desc, asc, count, and, or, sql, isNull, isNotNull, like, gte, inArray } from 'drizzle-orm';
import { formatDateForDb } from '../../lib/date-utils';
import { logAuditAction } from '../../lib/audit-logger';
import { buildAuditPayload } from '../../lib/audit-utils';
import { branchUsage, runBatch, sqlCountServedAt } from '../../lib/catalog-scope';
import { badRequest, isUniqueViolation } from '../../lib/db-errors';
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
// Staff with branches:edit (Quản trị chi nhánh) edit the display details of their own branches: name, address, phone,
// email, hotline, banners, map, contact buttons. The fields below stay with the Super Admin. The admin form always sends
// every field, so a field is refused only when its value CHANGES; sending the current value back is fine.

/** Ticket validity used when a branch has none set (same default as server/routes/user/booking/update.ts) */
const DEFAULT_TICKET_EXPIRY_DAYS = 10;

/** Legacy settings keys of the legal details, read the way the admin form reads them */
const LEGACY_LEGAL_KEYS: Array<[string, string]> = [
  ['representative', 'Tên người đại diện'],
  ['business_reg_no', 'Số ĐKKD'],
  ['issued_at', 'Cấp tại'],
  ['first_reg_date', 'Đăng ký lần đầu'],
  ['last_change_date', 'Đăng ký thay đổi']
];

function parseSettings(settings: unknown): Record<string, any> {
  if (settings && typeof settings === 'object') return settings as Record<string, any>;
  if (typeof settings !== 'string' || !settings.trim()) return {};
  try {
    const parsed = JSON.parse(settings);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const textOf = (value: unknown) => String(value ?? '').trim();

/** The legal details of a branch as one comparable text: company name and address, and the filled-in rows. */
function legalDetailsOf(settings: Record<string, any>): string {
  const rows =
    Array.isArray(settings.extra_info) && settings.extra_info.length > 0
      ? settings.extra_info.map((row: any) => [textOf(row?.label), textOf(row?.value)])
      : LEGACY_LEGAL_KEYS.map(([key, label]) => [label, textOf(settings[key])]);
  const filled = rows.filter(([, value]: string[]) => value !== '');
  return JSON.stringify([textOf(settings.company_name), textOf(settings.company_address), filled]);
}

function ticketExpiryOf(settings: Record<string, any>): number {
  return Number(settings.ticket_expiry_days) || DEFAULT_TICKET_EXPIRY_DAYS;
}

/**
 * The Super-Admin-only fields this save would change (labels for the message), empty when the save may go ahead.
 * `existing` is the branch with its lists (withBranchLists: settings hold the current bank account).
 */
export function superAdminOnlyBranchChanges(
  existing: { code?: unknown; is_default?: unknown; is_active?: unknown; is_open?: unknown; settings?: unknown },
  args: { code?: unknown; is_default?: unknown; is_active?: unknown; is_open?: unknown; settings?: unknown }
): string[] {
  const changes: string[] = [];
  if (args.code !== undefined && textOf(args.code) !== textOf(existing.code)) changes.push('mã chi nhánh');
  if (args.is_default !== undefined && Boolean(args.is_default) !== Boolean(existing.is_default)) changes.push('chi nhánh mặc định');
  if (args.is_active !== undefined && Boolean(args.is_active) !== Boolean(existing.is_active)) changes.push('ẩn / hiện');
  if (args.is_open !== undefined && Boolean(args.is_open) !== Boolean(existing.is_open)) changes.push('đóng / mở cửa');
  if (args.settings !== undefined) {
    const sent = parseSettings(args.settings);
    const current = parseSettings(existing.settings);
    const sentAccount = paymentConfigOf(sent);
    if (sentAccount && JSON.stringify(sentAccount) !== JSON.stringify(paymentConfigOf(current) || paymentConfigOf({ payment_config: {} }))) {
      changes.push('tài khoản ngân hàng');
    }
    if (sent.ticket_expiry_days !== undefined && ticketExpiryOf(sent) !== ticketExpiryOf(current)) changes.push('hạn sử dụng vé');
    const sentHasLegal = ['company_name', 'company_address', 'extra_info', ...LEGACY_LEGAL_KEYS.map(([key]) => key)].some(
      (key) => sent[key] !== undefined
    );
    if (sentHasLegal && legalDetailsOf(sent) !== legalDetailsOf(current)) changes.push('thông tin pháp lý');
  }
  return changes;
}

/** The answer when a branch editor who is not the Super Admin changes a Super-Admin-only field. */
function superAdminOnlyFieldsError(changes: string[]) {
  return Object.assign(new Error(`Chỉ Super Admin được đổi: ${changes.join(', ')}`), { statusCode: 403 });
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
    /** No longer used: the unused ticket codes are read on demand (listBranchUnusedCodesImpl). Kept so old callers compile. */
    codesForBranchIds?: number[] | null;
    /** The staff member's branches (null = Super Admin, every branch) */
    restrictToBranchIds?: number[] | null;
  }
) {
  const { page, pageSize, q, includeInactive = false, onlyOpen = false } = args;
  const restrictToBranchIds = args.restrictToBranchIds ?? null;

  let whereCondition = includeInactive
    ? isNull(tables.branches.deleted_at)
    : and(eq(tables.branches.is_active, true), isNull(tables.branches.deleted_at));

  // Staff of some branches see only their own branches
  if (restrictToBranchIds) {
    const scopeCondition = restrictToBranchIds.length ? inArray(tables.branches.id, restrictToBranchIds) : sql`1 = 0`;
    whereCondition = and(whereCondition, scopeCondition);
  }

  if (onlyOpen) {
    const openCondition = eq(tables.branches.is_open, true);
    whereCondition = whereCondition ? and(whereCondition, openCondition) : openCondition;
  }

  if (q) {
    const lowerSearch = q.toLowerCase();
    const searchCondition = or(
      sql`LOWER(${tables.branches.name}) LIKE ${`%${lowerSearch}%`}`,
      sql`LOWER(${tables.branches.code}) LIKE ${`%${lowerSearch}%`}`,
      sql`LOWER(${tables.branches.address}) LIKE ${`%${lowerSearch}%`}`
    );
    whereCondition = whereCondition ? and(whereCondition, searchCondition) : searchCondition;
  }

  const [totalResArray, branchList] = await Promise.all([
    anyDb.select({ count: count() }).from(tables.branches).where(whereCondition),
    anyDb
      .select()
      .from(tables.branches)
      .where(whereCondition)
      .orderBy(desc(tables.branches.is_default), asc(tables.branches.id))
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
  const unusedPaidSql = sql`${tables.bookings.payment_status} = 'paid' AND COALESCE(${tables.bookings.is_used}, 0) = 0`;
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
    or(eq(bookings.is_used, false), isNull(bookings.is_used))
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
  'Không thể ẩn chi nhánh mặc định. Vui lòng thiết lập chi nhánh khác làm mặc định trước.';

/** A 400 error for a default branch that would be hidden. */
function defaultBranchHiddenError() {
  const err: any = new Error(DEFAULT_BRANCH_HIDDEN_MESSAGE);
  err.statusCode = 400;
  return err;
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
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const { name, code, address, phone, email, is_default, is_active, is_open, banner_images, settings } = args;
  const now = new Date();

  // Check if this is the first branch
  const [existingCount] = await anyDb
    .select({ count: count() })
    .from(tables.branches)
    .where(isNull(tables.branches.deleted_at));
  const finalIsDefault = existingCount?.count === 0 ? true : is_default || false;
  // The default branch is always active (customers without a branch are served by it)
  if (finalIsDefault && is_active === false) throw defaultBranchHiddenError();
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
        settings: settingsWithoutPayment(settings),
        created_at: formatDateForDb(now),
        updated_at: formatDateForDb(now)
      })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err, 'branches.code')) throw duplicateBranchCodeError(code);
    throw err;
  }

  const created = Array.isArray(inserted) ? inserted[0] : inserted;
  if (!created) throw new Error('Không thể tạo chi nhánh');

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
  await runBatch(anyDb, branchListStatements(anyDb, created.id, banner_images ?? [], settings));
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

  // Staff who are not the Super Admin change the display details only (see superAdminOnlyBranchChanges)
  const editorIsSuperAdmin = options.superAdmin !== false;
  if (!editorIsSuperAdmin) {
    const [current] = await withBranchLists(anyDb, [existing]);
    const refused = superAdminOnlyBranchChanges(current, args);
    if (refused.length) throw superAdminOnlyFieldsError(refused);
  }

  const { name, code, address, phone, email, is_default, is_active, is_open, banner_images, settings } = args;
  const now = new Date();
  const data: any = { updated_at: formatDateForDb(now) };

  // The default branch is always active: it cannot be hidden, and a hidden branch cannot become the default
  const willBeDefault = is_default === true || Boolean(existing.is_default);
  const willBeActive = is_active !== undefined ? Boolean(is_active) : Boolean(existing.is_active);
  if (willBeDefault && !willBeActive) throw defaultBranchHiddenError();

  if (name !== undefined) data.name = name;
  if (code !== undefined) data.code = code;
  if (address !== undefined) data.address = address;
  if (phone !== undefined) data.phone = phone;
  if (email !== undefined) data.email = email;
  if (is_active !== undefined) data.is_active = is_active;
  if (is_open !== undefined) {
    if (is_open === false) {
      if (existing.is_default) {
        throw new Error('Không thể đóng cửa chi nhánh mặc định. Vui lòng thiết lập chi nhánh khác làm mặc định trước.');
      }

      // Check for pending bookings within 15 minutes
      const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);
      const [pending] = await anyDb
        .select({ count: count() })
        .from(tables.bookings)
        .where(
          and(
            eq(tables.bookings.branch_id, id),
            eq(tables.bookings.payment_status, 'pending'),
            gte(tables.bookings.created_at, formatDateForDb(fifteenMinutesAgo))
          )
        );

      if (pending?.count > 0) {
        throw new Error(
          `Không thể đóng cửa ngay lúc này. Có ${pending.count} khách hàng đang thực hiện thanh toán. Vui lòng thử lại sau 15 phút hoặc khi các đơn hàng này hoàn tất/hết hạn.`
        );
      }
    }
    data.is_open = is_open;
  }
  if (settings !== undefined) data.settings = settingsWithoutPayment(settings);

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
      // The bank account is written only by the Super Admin (other editors were refused above if they changed it)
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
    throw new Error('Không thể xóa chi nhánh mặc định');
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
    throw new Error(`Không thể xóa chi nhánh vì còn ${linked.join(', ')} gắn với chi nhánh này. Hãy bỏ chi nhánh khỏi các mục đó trước.`);
  }

  const [bookings] = await anyDb
    .select({ count: count() })
    .from(tables.bookings)
    .where(eq(tables.bookings.branch_id, id));

  if (bookings?.count > 0) {
    throw new Error(`Không thể xóa chi nhánh vì có ${bookings.count} giao dịch trong lịch sử`);
  }

  // Check if any staff is assigned to this branch
  const [staffCount] = await anyDb
    .select({ count: count() })
    .from(tables.staff_branches)
    .where(eq(tables.staff_branches.branchId, id));

  if (staffCount?.count > 0) {
    throw new Error(`Không thể xóa chi nhánh vì có ${staffCount.count} nhân viên đang được gán`);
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
    const err: any = new Error('Branch not found');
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
      `Restore chi nhánh: ${existing.name}`,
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

  if (!existing) {
    throw new Error('Branch not found');
  }

  const newStatus = !existing.is_open;

  if (newStatus === false) {
    if (existing.is_default) {
      throw new Error('Không thể đóng cửa chi nhánh mặc định.');
    }

    // Check for pending bookings
    const now = new Date();
    const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);
    const [pending] = await anyDb
      .select({ count: count() })
      .from(tables.bookings)
      .where(
        and(
          eq(tables.bookings.branch_id, id),
          eq(tables.bookings.payment_status, 'pending'),
          gte(tables.bookings.created_at, formatDateForDb(fifteenMinutesAgo))
        )
      );

    if (pending?.count > 0) {
      throw new Error(`Không thể đóng cửa ngay lúc này. Có ${pending.count} khách hàng đang thực hiện thanh toán.`);
    }
  }

  await anyDb
    .update(tables.branches)
    .set({ is_open: newStatus, updated_at: new Date().toISOString() })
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
  tables: { branches: any; auditLogs: any; staff_branches: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string }
) {
  const [existing] = await anyDb.select().from(tables.branches).where(eq(tables.branches.id, id)).limit(1);

  if (!existing) {
    throw new Error('Branch not found');
  }

  const newStatus = !existing.is_active;
  if (!newStatus && existing.is_default) throw defaultBranchHiddenError();

  await anyDb
    .update(tables.branches)
    .set({ is_active: newStatus, updated_at: new Date().toISOString() })
    .where(eq(tables.branches.id, id));

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'branch',
      id,
      `${newStatus ? 'Kích hoạt' : 'Ẩn'} chi nhánh: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname
    );
  }

  return { ok: true, is_active: newStatus };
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
  const { page = 1, pageSize = 10, search = '', sort, dir } = options;
  const restrictToBranchIds = options.restrictToBranchIds ?? null;

  const conditions = [];
  if (search) {
    conditions.push(like(branches.name, `%${search}%`));
  }
  conditions.push(isNotNull(branches.deleted_at));
  if (restrictToBranchIds) {
    conditions.push(restrictToBranchIds.length ? inArray(branches.id, restrictToBranchIds) : sql`1 = 0`);
  }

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
      sort === 'name'
        ? dir === 'asc' ? asc(branches.name) : desc(branches.name)
        : dir === 'asc' ? asc(branches.deleted_at) : desc(branches.deleted_at)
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
