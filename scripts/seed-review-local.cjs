// Review data for the LOCAL database only (`wrangler dev --local`, worker/.wrangler/state). Never touches preview or live.
// It writes straight into the local D1 file through `wrangler d1 execute --local`, so no e-mail is sent (local mail is
// real, see worker/.dev.vars) and no payment gateway is called.
//
//   node scripts/seed-review-local.cjs            create (or re-create) the review data
//   node scripts/seed-review-local.cjs renew      give the waiting orders a fresh 10-minute payment window (like a real
//                                                 order) right before looking at /qr-payment or the account page
//   node scripts/seed-review-local.cjs pay        mark the review account's waiting orders as paid (to watch /qr-payment
//                                                 turn into the /checkout success page while it is open)
//   node scripts/seed-review-local.cjs remove     delete the review data again
//
// Everything it makes is test data: e-mails @example.com, names and booking codes starting with ZZ.
// The review account signs in with REVIEW_EMAIL / REVIEW_PASSWORD below (local only; 2FA is off in the local settings).
// Before every write the local database file is copied to worker/.wrangler/state-backup-review-<time>/.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const bcrypt = require('bcryptjs');

// ==== SETTINGS ====
const REVIEW_EMAIL = 'zz.review@example.com'; // the review customer account
const REVIEW_PASSWORD = 'ZzReview#2026'; // local test password for that account
const REVIEW_NAME = 'ZZ Khách Review'; // its name
const GUEST_EMAIL = 'zz.guest@example.com'; // the guest (no account) orders
const GUEST_NAME = 'ZZ Khách Vãng Lai';
const BRANCH_ID = 2; // HCM | CN Vạn Hạnh Mall
const MOVIE_PACKAGE_ID = 7; // VÉ XEM PHIM 1 NGƯỜI (sold at branch 2)
const VR_PACKAGE_ID = 10; // VR 360 FLYER (ƯU ĐÃI COMBO 2 NGƯỜI)
// The package of each kind of order line: 'movie-group' has the same movies as 'movie' (the movies are listed once for
// both), 'movie-other' has other movies (3 of them; each package keeps its own list)
const LINE_PACKAGE_IDS = {
  movie: MOVIE_PACKAGE_ID,
  'movie-group': 1, // VÉ XEM PHIM NHÓM 2 NGƯỜI, same 6 movies as package 7
  'movie-other': 5, // Vé 1 người (no longer sold), 3 other movies
  vr: VR_PACKAGE_ID
};
const PAY_WINDOW_DAYS = 10 / 1440; // a waiting order can be paid for 10 minutes, as on the site ("renew" starts it again)
const PAY_CODE_PREFIX = 'CS999000'; // transfer contents CS999000xxxxxx: 12 digits after CS, like real ones (the site checks it)

const D1_FOLDER = path.join('worker', '.wrangler', 'state', 'v3', 'd1');

// ==== HELPERS ====
function runSql(sql) {
  const file = path.join(require('os').tmpdir(), `seed-review-${Date.now()}.sql`);
  fs.writeFileSync(file, sql, 'utf8');
  try {
    const output = execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['wrangler', 'd1', 'execute', 'cinema-db', '--local', '--config', 'worker/wrangler.toml', '--file', file, '--yes'],
      { encoding: 'utf8', shell: process.platform === 'win32' }
    );
    return output;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function backupLocalDatabase() {
  if (!fs.existsSync(D1_FOLDER)) throw new Error('No local D1 database yet: start `npm run dev:worker:local` once first.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join('worker', '.wrangler', 'state-backup-review-' + stamp);
  // File by file: SQLite's -wal / -shm side files can vanish while they are copied (the local server is running)
  fs.cpSync(D1_FOLDER, target, {
    recursive: true,
    filter: (source) => fs.existsSync(source)
  });
  console.log('Local database copied to ' + target);
}

const quote = (value) => (value === null || value === undefined ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`);
const daysFromNow = (days) => new Date(Date.now() + days * 86400000).toISOString();

// The review orders. user: 'account' or 'guest'. Times in days from now.
const ORDERS = [
  // ---- the review account ----
  { key: 'paid', user: 'account', code: 'ZZRVPAID', status: 'paid', createdDays: -1, paidDays: -1, ticketDays: 9, lines: ['movie', 'movie-group'] },
  { key: 'used', user: 'account', code: 'ZZRVUSED', status: 'paid', createdDays: -3, paidDays: -3, ticketDays: 7, usedDays: -2, lines: ['vr'] },
  { key: 'waiting', user: 'account', code: null, status: 'pending', createdDays: 0, payWindowDays: PAY_WINDOW_DAYS, paidCode: 'ZZRVMOIT', lines: ['movie', 'movie-group', 'vr'] },
  { key: 'pay-expired', user: 'account', code: null, status: 'expired', createdDays: -5, closedDays: -5, lines: ['movie'] },
  { key: 'cancelled', user: 'account', code: null, status: 'cancelled', createdDays: -6, closedDays: -6, lines: ['vr'] },
  { key: 'ticket-expired', user: 'account', code: 'ZZRVHETH', status: 'paid', createdDays: -20, paidDays: -20, ticketDays: -10, lines: ['movie', 'movie-other'] },
  // ---- a guest (no account): "Khách vãng lai" in the admin ----
  { key: 'guest-paid', user: 'guest', code: 'ZZRVGUES', status: 'paid', createdDays: -1, paidDays: -1, ticketDays: 9, lines: ['movie', 'vr'] },
  { key: 'guest-waiting', user: 'guest', code: null, status: 'pending', createdDays: 0, payWindowDays: PAY_WINDOW_DAYS, lines: ['movie'] },
  // ---- added last, so the pay codes above stay the same ----
  // two movie packages with different movies, waiting (each package keeps its own movie list on /qr-payment, /checkout)
  { key: 'waiting-other', user: 'account', code: null, status: 'pending', createdDays: 0, payWindowDays: PAY_WINDOW_DAYS, paidCode: 'ZZRVMOI2', lines: ['movie', 'movie-other'] }
];

// ==== SQL PARTS ====
function removeSql(withAccount) {
  // The review orders with their lines, item movies and payments; the account only on "remove" (re-seeding keeps it signed in)
  const orders = `
DELETE FROM payments WHERE booking_id IN (SELECT id FROM bookings WHERE email IN (${quote(REVIEW_EMAIL)}, ${quote(GUEST_EMAIL)}));
DELETE FROM booking_item_movies WHERE item_id IN (SELECT bi.id FROM booking_items bi JOIN bookings b ON b.id = bi.booking_id WHERE b.email IN (${quote(REVIEW_EMAIL)}, ${quote(GUEST_EMAIL)}));
DELETE FROM booking_items WHERE booking_id IN (SELECT id FROM bookings WHERE email IN (${quote(REVIEW_EMAIL)}, ${quote(GUEST_EMAIL)}));
DELETE FROM bookings WHERE email IN (${quote(REVIEW_EMAIL)}, ${quote(GUEST_EMAIL)});
`;
  if (!withAccount) return orders;
  return orders + `
DELETE FROM tokens WHERE account_id IN (SELECT id FROM accounts WHERE email = ${quote(REVIEW_EMAIL)});
DELETE FROM users WHERE id IN (SELECT user_id FROM accounts WHERE email = ${quote(REVIEW_EMAIL)});
DELETE FROM accounts WHERE email = ${quote(REVIEW_EMAIL)};
`;
}

function accountSql() {
  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(REVIEW_PASSWORD, 10);
  return `
INSERT INTO users (fullname, phone, gender, dob, created_at, updated_at)
  SELECT ${quote(REVIEW_NAME)}, '0900000001', 'male', '1995-05-20', ${quote(now)}, ${quote(now)}
  WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE email = ${quote(REVIEW_EMAIL)});
INSERT INTO accounts (user_id, email, password, login_type, is_active, created_at, updated_at)
  SELECT last_insert_rowid(), ${quote(REVIEW_EMAIL)}, ${quote(hash)}, 'email', 1, ${quote(now)}, ${quote(now)}
  WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE email = ${quote(REVIEW_EMAIL)});
`;
}

function orderSql(order, index) {
  const isGuest = order.user === 'guest';
  const userIdSql = isGuest ? 'NULL' : `(SELECT user_id FROM accounts WHERE email = ${quote(REVIEW_EMAIL)})`;
  const email = isGuest ? GUEST_EMAIL : REVIEW_EMAIL;
  const name = isGuest ? GUEST_NAME : REVIEW_NAME;
  const phone = isGuest ? '0900000002' : '0900000001';
  const created = daysFromNow(order.createdDays);
  const paidAt = order.paidDays !== undefined ? daysFromNow(order.paidDays) : null;
  const ticketUntil = order.ticketDays !== undefined ? daysFromNow(order.ticketDays) : null;
  const usedAt = order.usedDays !== undefined ? daysFromNow(order.usedDays) : null;
  const payWindow = order.payWindowDays !== undefined ? daysFromNow(order.payWindowDays) : daysFromNow(order.createdDays + 0.007);
  const closedAt = order.closedDays !== undefined ? daysFromNow(order.closedDays) : null;
  const payCode = PAY_CODE_PREFIX + String(100000 + index).slice(-6);
  const hasVr = order.lines.includes('vr');
  const hasMovie = order.lines.some((line) => line !== 'vr');
  const bookingType = hasVr && hasMovie ? 'combo_vr' : hasVr ? 'vr' : 'movie';
  const linePackage = (line) => LINE_PACKAGE_IDS[line];
  const totalSql = order.lines.map((line) => `(SELECT price FROM ticket_packages WHERE id = ${linePackage(line)})`).join(' + ');

  let sql = `
INSERT INTO bookings (user_id, ticket_count, total_price, created_at, paid_at, payment_method, payment_status, updated_at,
  name, phone, email, booking_code, pay_txt_code, expiry_date, checked_in_at, branch_id, voucher_discount_amount, booking_type,
  payment_expires_at, closed_at)
VALUES (${userIdSql}, ${order.lines.length}, ${totalSql}, ${quote(created)}, ${quote(paidAt)}, 'vietqr', ${quote(order.status)},
  ${quote(created)}, ${quote(name)}, ${quote(phone)}, ${quote(email)}, ${quote(order.code)}, ${quote(payCode)}, ${quote(ticketUntil)},
  ${quote(usedAt)}, ${BRANCH_ID}, 0, ${quote(bookingType)}, ${quote(order.status === 'paid' ? null : payWindow)}, ${quote(closedAt)});
`;
  order.lines.forEach((line, position) => {
    const packageId = linePackage(line);
    sql += `
INSERT INTO booking_items (booking_id, position, package_id, package_type, package_code, package_name, duration_min, unit_price,
  quantity, voucher_discount_amount, line_total, source, created_at, updated_at)
SELECT (SELECT id FROM bookings WHERE pay_txt_code = ${quote(payCode)}), ${position}, p.id, ${quote(line === 'vr' ? 'vr' : 'movie')}, p.code, p.name,
  p.duration_min, p.price, 1, 0, p.price, 'order', ${quote(created)}, ${quote(created)}
FROM ticket_packages p WHERE p.id = ${packageId};
`;
    if (line !== 'vr') {
      // The movies of the package, as bought
      sql += `
INSERT INTO booking_item_movies (item_id, position, movie_id, title, duration_min, created_at, updated_at)
SELECT (SELECT bi.id FROM booking_items bi JOIN bookings b ON b.id = bi.booking_id WHERE b.pay_txt_code = ${quote(payCode)} AND bi.position = ${position}),
  ROW_NUMBER() OVER (ORDER BY m.id) - 1, m.id, m.title, m.duration_min, ${quote(created)}, ${quote(created)}
FROM package_movies pm JOIN movies m ON m.id = pm.movie_id WHERE pm.package_id = ${packageId};
`;
    }
  });
  if (order.status === 'paid') {
    sql += paymentSql(payCode, paidAt);
  }
  return sql;
}

function paymentSql(payCode, paidAt) {
  // The money of a paid order: one matched transfer, entered by hand (no SePay id)
  return `
INSERT INTO payments (booking_id, source, bank_ref, amount, content, transfer_at, result, note, created_at)
SELECT id, 'manual', 'FTZZREVIEW' || id, CAST(total_price AS INTEGER), pay_txt_code, ${quote(paidAt)}, 'matched',
  'Dữ liệu thử để review giao diện (scripts/seed-review-local.cjs)', ${quote(paidAt)}
FROM bookings WHERE pay_txt_code = ${quote(payCode)};
`;
}

function renewSql() {
  const now = new Date().toISOString();
  return `
UPDATE bookings SET created_at = ${quote(now)}, updated_at = ${quote(now)}, payment_expires_at = ${quote(daysFromNow(PAY_WINDOW_DAYS))}
WHERE email IN (${quote(REVIEW_EMAIL)}, ${quote(GUEST_EMAIL)}) AND payment_status = 'pending';
`;
}

function paySql() {
  const now = new Date().toISOString();
  // Every waiting order of the review account (those with a paidCode), each with its own booking code
  return ORDERS.map((order, index) => ({ order, payCode: PAY_CODE_PREFIX + String(100000 + index).slice(-6) }))
    .filter(({ order }) => order.paidCode)
    .map(
      ({ order, payCode }) => `
UPDATE bookings SET payment_status = 'paid', paid_at = ${quote(now)}, updated_at = ${quote(now)}, booking_code = ${quote(order.paidCode)},
  expiry_date = ${quote(daysFromNow(10))}, payment_expires_at = NULL
WHERE pay_txt_code = ${quote(payCode)} AND payment_status = 'pending';
${paymentSql(payCode, now)}`
    )
    .join('');
}

// ==== MAIN ====
const command = process.argv[2] || 'seed';
backupLocalDatabase();
if (command === 'remove') {
  runSql(removeSql(true));
  console.log('Review data removed.');
} else if (command === 'renew') {
  runSql(renewSql());
  console.log('The waiting review orders can be paid for the next 10 minutes.');
} else if (command === 'pay') {
  runSql(paySql());
  console.log('The waiting orders of the review account are now paid (booking codes ZZRVMOIT, ZZRVMOI2).');
} else {
  runSql(removeSql(false) + accountSql() + ORDERS.map(orderSql).join(''));
  console.log(`Review data created: ${ORDERS.length} orders, account ${REVIEW_EMAIL} (password in this file).`);
}
