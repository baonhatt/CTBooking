// Database errors as staff and customers may see them.
//
// drizzle wraps a D1 / SQLite error in its own Error whose message is "Failed query: <the SQL> params: <values>"; the
// driver's message ("UNIQUE constraint failed: vouchers.code: SQLITE_CONSTRAINT") is only in `cause`. So a duplicate
// is found by walking the cause chain, and a message that carries SQL is never sent to a browser.

const UNIQUE_PATTERN = /UNIQUE constraint failed:\s*([A-Za-z0-9_.]+)/i;

/** Signs of a database message (SQL text, driver codes): such a message is replaced by a generic one in replies. */
// SQL is matched only with quoted names, as drizzle writes them, so a sentence such as "select a branch from the list"
// is never taken for SQL. Bare D1 errors (D1_ERROR, D1_TYPE_ERROR, D1_EXEC_ERROR ...) and SQLite's "no such ..." too.
const SQL_LEAK_PATTERN =
  /Failed query:|SQLITE_[A-Z_]+|\bD1_[A-Z_]+|\bconstraint failed\b|\bno such (column|table)\b|\binsert\s+into\s+["`]|\bdelete\s+from\s+["`]|\bupdate\s+["`]\w+["`]\s+set\b|\bselect\s+["`(*][^]*?\bfrom\s+["`]/i;

/** The message shown instead of a database message (staff wording; customer replies use CUSTOMER_TRY_AGAIN). */
export const INTERNAL_ERROR_MESSAGE = 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.';

/** The error and every `cause` under it (drizzle nests the driver error, D1 sometimes nests once more). */
function errorChain(err: unknown): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = err;
  while (current && chain.length < 6 && !chain.includes(current)) {
    chain.push(current);
    current = (current as any)?.cause;
  }
  return chain;
}

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err;
  return String((err as any)?.message ?? '');
}

/** The "table.column" a UNIQUE constraint refused, or null when the error is not a duplicate. */
export function uniqueViolationColumn(err: unknown): string | null {
  for (const link of errorChain(err)) {
    const match = UNIQUE_PATTERN.exec(messageOf(link));
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/**
 * True when the error is a UNIQUE refusal, for one of the given "table.column" names when any are given.
 * A unique index made by CREATE UNIQUE INDEX is reported with its columns too ("ticket_packages.code").
 */
export function isUniqueViolation(err: unknown, ...columns: string[]): boolean {
  const column = uniqueViolationColumn(err);
  if (!column) return false;
  return columns.length === 0 || columns.some((wanted) => wanted.toLowerCase() === column);
}

/** An error the routes answer with status 400 and this message. */
export function badRequest(message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode: 400 });
}

/** True when a text looks like a database message (SQL, driver code) that must not reach a browser. */
export function looksLikeDatabaseMessage(text: unknown): boolean {
  return typeof text === 'string' && SQL_LEAK_PATTERN.test(text);
}

/** The message a reply may carry for this error: its own message, unless that message is database text. */
export function safeErrorMessage(err: unknown, fallback: string = INTERNAL_ERROR_MESSAGE): string {
  const message = messageOf(err);
  if (!message || errorChain(err).some((link) => looksLikeDatabaseMessage(messageOf(link)))) return fallback;
  return message;
}
