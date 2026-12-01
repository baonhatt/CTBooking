// Weekly check of the orders and their lines (docs/ke-hoach-tai-cau-truc-chi-nhanh.md, B7). It only READS.
//
//   node scripts/migrate-order-lines.cjs check --local | --remote | --remote --env preview
//
// For every order: its lines (booking_items) add up to the order's total, voucher discount and ticket count; every
// line is its price x quantity - its discount. Prints each branch's bank account, to be read against the real
// accounts. Lists every difference and exits 1 when there is one; it never fixes anything.
//
// The move of the old order data into the lines (generate) and the comparison of the old JSON lists with their tables
// (check-lists) were removed with the old columns and tables (docs/thiet-ke-database-dat-ve.md, step 2+3): they are
// in the git history of this file.

const { execSync } = require('child_process');

// ==================== PLACE AND QUERIES ====================

const args = process.argv.slice(2);
const command = args[0];
const place = {
  remote: args.includes('--remote'),
  local: args.includes('--local'),
  env: args.includes('--env') ? args[args.indexOf('--env') + 1] : null
};
const databaseName = place.env === 'preview' ? 'cinema-db-preview' : 'cinema-db';

/** Money is compared to the cent. */
const MONEY_TOLERANCE = 0.01;

function placeArgs() {
  const list = [place.remote ? '--remote' : '--local'];
  if (place.env) list.push('--env', place.env);
  // a private local copy (rehearsal): --local --persist-to <folder>
  if (args.includes('--persist-to')) list.push('--persist-to', `"${args[args.indexOf('--persist-to') + 1]}"`);
  return list;
}

/** Runs one SELECT and returns its rows. Refuses anything but a SELECT. */
function select(sqlQuery) {
  if (!/^\s*select\b/i.test(sqlQuery)) throw new Error('only SELECT is run by this script: ' + sqlQuery.slice(0, 60));
  // One line in double quotes: npx needs a shell on Windows, which would otherwise split the query at its spaces
  const oneLine = sqlQuery.replace(/\s+/g, ' ').trim();
  if (oneLine.includes('"')) throw new Error('a query here may not hold a double quote');
  const commandLine = ['npx wrangler d1 execute', databaseName, ...placeArgs(), '--config worker/wrangler.toml --json --command', `"${oneLine}"`].join(' ');
  const output = execSync(commandLine, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(firstJsonArray(output))[0].results || [];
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

// ==================== CHECK ====================

function report(problems, okLine) {
  if (problems.length) {
    console.log('CHECK FAILED (' + problems.length + '):\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log(okLine);
}

/** Every order against its lines (money, discount, tickets) and every line against itself; the bank accounts. */
function check() {
  const problems = [];

  // Money and tickets of every order
  const orders = select(
    `SELECT b.id, ROUND(COALESCE(b.total_price, 0), 2) AS total_price, COALESCE(b.ticket_count, 0) AS ticket_count,
       ROUND(COALESCE(b.voucher_discount_amount, 0), 2) AS discount,
       (SELECT COUNT(*) FROM booking_items i WHERE i.booking_id = b.id) AS lines,
       (SELECT ROUND(COALESCE(SUM(i.line_total), 0), 2) FROM booking_items i WHERE i.booking_id = b.id) AS line_total,
       (SELECT COALESCE(SUM(i.quantity), 0) FROM booking_items i WHERE i.booking_id = b.id) AS quantity,
       (SELECT ROUND(COALESCE(SUM(i.voucher_discount_amount), 0), 2) FROM booking_items i WHERE i.booking_id = b.id) AS line_discount
     FROM bookings b ORDER BY b.id`
  );
  for (const order of orders) {
    if (Number(order.lines) === 0) {
      problems.push(`order #${order.id}: no line`);
      continue;
    }
    if (Math.abs(Number(order.line_total) - Number(order.total_price)) > MONEY_TOLERANCE) {
      problems.push(`order #${order.id}: lines ${order.line_total} <> order total ${order.total_price}`);
    }
    if (Math.abs(Number(order.line_discount) - Number(order.discount)) > MONEY_TOLERANCE) {
      problems.push(`order #${order.id}: line discounts ${order.line_discount} <> order discount ${order.discount}`);
    }
    if (Number(order.quantity) !== Number(order.ticket_count)) {
      problems.push(`order #${order.id}: line quantities ${order.quantity} <> ticket_count ${order.ticket_count}`);
    }
  }
  const badLines = select(
    `SELECT id, booking_id FROM booking_items
     WHERE line_total < 0 OR voucher_discount_amount < 0 OR quantity <= 0
        OR ABS(unit_price * quantity - voucher_discount_amount - line_total) > ${MONEY_TOLERANCE}`
  );
  for (const line of badLines) problems.push(`line #${line.id} (order #${line.booking_id}): price x quantity - discount <> line total`);

  const accounts = select('SELECT branch_id, bank_code, account_number, account_name FROM branch_payment_accounts ORDER BY branch_id');
  for (const account of accounts) {
    console.log(`branch #${account.branch_id}: ${account.bank_code} ${account.account_number} (${account.account_name})`);
  }

  console.log(`Checked ${orders.length} orders.`);
  report(problems, 'Check OK: every order equals its lines (money, discount, tickets).');
}

// ==================== RUN ====================

if (command !== 'check' || (!place.local && !place.remote)) {
  console.log('Usage: node scripts/migrate-order-lines.cjs check --local | --remote | --remote --env preview');
  process.exit(1);
}
check();
