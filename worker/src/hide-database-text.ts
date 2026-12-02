import type { Context, Next } from 'hono';
import { INTERNAL_ERROR_MESSAGE, looksLikeDatabaseMessage } from '../../server/lib/db-errors';
import { CUSTOMER_TRY_AGAIN } from './utils';

/**
 * No database text in a reply. Many routes answer an error with err.message, and drizzle's message is the SQL
 * ("Failed query: insert into ... params: ..."). In an error reply each top-level text that looks like database text is
 * replaced by a generic message; the other keys (status, success, code ...) and the status code stay, and the original
 * goes to the logs. A body that is not a JSON object is replaced as a whole when it carries such text. Routes that know
 * the cause (a duplicate code, a missing field) answer with their own message, which is left alone.
 * The generic message is the staff one on /api/admin/*, and the customer one ("Hệ thống đang bận...") elsewhere.
 */
export async function hideDatabaseText(c: Context, next: Next) {
  await next();
  if (c.res.status < 400 || !String(c.res.headers.get('content-type') || '').includes('application/json')) return;
  const text = await c.res.clone().text();
  const path = new URL(c.req.url).pathname;
  const replacement = path.startsWith('/api/admin') ? INTERNAL_ERROR_MESSAGE : CUSTOMER_TRY_AGAIN;
  const cleaned = withoutDatabaseText(text, replacement);
  if (!cleaned) return;
  console.error(
    `[Worker Error] database text removed from a ${c.res.status} reply to ${c.req.method} ${path}: ${text}`
  );
  const headers = new Headers(c.res.headers);
  headers.delete('content-length');
  c.res = new Response(JSON.stringify(cleaned), { status: c.res.status, headers });
}

/**
 * The reply body without database text, or null when it has none. Each value is checked after JSON decoding (in the
 * raw text the quotes of the SQL are escaped). Nested values that carry database text (a stack, details) are dropped.
 */
export function withoutDatabaseText(
  text: string,
  replacement: string = INTERNAL_ERROR_MESSAGE
): Record<string, unknown> | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return looksLikeDatabaseMessage(text) ? { status: 'error', message: replacement } : null;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return looksLikeDatabaseMessage(typeof body === 'string' ? body : JSON.stringify(body))
      ? { status: 'error', message: replacement }
      : null;
  }
  let changed = false;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (typeof value === 'string' && looksLikeDatabaseMessage(value)) {
      cleaned[key] = replacement;
      changed = true;
    } else if (value !== null && typeof value === 'object' && carriesDatabaseText(value)) {
      changed = true; // dropped
    } else {
      cleaned[key] = value;
    }
  }
  return changed ? cleaned : null;
}

/** True when a nested value holds database text in any of its strings */
function carriesDatabaseText(value: unknown): boolean {
  if (typeof value === 'string') return looksLikeDatabaseMessage(value);
  if (value && typeof value === 'object')
    return Object.values(value as Record<string, unknown>).some(carriesDatabaseText);
  return false;
}
