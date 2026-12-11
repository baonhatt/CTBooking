import { and, count, desc, eq, gte, inArray, like, lt, lte, or, sql } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds, type SearchMatch } from '../../lib/text-search';
import * as schema from '../../../shared/schema';
import { formatDateForDb } from '../../lib/date-utils';
import { logAuditAction } from '../../lib/audit-logger';
import { readRefund, readStaffNote, refundText, staffFields } from '../../lib/payment-ledger';
import { vnRangeFromInputs, vnTodayDate } from '../../lib/vn-time';
import { confirmBookingImpl, type ConfirmStaff } from './confirm-booking';
import { ACCOUNT_CHECK_FAILED, accountKey, branchAccountNumber, receivingAccountMismatch } from '../webhook/sepay';
import { loadBranchPaymentAccounts } from '../../lib/catalog-lists';

/**
 * "Chuyển khoản chưa khớp": money that reached the bank account but matched no order. Read from the money ledger
 * (payments rows whose issue is 'unmatched', docs/thiet-ke-database-dat-ve.md D3). Staff either assign it to an order
 * (the order becomes paid, like a manual confirmation that accepts this money) or set it aside with a note.
 *
 * Which transfers a staff member handles (B36): the Super Admin (restrictToBranchIds null) every one; staff of some
 * branches only money that reached the bank account of one of their branches (branch_payment_accounts, compared like
 * receivingAccountMismatch: letters and digits, upper case; the main or the sub account may match). Money into an
 * account of no branch, or with no account number from SePay, is for the Super Admin only. Rows of other branches are
 * answered "not found" (404), as if they did not exist.
 *
 * In this file, in order: branch scope, list, count of open ones (the red alert in the admin sidebar), the orders a
 * transfer may belong to (suggestions in the assign dialog), assign, set aside.
 */

const MAX_PAGE_SIZE = 50;
const NOTE_MIN_LENGTH = 3;
const NOTE_MAX_LENGTH = 300;

// The orders suggested in the assign dialog (suggestOrdersForTransferImpl)
/** Order states a transfer can still pay (assigning refuses a paid order) */
const UNPAID_STATUSES = ['pending', 'expired', 'failed'];
/** Orders made up to this many days before the transfer are suggested; a search looks further back */
const SUGGEST_DAYS_BEFORE = 3;
const SEARCH_DAYS_BEFORE = 30;
/** Orders made a little after the bank time still count (the bank's and the server's clocks differ) */
const AFTER_TRANSFER_MINUTES = 60;
/** Most orders read and ranked for one dialog */
const MAX_CANDIDATE_ROWS = 300;
const MAX_SUGGESTIONS = 5;
const SEARCH_MIN_LENGTH = 2;
/** A number in the transfer text this close to an order's code (digits added, missing or wrong) is "Mã gần giống" */
const NEAR_CODE_MAX_EDITS = 2;
/** "Đặt X phút trước khi chuyển" up to this many minutes */
const RECENT_ORDER_MINUTES = 120;
/**
 * An order made shortly before at the right branch is suggested on its own only when the money is this close to its
 * price (share of the price): a transfer far above or below it is other money
 */
const CLOSE_AMOUNT_SHARE = 0.5;
/** Weight of each reason in the ranking (the highest total comes first) */
const SUGGEST_SCORE = {
  code_exact: 100,
  code_near: 60,
  phone: 50,
  same_amount: 40,
  recent: 20,
  same_branch: 15,
  after_transfer: -10
};

/** The tabs of the screen and the payments result each one shows */
const STATUS_RESULT: Record<string, string> = { open: 'unmatched', matched: 'matched', ignored: 'ignored' };
const RESULT_STATUS: Record<string, string> = { unmatched: 'open', matched: 'matched', ignored: 'ignored' };

type Tables = { payments: any; bookings: any; auditLogs?: any } & Record<string, any>;

const unmatchedRows = (payments: any) => eq(payments.issue, 'unmatched');

// ============================================================
// BRANCH SCOPE
// ============================================================

/** The bank accounts of the staff member's branches as compare keys, or null for the Super Admin (every transfer) */
async function staffAccountKeys(db: any, restrictToBranchIds: number[] | null): Promise<string[] | null> {
  if (restrictToBranchIds === null) return null;
  const accounts = await loadBranchPaymentAccounts(db, restrictToBranchIds);
  const keys = [...accounts.values()].map((account) => accountKey(account.account_number)).filter(Boolean);
  return [...new Set(keys)];
}

/**
 * An account number column as a compare key in SQL: upper case without the separators bank systems use (space, dot,
 * dash, underscore, slash). A number with any other sign does not match and stays with the Super Admin.
 */
const sqlAccountKey = (column: any) =>
  sql`upper(replace(replace(replace(replace(replace(coalesce(${column}, ''), ' ', ''), '.', ''), '-', ''), '_', ''), '/', ''))`;

/** The rows a staff member may handle (undefined = every row, for the Super Admin) */
function scopeCondition(payments: any, keys: string[] | null) {
  if (keys === null) return undefined;
  if (!keys.length) return sql`0 = 1`;
  return or(inArray(sqlAccountKey(payments.account_number), keys), inArray(sqlAccountKey(payments.sub_account), keys));
}

/** Whether one transfer row reached an account of the staff member's branches (the exact JS compare) */
function transferInScope(row: any, keys: string[] | null): boolean {
  if (keys === null) return true;
  return [row?.account_number, row?.sub_account].map(accountKey).some((key) => key && keys.includes(key));
}

/**
 * An amount as staff type it in a search box, in đồng: "120000", "120.000", "120,000", "120.000 đ", "120k", "1,5k".
 * Null when the text is not an amount (a name, a code). Also used by the "Việc cần xử lý" order search.
 */
export function parseMoneySearch(text: unknown): number | null {
  const compact = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(vnđ|vnd|đ|d)$/u, '');
  const thousands = compact.match(/^(\d+(?:[.,]\d+)?)k$/);
  if (thousands) return Math.round(Number(thousands[1].replace(',', '.')) * 1000);
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(compact)) return Number(compact.replace(/[.,]/g, ''));
  if (/^\d+$/.test(compact)) return Number(compact);
  return null;
}

/** When the money arrived: the bank's time, else when the row was written (SePay sent no time) */
const sqlMoneyTime = (payments: any) => sql`coalesce(${payments.transfer_at}, ${payments.created_at})`;

/**
 * The days typed in "Từ – Đến" (yyyy-mm-dd, whole Vietnam days, both included) on the time the money arrived, or
 * undefined when no day is given (a day that is not a date is left out).
 */
function moneyTimeCondition(payments: any, from?: string, to?: string) {
  const range = vnRangeFromInputs(String(from || '').trim() || undefined, String(to || '').trim() || undefined);
  const parts: any[] = [];
  if (range.start) parts.push(gte(sqlMoneyTime(payments), range.start));
  if (range.end) parts.push(lt(sqlMoneyTime(payments), range.end));
  return parts.length ? and(...parts) : undefined;
}

export async function listUnmatchedTransfersImpl(
  db: any,
  tables: Tables,
  args: { status?: string; q?: string; from?: string; to?: string; page?: number; pageSize?: number },
  restrictToBranchIds: number[] | null = null
) {
  const payments = tables.payments;
  const status = STATUS_RESULT[String(args.status)] ? String(args.status) : 'open';
  const page = Math.max(1, Number(args.page) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(args.pageSize) || 20));
  const conditions: any[] = [unmatchedRows(payments), eq(payments.result, STATUS_RESULT[status])];
  const search = String(args.q || '').trim();
  const moneyTime = moneyTimeCondition(payments, args.from, args.to);
  if (moneyTime) conditions.push(moneyTime);
  const scope = scopeCondition(payments, await staffAccountKeys(db, restrictToBranchIds));
  if (scope) conditions.push(scope);
  let match: SearchMatch | undefined;
  if (search) {
    // Staff look for a phone number, a name or an amount the customer wrote ("120.000" and "120k" are 120000 đ).
    // The transfer text may carry accents (a name the customer wrote); the bank reference is plain ASCII.
    const amount = parseMoneySearch(search);
    match = await matchingIds(
      db,
      { from: payments, id: payments.id, text: [payments.content], plain: [payments.bank_ref], where: and(...conditions) },
      search
    );
    const matches: any[] = [matchCondition(payments.id, match)];
    if (amount !== null) matches.push(eq(payments.amount, amount));
    conditions.push(or(...matches));
  }
  const where = and(...conditions);
  const [totalRow] = await db.select({ total: count() }).from(payments).where(where);
  const rows = await db
    .select({
      id: payments.id,
      sepay_id: payments.sepay_id,
      amount: payments.amount,
      content: payments.content,
      bank_ref: payments.bank_ref,
      // the account the money reached (staff compare it with the order's branch account before assigning)
      account_number: payments.account_number,
      sub_account: payments.sub_account,
      transfer_at: payments.transfer_at,
      result: payments.result,
      booking_id: payments.booking_id,
      pay_txt_code: tables.bookings.pay_txt_code,
      note: payments.note,
      resolved_by_name: payments.staff_name,
      resolved_at: payments.resolved_at,
      refund_amount: payments.refund_amount,
      refunded_at: payments.refunded_at,
      refund_bank_ref: payments.refund_bank_ref,
      created_at: payments.created_at
    })
    .from(payments)
    .leftJoin(tables.bookings, eq(payments.booking_id, tables.bookings.id))
    .where(where)
    // Newest first; transfers holding the search text as typed come before those matching only without accents
    .orderBy(...idsRankOrder(payments.id, match), desc(payments.created_at))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const items = rows.map(({ result, ...row }: any) => ({ ...row, status: RESULT_STATUS[result] || 'open' }));
  return { status: 200, items, total: Number(totalRow?.total || 0), page, pageSize };
}

export async function countOpenUnmatchedTransfersImpl(db: any, tables: Tables, restrictToBranchIds: number[] | null = null) {
  const payments = tables.payments;
  const scope = scopeCondition(payments, await staffAccountKeys(db, restrictToBranchIds));
  const [row] = await db
    .select({ total: count() })
    .from(payments)
    .where(and(unmatchedRows(payments), eq(payments.result, 'unmatched'), scope));
  return { status: 200, open_count: Number(row?.total || 0) };
}

/** One transfer of this screen (any state) the staff member may handle, or null (also for another branch's money) */
async function readTransfer(db: any, tables: Tables, id: number, restrictToBranchIds: number[] | null) {
  const payments = tables.payments;
  const [row] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.id, id), unmatchedRows(payments)))
    .limit(1);
  if (!row) return null;
  return transferInScope(row, await staffAccountKeys(db, restrictToBranchIds)) ? row : null;
}

// ============================================================
// ORDER SUGGESTIONS (assign dialog)
// ============================================================

/** Why an order may be the one the transfer pays: a chip in the dialog. tone 'match' speaks for it, 'note' informs. */
export type SuggestionReason = {
  kind:
    | 'code_exact'
    | 'code_near'
    | 'phone'
    | 'same_amount'
    | 'amount_diff'
    | 'same_branch'
    | 'other_branch'
    | 'recent'
    | 'after_transfer';
  label: string;
  tone: 'match' | 'note';
};

const formatMoney = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} đ`;
const MINUTE_MS = 60 * 1000;

/** The edit distance of two short digit strings (insert, delete, change one digit = 1) */
export function digitEdits(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let row = 1; row <= from.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= to.length; column += 1) {
      const change = from[row - 1] === to[column - 1] ? 0 : 1;
      current.push(Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + change));
    }
    previous = current;
  }
  return previous[to.length];
}

/**
 * The numbers a customer wrote in the transfer text, as digit strings: each run of digits, and runs split only by a
 * space, dot or dash joined ("CS 9000 0000 0202" -> 900000000202).
 */
export function transferNumbers(content: unknown): string[] {
  const text = String(content || '');
  const runs = text.match(/\d+/g) || [];
  const joined = (text.match(/\d(?:[\s.-]?\d)+/g) || []).map((part) => part.replace(/\D/g, ''));
  return [...new Set([...runs, ...joined])];
}

/** How the closest number of the transfer text differs from the order's code digits, or null when none is close */
function codeReason(numbers: string[], payCode: string): SuggestionReason | null {
  const code = String(payCode || '').toUpperCase().replace(/^CS/, '');
  if (!/^\d+$/.test(code)) return null;
  let best: { edits: number; lengthDiff: number } | null = null;
  for (const number of numbers) {
    if (Math.abs(number.length - code.length) > NEAR_CODE_MAX_EDITS) continue;
    const edits = digitEdits(number, code);
    if (edits > NEAR_CODE_MAX_EDITS || (best && edits >= best.edits)) continue;
    best = { edits, lengthDiff: number.length - code.length };
  }
  if (!best) return null;
  if (best.edits === 0) return { kind: 'code_exact', label: 'Đúng mã đơn', tone: 'match' };
  const { edits, lengthDiff } = best;
  const how =
    lengthDiff < 0 && edits === -lengthDiff
      ? `thiếu ${edits} số`
      : lengthDiff > 0 && edits === lengthDiff
        ? `thừa ${edits} số`
        : lengthDiff === 0
          ? `sai ${edits} số`
          : `lệch ${edits} số`;
  return { kind: 'code_near', label: `Mã gần giống (${how})`, tone: 'match' };
}

/** The 9 last digits of a Vietnamese phone number (without 0 / 84 in front), or '' when too short to compare */
function phoneCore(phone: unknown): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

type SuggestionInput = {
  transfer: { amount: unknown; content: unknown; money_at: string | null };
  /** The branches whose bank account the money reached ([] = none known) */
  receivingBranchIds: number[];
  order: { pay_txt_code: unknown; phone: unknown; total_price: unknown; branch_id: unknown; created_at: unknown };
};

/**
 * Why one unpaid order may be the one this transfer pays, with its rank. strong: the order is worth suggesting
 * without a search (the code, the phone, the amount, or ordered shortly before at the right branch for about its price).
 */
export function rankSuggestion({ transfer, receivingBranchIds, order }: SuggestionInput) {
  const reasons: SuggestionReason[] = [];
  let score = 0;
  const add = (reason: SuggestionReason | null, points: number) => {
    if (!reason) return;
    reasons.push(reason);
    score += points;
  };
  const numbers = transferNumbers(transfer.content);

  const code = codeReason(numbers, String(order.pay_txt_code || ''));
  add(code, code?.kind === 'code_exact' ? SUGGEST_SCORE.code_exact : SUGGEST_SCORE.code_near);
  const phone = phoneCore(order.phone);
  const hasPhone = !!phone && numbers.some((number) => number.includes(phone));
  add(hasPhone ? { kind: 'phone', label: 'Nội dung có SĐT khách', tone: 'match' } : null, SUGGEST_SCORE.phone);

  const difference = Math.round(Number(transfer.amount) || 0) - Math.round(Number(order.total_price) || 0);
  if (difference === 0) add({ kind: 'same_amount', label: 'Cùng số tiền', tone: 'match' }, SUGGEST_SCORE.same_amount);
  else {
    const label = `Lệch tiền: ${difference < 0 ? 'thiếu' : 'dư'} ${formatMoney(Math.abs(difference))}`;
    add({ kind: 'amount_diff', label, tone: 'note' }, 0);
  }

  const sameBranch = receivingBranchIds.includes(Number(order.branch_id));
  if (sameBranch) add({ kind: 'same_branch', label: 'Cùng chi nhánh', tone: 'match' }, SUGGEST_SCORE.same_branch);
  else if (receivingBranchIds.length) add({ kind: 'other_branch', label: 'Khác chi nhánh', tone: 'note' }, 0);

  const transferMs = Date.parse(String(transfer.money_at || ''));
  const orderMs = Date.parse(String(order.created_at || ''));
  const timesKnown = Number.isFinite(transferMs) && Number.isFinite(orderMs);
  const minutesBefore = timesKnown ? Math.round((transferMs - orderMs) / MINUTE_MS) : null;
  const recent = minutesBefore !== null && minutesBefore >= 0 && minutesBefore <= RECENT_ORDER_MINUTES;
  if (recent) {
    const label = `Đặt ${Math.max(1, minutesBefore as number)} phút trước khi chuyển`;
    add({ kind: 'recent', label, tone: 'match' }, SUGGEST_SCORE.recent);
  } else if (minutesBefore !== null && minutesBefore < 0) {
    add({ kind: 'after_transfer', label: 'Đặt sau lúc chuyển', tone: 'note' }, SUGGEST_SCORE.after_transfer);
  }

  const closeAmount = Math.abs(difference) <= (Number(order.total_price) || 0) * CLOSE_AMOUNT_SHARE;
  const rightBranch = sameBranch || !receivingBranchIds.length;
  const strong = !!code || hasPhone || difference === 0 || (recent && rightBranch && closeAmount);
  return { reasons, score, strong, minutesBefore, amountGap: Math.abs(difference) };
}

/** The branches whose bank account (branch_payment_accounts) received the money, with their names */
async function receivingBranches(db: any, transfer: any): Promise<Array<{ id: number; name: string }>> {
  const keys = [transfer.account_number, transfer.sub_account].map(accountKey).filter(Boolean);
  if (!keys.length) return [];
  const accountsTable = schema.branch_payment_accounts;
  const accounts = await db
    .select({ branch_id: accountsTable.branch_id })
    .from(accountsTable)
    .where(inArray(sqlAccountKey(accountsTable.account_number), keys));
  const ids = [...new Set(accounts.map((row: any) => Number(row.branch_id)))] as number[];
  const names = await branchNames(db, ids);
  return ids.map((id) => ({ id, name: names.get(id) || '' }));
}

async function branchNames(db: any, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const branches = schema.branches;
  const rows = await db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .where(inArray(branches.id, ids));
  return new Map(rows.map((row: any) => [Number(row.id), String(row.name || '')]));
}

/** The words of a search, for the order's code, booking code, phone or name */
async function searchCondition(db: any, bookings: any, search: string, otherFilters: any) {
  // At most 48 digits, so the LIKE pattern stays within D1's 50 bytes
  const digits = search.replace(/\D/g, '').slice(0, 48);
  const match = await matchingIds(
    db,
    { from: bookings, id: bookings.id, text: [bookings.name], plain: [bookings.pay_txt_code, bookings.booking_code], where: otherFilters },
    search
  );
  const conditions: any[] = [matchCondition(bookings.id, match)];
  // Only the digits for the phone, so "0901 234 567" finds 0901234567
  if (digits.length >= SEARCH_MIN_LENGTH) conditions.push(like(bookings.phone, `%${digits}%`));
  return or(...conditions);
}

/**
 * The unpaid orders this transfer may belong to, best first, each with the reasons (chips) and no internal id. Without
 * a search: the orders of the last few days that something speaks for (code, phone, amount, time). With a search (code
 * CS..., booking code, phone, name): every matching unpaid order of the last weeks, ranked the same way. Staff of some
 * branches see only the transfers into their branches' accounts (else 404) and only their branches' orders (B36).
 */
export async function suggestOrdersForTransferImpl(
  db: any,
  tables: Tables,
  args: { id: number; q?: unknown },
  restrictToBranchIds: number[] | null = null
) {
  const transfer = await readTransfer(db, tables, args.id, restrictToBranchIds);
  if (!transfer) return { status: 404, message: 'Không tìm thấy khoản chuyển.' };
  if (transfer.result !== 'unmatched') return { status: 409, message: 'Khoản chuyển này đã được xử lý.' };

  const search = String(args.q || '').trim().slice(0, 50);
  const searching = search.length >= SEARCH_MIN_LENGTH;
  const moneyAt = transfer.transfer_at || transfer.created_at || null;
  const moneyMs = Date.parse(String(moneyAt || '')) || Date.now();
  const daysBefore = searching ? SEARCH_DAYS_BEFORE : SUGGEST_DAYS_BEFORE;
  const bookings = tables.bookings;
  const conditions: any[] = [
    inArray(sql`lower(${bookings.payment_status})`, UNPAID_STATUSES),
    gte(bookings.created_at, new Date(moneyMs - daysBefore * 24 * 60 * MINUTE_MS).toISOString()),
    lte(bookings.created_at, new Date(moneyMs + AFTER_TRANSFER_MINUTES * MINUTE_MS).toISOString())
  ];
  if (restrictToBranchIds !== null) {
    conditions.push(inArray(bookings.branch_id, restrictToBranchIds.length ? restrictToBranchIds : [-1]));
  }
  if (searching) conditions.push(await searchCondition(db, bookings, search, and(...conditions)));

  const orders = await db
    .select({
      pay_txt_code: bookings.pay_txt_code,
      booking_code: bookings.booking_code,
      name: bookings.name,
      phone: bookings.phone,
      total_price: bookings.total_price,
      payment_status: bookings.payment_status,
      branch_id: bookings.branch_id,
      created_at: bookings.created_at
    })
    .from(bookings)
    .where(and(...conditions))
    .orderBy(desc(bookings.created_at))
    .limit(MAX_CANDIDATE_ROWS);

  const receiving = await receivingBranches(db, transfer);
  const receivingBranchIds = receiving.map((branch) => branch.id);
  const money = { amount: transfer.amount, content: transfer.content, money_at: moneyAt };
  // best score first; on a tie the price closest to the money, then the order made closest to the transfer
  const distance = (item: any) => Math.abs(item.minutesBefore ?? Number.MAX_SAFE_INTEGER);
  const better = (first: any, second: any) =>
    second.score - first.score || first.amountGap - second.amountGap || distance(first) - distance(second);
  const ranked = orders
    .filter((order: any) => order.pay_txt_code)
    .map((order: any) => ({ order, ...rankSuggestion({ transfer: money, receivingBranchIds, order }) }))
    .filter((item: any) => searching || item.strong)
    .sort(better)
    .slice(0, MAX_SUGGESTIONS);

  const orderBranchIds = [...new Set(ranked.map((item: any) => Number(item.order.branch_id)).filter((id: number) => id > 0))];
  const names = await branchNames(db, orderBranchIds as number[]);
  return {
    status: 200,
    receiving_branches: receiving.map((branch) => branch.name).filter(Boolean),
    searched: searching,
    items: ranked.map(({ order, reasons }: any) => ({
      pay_txt_code: order.pay_txt_code,
      booking_code: order.booking_code || null,
      customer_name: order.name || '',
      customer_phone: order.phone || '',
      total_price: Number(order.total_price || 0),
      payment_status: String(order.payment_status || '').toLowerCase(),
      created_at: order.created_at,
      branch_name: names.get(Number(order.branch_id)) || '',
      reasons
    }))
  };
}

/**
 * Assigns the transfer to the order with the given transfer code (CS...). The order must be unpaid; short or too much
 * money is accepted when the staff member writes why (note required, like "Xác nhận vé"), and the part of too much
 * money sent back may be recorded (refund). Then the order is confirmed exactly like the manual confirmation that
 * accepts this money (ticket code, ticket email, voucher use, branch check). The money row and the order change in one batch, and the row must
 * still be open: two staff members can never assign it twice.
 */
export async function assignUnmatchedTransferImpl(
  db: any,
  tables: Tables,
  args: { id: number; pay_code?: unknown; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null,
  sendMailFn?: (to: string, subject: string, html: string) => Promise<any>,
  getBookingEmailHtml?: (data: any) => string,
  context?: { waitUntil: (promise: Promise<any>) => void }
) {
  const payCode = String(args.pay_code || '').trim().toUpperCase();
  if (!/^CS\d{6,20}$/.test(payCode)) {
    return { status: 400, message: 'Vui lòng nhập nội dung chuyển khoản của đơn (dạng CS...).' };
  }

  // Money of another branch's account (or of no branch) is not found for staff of some branches; the order must also be
  // of one of their branches (checked by confirmBookingImpl, 403)
  const transfer = await readTransfer(db, tables, args.id, restrictToBranchIds);
  if (!transfer) return { status: 404, message: 'Không tìm thấy khoản chuyển.' };
  if (transfer.result !== 'unmatched') return { status: 409, message: 'Khoản chuyển này đã được xử lý.' };

  const booking = await db.query.bookings.findFirst({ where: eq(tables.bookings.pay_txt_code, payCode) });
  if (!booking) return { status: 404, message: `Không tìm thấy đơn có nội dung chuyển khoản ${payCode}.` };
  if (String(booking.payment_status || '').toLowerCase() === 'paid') {
    return { status: 409, message: `Đơn ${payCode} đã thanh toán rồi.` };
  }
  // Short or too much money is accepted like "Xác nhận vé": the staff member decides and writes why (the note is
  // checked by confirmBookingImpl, which also checks a refund of the extra part)
  const note = readStaffNote(args.note);
  if ('error' in note) return { status: 400, message: note.error };
  const accountWarning = await otherAccountWarning(db, transfer, booking.branch_id);

  const confirmed: any = await confirmBookingImpl(
    db,
    tables,
    {
      payment_id: booking.id,
      payment_status: 'paid',
      transaction_id: transfer.bank_ref || transfer.sepay_id || undefined,
      payment_ids: [transfer.id],
      note: note.text,
      refund: args.refund
    },
    staff,
    restrictToBranchIds,
    sendMailFn,
    getBookingEmailHtml,
    context
  );
  if (confirmed?.status !== 200) {
    return { status: confirmed?.status || 500, message: confirmed?.message || 'Không xác nhận được đơn.' };
  }

  await writeAudit(
    db,
    tables,
    'unmatched_transfer_matched',
    transfer.id,
    `Gán khoản chuyển ${Number(transfer.amount).toLocaleString('vi-VN')} đ (mã GD ${transfer.bank_ref || transfer.sepay_id || 'không có'}) vào đơn ${payCode} (giá ${Number(booking.total_price || 0).toLocaleString('vi-VN')} đ). Ghi chú: ${note.text}${accountWarning ? `. Cảnh báo: ${accountWarning}` : ''}`,
    staff,
    {
      booking_id: booking.id,
      pay_txt_code: payCode,
      amount: transfer.amount,
      price: booking.total_price,
      content: transfer.content,
      note: note.text,
      account_warning: accountWarning
    }
  );
  return {
    status: 200,
    message: `Đã gán vào đơn ${payCode} và xác nhận thanh toán.`,
    booking_id: booking.id,
    voucher_slot_unavailable: confirmed?.voucher_slot_unavailable === true,
    // the money reached another account than the order's branch account (the same check as the SePay webhook)
    account_warning: accountWarning
  };
}

/** Why the transfer's receiving account is not the account of the order's branch, or null when it is (or unknown). */
async function otherAccountWarning(db: any, transfer: any, branchId: unknown): Promise<string | null> {
  const receiving = { account_number: transfer.account_number || null, sub_account: transfer.sub_account || null };
  try {
    return receivingAccountMismatch(receiving, await branchAccountNumber(db, branchId));
  } catch (error) {
    console.error('[unmatched-transfers] Branch account check error:', error);
    return receiving.account_number || receiving.sub_account ? ACCOUNT_CHECK_FAILED : null;
  }
}

/**
 * Sets the transfer aside (not ticket money, or refunded to the customer). A note is required; the refund (amount,
 * day, bank reference) is recorded when money went back.
 */
export async function ignoreUnmatchedTransferImpl(
  db: any,
  tables: Tables,
  args: { id: number; note?: unknown; refund?: unknown },
  staff: ConfirmStaff,
  restrictToBranchIds: number[] | null = null
) {
  const payments = tables.payments;
  const note = String(args.note || '').trim();
  if (note.length < NOTE_MIN_LENGTH) return { status: 400, message: 'Vui lòng ghi lý do (ít nhất 3 ký tự).' };
  if (note.length > NOTE_MAX_LENGTH) return { status: 400, message: 'Lý do tối đa 300 ký tự.' };

  // Only money that reached an account of the staff member's branches (the Super Admin: every transfer)
  const row = await readTransfer(db, tables, args.id, restrictToBranchIds);
  if (!row) return { status: 404, message: 'Không tìm thấy khoản chuyển.' };
  const rowAmount = row && row.amount !== null && row.amount !== undefined ? Number(row.amount) : null;
  // never more than the money, never dated before the day it came in
  const refund = readRefund(args.refund, rowAmount, vnTodayDate(), row?.transfer_at || row?.created_at || null);
  if ('error' in refund) return { status: 400, message: refund.error };
  const refundLine = refundText(refund.fields);

  const now = formatDateForDb(new Date());
  const changed = await db
    .update(payments)
    .set({ result: 'ignored', note, ...refund.fields, ...staffFields(staff, now) })
    .where(and(eq(payments.id, args.id), unmatchedRows(payments), eq(payments.result, 'unmatched')))
    .returning({ id: payments.id, sepay_id: payments.sepay_id });
  if (!Array.isArray(changed) || changed.length === 0) {
    return { status: 409, message: 'Khoản chuyển này đã được xử lý.' };
  }
  await writeAudit(db, tables, 'unmatched_transfer_ignored', args.id, `Bỏ qua khoản chuyển ${rowAmount === null ? 'không rõ số tiền' : `${rowAmount.toLocaleString('vi-VN')} đ`} (mã GD ${row.bank_ref || row.sepay_id || 'không có'}): ${note}${refundLine ? '; ' + refundLine : ''}`, staff, {
    note,
    ...refund.fields
  });
  return { status: 200, message: 'Đã bỏ qua khoản chuyển.' };
}

async function writeAudit(
  db: any,
  tables: Tables,
  action: string,
  paymentRowId: number,
  details: string,
  staff: ConfirmStaff,
  extra: Record<string, unknown>
) {
  if (!tables.auditLogs) return;
  try {
    await logAuditAction(
      db,
      tables.auditLogs,
      action,
      'payment',
      paymentRowId,
      details,
      staff.id as number,
      staff.email || '',
      staff.fullname || '',
      undefined,
      JSON.stringify(extra)
    );
  } catch (error) {
    console.error('[UnmatchedTransfer] Audit log error:', error);
  }
}
