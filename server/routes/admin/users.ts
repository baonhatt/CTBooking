import { eq, asc, desc, count, sql, and, inArray } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds } from '../../lib/text-search';
import { formatDateForDb } from '../../lib/date-utils';
import { logAuditAction } from '../../lib/audit-logger';
import { withOrderLines } from '../../lib/order-lines';

export async function getUsersImpl(
  anyDb: any,
  tables: { users: any; accounts: any; bookings: any },
  args: {
    page: number;
    pageSize: number;
    q: string;
    status?: string;
    // 'yes' = has at least one order, 'no' = never ordered, anything else = all
    has_bookings?: string;
    // Column to sort by (USER_SORTS); unknown = newest account first
    sort?: string;
    dir?: string;
  }
) {
  const { page, pageSize, q, status, has_bookings, sort, dir } = args;
  const skip = (page - 1) * pageSize;
  const bookingCountSq = anyDb
    .select({
      userId: tables.bookings.user_id,
      count: count(tables.bookings.id).as('count'),
      lastBookingAt: sql<string | null>`max(${tables.bookings.created_at})`.as('last_booking_at_sq'),
      // Money really paid: paid orders only, the same rule as the detail's "Tổng chi tiêu" and the dashboard's top customers
      paidTotal: sql<number>`coalesce(sum(CASE WHEN ${tables.bookings.payment_status} = 'paid' THEN ${tables.bookings.total_price} ELSE 0 END), 0)`.as(
        'paid_total_sq'
      )
    })
    .from(tables.bookings)
    .groupBy(tables.bookings.user_id)
    .as('booking_counts');
  const conditions: any[] = [];
  // Account status filter: 'active' or 'inactive' (anything else means all)
  if (status === 'active') conditions.push(eq(tables.accounts.is_active, true));
  if (status === 'inactive') conditions.push(eq(tables.accounts.is_active, false));
  // The text is trimmed, so spaces pasted around a name or phone never hide the customer. The email and phone are
  // plain ASCII; the name may carry accents. Read among the customers the status filter keeps.
  const match = await matchingIds(
    anyDb,
    {
      from: tables.users,
      id: tables.users.id,
      text: [tables.users.fullname],
      plain: [tables.accounts.email, tables.users.phone],
      join: (query: any) => query.innerJoin(tables.accounts, eq(tables.users.id, tables.accounts.user_id)),
      where: and(...conditions)
    },
    q
  );
  const searchCondition = matchCondition(tables.users.id, match);
  if (searchCondition) conditions.push(searchCondition);
  if (has_bookings === 'yes') conditions.push(sql`${bookingCountSq.userId} IS NOT NULL`);
  if (has_bookings === 'no') conditions.push(sql`${bookingCountSq.userId} IS NULL`);
  const whereCondition = conditions.length > 0 ? and(...conditions) : undefined;
  // The list columns a click on their title sorts by; ties keep the newest account first
  const USER_SORTS: Record<string, any> = {
    created_at: tables.users.created_at,
    fullname: tables.users.fullname,
    total_bookings: sql`coalesce(max(${bookingCountSq.count}), 0)`,
    total_spent: sql`coalesce(max(${bookingCountSq.paidTotal}), 0)`,
    last_booking_at: sql`max(${bookingCountSq.lastBookingAt})`
  };
  const sortColumn = USER_SORTS[String(sort || '')] || tables.users.created_at;
  const sortOrder = dir === 'asc' ? asc(sortColumn) : desc(sortColumn);
  // The default order (newest account first) puts customers holding the search text as typed first
  const rankOrder = sortColumn === tables.users.created_at && dir !== 'asc' ? idsRankOrder(tables.users.id, match) : [];
  const itemsQuery = anyDb
    .select({
      user: tables.users,
      email: sql<string>`max(${tables.accounts.email})`.as('email'),
      is_active_agg: sql<number>`max(CASE WHEN ${tables.accounts.is_active} THEN 1 ELSE 0 END)`.as('is_active_agg'),
      bookings_count: sql<number>`coalesce(max(${bookingCountSq.count}), 0)`.as('bookings_count'),
      // Login type (email / google ...) and the time of the last booking, for the list columns
      login_type_agg: sql<string>`max(${tables.accounts.login_type})`.as('login_type_agg'),
      last_booking_at: sql<string | null>`max(${bookingCountSq.lastBookingAt})`.as('last_booking_at'),
      total_spent: sql<number>`coalesce(max(${bookingCountSq.paidTotal}), 0)`.as('total_spent')
    })
    .from(tables.users)
    .innerJoin(tables.accounts, eq(tables.users.id, tables.accounts.user_id))
    .leftJoin(bookingCountSq, eq(tables.users.id, bookingCountSq.userId))
    .where(whereCondition)
    .groupBy(tables.users.id)
    .orderBy(...rankOrder, sortOrder, desc(tables.users.created_at), desc(tables.users.id))
    .limit(pageSize)
    .offset(skip);
  const items = await itemsQuery;
  const [totalRes] = await anyDb
    .select({
      count: sql<number>`count(distinct ${tables.users.id})`.as('count')
    })
    .from(tables.users)
    .innerJoin(tables.accounts, eq(tables.users.id, tables.accounts.user_id))
    .leftJoin(bookingCountSq, eq(tables.users.id, bookingCountSq.userId))
    .where(whereCondition);
  const total = totalRes?.count || 0;
  const mapped = items.map((item: any) => ({
    id: item.user.id,
    fullname: item.user.fullname || '',
    phone: item.user.phone || '',
    email: item.email || '',
    is_active: (item.is_active_agg ?? 1) > 0,
    total_bookings: Number(item.bookings_count || 0),
    login_type: item.login_type_agg || 'email',
    last_booking_at: item.last_booking_at || null,
    total_spent: Number(item.total_spent || 0),
    created_at: item.user.created_at,
    updated_at: item.user.updated_at
  }));
  return { items: mapped, page, pageSize, total };
}

export async function getUserByIdImpl(
  anyDb: any,
  tables: { users: any; bookings: any; movies: any; ticket_packages: any; auditLogs: any },
  id: number
) {
  // Only the columns the detail shows (the account's password hash is never read)
  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, id),
    columns: { id: true, fullname: true, phone: true, gender: true, dob: true, created_at: true, updated_at: true },
    with: {
      accounts: { columns: { email: true, is_active: true, login_type: true, created_at: true } }
    }
  });

  if (!user) return null;

  // Get tracking data from audit logs
  const [createLog] = await anyDb
    .select({ staffFullname: tables.auditLogs.staffFullname })
    .from(tables.auditLogs)
    .where(
      and(
        eq(tables.auditLogs.entityType, 'user'),
        eq(tables.auditLogs.entityId, String(id)),
        eq(tables.auditLogs.action, 'create')
      )
    )
    .orderBy(tables.auditLogs.createdAt)
    .limit(1);

  const [updateLog] = await anyDb
    .select({ staffFullname: tables.auditLogs.staffFullname })
    .from(tables.auditLogs)
    .where(
      and(
        eq(tables.auditLogs.entityType, 'user'),
        eq(tables.auditLogs.entityId, String(id)),
        eq(tables.auditLogs.action, 'update')
      )
    )
    .orderBy(desc(tables.auditLogs.createdAt))
    .limit(1);

  const bookingsdata = await anyDb
    .select({
      booking: {
        id: tables.bookings.id,
        booking_code: tables.bookings.booking_code,
        // the transfer code, shown for an order that never got a booking code (unpaid, cancelled)
        pay_txt_code: tables.bookings.pay_txt_code,
        ticket_count: tables.bookings.ticket_count,
        total_price: tables.bookings.total_price,
        payment_method: tables.bookings.payment_method,
        payment_status: tables.bookings.payment_status,
        created_at: tables.bookings.created_at
      }
    })
    .from(tables.bookings)
    .where(eq(tables.bookings.user_id, id))
    .orderBy(desc(tables.bookings.created_at))
    .limit(10);

  // Real totals: the list above is capped at 10 rows and now holds paid and unpaid bookings
  const [totalBookingsRow] = await anyDb
    .select({ count: count() })
    .from(tables.bookings)
    .where(eq(tables.bookings.user_id, id));
  const [paidBookingsRow] = await anyDb
    .select({ count: count() })
    .from(tables.bookings)
    .where(and(eq(tables.bookings.user_id, id), eq(tables.bookings.payment_status, 'paid')));
  // Money the customer really paid, and the time of the latest order (any status)
  const [paidTotalRow] = await anyDb
    .select({ total: sql<number>`coalesce(sum(${tables.bookings.total_price}), 0)` })
    .from(tables.bookings)
    .where(and(eq(tables.bookings.user_id, id), eq(tables.bookings.payment_status, 'paid')));
  const [lastBookingRow] = await anyDb
    .select({ lastAt: sql<string | null>`max(${tables.bookings.created_at})` })
    .from(tables.bookings)
    .where(eq(tables.bookings.user_id, id));
  // The movies and packages of each order are its lines (as bought)
  const bookings = await withOrderLines(
    anyDb,
    bookingsdata.map((row: any) => row.booking)
  );
  const mapped = {
    id: user.id,
    fullname: user.fullname || '',
    phone: user.phone || '',
    gender: user.gender || null,
    dob: user.dob || null,
    email: user.accounts[0]?.email || '',
    is_active: user.accounts[0]?.is_active ?? true,
    login_type: user.accounts[0]?.login_type || 'email',
    account_created_at: user.accounts[0]?.created_at,
    user_created_at: user.created_at,
    user_updated_at: user.updated_at,
    recent_bookings: bookings.map((b: any) => ({
      id: b.id,
      booking_code: b.booking_code || '',
      pay_txt_code: b.pay_txt_code || '',
      items: b.items,
      ticket_count: b.ticket_count,
      total_price: Number(b.total_price),
      payment_method: b.payment_method,
      payment_status: b.payment_status,
      created_at: b.created_at
    })),
    total_bookings: Number(totalBookingsRow?.count || 0),
    paid_bookings: Number(paidBookingsRow?.count || 0),
    total_spent: Number(paidTotalRow?.total || 0),
    last_booking_at: lastBookingRow?.lastAt || null,
    created_by_staff_name: createLog?.staffFullname || null,
    updated_by_staff_name: updateLog?.staffFullname || null
  };

  return mapped;
}

// Lock or unlock a customer: sets accounts.is_active for every account of the user.
// Locking also deletes the user's tokens so every session ends at once. The reason goes into the audit log.
export async function setUserActiveImpl(
  anyDb: any,
  tables: { users: any; accounts: any; tokens: any; auditLogs: any },
  id: number,
  isActive: boolean,
  reason: string,
  staffInfo: { id: number; email: string; fullname: string }
) {
  const user = await anyDb.query.users.findFirst({
    where: eq(tables.users.id, id),
    with: { accounts: true }
  });
  if (!user || !user.accounts || user.accounts.length === 0) {
    const err: any = new Error('Không tìm thấy khách hàng');
    err.statusCode = 404;
    throw err;
  }

  const accountIds: number[] = user.accounts.map((account: any) => account.id);
  const wasActive = user.accounts.some((account: any) => account.is_active !== false);
  const cleanReason = String(reason || '').trim().slice(0, 500);

  await anyDb
    .update(tables.accounts)
    .set({ is_active: isActive, updated_at: formatDateForDb(new Date()) })
    .where(inArray(tables.accounts.id, accountIds));

  if (!isActive) {
    await anyDb.delete(tables.tokens).where(inArray(tables.tokens.account_id, accountIds));
  }

  const customerName = user.fullname || user.accounts[0]?.email || '';
  const newValues: Record<string, unknown> = {
    fullname: customerName,
    email: user.accounts[0]?.email || '',
    is_active: isActive
  };
  if (cleanReason) newValues.reason = cleanReason;
  await logAuditAction(
    anyDb,
    tables.auditLogs,
    isActive ? 'unlock' : 'lock',
    'user',
    id,
    `${isActive ? 'Mở khóa' : 'Khóa'} tài khoản khách hàng: ${customerName}${cleanReason ? ` - Lý do: ${cleanReason}` : ''}`,
    staffInfo.id,
    staffInfo.email,
    staffInfo.fullname,
    JSON.stringify({ fullname: customerName, email: user.accounts[0]?.email || '', is_active: wasActive }),
    JSON.stringify(newValues)
  );

  return {
    status: 'success',
    message: isActive ? 'Đã mở khóa tài khoản' : 'Đã khóa tài khoản',
    is_active: isActive
  };
}
