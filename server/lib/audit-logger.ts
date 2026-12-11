import { AsyncLocalStorage } from 'node:async_hooks';
import { eq, and, gte, lte, desc, count, or, inArray, notInArray, sql } from 'drizzle-orm';
import { clampPage } from './paging';
import { idsRankOrder, matchCondition, matchingIds, type SearchMatch } from './text-search';

// ==================== WHERE THE REQUEST CAME FROM ====================

/** Longest browser text kept on an audit line. */
const USER_AGENT_MAX_LENGTH = 500;

type RequestOrigin = { ipAddress: string | null; userAgent: string | null };

/** The address and browser of the request being served; set once per request by the worker (runWithRequestOrigin). */
const requestOrigin = new AsyncLocalStorage<RequestOrigin>();

/**
 * Runs the rest of a request with its address and browser known, so every audit line it writes records them without
 * each caller passing them. Outside a request (scheduled jobs, tests) both stay empty.
 */
export function runWithRequestOrigin<T>(ipAddress: string | null | undefined, userAgent: string | null | undefined, next: () => T): T {
  const origin: RequestOrigin = {
    ipAddress: (ipAddress || '').trim() || null,
    userAgent: (userAgent || '').trim().slice(0, USER_AGENT_MAX_LENGTH) || null
  };
  return requestOrigin.run(origin, next);
}

/**
 * Log an audit action
 * Records staff actions for security and compliance
 *
 * @param db - Drizzle database instance
 * @param auditLogsTable - Audit logs table
 * @param action - The action performed (e.g., 'create', 'update', 'delete')
 * @param module - The module affected (e.g., 'staff', 'roles', 'movies')
 * @param entityId - The ID of the entity affected
 * @param details - The sentence of the line ("Gỡ quyền Super Admin"), stored in description (migration 0014) and, as
 *                  before, in old_values when there are no old values
 * @param staffId - The ID of the staff performing the action
 * @param staffEmail - The email of the staff performing the action
 * @param staffFullname - The full name of the staff performing the action
 * @param oldValues - Old values before change (JSON string)
 * @param newValues - New values after change (JSON string)
 */
export async function logAuditAction(
  db: any,
  auditLogsTable: any,
  action: string,
  module: string,
  entityId: number | string | null,
  details: string,
  staffId: number,
  staffEmail: string,
  staffFullname: string,
  oldValues?: string,
  newValues?: string
) {
  const now = new Date().toISOString();

  try {
    await db.insert(auditLogsTable).values({
      staffId,
      staffEmail,
      staffFullname,
      action,
      entityType: module,
      // No record (for example "Khởi tạo vai trò"): a real NULL, not the text "null"
      entityId: entityId === null || entityId === undefined || entityId === '' ? null : String(entityId),
      // old_values keeps its old use (the sentence when there is no "before"), so old lines and screens read the same
      oldValues: oldValues || details,
      newValues: newValues,
      description: String(details ?? '').trim() || null,
      ipAddress: requestOrigin.getStore()?.ipAddress ?? null,
      userAgent: requestOrigin.getStore()?.userAgent ?? null,
      createdAt: now
    });
  } catch (error) {
    // Log errors but don't throw - audit logging shouldn't break the main flow
    console.error('Failed to log audit action:', error);
  }
}

/**
 * The most readable name of the record an audit line is about (booking code, code, name, title ...), taken from the
 * saved values, the new ones first. Empty when there is none: the internal id is never shown.
 */
export function auditEntityName(...rawValuesList: Array<string | null | undefined>): string {
  for (const rawValues of rawValuesList) {
    if (!rawValues) continue;
    try {
      const values = JSON.parse(rawValues);
      const name = values?.booking_code || values?.code || values?.name || values?.fullname || values?.title || values?.email;
      if (name) return String(name);
    } catch {
      // values that are not JSON have no name to show
    }
  }
  return '';
}

/** Ids of the lines of one entity type on a page (entity_id may come back as a number or as text) */
function entityIdsOf(rows: any[], entityType: string): number[] {
  const ids = rows
    .filter((row) => row.entityType === entityType)
    .map((row) => Number(row.entityId))
    .filter((id) => Number.isInteger(id) && id > 0);
  return [...new Set(ids)];
}

/**
 * The order code of every line of a page that is about an order ('booking', entity_id = the order) or one of its money
 * rows ('payment', entity_id = the money row): the booking code, or the transfer code while the order has none yet.
 * Two queries for the whole page (money rows -> their orders, then the orders), never one per line. Lines about
 * anything else, and money rows with no order (a transfer that was ignored), get ''.
 */
async function orderCodesOfLines(db: any, tables: any, rows: any[]): Promise<string[]> {
  const { bookings, payments } = tables;
  if (!bookings) return rows.map(() => '');

  const paymentIds = payments ? entityIdsOf(rows, 'payment') : [];
  const orderOfPayment = new Map<number, number>();
  if (paymentIds.length > 0) {
    const moneyRows = await db
      .select({ id: payments.id, booking_id: payments.booking_id })
      .from(payments)
      .where(inArray(payments.id, paymentIds));
    for (const moneyRow of moneyRows) {
      if (moneyRow.booking_id) orderOfPayment.set(Number(moneyRow.id), Number(moneyRow.booking_id));
    }
  }

  const orderOfLine = (row: any): number | undefined => {
    if (row.entityType === 'booking') return Number(row.entityId) || undefined;
    if (row.entityType === 'payment') return orderOfPayment.get(Number(row.entityId));
    return undefined;
  };
  const orderIds = [...new Set(rows.map(orderOfLine).filter((id): id is number => Number.isInteger(id) && (id as number) > 0))];
  const codeOfOrder = new Map<number, string>();
  if (orderIds.length > 0) {
    const orders = await db
      .select({ id: bookings.id, booking_code: bookings.booking_code, pay_txt_code: bookings.pay_txt_code })
      .from(bookings)
      .where(inArray(bookings.id, orderIds));
    for (const order of orders) codeOfOrder.set(Number(order.id), order.booking_code || order.pay_txt_code || '');
  }

  return rows.map((row) => {
    const orderId = orderOfLine(row);
    return (orderId && codeOfOrder.get(orderId)) || '';
  });
}

/** The full values of one audit line (before / after / browser), read when the detail dialog opens.
 * scope: the same caller limit as the list (auditScopeCondition), so a line the list hides cannot be read by its id. */
export async function getAuditLogByIdImpl(db: any, tables: any, id: number, scope: AuditLogScope = {}) {
  const { auditLogs } = tables;
  if (!Number.isInteger(id) || id <= 0) return null;
  const [log] = await db
    .select({
      id: auditLogs.id,
      description: auditLogs.description,
      oldValues: auditLogs.oldValues,
      newValues: auditLogs.newValues,
      userAgent: auditLogs.userAgent
    })
    .from(auditLogs)
    .where(and(eq(auditLogs.id, id), auditScopeCondition(tables, scope)))
    .limit(1);
  return log ? { status: 'success', log } : null;
}

// ==================== FILTERS AND CALLER LIMIT ====================

/** Who is reading the log. Both empty = no limit (Super Admin, scheduled jobs, tests). */
export interface AuditLogScope {
  /** The caller's branches; null / undefined = Super Admin, sees every line */
  restrictToBranchIds?: number[] | null;
  /** The caller's own staff id: their own lines are always theirs to see */
  callerStaffId?: number;
}

/** The filters of the list, also used by the export */
export interface AuditLogFilters extends AuditLogScope {
  module?: string;
  action?: string;
  staffId?: number;
  /** Lines by the staff of this branch (staff_branches): audit lines have no branch of their own */
  branchId?: number;
  from?: string;
  to?: string;
  search?: string;
}

/** The ids of the staff who work in the given branches, as a subquery for "staff_id IN (...)" */
function staffOfBranches(staff_branches: any, branchIds: number[]) {
  return sql`(SELECT ${staff_branches.staffId} FROM ${staff_branches} WHERE ${inArray(staff_branches.branchId, branchIds)})`;
}

/**
 * The lines a staff member who is not a Super Admin may see, the same rule as the staff list (staff-management.ts):
 * lines by the staff of their branches, Super Admins left out, plus their own lines. Without the staff tables only
 * their own lines are shown, never every line. undefined = no limit.
 */
function auditScopeCondition(tables: any, scope: AuditLogScope) {
  const { restrictToBranchIds, callerStaffId } = scope;
  if (restrictToBranchIds === null || restrictToBranchIds === undefined) return undefined;
  const { auditLogs, staff_branches, staffs } = tables;
  const ownLines = callerStaffId ? eq(auditLogs.staffId, callerStaffId) : sql`1 = 0`;
  if (!staff_branches || !staffs || restrictToBranchIds.length === 0) return ownLines;
  const colleagueLines = and(
    inArray(auditLogs.staffId, staffOfBranches(staff_branches, restrictToBranchIds)),
    notInArray(auditLogs.staffId, sql`(SELECT ${staffs.id} FROM ${staffs} WHERE ${eq(staffs.isSuperAdmin, true)})`)
  );
  return or(colleagueLines, ownLines);
}

/**
 * Every filter and the caller limit in one condition (undefined = none), and the search's match for the ranking.
 * Shared by the list and the export.
 */
async function auditLogsWhere(db: any, tables: any, params: AuditLogFilters): Promise<{ where: any; match?: SearchMatch }> {
  const { auditLogs, staff_branches } = tables;
  const { module, action, staffId, branchId, from, to, restrictToBranchIds } = params;

  // All filters go into one list and are joined with AND. (Calling .where() several times does not add up: each
  // call replaces the one before, so only the last filter used to apply.)
  const conditions: any[] = [];
  if (module) conditions.push(eq(auditLogs.entityType, module));
  if (action) conditions.push(eq(auditLogs.action, action));
  if (staffId) conditions.push(eq(auditLogs.staffId, staffId));
  if (branchId) {
    // A branch outside the caller's own gives nothing, never a way around their limit
    const outsideMine = Array.isArray(restrictToBranchIds) && !restrictToBranchIds.includes(branchId);
    conditions.push(
      outsideMine || !staff_branches ? sql`1 = 0` : inArray(auditLogs.staffId, staffOfBranches(staff_branches, [branchId]))
    );
  }
  // Date range filtering
  if (from) conditions.push(gte(auditLogs.createdAt, from));
  if (to) conditions.push(lte(auditLogs.createdAt, to));
  const scope = auditScopeCondition(tables, params);
  if (scope) conditions.push(scope);
  // Search across several fields, trimmed, among the lines the filters above keep. The email and the action are plain
  // ASCII; the name, the saved values (JSON with record names) and the description may carry accents. Only these
  // columns are read in the search step (not new_values).
  const match = await matchingIds(
    db,
    {
      from: auditLogs,
      id: auditLogs.id,
      text: [auditLogs.staffFullname, auditLogs.oldValues, auditLogs.description],
      plain: [auditLogs.staffEmail, auditLogs.action],
      where: and(...conditions)
    },
    params.search
  );
  const searchCondition = matchCondition(auditLogs.id, match);
  if (searchCondition) conditions.push(searchCondition);
  return { where: conditions.length > 0 ? and(...conditions) : undefined, match };
}

// ==================== LIST ====================

/**
 * Get audit logs with filtering
 *
 * @param db - Drizzle database instance
 * @param tables - auditLogs; bookings and payments for the order codes; staff_branches and staffs for the branch
 *                 filter and the caller limit
 * @param params - Query parameters
 * @returns Paginated audit logs
 */
export async function getAuditLogsImpl(db: any, tables: any, params: AuditLogFilters & { page: number; pageSize: number }) {
  const { auditLogs } = tables;
  // The page size is capped at 100 and a bad page number becomes 1
  const { page, pageSize } = clampPage(params.page, params.pageSize);
  const offset = (page - 1) * pageSize;
  const { where: whereClause, match } = await auditLogsWhere(db, tables, params);

  // The saved values are read to name the record, but not sent: the detail route gives them for one line
  const rows = await db
    .select({
      id: auditLogs.id,
      staffId: auditLogs.staffId,
      staffEmail: auditLogs.staffEmail,
      staffFullname: auditLogs.staffFullname,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      ipAddress: auditLogs.ipAddress,
      // the browser, shown in words in the "Thiết bị" column
      userAgent: auditLogs.userAgent,
      createdAt: auditLogs.createdAt,
      oldValues: auditLogs.oldValues,
      newValues: auditLogs.newValues
    })
    .from(auditLogs)
    .where(whereClause)
    // Newest first; lines holding the search text as typed come before those matching only without accents
    .orderBy(...idsRankOrder(auditLogs.id, match), desc(auditLogs.createdAt))
    .limit(pageSize)
    .offset(offset);

  // The internal id is read to find the order, but not sent: staff see the order code (booking_code) instead
  const orderCodes = await orderCodesOfLines(db, tables, rows);
  const items = rows.map(({ oldValues, newValues, entityId, ...row }: any, index: number) => ({
    ...row,
    entity_name: auditEntityName(newValues, oldValues),
    booking_code: orderCodes[index]
  }));

  // Total count with the same filters
  const [totalResult] = await db.select({ count: count() }).from(auditLogs).where(whereClause);

  return {
    items,
    total: totalResult?.count || 0,
    page,
    pageSize
  };
}

// ==================== EXPORT ====================

/** The most lines one export returns; the screen says so when the filters match more */
export const AUDIT_EXPORT_MAX_ROWS = 10000;
/** Lines read per query. The order code comes from joins, so no "IN (...)" list grows with the chunk (D1 limit). */
const AUDIT_EXPORT_CHUNK = 500;

/** A saved value that is a sentence, not a record: older lines keep their sentence there (see logAuditAction) */
function sentenceOf(text: string | null | undefined): string {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') return '';
  } catch {
    // not JSON: a sentence
  }
  return trimmed;
}

/** The sentence(s) of a line as the detail dialog shows them: description, then a sentence kept in the values, once */
function auditNoteText(row: { description?: string | null; oldValues?: string | null; newValues?: string | null }): string {
  const sentences = [row.description, row.oldValues, row.newValues].map(sentenceOf).filter(Boolean);
  return [...new Set(sentences)].join(' | ');
}

/**
 * The lines matching the list's filters, every page, newest first, at most maxRows, for the CSV of the screen.
 * Each line carries what the CSV shows and no internal id (no line id, staff id or record id).
 * truncated = the filters match more lines than were returned.
 */
export async function exportAuditLogsImpl(db: any, tables: any, params: AuditLogFilters, maxRows: number = AUDIT_EXPORT_MAX_ROWS) {
  const { auditLogs, bookings, payments } = tables;
  const { where: whereClause } = await auditLogsWhere(db, tables, params);
  const [totalResult] = await db.select({ count: count() }).from(auditLogs).where(whereClause);
  const total = Number(totalResult?.count || 0);
  const wanted = Math.min(total, maxRows);

  // The order of a line: the booking itself, or the booking of a money row (same rule as orderCodesOfLines)
  const isBookingLine = eq(auditLogs.entityType, 'booking');
  const isPaymentLine = eq(auditLogs.entityType, 'payment');
  const fields: Record<string, any> = {
    staffEmail: auditLogs.staffEmail,
    staffFullname: auditLogs.staffFullname,
    action: auditLogs.action,
    entityType: auditLogs.entityType,
    ipAddress: auditLogs.ipAddress,
    userAgent: auditLogs.userAgent,
    createdAt: auditLogs.createdAt,
    description: auditLogs.description,
    oldValues: auditLogs.oldValues,
    newValues: auditLogs.newValues
  };
  if (bookings) {
    fields.order_booking_code = bookings.booking_code;
    fields.order_pay_txt_code = bookings.pay_txt_code;
  }

  const items: any[] = [];
  for (let offset = 0; offset < wanted; offset += AUDIT_EXPORT_CHUNK) {
    let query = db.select(fields).from(auditLogs).$dynamic();
    if (bookings && payments) {
      query = query
        .leftJoin(payments, and(isPaymentLine, eq(payments.id, auditLogs.entityId)))
        .leftJoin(
          bookings,
          or(and(isBookingLine, eq(bookings.id, auditLogs.entityId)), and(isPaymentLine, eq(bookings.id, payments.booking_id)))
        );
    } else if (bookings) {
      query = query.leftJoin(bookings, and(isBookingLine, eq(bookings.id, auditLogs.entityId)));
    }
    const rows = await query
      .where(whereClause)
      // the id breaks ties, so a line never shows on two chunks
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(Math.min(AUDIT_EXPORT_CHUNK, wanted - offset))
      .offset(offset);
    for (const { description, oldValues, newValues, order_booking_code, order_pay_txt_code, ...row } of rows) {
      items.push({
        ...row,
        entity_name: auditEntityName(newValues, oldValues),
        booking_code: order_booking_code || order_pay_txt_code || '',
        note: auditNoteText({ description, oldValues, newValues })
      });
    }
    if (rows.length === 0) break;
  }

  return { items, total, truncated: total > items.length, limit: maxRows };
}
