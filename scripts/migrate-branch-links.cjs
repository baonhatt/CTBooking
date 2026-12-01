// Weekly check of the branches of orders and catalog records (docs/ke-hoach-tai-cau-truc-chi-nhanh.md). It only READS.
//
//   node scripts/migrate-branch-links.cjs check --local | --remote | --remote --env preview
//
// Errors (exit 1): an order without a branch, an order line without a branch.
// Warning: a movie, package, voucher, post or media item that is not "every branch" and has no branch link (shown
// nowhere on the customer site).
//
// The move of the old JSON branch columns into the link tables (generate, verify, snapshot, compare) and the way back
// (reverse) were removed with the old columns (docs/thiet-ke-database-dat-ve.md, step 2+3): they are in the git
// history of this file.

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

function placeArgs() {
  const list = [place.remote ? '--remote' : '--local'];
  if (place.env) list.push('--env', place.env);
  // a private local copy (rehearsal): --local --persist-to <folder>
  if (args.includes('--persist-to')) list.push('--persist-to', `"${args[args.indexOf('--persist-to') + 1]}"`);
  return list;
}

/** Runs one SELECT and returns its rows. Refuses anything but a SELECT. */
function select(sqlText) {
  if (!/^\s*select\b/i.test(sqlText)) throw new Error('only SELECT is run by this script: ' + sqlText.slice(0, 60));
  // One line in double quotes: npx needs a shell on Windows, which would otherwise split the query at its spaces
  const oneLine = sqlText.replace(/\s+/g, ' ').trim();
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

/** The catalog tables limited by branch and their link tables */
const LINKS = {
  movies: { table: 'movies', link: 'movie_branches', key: 'movie_id', label: 'Phim' },
  packages: { table: 'ticket_packages', link: 'package_branches', key: 'package_id', label: 'Gói vé' },
  vouchers: { table: 'vouchers', link: 'voucher_branches', key: 'voucher_id', label: 'Voucher' },
  posts: { table: 'posts', link: 'post_branches', key: 'post_id', label: 'Bài viết' },
  media: { table: 'site_media', link: 'site_media_branches', key: 'media_id', label: 'Ảnh/video' }
};

function check() {
  const failures = [];
  for (const [label, sqlQuery] of Object.entries({
    'orders without a branch': 'SELECT COUNT(*) AS n FROM bookings WHERE branch_id IS NULL',
    'order lines without a branch': 'SELECT COUNT(*) AS n FROM booking_items WHERE branch_id IS NULL'
  })) {
    const n = Number(select(sqlQuery)[0].n);
    console.log(`${label}: ${n}`);
    if (n !== 0) failures.push(label);
  }
  const warnings = [];
  for (const config of Object.values(LINKS)) {
    const deleted = config.table === 'posts' ? '1 = 1' : 'r.deleted_at IS NULL';
    const rows = select(
      `SELECT r.id AS id FROM ${config.table} r WHERE ${deleted} AND r.all_branches = 0
         AND NOT EXISTS (SELECT 1 FROM ${config.link} l WHERE l.${config.key} = r.id)`
    );
    for (const row of rows) warnings.push(`${config.label} #${row.id}`);
  }
  console.log(`Cảnh báo - chưa gắn chi nhánh: ${warnings.length}${warnings.length ? ' (' + warnings.join(', ') + ')' : ''}`);
  if (failures.length) process.exit(1);
}

// ==================== RUN ====================

if (command !== 'check' || (!place.local && !place.remote)) {
  console.log('Usage: node scripts/migrate-branch-links.cjs check --local | --remote | --remote --env preview');
  process.exit(1);
}
check();
