import type { Context, Next } from 'hono';
import { INTERNAL_ERROR_MESSAGE, looksLikeDatabaseMessage } from '../../server/lib/db-errors';

/**
 * No database text in a reply. Many routes answer an error with err.message, and drizzle's message is the SQL
 * ("Failed query: insert into ... params: ..."). Such a reply keeps its status but gets a generic message; the original
 * goes to the logs. Routes that know the cause (a duplicate code, a missing field) answer with their own message.
 */
export async function hideDatabaseText(c: Context, next: Next) {
  await next();
  if (c.res.status < 400 || !String(c.res.headers.get('content-type') || '').includes('application/json')) return;
  const text = await c.res.clone().text();
  if (!looksLikeDatabaseMessage(text)) return;
  const path = new URL(c.req.url).pathname;
  console.error(
    `[Worker Error] database text removed from a ${c.res.status} reply to ${c.req.method} ${path}: ${text}`
  );
  const headers = new Headers(c.res.headers);
  headers.delete('content-length');
  c.res = new Response(JSON.stringify({ status: 'error', message: INTERNAL_ERROR_MESSAGE }), {
    status: c.res.status,
    headers
  });
}
