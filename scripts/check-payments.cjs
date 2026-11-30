// Checks the money ledger (payments, migration 0007) against the orders and the old places. It only READS.
// Run it after scripts/backfill-payments.sql, then weekly with the other checks.
//
//   node scripts/check-payments.cjs --local | --remote | --remote --env preview
//
// ERRORS (exit 1 when one is found):
//   - a paid order without a matched row (an order is never paid without its money row)
//   - a matched row on an order that is not paid
//   - a transfer of unmatched_transfers without its row in payments (same SePay id)
//   - a SePay row that paid an order automatically with an amount other than the order's price (the exact-amount
//     rule; staff decisions and rows copied from the old audit lines, written before the rule, are not counted)
// NOTES (printed, not errors): rows per source and result, open items for staff, orders with several matched rows,
// closed orders without a closing time (orders closed before migration 0007 keep it empty).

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
    label: 'Chuyển khoản chưa khớp không có dòng trong payments',
    query: `SELECT ut.id, ut.sepay_id, ut.amount FROM unmatched_transfers ut
            WHERE ut.sepay_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.sepay_id = ut.sepay_id)`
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
    query: `SELECT source, result, count(*) AS rows_count, sum(amount) AS amount_sum FROM payments GROUP BY source, result ORDER BY source, result`
  },
  {
    label: 'Việc còn chờ nhân viên (chưa khớp / thiếu / dư / trễ / trùng, chưa xử lý)',
    query: `SELECT result, count(*) AS rows_count FROM payments
            WHERE result IN ('unmatched', 'insufficient', 'overpaid', 'late', 'duplicate') AND resolved_at IS NULL GROUP BY result`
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

console.log(`Sổ tiền — ${databaseName} (${placeArgs().join(' ')})`);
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
