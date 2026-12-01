import { sql, type SQL } from 'drizzle-orm';

/*
 * Customer account emails are compared without case and surrounding spaces: registration stores them in lower case,
 * but older accounts may hold capitals, and a customer may type "An@Gmail.com" at login. No two accounts differ only
 * in case (checked on live data, 01/12/2026), so the comparison finds at most one account.
 */

/** The email as stored for a new account: trimmed, lower case */
export function normalizeAccountEmail(email: unknown): string {
  return String(email ?? '').trim().toLowerCase();
}

/** WHERE condition: the account email column equals the given email, ignoring case and surrounding spaces */
export function accountEmailIs(column: unknown, email: unknown): SQL {
  return sql`lower(trim(${column})) = ${normalizeAccountEmail(email)}`;
}

/*
 * Staff emails follow the same rule: stored trimmed and in lower case from now on, compared without case and
 * surrounding spaces, because older staff rows may still hold an email as it was typed.
 */

/** The email as stored for a staff member: trimmed, lower case */
export const normalizeStaffEmail = normalizeAccountEmail;

/** WHERE condition: the staff email column equals the given email, ignoring case and surrounding spaces */
export const staffEmailIs = accountEmailIs;
