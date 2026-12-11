import { eq, desc, asc, count, countDistinct, inArray, and, sql, isNull, isNotNull } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds } from '../../lib/text-search';
import * as schema from '../../../shared/schema';
import { formatDateForDb } from '../../lib/date-utils';

import { logAuditAction } from '../../lib/audit-logger';
import { buildAuditPayload } from '../../lib/audit-utils';
import {
  assertBranchesExist,
  assertMoviesExist,
  assertStaffMayAssign,
  assertBranchList,
  branchScopeLabel,
  branchScopeStatements,
  packageMoviesStatements,
  readBranchScope,
  readPackageMoviesChange,
  readPackageMoviesInput,
  readScopeChange,
  readScopeInput,
  runBatch,
  sqlInStaffBranches,
  sqlServesBranch,
  staffMayModify,
  readMovieScope,
  withBranchScope,
  withHiddenAtBranches,
  withPackageMovies,
  type BranchScope,
  type PackageMovies
} from '../../lib/catalog-scope';
import { packageFeaturesStatements, textList, withPackageFeatures } from '../../lib/catalog-lists';
import { badRequest, isUniqueViolation } from '../../lib/db-errors';
import { chunk, EXPORT_MAX_ROWS, MAX_PAGE_SIZE } from '../../lib/paging';

/** The answer to a package code another package already has (deleted packages keep their code too). */
function duplicatePackageCodeError(code: unknown) {
  return badRequest(`Mã gói "${String(code ?? '')}" đã được gói khác sử dụng, vui lòng chọn mã khác`);
}

/**
 * Refuses a package price that is not above 0: booking refuses a unit price of 0 or less, so such a package would be
 * shown to customers and could never be booked.
 */
function assertPositivePrice(price: unknown) {
  const value = Number(price);
  if (price === null || price === undefined || price === '' || Number.isNaN(value) || value <= 0) {
    throw badRequest('Giá niêm yết của gói phải lớn hơn 0 đ');
  }
}

/** Optional text as written to the row: empty, blank or null is stored as NULL (an empty code would clash on UNIQUE). */
function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/** Optional number as written to the row: empty or null is stored as NULL, never as 0. */
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Inserts a package row; a code already taken is answered with 400 instead of the database error. */
async function insertPackageRow(anyDb: any, packagesTable: any, code: unknown, values: Record<string, unknown>) {
  try {
    return await anyDb.insert(packagesTable).values(values).returning();
  } catch (err) {
    if (isUniqueViolation(err, 'ticket_packages.code')) throw duplicatePackageCodeError(code);
    throw err;
  }
}

/**
 * Package rows as the admin screens read them: features (package_features), branches, movie scope and movies, and
 * the branches where a movie package is hidden because none of its movies is shown there (hidden_at_branches).
 */
export async function packagesForAdmin(anyDb: any, rows: any[]) {
  const scoped = await withBranchScope(anyDb, 'package', rows);
  const withMovies = await withPackageMovies(anyDb, scoped);
  return withHiddenAtBranches(anyDb, await withPackageFeatures(anyDb, withMovies));
}

/**
 * The branches where a package being edited would be hidden (none of its movies shown there), for the form's warning
 * before saving. The draft is read like a create (branches and movies must both be stated). Saving is still allowed.
 */
export async function previewHiddenAtBranchesImpl(anyDb: any, draft: any) {
  const scope: BranchScope = readScopeInput(draft);
  const movies: PackageMovies =
    draft?.type === 'vr' ? { movie_scope: 'selected', movie_ids: [] } : { movie_scope: readMovieScope(draft?.movie_scope), movie_ids: realMovieIds(draft?.movie_ids) };
  const [row] = await withHiddenAtBranches(anyDb, [{ type: draft?.type === 'vr' ? 'vr' : 'movie', ...scope, ...movies }]);
  return { hidden_at_branches: row.hidden_at_branches };
}

/** Whole positive movie ids of a draft, each once. */
function realMovieIds(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
}

/** The record as written to the audit log: the row plus its branches, movies and feature lines. */
function packageAuditRecord(row: any, scope: BranchScope | null, movies: PackageMovies | null, features: string[]) {
  return { ...row, ...(scope || {}), ...(movies || {}), features };
}

/** How many orders have a line of this package (such a package cannot be deleted). */
async function ordersOfPackage(anyDb: any, packageId: number): Promise<number> {
  const [usage] = await anyDb
    .select({ count: countDistinct(schema.booking_items.booking_id) })
    .from(schema.booking_items)
    .where(eq(schema.booking_items.package_id, packageId));
  return Number(usage?.count || 0);
}

/**
 * SQL: the package of the outer query sells this movie, by the rule of the movie detail's "Gói vé áp dụng"
 * (movies.ts packagesSellingMovie): a movie package that selects the movie, or a movie package for every movie at the
 * branch that is sold at one of the movie's branches (or where the package or the movie is for every branch).
 * Plain table names in the sub-selects, as in catalog-scope linkNames.
 */
function sqlPackageSellsMovie(movieId: number) {
  const packages = schema.ticket_packages;
  const isMoviePackage = sql`(${packages.type} IS NULL OR ${packages.type} != 'vr')`;
  const sharesBranch = sql`(${packages.all_branches} = 1
    OR EXISTS (SELECT 1 FROM "movies" WHERE "movies"."id" = ${movieId} AND "movies"."all_branches" = 1)
    OR EXISTS (SELECT 1 FROM "package_branches" JOIN "movie_branches" ON "movie_branches"."branch_id" = "package_branches"."branch_id"
      WHERE "package_branches"."package_id" = ${packages.id} AND "movie_branches"."movie_id" = ${movieId}))`;
  const selectsMovie = sql`EXISTS (SELECT 1 FROM "package_movies"
    WHERE "package_movies"."package_id" = ${packages.id} AND "package_movies"."movie_id" = ${movieId})`;
  // An old row without movie_scope reads as 'selected' (readMovieScope)
  const scope = sql`COALESCE(${packages.movie_scope}, 'selected')`;
  return sql`(${isMoviePackage} AND ((${scope} = 'all_at_branch' AND ${sharesBranch}) OR (${scope} != 'all_at_branch' AND ${selectsMovie})))`;
}

/**
 * One page of the "Bị ẩn ở chi nhánh" filter. Whether a package is hidden depends on which movies each branch shows,
 * which SQL here cannot tell (withHiddenAtBranches works it out in code), so every package matching the other filters
 * is read, the hidden ones are kept, and the page is cut from them: total and paging stay right. Rows are read in
 * pieces of IN_QUERY_CHUNK because the helpers look their links up with one "IN (...)" per call.
 * With a branch chosen, a package counts when it is hidden at that branch; otherwise when it is hidden at any branch
 * the staff member manages (every branch for a Super Admin): the same branches its "Khách không thấy gói ở" label lists.
 */
async function pageOfHiddenPackages(
  anyDb: any,
  packagesTable: any,
  whereCondition: any,
  orderByClause: any[],
  options: { page: number; pageSize: number; branch_id?: number; restrictToBranchIds?: number[] | null }
) {
  const { page, pageSize, branch_id, restrictToBranchIds = null } = options;
  const counts = (branch: { id: number }) =>
    branch_id ? branch.id === branch_id : !restrictToBranchIds || restrictToBranchIds.includes(branch.id);
  // VR packages are never hidden this way
  const movieOnly = sql`(${packagesTable.type} IS NULL OR ${packagesTable.type} != 'vr')`;
  const candidates = await anyDb
    .select()
    .from(packagesTable)
    .where(and(whereCondition, movieOnly))
    .orderBy(...orderByClause);

  const hidden: any[] = [];
  for (const piece of chunk(candidates)) {
    for (const row of await packagesForAdmin(anyDb, piece)) {
      if (row.hidden_at_branches.some(counts)) hidden.push(row);
    }
  }

  const total = hidden.length;
  return {
    items: hidden.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize)
  };
}

/**
 * Lấy danh sách các gói vé có phân trang và tìm kiếm
 * @param anyDb Kết nối database
 * @param tables Danh sách các bảng cần sử dụng
 * @param args Tham số phân trang và tìm kiếm
 * @returns Danh sách gói vé kèm thông tin phân trang
 */
export async function listTicketPackagesImpl(
  anyDb: any,
  tables: { ticket_packages: any; movies: any; branches?: any },
  args: {
    page: number;
    pageSize: number;
    q: string;
    includeInactive?: boolean;
    // 'active' / 'inactive' / 'all'; when given it wins over includeInactive (kept for older callers)
    status?: 'all' | 'active' | 'inactive';
    branch_id?: number;
    // Only the movie packages that sell this movie (same rule as the movie detail's "Gói vé áp dụng")
    movie_id?: number | null;
    restrictToBranchIds?: number[] | null;
    type?: 'all' | 'movie' | 'vr';
    // Only the packages sold to members ("Chỉ thành viên")
    member_only?: boolean;
    // Only the movie packages customers can't see at some branch (at branch_id when one is given), see withHiddenAtBranches
    hidden_only?: boolean;
    sort?: string;
    dir?: string;
  }
) {
  const { page, pageSize, includeInactive = false, branch_id, movie_id = null, restrictToBranchIds = null, type = 'all', sort, dir } = args;
  const { member_only = false, hidden_only = false } = args;
  const q = String(args.q || '').trim();
  const status = args.status ?? (includeInactive ? 'all' : 'active');

  // 1. Xây dựng điều kiện where
  let whereCondition: any = isNull(tables.ticket_packages.deleted_at);
  if (status === 'active') whereCondition = and(whereCondition, eq(tables.ticket_packages.is_active, true));
  if (status === 'inactive') whereCondition = and(whereCondition, eq(tables.ticket_packages.is_active, false));

  // Type filter
  if (type === 'movie') {
    const movieCond = sql`(${tables.ticket_packages.type} IS NULL OR ${tables.ticket_packages.type} != 'vr')`;
    whereCondition = whereCondition ? and(whereCondition, movieCond) : movieCond;
  } else if (type === 'vr') {
    const vrCond = eq(tables.ticket_packages.type, 'vr');
    whereCondition = whereCondition ? and(whereCondition, vrCond) : vrCond;
  }

  if (branch_id) {
    const branchFilter = sqlServesBranch('package', branch_id);
    whereCondition = whereCondition ? and(whereCondition, branchFilter) : branchFilter;
  }
  if (movie_id) {
    whereCondition = and(whereCondition, sqlPackageSellsMovie(movie_id));
  }
  if (restrictToBranchIds) {
    const staffFilter = sqlInStaffBranches('package', restrictToBranchIds);
    whereCondition = whereCondition ? and(whereCondition, staffFilter) : staffFilter;
  }
  if (member_only) {
    whereCondition = and(whereCondition, eq(tables.ticket_packages.is_member_only, true));
  }
  // "Tên hoặc mã gói": the name, and the code so staff find a package by the code printed on an order. Not the
  // description (long text whose common words match unrelated packages) nor the type (the list has its own tabs).
  // The code is plain ASCII; the name may carry accents. Read among the packages the other filters keep.
  const match = await matchingIds(
    anyDb,
    {
      from: tables.ticket_packages,
      id: tables.ticket_packages.id,
      text: [tables.ticket_packages.name],
      plain: [tables.ticket_packages.code],
      where: whereCondition
    },
    q
  );
  const searchCondition = matchCondition(tables.ticket_packages.id, match);
  if (searchCondition) whereCondition = and(whereCondition, searchCondition);
  // No sort chosen: the order customers see the packages in (catalog-scope packagesAtBranch), packages matching the
  // search text as typed first
  let orderByClause = [
    ...idsRankOrder(tables.ticket_packages.id, match),
    asc(tables.ticket_packages.display_order),
    asc(tables.ticket_packages.price),
    asc(tables.ticket_packages.id)
  ];
  if (sort) {
    const directionFn = dir === 'asc' ? asc : desc;
    switch (sort) {
      case 'updated_at':
        orderByClause = [directionFn(tables.ticket_packages.updated_at), desc(tables.ticket_packages.id)];
        break;
      case 'price':
        orderByClause = [directionFn(sql`CAST(${tables.ticket_packages.price} AS DECIMAL)`), desc(tables.ticket_packages.id)];
        break;
      case 'name':
        orderByClause = [directionFn(tables.ticket_packages.name), desc(tables.ticket_packages.id)];
        break;
      case 'display_order':
        orderByClause = [directionFn(tables.ticket_packages.display_order), desc(tables.ticket_packages.id)];
        break;
      case 'type':
        orderByClause = [
          directionFn(sql`CASE WHEN ${tables.ticket_packages.type} = 'vr' THEN 1 ELSE 0 END`),
          desc(tables.ticket_packages.id)
        ];
        break;
    }
  }

  if (hidden_only) {
    // Only packages on sale: a stopped package is hidden everywhere because it is stopped, not for lack of a movie,
    // so it never counts here whatever "Trạng thái" says
    const onSale = and(whereCondition, eq(tables.ticket_packages.is_active, true));
    return pageOfHiddenPackages(anyDb, tables.ticket_packages, onSale, orderByClause, {
      page,
      pageSize,
      branch_id,
      restrictToBranchIds
    });
  }

  // 2. Lấy dữ liệu phân trang - tạm thời bỏ join branches
  const [totalResArray, pkgList] = await Promise.all([
    anyDb.select({ count: count() }).from(tables.ticket_packages).where(whereCondition),
    anyDb
      .select()
      .from(tables.ticket_packages)
      .where(whereCondition)
      .orderBy(...orderByClause)
      .limit(pageSize)
      .offset((page - 1) * pageSize)
  ]);
  const totalResult = totalResArray[0];
  const packages = pkgList;

  const total = totalResult ? Number(totalResult.count) : 0;

  // 3. Branches, movies and features of each package
  const items = await packagesForAdmin(anyDb, packages);

  // 4. Trả về kết quả phân trang
  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize)
  };
}

/** The filters of the package list, without the page: the export reads every page with them. */
export type TicketPackageFilters = Omit<Parameters<typeof listTicketPackagesImpl>[2], 'page' | 'pageSize'>;

/**
 * "Xuất bảng giá": the packages matching the list's filters, every page (at most EXPORT_MAX_ROWS), read in pages of
 * MAX_PAGE_SIZE like the order export. Each row also carries the names the file shows instead of ids: branch_names
 * (empty when the package is for every branch) and movie_titles (the selected movies; empty for "every movie at the
 * branch" and for VR). The screen builds the CSV from these rows.
 */
export async function exportTicketPackagesImpl(
  anyDb: any,
  tables: { ticket_packages: any; movies: any; branches?: any },
  filters: TicketPackageFilters
) {
  const items: any[] = [];
  let total = 0;
  for (let page = 1; items.length < EXPORT_MAX_ROWS; page++) {
    const result = await listTicketPackagesImpl(anyDb, tables, { ...filters, page, pageSize: MAX_PAGE_SIZE });
    total = result.total;
    items.push(...result.items);
    if (result.items.length < MAX_PAGE_SIZE) break;
  }
  const rows = items.slice(0, EXPORT_MAX_ROWS);
  return { items: await withExportNames(anyDb, rows), total, truncated: total > rows.length, limit: EXPORT_MAX_ROWS };
}

/** Adds branch_names and movie_titles to admin package rows (deleted branches and movies are still named). */
async function withExportNames(anyDb: any, rows: any[]) {
  const branchRows = await anyDb.select({ id: schema.branches.id, name: schema.branches.name }).from(schema.branches);
  const branchName = new Map<number, string>(branchRows.map((branch: any) => [Number(branch.id), String(branch.name)]));

  const movieIds = [...new Set(rows.flatMap((row) => (row.movie_scope === 'selected' ? row.movie_ids : [])))] as number[];
  const movieTitle = new Map<number, string>();
  for (const piece of chunk(movieIds)) {
    const movieRows = await anyDb
      .select({ id: schema.movies.id, title: schema.movies.title })
      .from(schema.movies)
      .where(inArray(schema.movies.id, piece));
    for (const movie of movieRows) movieTitle.set(Number(movie.id), String(movie.title));
  }

  return rows.map((row) => ({
    ...row,
    branch_names: row.all_branches ? [] : row.branch_ids.map((id: number) => branchName.get(id)).filter(Boolean),
    movie_titles:
      row.type === 'vr' || row.movie_scope !== 'selected' ? [] : row.movie_ids.map((id: number) => movieTitle.get(id)).filter(Boolean)
  }));
}

/**
 * Lấy thông tin chi tiết một gói vé theo ID
 * @param anyDb Kết nối database
 * @param tables Danh sách các bảng cần sử dụng
 * @param id ID của gói vé cần lấy
 * @returns Thông tin chi tiết gói vé hoặc null nếu không tìm thấy
 */
export async function getTicketPackageImpl(
  anyDb: any,
  tables: { ticket_packages: any; auditLogs: any; branches?: any; movies?: any; bookings?: any },
  id: number,
  restrictToBranchIds: number[] | null = null
) {
  const whereClause =
    restrictToBranchIds
      ? and(
          eq(tables.ticket_packages.id, id),
          sqlInStaffBranches('package', restrictToBranchIds)
        )
      : eq(tables.ticket_packages.id, id);
  const [item] = await anyDb.select().from(tables.ticket_packages).where(whereClause).limit(1);
  if (!item) return null;

  // Get tracking data from audit logs
  const [createLog] = await anyDb
    .select()
    .from(tables.auditLogs)
    .where(
      and(
        eq(tables.auditLogs.entityType, 'ticket_package'),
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
        eq(tables.auditLogs.entityType, 'ticket_package'),
        eq(tables.auditLogs.entityId, String(id)),
        eq(tables.auditLogs.action, 'update')
      )
    )
    .orderBy(desc(tables.auditLogs.createdAt))
    .limit(1);

  const [adminItem] = await packagesForAdmin(anyDb, [item]);

  // Titles of the selected movies, so the admin detail shows names instead of ids. Deleted or hidden movies are still
  // named: the package keeps them until an admin changes its movies.
  let selectedMovies: Array<{ id: number; title: string }> = [];
  if (tables.movies && adminItem.movie_ids.length > 0) {
    const movieRows = await anyDb
      .select({ id: tables.movies.id, title: tables.movies.title })
      .from(tables.movies)
      .where(inArray(tables.movies.id, adminItem.movie_ids));
    const titleById = new Map<number, string>(movieRows.map((row: any) => [Number(row.id), String(row.title)]));
    selectedMovies = adminItem.movie_ids
      .filter((movieId: number) => titleById.has(movieId))
      .map((movieId: number) => ({ id: movieId, title: titleById.get(movieId) as string }));
  }

  // How many orders use this package (a package with orders cannot be deleted; the delete dialog shows this first)
  const bookingCount = await ordersOfPackage(anyDb, id);

  return {
    ...adminItem,
    booking_count: bookingCount,
    created_by_staff_name: createLog?.staffFullname || null,
    updated_by_staff_name: updateLog?.staffFullname || null,
    movies: selectedMovies
  };
}

/**
 * Tạo mới một gói vé
 * @param anyDb Kết nối database
 * @param tables Danh sách các bảng cần sử dụng
 * @param args Thông tin gói vé cần tạo
 * @returns Thông tin gói vé vừa tạo
 */
export async function createTicketPackageImpl(
  anyDb: any,
  tables: { ticket_packages: any; movies: any; auditLogs: any },
  args: {
    name: string;
    code?: string | null;
    description?: string | null;
    price: number;
    features?: any;
    type?: string;
    is_member_only?: boolean;
    is_active?: boolean;
    display_order?: number;
    all_branches?: boolean;
    branch_ids?: number[];
    movie_scope?: string;
    movie_ids?: number[];
    // ===== VR-specific fields (null or empty = no value) =====
    cover_image?: string | null;
    duration_min?: number | null;
    vr_genre?: string | null;
    min_players?: number | null;
    max_players?: number | null;
  },
  RUN_ENV: any,
  staffInfo?: { id: number; email: string; fullname: string },
  restrictToBranchIds: number[] | null = null
) {
  const { name, code, description, price, features, type, is_member_only } = args;
  const { is_active, display_order, cover_image, duration_min, vr_genre, min_players, max_players } = args;
  assertPositivePrice(price);

  // Where it is sold: the form must say so (every branch, or a list that may be empty); a missing choice is refused
  const scope: BranchScope = readScopeInput(args);
  assertBranchList(scope, 'gói vé');
  assertStaffMayAssign(scope, restrictToBranchIds, 'gói vé');
  await assertBranchesExist(anyDb, scope.branch_ids);

  // Its movies (none for VR): the form must say so (every movie of the branch, or a list)
  const isVr = type === 'vr';
  const movies: PackageMovies = isVr ? { movie_scope: 'selected', movie_ids: [] } : readPackageMoviesInput(args);
  await assertMoviesExist(anyDb, movies.movie_ids);

  const formattedNow = formatDateForDb(new Date());
  const featureLines = textList(features);

  const inserted = await insertPackageRow(anyDb, tables.ticket_packages, textOrNull(code), {
    name,
    code: textOrNull(code),
    description: textOrNull(description),
    price: Number(price).toString(),
    type,
    is_member_only: Boolean(is_member_only),
    is_active: is_active ?? true,
    display_order: Number(display_order ?? 0),
    all_branches: scope.all_branches,
    movie_scope: movies.movie_scope,
    cover_image: textOrNull(cover_image),
    duration_min: numberOrNull(duration_min),
    vr_genre: textOrNull(vr_genre),
    min_players: numberOrNull(min_players),
    max_players: numberOrNull(max_players),
    created_at: formattedNow,
    updated_at: formattedNow
  });
  const item = Array.isArray(inserted) ? inserted[0] : inserted;
  if (!item) {
    // The status is set here: the router no longer guesses it from the wording (403, as before)
    const err: any = new Error('Không tạo được gói vé');
    err.statusCode = 403;
    throw err;
  }

  // Branch links, movies and feature lines in one batch (a failure leaves the package sold nowhere, never at a wrong branch)
  await runBatch(anyDb, [
    ...(await branchScopeStatements(anyDb, 'package', item.id, scope)),
    ...(await packageMoviesStatements(anyDb, item.id, movies)),
    ...packageFeaturesStatements(anyDb, item.id, featureLines)
  ]);

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'create',
      'ticket_package',
      item.id,
      `Tạo gói vé: ${name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      undefined,
      buildAuditPayload(packageAuditRecord(item, scope, movies, featureLines))
    );
  }

  const [adminItem] = await packagesForAdmin(anyDb, [{ ...item, all_branches: scope.all_branches }]);
  return { item: adminItem };
}

/**
 * Cập nhật thông tin gói vé
 * @param anyDb Kết nối database
 * @param tables Danh sách các bảng cần sử dụng
 * @param id ID của gói vé cần cập nhật
 * @param args Thông tin cập nhật
 * @returns Thông tin gói vé đã được cập nhật
 */
export async function updateTicketPackageImpl(
  anyDb: any,
  tables: { ticket_packages: any; movies: any; auditLogs: any },
  id: number,
  args: {
    name?: string;
    code?: string | null;
    description?: string | null;
    price?: number;
    features?: any;
    type?: string;
    is_member_only?: boolean;
    is_active?: boolean;
    display_order?: number;
    all_branches?: boolean;
    branch_ids?: number[];
    movie_scope?: string;
    movie_ids?: number[];
    // ===== VR-specific fields (null clears the value) =====
    cover_image?: string | null;
    duration_min?: number | null;
    vr_genre?: string | null;
    min_players?: number | null;
    max_players?: number | null;
  },
  RUN_ENV: any,
  staffInfo?: { id: number; email: string; fullname: string },
  restrictToBranchIds: number[] | null = null
) {
  const existing = await anyDb.query.ticket_packages.findFirst({ where: eq(tables.ticket_packages.id, id) });
  if (!existing) {
    throw new Error('Không tìm thấy gói vé');
  }
  const [existingAdmin] = await packagesForAdmin(anyDb, [existing]);
  const oldScope: BranchScope = { all_branches: existingAdmin.all_branches, branch_ids: existingAdmin.branch_ids };
  const oldMovies: PackageMovies = { movie_scope: existingAdmin.movie_scope, movie_ids: existingAdmin.movie_ids };

  if (!staffMayModify(oldScope, restrictToBranchIds)) {
    const err: any = new Error('Bạn không có quyền sửa gói vé này (thuộc chi nhánh khác hoặc tất cả chi nhánh)');
    err.statusCode = 403;
    throw err;
  }

  const { name, code, description, price, features, type, is_member_only } = args;
  const { is_active, display_order, cover_image, duration_min, vr_genre, min_players, max_players } = args;

  // Loại gói (vé phim / VR) không được đổi sau khi tạo; gửi lại đúng loại cũ thì chấp nhận
  if (type !== undefined && type !== null && type !== '') {
    const existingType = existing.type === 'vr' ? 'vr' : 'movie';
    const requestedType = type === 'vr' ? 'vr' : 'movie';
    if (requestedType !== existingType) {
      const err: any = new Error('Không đổi được loại gói vé sau khi tạo');
      err.statusCode = 400;
      throw err;
    }
  }

  // Sent fields change the branches / movies; fields not sent leave them as they are
  const newScope = readScopeChange(args);
  if (newScope) {
    assertBranchList(newScope, 'gói vé');
    assertStaffMayAssign(newScope, restrictToBranchIds, 'gói vé');
    await assertBranchesExist(anyDb, newScope.branch_ids);
  }
  const newMovies = existing.type === 'vr' ? undefined : readPackageMoviesChange(args);
  if (newMovies) await assertMoviesExist(anyDb, newMovies.movie_ids);

  // A price that is sent must be above 0 (a price not sent keeps the stored one)
  if (price !== undefined) assertPositivePrice(price);

  const formattedNow = formatDateForDb(new Date());
  const data: any = { updated_at: formattedNow };
  if (name !== undefined) data.name = name;
  // Optional fields sent as null or empty are cleared (NULL); fields not sent keep their value
  if (code !== undefined) data.code = textOrNull(code);
  if (description !== undefined) data.description = textOrNull(description);
  // type is intentionally never written on update (see check above)
  if (price !== undefined) data.price = Number(price).toString();
  if (is_member_only !== undefined) data.is_member_only = Boolean(is_member_only);
  if (is_active !== undefined) data.is_active = Boolean(is_active);
  if (display_order !== undefined) data.display_order = Number(display_order);
  // ===== VR-specific fields =====
  if (cover_image !== undefined) data.cover_image = textOrNull(cover_image);
  if (duration_min !== undefined) data.duration_min = numberOrNull(duration_min);
  if (vr_genre !== undefined) data.vr_genre = textOrNull(vr_genre);
  if (min_players !== undefined) data.min_players = numberOrNull(min_players);
  if (max_players !== undefined) data.max_players = numberOrNull(max_players);

  // The row, its branches, its movies and its feature lines change together (features only when sent)
  try {
    await runBatch(anyDb, [
      anyDb.update(tables.ticket_packages).set(data).where(eq(tables.ticket_packages.id, id)),
      ...(newScope ? await branchScopeStatements(anyDb, 'package', id, newScope) : []),
      ...(newMovies ? await packageMoviesStatements(anyDb, id, newMovies) : []),
      ...(features !== undefined ? packageFeaturesStatements(anyDb, id, textList(features)) : [])
    ]);
  } catch (err) {
    if (isUniqueViolation(err, 'ticket_packages.code')) throw duplicatePackageCodeError(data.code);
    throw err;
  }

  const item = await anyDb.query.ticket_packages.findFirst({ where: eq(tables.ticket_packages.id, id) });
  if (!item) return null;
  const [adminItem] = await packagesForAdmin(anyDb, [item]);

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'ticket_package',
      id,
      `Cập nhật gói vé: ${name || existing.name || id}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      buildAuditPayload(packageAuditRecord(existing, oldScope, oldMovies, existingAdmin.features)),
      buildAuditPayload(
        packageAuditRecord(
          item,
          { all_branches: adminItem.all_branches, branch_ids: adminItem.branch_ids },
          { movie_scope: adminItem.movie_scope, movie_ids: adminItem.movie_ids },
          adminItem.features
        )
      )
    );
  }

  return adminItem;
}

/**
 * Xóa gói vé (soft delete hoặc hard delete)
 * @param anyDb Kết nối database
 * @param tables Danh sách các bảng cần sử dụng
 * @param id ID của gói vé cần xóa
 * @returns Kết quả thực hiện xóa
 */
export async function deleteTicketPackageImpl(
  anyDb: any,
  tables: { ticket_packages: any; bookings: any; auditLogs: any },
  id: number,
  RUN_ENV: any,
  staffInfo?: { id: number; email: string; fullname: string },
  restrictToBranchIds: number[] | null = null
) {
  try {
    // 1. Kiểm tra gói vé có tồn tại không
    const existing = await anyDb.query.ticket_packages.findFirst({
      where: eq(tables.ticket_packages.id, id)
    });

    // Nếu không tìm thấy gói vé, trả về null
    if (!existing) return null;

    if (!staffMayModify(await readBranchScope(anyDb, 'package', id), restrictToBranchIds)) {
      const err: any = new Error('Bạn không có quyền xóa gói vé này (thuộc chi nhánh khác hoặc tất cả chi nhánh)');
      err.statusCode = 403;
      throw err;
    }

    // 2. Check if ticket package is being used in bookings
    const bookingCount = await ordersOfPackage(anyDb, id);

    if (bookingCount > 0) {
      const err: any = new Error(`Không xóa được gói vì đã có ${bookingCount} đơn đặt gói này.`);
      err.statusCode = 400;
      throw err;
    }

    // 3. Thực hiện soft delete (update is_active = false và deleted_at)
    await anyDb
      .update(tables.ticket_packages)
      .set({
        is_active: false,
        deleted_at: new Date().toISOString(),
        deleted_by_staff_id: staffInfo?.id,
        updated_at: formatDateForDb(new Date())
      })
      .where(eq(tables.ticket_packages.id, id));



    // Log audit action
    if (staffInfo) {
      await logAuditAction(
        anyDb,
        tables.auditLogs,
        'delete',
        'ticket_package',
        id,
        `Xóa gói vé: ${existing.name}`,
        staffInfo.id,
        staffInfo.email,
        staffInfo.fullname
      );
    }

    return {
      status: 200,
      message: 'Đã xóa gói vé'
    };
  } catch (err: any) {
    // Bắt và ném lại lỗi nếu có
    throw err;
  }
}

export async function restoreTicketPackageImpl(
  anyDb: any,
  tables: { ticket_packages: any; auditLogs: any },
  id: number,
  staffInfo?: { id: number; email: string; fullname: string },
  restrictToBranchIds: number[] | null = null
) {
  try {
    const existing = await anyDb.query.ticket_packages.findFirst({
      where: eq(tables.ticket_packages.id, id)
    });

    if (!existing) {
      const err: any = new Error('Ticket package not found');
      err.statusCode = 404;
      throw err;
    }

    if (!staffMayModify(await readBranchScope(anyDb, 'package', id), restrictToBranchIds)) {
      const err: any = new Error('Bạn không có quyền khôi phục gói vé này');
      err.statusCode = 403;
      throw err;
    }

    // Restore by setting is_active = true and deleted_at = null
    await anyDb
      .update(tables.ticket_packages)
      .set({
        is_active: true,
        deleted_at: null,
        updated_at: formatDateForDb(new Date())
      })
      .where(eq(tables.ticket_packages.id, id));

    const auditOld = buildAuditPayload(existing);
    const auditNew = buildAuditPayload({ ...existing, is_active: true, deleted_at: null });

    // Log audit action
    if (staffInfo) {
      await logAuditAction(
        anyDb,
        tables.auditLogs,
        'restore',
        'ticket_package',
        id,
        `Khôi phục gói vé: ${existing.name}`,
        staffInfo.id,
        staffInfo.email,
        staffInfo.fullname,
        auditOld,
        auditNew
      );
    }

    return { ok: true };
  } catch (err: any) {
    throw err;
  }
}

export async function listDeletedTicketPackagesImpl(
  anyDb: any,
  tables: { ticket_packages: any; staffs: any; branches?: any },
  options: {
    page?: number;
    pageSize?: number;
    search?: string;
    sort?: string;
    dir?: string;
    branch_id?: number | null;
    restrictToBranchIds?: number[] | null;
  } = {}
) {
  const { ticket_packages, staffs } = tables;
  const { page = 1, pageSize = 10, search = '', sort, dir, branch_id, restrictToBranchIds = null } = options;

  const conditions = [];
  if (branch_id) {
    conditions.push(sqlServesBranch('package', branch_id));
  }
  if (restrictToBranchIds) {
    conditions.push(sqlInStaffBranches('package', restrictToBranchIds));
  }
  conditions.push(isNotNull(ticket_packages.deleted_at));
  // "Tên hoặc mã gói", spaces around the text ignored, among the packages the other filters keep
  const match = await matchingIds(
    anyDb,
    { from: ticket_packages, id: ticket_packages.id, text: [ticket_packages.name], plain: [ticket_packages.code], where: and(...conditions) },
    search
  );
  const searchCondition = matchCondition(ticket_packages.id, match);
  if (searchCondition) conditions.push(searchCondition);

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Only the columns the deleted-packages screen shows (branch ids are turned into names below)
  const items = await anyDb
    .select({
      id: ticket_packages.id,
      name: ticket_packages.name,
      code: ticket_packages.code,
      price: ticket_packages.price,
      type: ticket_packages.type,
      is_member_only: ticket_packages.is_member_only,
      all_branches: ticket_packages.all_branches,
      deleted_at: ticket_packages.deleted_at,
      deleted_by_staff_name: staffs.fullname
    })
    .from(ticket_packages)
    .leftJoin(staffs, eq(ticket_packages.deleted_by_staff_id, staffs.id))
    .where(whereClause)
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .orderBy(
      // The default order (latest deleted first) puts packages matching the text as typed first
      ...(sort !== 'name' && dir !== 'asc' ? idsRankOrder(ticket_packages.id, match) : []),
      sort === 'name'
        ? dir === 'asc' ? asc(ticket_packages.name) : desc(ticket_packages.name)
        : dir === 'asc' ? asc(ticket_packages.deleted_at) : desc(ticket_packages.deleted_at)
    );

  const [countResult] = await anyDb.select({ count: count() }).from(ticket_packages).where(whereClause);

  const namesById = new Map<number, string>();
  if (tables.branches) {
    const branchRows = await anyDb.select({ id: tables.branches.id, name: tables.branches.name }).from(tables.branches);
    for (const branch of branchRows) namesById.set(Number(branch.id), branch.name);
  }

  return {
    status: 'success',
    items: (await withBranchScope(anyDb, 'package', items)).map(({ all_branches, branch_ids, ...item }: any) => ({
      ...item,
      branch_name: branchScopeLabel({ all_branches, branch_ids }, namesById)
    })),
    total: countResult?.count || 0,
    page,
    pageSize
  };
}

export async function toggleTicketStatusImpl(
  anyDb: any,
  tables: { ticket_packages: any; auditLogs: any },
  id: number,
  RUN_ENV: any,
  staffInfo?: { id: number; email: string; fullname: string },
  restrictToBranchIds: number[] | null = null
) {
  const existing = await anyDb.query.ticket_packages.findFirst({
    where: eq(tables.ticket_packages.id, id)
  });

  if (!existing) {
    const err: any = new Error('Gói vé không tồn tại');
    err.statusCode = 404;
    throw err;
  }

  if (!staffMayModify(await readBranchScope(anyDb, 'package', id), restrictToBranchIds)) {
    const err: any = new Error('Bạn không có quyền thay đổi trạng thái gói vé này');
    err.statusCode = 403;
    throw err;
  }

  const newStatus = !existing.is_active;

  await anyDb
    .update(tables.ticket_packages)
    .set({
      is_active: newStatus,
      updated_at: formatDateForDb(new Date())
    })
    .where(eq(tables.ticket_packages.id, id));



  const auditOld = buildAuditPayload(existing);
  const auditNew = buildAuditPayload({ ...existing, is_active: newStatus });

  if (staffInfo) {
    await logAuditAction(
      anyDb,
      tables.auditLogs,
      'update',
      'ticket_package',
      id,
      `${newStatus ? 'Kích hoạt' : 'Ngừng hoạt động'} gói vé: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return { ok: true, is_active: newStatus };
}
