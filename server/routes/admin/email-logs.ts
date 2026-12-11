import { eq, desc, and, or, sql, count, gte, lte, inArray } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds } from '../../lib/text-search';
import { clampPage } from '../../lib/paging';

/**
 * Which email lines a staff member who is not a Super Admin may see (restrictToBranchIds = their branches):
 * - a mail tied to an order: only when the order is in one of their branches;
 * - a mail to a staff member: only when that staff member works in one of their branches;
 * - a customer account mail tied to no order (OTP, password reset, welcome): everyone with the email-log right,
 *   as the customer list is shared by the whole chain.
 * null = Super Admin, no limit.
 * Also used by the "Email gửi lỗi" tab of "Việc cần xử lý" (action-items.ts), so the log and the tab show the same mails.
 */
export function emailBranchScopeCondition(tables: { email_logs: any; bookings: any; staff_branches?: any }, restrictToBranchIds: number[] | null) {
  if (restrictToBranchIds === null) return undefined;
  const { email_logs, bookings, staff_branches } = tables;
  // An empty list matches nothing, so a staff member without a branch still sees the customer account mails
  const branchIds = restrictToBranchIds.length > 0 ? restrictToBranchIds : [-1];
  const isStaffMail = sql`(coalesce(${email_logs.recipient_type}, 'user') = 'staff' OR ${email_logs.staff_id} IS NOT NULL)`;
  const orderInMyBranches = inArray(email_logs.booking_id, sql`(SELECT ${bookings.id} FROM ${bookings} WHERE ${inArray(bookings.branch_id, branchIds)})`);
  // Without the staff_branches table no staff mail is shown, never every one
  const staffInMyBranches = staff_branches
    ? inArray(
        email_logs.staff_id,
        sql`(SELECT ${staff_branches.staffId} FROM ${staff_branches} WHERE ${inArray(staff_branches.branchId, branchIds)})`
      )
    : sql`1 = 0`;
  return or(
    and(sql`${email_logs.booking_id} IS NOT NULL`, orderInMyBranches),
    and(sql`${email_logs.booking_id} IS NULL`, isStaffMail, staffInMyBranches),
    and(sql`${email_logs.booking_id} IS NULL`, sql`NOT ${isStaffMail}`)
  );
}

export async function getEmailLogsImpl(
  anyDb: any,
  tables: { email_logs: any; users: any; bookings: any; staff_branches?: any },
  query: {
    page?: string | number;
    limit?: string | number;
    status?: string;
    email_type?: string;
    // Recipient address, subject, or the code of the order (booking code or transfer content)
    search?: string;
    // 'user' (customers, also lines without a type) / 'staff'; anything else = both
    recipient_type?: string;
    // ISO times, inclusive: the client sends the bounds of whole Vietnam days
    from?: string;
    to?: string;
    // The caller's branches (getRestrictBranchIds); null or left out = Super Admin, every line
    restrictToBranchIds?: number[] | null;
  }
) {
  try {
    // The page size is capped at 100 and a bad page number becomes 1
    const { page, pageSize: limit } = clampPage(query.page, query.limit);
    const offset = (page - 1) * limit;
    const { email_logs, bookings } = tables;

    const whereConditions: any[] = [];

    if (query.status && query.status !== 'all') {
      whereConditions.push(eq(email_logs.status, query.status));
    }

    if (query.email_type && query.email_type !== 'all') {
      whereConditions.push(eq(email_logs.email_type, query.email_type));
    }

    if (query.recipient_type === 'staff') {
      whereConditions.push(eq(email_logs.recipient_type, 'staff'));
    } else if (query.recipient_type === 'user') {
      whereConditions.push(sql`coalesce(${email_logs.recipient_type}, 'user') <> 'staff'`);
    }

    if (query.from) whereConditions.push(gte(email_logs.created_at, query.from));
    if (query.to) whereConditions.push(lte(email_logs.created_at, query.to));

    const scope = emailBranchScopeCondition(tables, query.restrictToBranchIds ?? null);
    if (scope) whereConditions.push(scope);

    // The subject, the recipient, or the code of the order the email is about. The recipient and the codes are plain
    // ASCII; the subject may carry accents. The order is joined only here, so the count below needs no join.
    const match = await matchingIds(
      anyDb,
      {
        from: email_logs,
        id: email_logs.id,
        text: [email_logs.subject],
        plain: [email_logs.recipient, bookings.booking_code, bookings.pay_txt_code],
        join: (rows: any) => rows.leftJoin(bookings, eq(bookings.id, email_logs.booking_id)),
        where: and(...whereConditions)
      },
      query.search
    );
    const searchCondition = matchCondition(email_logs.id, match);
    if (searchCondition) whereConditions.push(searchCondition);

    const whereClause = whereConditions.length > 0 ? and(...whereConditions) : undefined;

    // Get total count
    const [totalRes] = await anyDb.select({ count: count() }).from(email_logs).where(whereClause);

    // Get logs joined with user or booking names if available
    const logs = await anyDb
      .select({
        id: email_logs.id,
        recipient: email_logs.recipient,
        subject: email_logs.subject,
        email_type: email_logs.email_type,
        status: email_logs.status,
        error_message: email_logs.error_message,
        // Tells a staff email (OTP of a staff member) from a customer email
        recipient_type: email_logs.recipient_type,
        user_id: email_logs.user_id,
        staff_id: email_logs.staff_id,
        booking_id: email_logs.booking_id,
        // Shown instead of the internal booking id
        booking_code: sql<string | null>`COALESCE(${bookings.booking_code}, ${bookings.pay_txt_code})`,
        sent_at: email_logs.sent_at,
        created_at: email_logs.created_at,
        updated_at: email_logs.updated_at
      })
      .from(email_logs)
      .leftJoin(bookings, eq(bookings.id, email_logs.booking_id))
      .where(whereClause)
      // Newest first; emails whose subject or recipient holds the search text as typed come before the others
      .orderBy(...idsRankOrder(email_logs.id, match), desc(email_logs.created_at), desc(email_logs.id))
      .limit(limit)
      .offset(offset);

    return {
      status: 200,
      data: logs,
      pagination: {
        total: Number(totalRes?.count || 0),
        page,
        limit,
        totalPages: Math.ceil(Number(totalRes?.count || 0) / limit)
      }
    };
  } catch (err: any) {
    console.error('[getEmailLogsImpl] Error:', err);
    return { status: 500, message: err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' };
  }
}
