// Copies the global settings from KV (key global_settings) into D1 (app_settings, migration 0013). Run once per
// database, after migration 0013 and the backend that reads app_settings:
//
//   node scripts/copy-settings-to-d1.cjs --local | --remote | --remote --env preview
//
// INSERT OR IGNORE: when the row already exists (a change was saved on the settings screen meanwhile) it is kept and
// nothing is written. Prints the KV value, what was done and the row afterwards. Reads KV, writes one D1 row only.

const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const remote = args.includes('--remote');
const local = args.includes('--local');
const env = args.includes('--env') ? args[args.indexOf('--env') + 1] : null;
if (!remote && !local) {
  console.log('Usage: node scripts/copy-settings-to-d1.cjs --local | --remote | --remote --env preview');
  process.exit(1);
}
const databaseName = env === 'preview' ? 'cinema-db-preview' : 'cinema-db';
// a private local copy (rehearsal): --local --persist-to <folder>
const persistTo = args.includes('--persist-to') ? ['--persist-to', `"${args[args.indexOf('--persist-to') + 1]}"`] : [];
const placeArgs = [remote ? '--remote' : '--local', ...(env ? ['--env', env] : []), ...persistTo].join(' ');

function run(command) {
  return execSync(command, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** The rows of one SELECT (no double quote in the query: npx needs a shell on Windows) */
function select(sqlQuery) {
  const output = run(
    `npx wrangler d1 execute ${databaseName} ${placeArgs} --config worker/wrangler.toml --json --command "${sqlQuery}"`
  );
  return JSON.parse(output.slice(output.indexOf('['), output.lastIndexOf(']') + 1))[0].results || [];
}

// 1. The KV value (must be a JSON object)
const kvOutput = run(
  `npx wrangler kv key get global_settings --binding SETTINGS_KV ${placeArgs} --config worker/wrangler.toml`
);
const start = kvOutput.indexOf('{');
if (start < 0) {
  console.log('KV has no global_settings: nothing to copy (the backend uses the defaults until the screen saves).');
  process.exit(0);
}
const value = JSON.parse(kvOutput.slice(start, kvOutput.lastIndexOf('}') + 1));
if (!value || typeof value !== 'object' || Array.isArray(value))
  throw new Error('global_settings in KV is not a JSON object');
console.log('KV global_settings:', JSON.stringify(value));

// 2. The row, unless one exists (through a file: the JSON holds double quotes)
const before = select("SELECT COUNT(*) AS n FROM app_settings WHERE key = 'global_settings'")[0].n;
if (Number(before) > 0) {
  console.log('app_settings already has global_settings: kept, nothing written.');
} else {
  const text = JSON.stringify(value).replace(/'/g, "''");
  const file = path.join(os.tmpdir(), `copy-settings-${Date.now()}.sql`);
  fs.writeFileSync(
    file,
    `INSERT OR IGNORE INTO app_settings (key, value, updated_at, updated_by_staff_id) VALUES ('global_settings', '${text}', '${new Date().toISOString()}', NULL);\n`
  );
  try {
    run(`npx wrangler d1 execute ${databaseName} ${placeArgs} --config worker/wrangler.toml --file "${file}"`);
  } finally {
    fs.unlinkSync(file);
  }
  console.log('Copied into app_settings.');
}

// 3. The row afterwards
console.log(
  'app_settings:',
  JSON.stringify(select('SELECT key, value, updated_at, updated_by_staff_id FROM app_settings'))
);
