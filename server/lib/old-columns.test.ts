import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as schema from '../../shared/schema';

// The branch data model moved from JSON text columns to link tables. These checks keep the old columns and the code
// that read them from coming back.

const ROOT = join(__dirname, '..', '..');

/** The JSON / legacy columns that were removed from the catalog tables. */
const REMOVED_COLUMNS = [
  'branch_id',
  'branch_ids',
  'combo',
  'applicable_ticket_package_ids',
  'excluded_ticket_package_ids',
  'applicable_user_ids'
];

/** Folders scanned for old-model code, and files that may keep the old names on purpose. */
const SCANNED_FOLDERS = ['server', join('worker', 'src'), 'shared', 'client', join('next-client', 'src')];
const SKIPPED_FILES = [join('client', 'lib', 'audit-diff.ts')]; // keeps labels for old audit log rows
const SKIPPED_FOLDERS = ['node_modules', 'scripts', '.next', 'dist'];

/** Text that only the old model used. */
const FORBIDDEN_TEXT = [
  'json_each(',
  'parseBranchIds',
  'lib/branch-ids',
  'applicable_ticket_package_ids',
  'excluded_ticket_package_ids',
  'applicable_user_ids',
  'branch_ids_parsed'
];

/** Files that may use a forbidden text for another purpose: the search passes its id list as one JSON value */
const ALLOWED_TEXT_IN_FILE: Record<string, string[]> = { [join('server', 'lib', 'text-search.ts')]: ['json_each('] };

/** A ticket package's combo (bookings.combo, the order snapshot, stays allowed). */
const PACKAGE_COMBO = /\b(ticket_packages|pkg|pkgs|ticketPackage|packages)\.combo\b/;

function columnNames(table: any): string[] {
  return getTableConfig(table).columns.map((column: any) => column.name);
}

function sourceFiles(folder: string): string[] {
  const found: string[] = [];
  const walk = (path: string) => {
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      if (statSync(full).isDirectory()) {
        if (!SKIPPED_FOLDERS.includes(name)) walk(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
      if (SKIPPED_FILES.includes(relative(ROOT, full))) continue;
      found.push(full);
    }
  };
  walk(join(ROOT, folder));
  return found;
}

describe('the old branch columns are gone from the schema', () => {
  it.each(['movies', 'ticket_packages', 'vouchers', 'posts', 'site_media'])('%s has none of the removed columns', (tableName) => {
    const columns = columnNames((schema as any)[tableName]);
    expect(columns.filter((name) => REMOVED_COLUMNS.includes(name))).toEqual([]);
    expect(columns).toContain('all_branches');
  });

  it('bookings keeps the check-in time; the order snapshot moved to the order lines, the money to payments', () => {
    const columns = columnNames((schema as any).bookings);
    expect(columns).toEqual(expect.arrayContaining(['checked_in_at', 'closed_at', 'branch_id', 'total_price', 'ticket_count']));
    const removed = ['combo', 'movie_title', 'movie_duration', 'movie_poster', 'ticket_package_name', 'ticket_unit_price', 'movie_id', 'ticket_package_id', 'is_used', 'transaction_id'];
    expect(columns.filter((name) => removed.includes(name))).toEqual([]);
    for (const gone of ['booking_vr_items', 'voucher_redemption_logs', 'unmatched_transfers']) expect((schema as any)[gone]).toBeUndefined();
    expect(columnNames((schema as any).booking_items)).toEqual(
      expect.arrayContaining(['booking_id', 'position', 'package_id', 'package_type', 'unit_price', 'quantity', 'voucher_discount_amount', 'line_total'])
    );
    expect(columnNames((schema as any).booking_item_movies)).toEqual(expect.arrayContaining(['item_id', 'position', 'movie_id', 'title']));
  });

  it('the lists that were JSON text are tables now', () => {
    expect(columnNames((schema as any).movies)).not.toContain('genres');
    expect(columnNames((schema as any).ticket_packages)).not.toContain('features');
    expect(columnNames((schema as any).branches)).not.toContain('banner_images');
    for (const tableName of ['genres', 'movie_genres', 'package_features', 'branch_banners', 'branch_payment_accounts']) {
      expect((schema as any)[tableName]).toBeDefined();
    }
  });
});

describe('no code reads the old model', () => {
  const files = SCANNED_FOLDERS.flatMap(sourceFiles);

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((file) => file.endsWith(join('lib', 'catalog-scope.ts')))).toBe(true);
  });

  it('no old helper, JSON function or removed column name is used', () => {
    const hits: string[] = [];
    for (const file of files) {
      const lines = readFileSync(file, 'utf-8').split(/\r?\n/);
      const allowed = ALLOWED_TEXT_IN_FILE[relative(ROOT, file)] || [];
      lines.forEach((line, index) => {
        for (const text of FORBIDDEN_TEXT) {
          if (line.includes(text) && !allowed.includes(text)) hits.push(`${relative(ROOT, file).split(sep).join('/')}:${index + 1}: ${text}`);
        }
        if (PACKAGE_COMBO.test(line)) hits.push(`${relative(ROOT, file).split(sep).join('/')}:${index + 1}: package .combo`);
      });
    }
    expect(hits).toEqual([]);
  });

  it('the package combo pattern tells a package from an order', () => {
    expect(PACKAGE_COMBO.test('const ids = pkg.combo;')).toBe(true);
    expect(PACKAGE_COMBO.test('tables.ticket_packages.combo')).toBe(true);
    expect(PACKAGE_COMBO.test('bookings.combo')).toBe(false);
    expect(PACKAGE_COMBO.test('b.combo')).toBe(false);
  });
});
