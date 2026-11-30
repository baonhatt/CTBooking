// Copies the old order data and the old JSON lists into the tables of migration 0006 (order lines, genres, package
// features, branch banners, branch bank accounts), and checks the money afterwards. Plan: docs/ke-hoach-tai-cau-truc-
// chi-nhanh.md, QĐ 20–23, steps B6 and B7.
//
// It only READS the database. Every write is put in a SQL file that a person reads before running it with
// `npx wrangler d1 execute <db> <place> --config worker/wrangler.toml --file <file.sql>`.
// Place options (every command):
//   --local                     the local database (wrangler dev --local)
//   --remote                    the live database (cinema-db)
//   --remote --env preview      the preview database
//
// Commands, in the order of a run (after migration 0006 and scripts/migrate-branch-links.cjs):
//   generate <place> --out order-lines.sql [--force]
//   (read order-lines.sql, run it)
//   check <place>      B7, the orders: for every order, the lines add up to the order's total, discount and ticket
//                      count; prints each branch's bank account. Run it after the move and then weekly.
//   check-lists <place>  right after the move only (before the new code is deployed): every old list equals its new
//                      table. After the first edit in the new admin screens it reports differences that are not errors
//                      (the new code writes the new tables only, QĐ 20), so it is never part of the weekly check.
//   Both list every difference and exit 1 when there is one. They never fix anything.
//
// What the generated SQL does (and nothing else):
//   ORDERS (every order that has no line yet written by the new code):
//     - movie lines from the order's own columns: ticket_package_name as JSON [{package_id, name, quantity, price}],
//       else one line (ticket_package_id, ticket_package_name, ticket_unit_price x ticket_count);
//     - the rows of booking_vr_items: VR lines, except in a 'movie' order, where those rows ARE its movie line (orders
//       #173–#190 stored their movie package there): then they replace the line from the columns (no double count);
//     - the movies of the order (movie_title / movie_poster / movie_duration, combo) go on its FIRST movie line, the
//       package the old code took them from. movie_id is set only when it is certain (one title and one chosen id);
//     - the voucher discount: the rows of booking_vr_items keep the discount they stored; the rest of the order's
//       discount is shared by the other lines in proportion to their price (the last one takes the rounding rest);
//     - only what the old order holds: package code, description, features, VR details, genres, release dates are
//       left empty (never taken from today's package or movie). source = 'migrated'; times = the order's times.
//   LISTS: movies.genres -> genres + movie_genres (one genre per slug, the first spelling wins), ticket_packages.
//     features -> package_features, branches.banner_images -> branch_banners, branches.settings.payment_config ->
//     branch_payment_accounts. Times = the record's own created_at / updated_at.
//   The old columns and booking_vr_items are never changed.
//
// It refuses to generate when the new tables already hold migrated rows or lists (the new code may be live: the lists
// may have been edited in the new admin screens). --force first deletes the migrated order lines (source =
// 'migrated') and the five list tables, then rebuilds them. Lines written by the new code (source = 'order') are never
// deleted. Use --force only before the new code is deployed (rehearsal, or the minutes between migration and deploy).
// The same database always gives the same SQL file.

const { execSync } = require('child_process');
const fs = require('fs');

// ==================== PLACE AND QUERIES ====================

const args = process.argv.slice(2);
const command = args[0];
const place = {
  remote: args.includes('--remote'),
  local: args.includes('--local'),
  env: args.includes('--env') ? args[args.indexOf('--env') + 1] : null
};
const outPath = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const force = args.includes('--force');
const databaseName = place.env === 'preview' ? 'cinema-db-preview' : 'cinema-db';

/** Money is compared to the cent. */
const MONEY_TOLERANCE = 0.01;

function placeArgs() {
  const list = [place.remote ? '--remote' : '--local'];
  if (place.env) list.push('--env', place.env);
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

// ==================== SMALL HELPERS ====================

/** A value for SQL: NULL, a number, or a text ('' doubles a quote). */
function sqlValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('not a number: ' + value);
    return String(value);
  }
  return "'" + String(value).replace(/'/g, "''") + "'";
}

/** Money rounded to the cent (avoids 0.1 + 0.2 noise in the SQL and the checks). */
function money(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

/** A JSON list stored as text; null when it is not a list. */
function jsonList(raw) {
  if (raw === null || raw === undefined) return null;
  // D1 may hand back a value stored with SQLite's json() as an array already, not as text
  if (Array.isArray(raw)) return raw;
  const text = String(raw).trim();
  if (!text.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Trimmed, non-empty texts of a JSON list (strings, or objects with name / content), each once, in order. */
function textItems(raw) {
  const list = jsonList(raw) || [];
  const out = [];
  for (const entry of list) {
    const text = String(entry && typeof entry === 'object' ? entry.name ?? entry.content ?? '' : entry ?? '').trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** "Hành động" -> "hanh-dong": the same rule as genreSlug in server/lib/catalog-lists.ts. */
function genreSlug(name) {
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[đĐ]/g, 'd')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'the-loai'
  );
}

/** Rows grouped by a key. */
function groupBy(rows, key) {
  const result = new Map();
  for (const row of rows) {
    const value = Number(row[key]);
    if (!result.has(value)) result.set(value, []);
    result.get(value).push(row);
  }
  return result;
}

// ==================== READING ====================

function loadData() {
  return {
    orders: select(
      `SELECT id, booking_type, branch_id, ticket_package_id, ticket_package_name, ticket_unit_price, ticket_count,
         total_price, original_total_price, voucher_discount_amount, movie_title, movie_poster, movie_duration, combo,
         created_at, updated_at
       FROM bookings ORDER BY id`
    ),
    oldLines: select(
      `SELECT id, booking_id, vr_ticket_package_id, quantity, unit_price, package_name, discounted_unit_price, line_total,
         voucher_discount_amount, branch_id
       FROM booking_vr_items ORDER BY booking_id, id`
    ),
    packageIds: new Set(select('SELECT id FROM ticket_packages').map((row) => Number(row.id))),
    movieIds: new Set(select('SELECT id FROM movies').map((row) => Number(row.id))),
    branchIds: new Set(select('SELECT id FROM branches').map((row) => Number(row.id))),
    newOrderIds: new Set(select("SELECT DISTINCT booking_id FROM booking_items WHERE source <> 'migrated'").map((row) => Number(row.booking_id))),
    movies: select('SELECT id, genres, created_at, updated_at FROM movies ORDER BY id'),
    packages: select('SELECT id, features, created_at, updated_at FROM ticket_packages ORDER BY id'),
    branches: select('SELECT id, banner_images, settings, created_at, updated_at FROM branches ORDER BY id')
  };
}

// ==================== ORDER LINES ====================

/** The movie lines an order's own columns describe (JSON list, else one line of the single package). */
function linesFromColumns(order, data, notes) {
  const fromJson = jsonList(order.ticket_package_name);
  const entries = fromJson
    ? fromJson.map((entry) => ({
        package_id: entry && entry.package_id != null ? Number(entry.package_id) : null,
        name: entry && entry.name != null ? String(entry.name) : null,
        quantity: Number(entry && entry.quantity),
        unit_price: Number(entry && entry.price)
      }))
    : [
        {
          package_id: order.ticket_package_id != null ? Number(order.ticket_package_id) : null,
          name: order.ticket_package_name != null ? String(order.ticket_package_name) : null,
          quantity: Number(order.ticket_count),
          unit_price: order.ticket_unit_price != null ? Number(order.ticket_unit_price) : null
        }
      ];
  return entries.map((entry) => {
    let unitPrice = entry.unit_price;
    // No price stored for the line: the order's own amount per ticket (never today's package price)
    if (unitPrice === null || !Number.isFinite(unitPrice)) {
      unitPrice = money(Number(order.original_total_price ?? order.total_price) / Math.max(1, entry.quantity || 1));
      notes.push(`order #${order.id}: no unit price stored, taken from the order amount (${unitPrice})`);
    }
    return {
      package_type: 'movie',
      package_id: knownId(entry.package_id, data.packageIds, `order #${order.id}: package`, notes),
      package_name: entry.name,
      unit_price: money(unitPrice),
      quantity: Number.isInteger(entry.quantity) && entry.quantity > 0 ? entry.quantity : 1,
      stored: null
    };
  });
}

/** The lines of one old booking_vr_items row, with the money it stored. */
function lineFromOldRow(order, row, packageType, data, notes) {
  const quantity = Number(row.quantity) > 0 ? Number(row.quantity) : 1;
  const unitPrice = money(row.unit_price);
  const discount = money(row.voucher_discount_amount);
  const lineTotal = row.line_total !== null && row.line_total !== undefined ? money(row.line_total) : money(unitPrice * quantity - discount);
  return {
    package_type: packageType,
    package_id: knownId(row.vr_ticket_package_id, data.packageIds, `order #${order.id}: package`, notes),
    package_name: row.package_name,
    unit_price: unitPrice,
    quantity,
    stored: {
      voucher_discount_amount: discount,
      line_total: lineTotal,
      discounted_unit_price: row.discounted_unit_price !== null && row.discounted_unit_price !== undefined ? money(row.discounted_unit_price) : null,
      branch_id: row.branch_id
    }
  };
}

/** An id that exists in its table, else null (with a note): a line never points at a row that is gone. */
function knownId(value, existing, label, notes) {
  if (value === null || value === undefined || value === '') return null;
  const id = Number(value);
  if (Number.isInteger(id) && existing.has(id)) return id;
  notes.push(`${label} ${value} does not exist: the line keeps its name, package_id is left empty`);
  return null;
}

/**
 * The order's voucher discount that its old rows did not store, shared by the other lines in proportion to their
 * price; the last one takes the rounding rest; no line goes below 0. What cannot be placed is noted (the check lists
 * the order).
 */
function shareDiscount(order, lines, notes) {
  const storedDiscount = lines.reduce((sum, line) => sum + (line.stored ? line.stored.voucher_discount_amount : 0), 0);
  let rest = money(Number(order.voucher_discount_amount || 0) - storedDiscount);
  const open = lines.filter((line) => !line.stored);
  for (const line of open) line.voucher_discount_amount = 0;
  if (rest <= 0 || !open.length) {
    if (rest < 0) notes.push(`order #${order.id}: its lines stored more discount than the order (${-rest} more)`);
    else if (rest > 0) notes.push(`order #${order.id}: ${rest} of discount has no line to go on`);
    return;
  }
  const gross = open.map((line) => money(line.unit_price * line.quantity));
  const total = gross.reduce((sum, value) => sum + value, 0);
  let placed = 0;
  open.forEach((line, index) => {
    const isLast = index === open.length - 1;
    const share = isLast ? money(rest - placed) : money(total > 0 ? (gross[index] / total) * rest : 0);
    line.voucher_discount_amount = Math.max(0, Math.min(share, gross[index]));
    placed = money(placed + line.voucher_discount_amount);
  });
  if (money(rest - placed) !== 0) notes.push(`order #${order.id}: ${money(rest - placed)} of discount could not be placed`);
}

/** The movies of an order as it stored them (titles, posters, durations by position; the chosen ids). */
function orderMovies(order, data, notes) {
  const titles = jsonList(order.movie_title);
  if (!titles) {
    if (order.movie_title) return [{ movie_id: null, title: String(order.movie_title), cover_image: null, duration_min: null }];
    return [];
  }
  const posters = jsonList(order.movie_poster) || [];
  const durations = jsonList(order.movie_duration) || [];
  const chosenIds = (jsonList(order.combo) || []).map(Number).filter((id) => Number.isInteger(id) && id > 0);
  // The old order does not say which title is which id, except when there is exactly one of each
  const onlyId = titles.length === 1 && chosenIds.length === 1 ? knownId(chosenIds[0], data.movieIds, `order #${order.id}: movie`, notes) : null;
  return titles.map((title, index) => ({
    movie_id: onlyId,
    title: title === null || title === undefined ? null : String(title),
    cover_image: posters[index] ? String(posters[index]) : null,
    duration_min: Number.isFinite(Number(durations[index])) && Number(durations[index]) > 0 ? Math.round(Number(durations[index])) : null
  }));
}

/** Every line of one order, in the new order: movie lines, then VR lines. */
function orderLines(order, oldRows, data, notes) {
  const type = String(order.booking_type || 'movie');
  let movieLines = [];
  let vrLines = [];
  if (type === 'movie' && oldRows.length) {
    // Orders #173–#190: the movie package line was stored in booking_vr_items
    movieLines = oldRows.map((row) => lineFromOldRow(order, row, 'movie', data, notes));
  } else {
    if (type !== 'vr') movieLines = linesFromColumns(order, data, notes);
    vrLines = oldRows.map((row) => lineFromOldRow(order, row, 'vr', data, notes));
  }
  const lines = [...movieLines, ...vrLines];
  shareDiscount(order, lines, notes);
  const movies = orderMovies(order, data, notes);
  return lines.map((line, position) => {
    const discount = line.stored ? line.stored.voucher_discount_amount : line.voucher_discount_amount;
    const lineTotal = line.stored ? line.stored.line_total : money(line.unit_price * line.quantity - discount);
    const branchId = line.stored && data.branchIds.has(Number(line.stored.branch_id)) ? Number(line.stored.branch_id) : Number(order.branch_id);
    return {
      ...line,
      position,
      voucher_discount_amount: discount,
      line_total: lineTotal,
      discounted_unit_price: line.stored && line.stored.discounted_unit_price !== null ? line.stored.discounted_unit_price : money(lineTotal / line.quantity),
      branch_id: data.branchIds.has(branchId) ? branchId : null,
      // The order's movies belong to its first movie line (the package the old code took them from)
      movies: line.package_type === 'movie' && position === 0 ? movies : []
    };
  });
}

/** The SQL of one order's lines and their movies. */
function orderLinesSql(order, lines) {
  const statements = [];
  const times = `${sqlValue(order.created_at)}, ${sqlValue(order.updated_at || order.created_at)}`;
  for (const line of lines) {
    statements.push(
      'INSERT INTO booking_items (booking_id, position, package_id, package_type, package_name, unit_price, quantity, ' +
        'discounted_unit_price, voucher_discount_amount, line_total, branch_id, source, created_at, updated_at) VALUES (' +
        [
          order.id,
          line.position,
          sqlValue(line.package_id),
          sqlValue(line.package_type),
          sqlValue(line.package_name),
          sqlValue(line.unit_price),
          sqlValue(line.quantity),
          sqlValue(line.discounted_unit_price),
          sqlValue(line.voucher_discount_amount),
          sqlValue(line.line_total),
          sqlValue(line.branch_id),
          "'migrated'"
        ].join(', ') +
        `, ${times});`
    );
    line.movies.forEach((movie, moviePosition) => {
      statements.push(
        'INSERT INTO booking_item_movies (item_id, position, movie_id, title, cover_image, duration_min, created_at, updated_at) ' +
          `SELECT id, ${moviePosition}, ${sqlValue(movie.movie_id)}, ${sqlValue(movie.title)}, ${sqlValue(movie.cover_image)}, ` +
          `${sqlValue(movie.duration_min)}, ${times} FROM booking_items WHERE booking_id = ${order.id} AND position = ${line.position};`
      );
    });
  }
  return statements;
}

// ==================== LISTS ====================

/** genres + movie_genres from movies.genres. One genre per slug; its times are those of the first movie using it. */
function genresSql(data) {
  const statements = [];
  const genres = new Map();
  for (const movie of data.movies) {
    for (const name of textItems(movie.genres)) {
      const slug = genreSlug(name);
      if (!genres.has(slug)) genres.set(slug, { name, slug, created_at: movie.created_at, updated_at: movie.updated_at || movie.created_at });
    }
  }
  for (const genre of genres.values()) {
    statements.push(
      `INSERT INTO genres (name, slug, created_at, updated_at) VALUES (${sqlValue(genre.name)}, ${sqlValue(genre.slug)}, ` +
        `${sqlValue(genre.created_at)}, ${sqlValue(genre.updated_at)});`
    );
  }
  for (const movie of data.movies) {
    const slugs = [...new Set(textItems(movie.genres).map(genreSlug))];
    slugs.forEach((slug, position) => {
      statements.push(
        `INSERT INTO movie_genres (movie_id, genre_id, position, created_at, updated_at) SELECT ${movie.id}, id, ${position}, ` +
          `${sqlValue(movie.created_at)}, ${sqlValue(movie.updated_at || movie.created_at)} FROM genres WHERE slug = ${sqlValue(slug)};`
      );
    });
  }
  return statements;
}

/** package_features from ticket_packages.features. */
function featuresSql(data) {
  const statements = [];
  for (const pkg of data.packages) {
    textItems(pkg.features).forEach((content, position) => {
      statements.push(
        `INSERT INTO package_features (package_id, position, content, created_at, updated_at) VALUES (${pkg.id}, ${position}, ` +
          `${sqlValue(content)}, ${sqlValue(pkg.created_at)}, ${sqlValue(pkg.updated_at || pkg.created_at)});`
      );
    });
  }
  return statements;
}

/** The bank account inside a branch's settings text, or null. */
function paymentConfigOf(settings) {
  try {
    const parsed = JSON.parse(String(settings || ''));
    const config = parsed && typeof parsed === 'object' ? parsed.payment_config : null;
    return config && typeof config === 'object' ? config : null;
  } catch {
    return null;
  }
}

const PAYMENT_FIELDS = ['bank_code', 'bank_name', 'account_number', 'account_name', 'qr_code_url'];

/** branch_banners and branch_payment_accounts from branches.banner_images and settings.payment_config. */
function branchListsSql(data) {
  const statements = [];
  for (const branch of data.branches) {
    const times = `${sqlValue(branch.created_at)}, ${sqlValue(branch.updated_at || branch.created_at)}`;
    textItems(branch.banner_images).forEach((imageUrl, position) => {
      statements.push(
        `INSERT INTO branch_banners (branch_id, position, image_url, created_at, updated_at) VALUES (${branch.id}, ${position}, ` +
          `${sqlValue(imageUrl)}, ${times});`
      );
    });
    const account = paymentConfigOf(branch.settings);
    if (account) {
      const values = PAYMENT_FIELDS.map((field) => sqlValue(String(account[field] ?? '').trim()));
      statements.push(
        `INSERT INTO branch_payment_accounts (branch_id, ${PAYMENT_FIELDS.join(', ')}, created_at, updated_at) VALUES (` +
          `${branch.id}, ${values.join(', ')}, ${times});`
      );
    }
  }
  return statements;
}

// ==================== GENERATE ====================

const LIST_TABLES = ['genres', 'movie_genres', 'package_features', 'branch_banners', 'branch_payment_accounts'];

function generate() {
  if (!outPath) throw new Error('--out <file.sql> is needed');
  const filled = select(
    `SELECT (SELECT COUNT(*) FROM booking_items WHERE source = 'migrated') AS migrated_lines, ` +
      LIST_TABLES.map((table) => `(SELECT COUNT(*) FROM ${table}) AS ${table}`).join(', ')
  )[0];
  const filledNames = Object.entries(filled).filter(([, count]) => Number(count) > 0).map(([name, count]) => `${name} ${count}`);
  if (filledNames.length && !force) {
    throw new Error(
      'the new tables already hold rows (' + filledNames.join(', ') + '). Refused: the new code may be live. ' +
        'Use --force only before the new code is deployed.'
    );
  }

  const data = loadData();
  const notes = [];
  const lines = ['-- Generated by scripts/migrate-order-lines.cjs. Read before running. Old columns are not changed.'];
  if (filledNames.length) {
    lines.push('-- --force: rebuild the migrated lines and the lists (lines of the new code are kept)');
    lines.push("DELETE FROM booking_item_movies WHERE item_id IN (SELECT id FROM booking_items WHERE source = 'migrated');");
    lines.push("DELETE FROM booking_items WHERE source = 'migrated';");
    for (const table of LIST_TABLES) lines.push(`DELETE FROM ${table};`);
  }

  const oldRowsByOrder = groupBy(data.oldLines, 'booking_id');
  let orderCount = 0;
  let lineCount = 0;
  lines.push('', '-- ===== order lines =====');
  for (const order of data.orders) {
    // An order the new code already wrote lines for keeps them
    if (data.newOrderIds.has(Number(order.id))) continue;
    const orderLineList = orderLines(order, oldRowsByOrder.get(Number(order.id)) || [], data, notes);
    lines.push(...orderLinesSql(order, orderLineList));
    orderCount++;
    lineCount += orderLineList.length;
  }

  lines.push('', '-- ===== genres =====', ...genresSql(data));
  lines.push('', '-- ===== package features =====', ...featuresSql(data));
  lines.push('', '-- ===== branch banners and bank accounts =====', ...branchListsSql(data));

  fs.writeFileSync(outPath, lines.join('\n') + '\n');
  console.log(`Written ${outPath}: ${orderCount} orders, ${lineCount} lines, ${lines.length} lines of SQL.`);
  if (notes.length) console.log('Notes (read them before running):\n  ' + notes.join('\n  '));
  const where = placeArgs().join(' ');
  console.log(`Next: read the file, run it, then: node scripts/migrate-order-lines.cjs check ${where}`);
  console.log(`  and, before the new code is deployed: node scripts/migrate-order-lines.cjs check-lists ${where}`);
}

// ==================== CHECK (B7) ====================

/** Prints the differences and exits 1 when there is one; otherwise prints the OK line. */
function report(problems, okLine) {
  if (problems.length) {
    console.log('CHECK FAILED (' + problems.length + '):\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log(okLine);
}

/**
 * The orders: every order against its lines (money, discount, tickets) and every line against itself. Safe to run at
 * any time, also long after the move (the weekly check): the new code writes the lines of every new order.
 * Also prints the bank account each branch uses now (branch_payment_accounts), to be read against the real accounts.
 */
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

/**
 * The lists right after the move: every old JSON list (movies.genres, ticket_packages.features, branches.banner_images,
 * branches.settings.payment_config) against its new table. Only meaningful between `generate` and the deploy of the new
 * code: the new admin screens write the new tables only (QĐ 20), and saving a branch takes payment_config out of its
 * settings, so after the first edit on the new code this check reports differences that are not errors.
 */
function checkLists() {
  const problems = [];
  const movies = select('SELECT id, genres FROM movies ORDER BY id');
  const movieGenres = groupBy(
    select('SELECT mg.movie_id, g.slug FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id ORDER BY mg.movie_id, mg.position'),
    'movie_id'
  );
  for (const movie of movies) {
    const expected = [...new Set(textItems(movie.genres).map(genreSlug))].join('|');
    const actual = (movieGenres.get(Number(movie.id)) || []).map((row) => row.slug).join('|');
    if (expected !== actual) problems.push(`movie #${movie.id}: genres ${expected || '-'} <> ${actual || '-'}`);
  }
  const packages = select('SELECT id, features FROM ticket_packages ORDER BY id');
  const features = groupBy(select('SELECT package_id, content FROM package_features ORDER BY package_id, position'), 'package_id');
  for (const pkg of packages) {
    const expected = textItems(pkg.features).join('|');
    const actual = (features.get(Number(pkg.id)) || []).map((row) => row.content).join('|');
    if (expected !== actual) problems.push(`package #${pkg.id}: features differ`);
  }
  const branches = select('SELECT id, banner_images, settings FROM branches ORDER BY id');
  const banners = groupBy(select('SELECT branch_id, image_url FROM branch_banners ORDER BY branch_id, position'), 'branch_id');
  const accounts = new Map(select('SELECT * FROM branch_payment_accounts').map((row) => [Number(row.branch_id), row]));
  for (const branch of branches) {
    const expectedBanners = textItems(branch.banner_images).join('|');
    const actualBanners = (banners.get(Number(branch.id)) || []).map((row) => row.image_url).join('|');
    if (expectedBanners !== actualBanners) problems.push(`branch #${branch.id}: banners differ`);
    const expected = paymentConfigOf(branch.settings);
    const actual = accounts.get(Number(branch.id));
    if (!expected && !actual) continue;
    if (!expected || !actual) {
      problems.push(`branch #${branch.id}: bank account ${expected ? 'missing in branch_payment_accounts' : 'not in the old settings'}`);
      continue;
    }
    for (const field of PAYMENT_FIELDS) {
      if (String(expected[field] ?? '').trim() !== String(actual[field] ?? '')) problems.push(`branch #${branch.id}: ${field} differs`);
    }
    console.log(`branch #${branch.id}: ${actual.bank_code} ${actual.account_number} (${actual.account_name})`);
  }

  console.log(`Checked ${movies.length} movies, ${packages.length} packages, ${branches.length} branches.`);
  report(problems, 'Check OK: every old list equals its table.');
}

// ==================== MAIN ====================

const commands = { generate, check, 'check-lists': checkLists };
if (!commands[command]) {
  console.log('Usage: node scripts/migrate-order-lines.cjs <generate|check|check-lists> (--local | --remote [--env preview]) [--out file] [--force]');
  process.exit(2);
}
if (!place.local && !place.remote) {
  console.log('Say where: --local, or --remote (live), or --remote --env preview.');
  process.exit(2);
}
try {
  commands[command]();
} catch (error) {
  console.error('Stopped: ' + error.message);
  process.exit(1);
}
