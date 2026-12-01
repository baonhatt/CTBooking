import { and, eq, isNull, sql } from 'drizzle-orm';
import { accountEmailIs, normalizeAccountEmail } from './account-email';

/*
 * Which customer account an order belongs to (bookings.user_id), user decision of 01/12/2026:
 *  - a signed-in customer: the account of the session, whatever email the form gives for the ticket (the email box is
 *    only where the ticket goes);
 *  - nobody signed in: the account whose email is the one typed, ignoring case and spaces; none = no account.
 * When a customer registers, their earlier orders with the same email and no account are given to the new account
 * (claimGuestOrders), so the admin counts them too.
 *
 * In this file, in order: finding the account of an order, the customer of a code check, giving guest orders to a new
 * account.
 */

export type OrderAccount = { user_id: number; email: string; fullname: string | null; phone: string | null };

/** The account (and its customer profile) an order belongs to, or null */
export async function findOrderAccount(
  db: any,
  tables: { accounts: any; users: any },
  args: { signedInAccountId?: unknown; email?: unknown }
): Promise<OrderAccount | null> {
  const signedInAccountId = Number(args.signedInAccountId);
  const condition =
    Number.isInteger(signedInAccountId) && signedInAccountId > 0
      ? eq(tables.accounts.id, signedInAccountId)
      : normalizeAccountEmail(args.email)
        ? accountEmailIs(tables.accounts.email, args.email)
        : null;
  if (!condition) return null;
  const [row] = await db
    .select({
      user_id: tables.users.id,
      email: tables.accounts.email,
      fullname: tables.users.fullname,
      phone: tables.users.phone
    })
    .from(tables.accounts)
    .innerJoin(tables.users, eq(tables.users.id, tables.accounts.user_id))
    .where(condition)
    .limit(1);
  return row ? { ...row, user_id: Number(row.user_id) } : null;
}

/**
 * The code check request with the customer the per-customer limit counts (POST /api/vr/voucher/validate): the
 * signed-in account, else the account of the email typed on the booking form, else that email alone. A user_id the
 * browser sent is always replaced, so nobody can read or dodge another customer's count.
 */
export async function withVoucherCustomer(
  db: any,
  tables: { accounts: any; users: any },
  signedInAccountId: unknown,
  body: any
): Promise<any> {
  const account = await findOrderAccount(db, tables, { signedInAccountId, email: body?.email });
  return { ...(body || {}), user_id: account?.user_id ?? undefined };
}

/** Gives a newly registered customer their earlier orders: same email (ignoring case and spaces), no account yet */
export async function claimGuestOrders(db: any, bookings: any, userId: number, email: unknown): Promise<void> {
  const normalized = normalizeAccountEmail(email);
  if (!bookings || !normalized || !(userId > 0)) return;
  await db
    .update(bookings)
    .set({ user_id: userId })
    .where(and(isNull(bookings.user_id), sql`lower(trim(${bookings.email})) = ${normalized}`));
}
