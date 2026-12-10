import { AsyncLocalStorage } from 'node:async_hooks';
import { eq, and, gte, lte, desc, count, or, like, inArray } from 'drizzle-orm';
import { clampPage } from './paging';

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

/** The full values of one audit line (before / after / browser), read when the detail dialog opens */
export async function getAuditLogByIdImpl(db: any, tables: any, id: number) {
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
    .where(eq(auditLogs.id, id))
    .limit(1);
  return log ? { status: 'success', log } : null;
}

/**
 * Get audit logs with filtering
 *
 * @param db - Drizzle database instance
 * @param tables - Database tables object
 * @param params - Query parameters
 * @returns Paginated audit logs
 */
export async function getAuditLogsImpl(
  db: any,
  tables: any,
  params: {
    page: number;
    pageSize: number;
    module?: string;
    action?: string;
    staffId?: number;
    from?: string;
    to?: string;
    search?: string;
  }
) {
  const { auditLogs } = tables;
  const { module, action, staffId, from, to } = params;
  // Spaces typed around the words never stop a match
  const search = String(params.search || '').trim();
  // The page size is capped at 100 and a bad page number becomes 1
  const { page, pageSize } = clampPage(params.page, params.pageSize);
  const offset = (page - 1) * pageSize;

  // All filters go into one list and are joined with AND. (Calling .where() several times does not add up: each
  // call replaces the one before, so only the last filter used to apply.)
  const conditions: any[] = [];
  if (module) conditions.push(eq(auditLogs.entityType, module));
  if (action) conditions.push(eq(auditLogs.action, action));
  if (staffId) conditions.push(eq(auditLogs.staffId, staffId));
  // Date range filtering
  if (from) conditions.push(gte(auditLogs.createdAt, from));
  if (to) conditions.push(lte(auditLogs.createdAt, to));
  // Search across multiple fields
  if (search) {
    conditions.push(
      or(
        like(auditLogs.staffEmail, `%${search}%`),
        like(auditLogs.staffFullname, `%${search}%`),
        like(auditLogs.action, `%${search}%`),
        like(auditLogs.oldValues, `%${search}%`),
        like(auditLogs.description, `%${search}%`)
      )
    );
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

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
    .orderBy(desc(auditLogs.createdAt))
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
