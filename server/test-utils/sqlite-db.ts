import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import * as schema from '../../shared/schema';

// A real in-memory SQLite database for tests, so a query's WHERE clause is actually run.
// Tables are created from the drizzle schema: column names and types, the primary key (an integer id is filled by the
// database, as in D1) and the unique columns and keys (so "on conflict" writes behave as in D1). No defaults or
// foreign keys.

/** The CREATE TABLE text of one schema table (withUnique = false leaves out the unique columns and keys). */
function createTableSql(table: any, withUnique: boolean): string {
  const config = getTableConfig(table);
  const parts = config.columns.map((column: any) => {
    let text = '"' + column.name + '" ' + column.getSQLType();
    if (column.primary) text += ' PRIMARY KEY';
    else if (column.isUnique && withUnique) text += ' UNIQUE';
    return text;
  });
  for (const key of config.primaryKeys) {
    parts.push('PRIMARY KEY (' + key.columns.map((column: any) => '"' + column.name + '"').join(', ') + ')');
  }
  for (const unique of withUnique ? config.uniqueConstraints : []) {
    parts.push('UNIQUE (' + unique.columns.map((column: any) => '"' + column.name + '"').join(', ') + ')');
  }
  return 'CREATE TABLE "' + config.name + '" (' + parts.join(', ') + ')';
}

/** D1 refuses a LIKE or GLOB pattern over 50 bytes (SQLITE_LIMIT_LIKE_PATTERN_LENGTH) */
const D1_MAX_LIKE_PATTERN_BYTES = 50;

/**
 * Throws like D1 when a value bound right after LIKE or GLOB is over D1's pattern limit, which node:sqlite does not
 * have, so a test fails where the real database would. Quoted texts in the SQL are skipped while counting the "?".
 */
function checkPatternLengths(sqlText: string, params: any[]) {
  let paramIndex = 0;
  for (const token of sqlText.matchAll(/'(?:[^']|'')*'|\?/g)) {
    if (token[0] !== '?') continue;
    const value = params[paramIndex];
    paramIndex += 1;
    const isPattern = /\b(LIKE|GLOB)\s*$/i.test(sqlText.slice(0, token.index));
    if (isPattern && typeof value === 'string' && Buffer.byteLength(value) > D1_MAX_LIKE_PATTERN_BYTES) {
      throw new Error('LIKE or GLOB pattern too complex (' + Buffer.byteLength(value) + ' bytes): ' + value);
    }
  }
}

/**
 * Makes a database with the given schema tables created and returns the drizzle handle and the raw database.
 * withoutUnique names tables created without their unique rules, for a test that needs rows the real database would
 * refuse (for example two roles of the same name).
 */
export function makeSqliteDb(tableNames: string[], options: { withoutUnique?: string[] } = {}) {
  const raw = new DatabaseSync(':memory:');

  for (const name of tableNames) {
    raw.exec(createTableSql((schema as any)[name], !(options.withoutUnique || []).includes(name)));
  }

  const runOne = (sqlText: string, params: any[], method: string) => {
    checkPatternLengths(sqlText, params);
    const statement = raw.prepare(sqlText);
    if (method === 'run') {
      statement.run(...params);
      return { rows: [] };
    }
    statement.setReturnArrays(true);
    const rows = statement.all(...params) as any[];
    return { rows: method === 'get' ? rows[0] : rows };
  };

  // db.batch runs its statements in one transaction, like D1
  const db = drizzle(
    async (sqlText: string, params: any[], method: string) => runOne(sqlText, params, method),
    async (queries: Array<{ sql: string; params: any[]; method: string }>) => {
      raw.exec('BEGIN');
      try {
        const results = queries.map((query) => runOne(query.sql, query.params, query.method));
        raw.exec('COMMIT');
        return results;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    { schema }
  );

  return { db: db as any, raw };
}

/** Inserts rows by column name into a table. Missing columns stay NULL. */
export function insertRows(raw: DatabaseSync, tableName: string, rows: Array<Record<string, unknown>>) {
  const config = getTableConfig((schema as any)[tableName]);
  for (const row of rows) {
    const keys = Object.keys(row);
    const placeholders = keys.map(() => '?').join(', ');
    const values = keys.map((key) => {
      const value = row[key];
      if (typeof value === 'boolean') return value ? 1 : 0;
      return value === undefined ? null : (value as any);
    });
    raw
      .prepare('INSERT INTO "' + config.name + '" (' + keys.map((key) => '"' + key + '"').join(', ') + ') VALUES (' + placeholders + ')')
      .run(...values);
  }
}
