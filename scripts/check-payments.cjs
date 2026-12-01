// Checks the money ledger (payments, migrations 0007 and 0008) against the orders. It only READS. Weekly, with
// scripts/migrate-order-lines.cjs check and scripts/migrate-branch-links.cjs check.
//
//   node scripts/check-payments.cjs --local | --remote | --remote --env preview
//
// ERRORS (exit 1 when one is found):
//   - a paid order without a matched row (an order is never paid without its money row)
//   - a matched row on an order that is not paid
//   - a money row without the reason it waits for staff (issue) while it is not settled, or with an amount missing
//     outside the legacy rows
//   - a SePay row that paid an order automatically with an amount other than the order's price (the exact-amount
//     rule; staff decisions and rows copied from the old audit lines, written before the rule, are not counted)
// NOTES (printed, not errors): rows per source and result (a legacy row has NO amount: counted apart as "không rõ",
// never added as 0), open items for staff by issue, orders with several matched rows, closed orders without a closing
// time (orders closed before migration 0007 keep it empty).

const { execSync } = require('child_process');

// ==================== PLACE AND QUERIES ====================

const args = process.argv.slice(2);
const place = {
  remote: args.includes('--remote'),
  env: args.includes('--env') ? args[args.indexOf('--env') + 1] : null
};
const databaseName = place.env === 'preview' ? 'cinema-db-preview' : 'cinema-db';

function placeArgs() {
  const list = [place.remote ? '--remote' : '--local'];
  if (place.env) list.push('--env', place.env);
  // a private local copy (rehearsal): --local --persist-to <folder>
  if (args.includes('--persist-to')) list.push('--persist-to', `"${args[args.indexOf('--persist-to') + 1]}"`);
  return list;
}

/** The first JSON array in wrangler's output (it may print notes before and after it). */
function firstJsonArray(text) {
  const start = text.indexOf('[');
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index++) {
    const character = text[index];
    if (inString) {
      if (character === '\\') index++;
      else if (character === '"') inString = false;
    } else if (character === '"') inString = true;
    else if (character === '[' || character === '{') depth++;
    else if (character === ']' || character === '}') {
      depth--;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  throw new Error('no JSON result in the wrangler output');
}

/** Runs one SELECT and returns its rows. Refuses anything but a SELECT. */
function select(sqlQuery) {
  if (!/^\s*select\b/i.test(sqlQuery)) throw new Error('only SELECT is run by this script: ' + sqlQuery.slice(0, 60));
  // One line in double quotes: npx needs a shell on Windows, which would otherwise split the query at its spaces
  const oneLine = sqlQuery.replace(/\s+/g, ' ').trim();
  if (oneLine.includes('"')) throw new Error('a query here may not hold a double quote');
  const commandLine = ['npx wrangler d1 execute', databaseName, ...placeArgs(), '--config worker/wrangler.toml --json --command', `"${oneLine}"`].join(' ');
  const output = execSync(commandLine, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(firstJsonArray(output))[0].results || [];
}

// ==================== CHECKS ====================

const ERRORS = [
  {
    label: 'Đơn đã thanh toán nhưng không có dòng tiền matched',
    query: `SELECT b.id, b.pay_txt_code, b.paid_at FROM bookings b
            WHERE lower(b.payment_status) = 'paid'
              AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.result = 'matched')`
  },
  {
    label: 'Dòng tiền matched trên đơn chưa thanh toán',
    query: `SELECT p.id, p.booking_id, b.payment_status FROM payments p JOIN bookings b ON b.id = p.booking_id
            WHERE p.result = 'matched' AND lower(coalesce(b.payment_status, '')) <> 'paid'`
  },
  {
    label: 'Khoản tiền chờ nhân viên mà không ghi lý do (issue)',
    query: `SELECT id, booking_id, result FROM payments
            WHERE result IN ('unmatched', 'insufficient', 'overpaid', 'late', 'duplicate', 'ignored') AND issue IS NULL`
  },
  {
    label: 'Khoản tiền không có số tiền (chỉ dòng legacy được để trống)',
    query: `SELECT id, booking_id, source FROM payments WHERE amount IS NULL AND source <> 'legacy'`
  },
  {
    label: 'SePay tự xác nhận với số tiền khác giá đơn',
    query: `SELECT p.id, p.booking_id, p.amount, b.total_price FROM payments p JOIN bookings b ON b.id = p.booking_id
            WHERE p.source = 'sepay' AND p.result = 'matched' AND p.staff_id IS NULL AND p.staff_name IS NULL
              AND p.sepay_id IS NOT NULL AND p.amount <> CAST(round(b.total_price) AS INTEGER)`
  }
];

const NOTES = [
  {
    label: 'Số dòng theo nguồn và kết quả',
    query: `SELECT source, result, count(*) AS rows_count, count(amount) AS rows_with_amount, sum(amount) AS amount_known,
              sum(CASE WHEN amount IS NULL THEN 1 ELSE 0 END) AS rows_amount_unknown
            FROM payments GROUP BY source, result ORDER BY source, result`
  },
  {
    label: 'Việc còn chờ nhân viên (chưa khớp / thiếu / dư / trễ / trùng, chưa xử lý)',
    query: `SELECT issue, count(*) AS rows_count, sum(amount) AS amount FROM payments
            WHERE issue IS NOT NULL AND resolved_at IS NULL GROUP BY issue`
  },
  {
    label: 'Đơn có nhiều dòng matched',
    query: `SELECT booking_id, count(*) AS rows_count FROM payments WHERE result = 'matched' GROUP BY booking_id HAVING count(*) > 1`
  },
  {
    label: 'Đơn đã đóng chưa có closed_at (đơn đóng trước migration 0007 để trống)',
    query: `SELECT count(*) AS rows_count FROM bookings
            WHERE lower(payment_status) IN ('cancelled', 'expired', 'failed') AND closed_at IS NULL`
  }
];

// The refund of a closed row (migration 0011); skipped on a database that does not have it yet
const hasRefunds = Number(select("SELECT count(*) AS n FROM pragma_table_info('payments') WHERE name = 'refund_amount'")[0].n) > 0;
if (hasRefunds) {
  ERRORS.push(
    {
      label: 'Tiền hoàn lớn hơn số tiền đã nhận, hoặc không dương',
      query: `SELECT id, booking_id, amount, refund_amount FROM payments
              WHERE refund_amount IS NOT NULL AND (refund_amount <= 0 OR (amount IS NOT NULL AND refund_amount > amount))`
    },
    {
      label: 'Tiền hoàn trên khoản chưa xử lý, hoặc thiếu ngày hoàn',
      query: `SELECT id, booking_id, refund_amount, refunded_at, resolved_at FROM payments
              WHERE refund_amount IS NOT NULL AND (resolved_at IS NULL OR refunded_at IS NULL)`
    },
    {
      // An accepted transfer of too much may record the refund of the extra part only (confirm-booking.ts)
      label: 'Tiền hoàn trên khoản đã nhận cho đơn lớn hơn phần chuyển dư',
      query: `SELECT p.id, p.booking_id, p.amount, b.total_price, p.refund_amount FROM payments p
              JOIN bookings b ON b.id = p.booking_id
              WHERE p.result = 'matched' AND p.refund_amount IS NOT NULL
                AND p.refund_amount > p.amount - CAST(round(b.total_price) AS INTEGER)`
    },
    {
      // Money into another account paid the order in full: nothing is refunded on it (action-items.ts)
      label: 'Khoản sai tài khoản chi nhánh có tiền hoàn',
      query: `SELECT id, booking_id, refund_amount FROM payments WHERE issue = 'wrong_account' AND refund_amount IS NOT NULL`
    }
  );
  NOTES.push({
    label: 'Tiền hoàn theo tháng (ngày hoàn, giờ Việt Nam)',
    query: `SELECT substr(refunded_at, 1, 7) AS month, count(*) AS rows_count, sum(refund_amount) AS refunded
            FROM payments WHERE refund_amount IS NOT NULL GROUP BY month ORDER BY month`
  });
}

console.log(`Sổ tiền — ${databaseName} (${placeArgs().join(' ')})`);
if (!hasRefunds) console.log('(chưa có cột tiền hoàn: migration 0011 chưa chạy, bỏ qua phần tiền hoàn)');
let errorCount = 0;
for (const check of ERRORS) {
  const rows = select(check.query);
  errorCount += rows.length;
  console.log(`\n${rows.length === 0 ? 'OK ' : 'LỖI'} ${check.label}: ${rows.length}`);
  for (const row of rows.slice(0, 20)) console.log('    ' + JSON.stringify(row));
}
for (const note of NOTES) {
  console.log(`\nGHI CHÚ ${note.label}:`);
  const rows = select(note.query);
  if (rows.length === 0) console.log('    (không có)');
  for (const row of rows.slice(0, 20)) console.log('    ' + JSON.stringify(row));
}
console.log(errorCount === 0 ? '\nKết quả: không có lỗi.' : `\nKết quả: ${errorCount} lỗi.`);
process.exit(errorCount === 0 ? 0 : 1);
