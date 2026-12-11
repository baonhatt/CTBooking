import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { escapeLikeText, normalizeSearchText, searchTextVariants, textSearchCondition } from './text-search';

// The shared admin search condition: trim, LIKE escaping, the letter-case spellings, and how SQLite runs it.

const dialect = new SQLiteSyncDialect();

/** The names in a one-column table that the condition keeps, run on a real in-memory SQLite */
function matchingNames(names: Array<string | null>, rawText: unknown): Array<string | null> {
  const raw = new DatabaseSync(':memory:');
  raw.exec('CREATE TABLE "items" ("id" INTEGER PRIMARY KEY, "name" TEXT)');
  const insert = raw.prepare('INSERT INTO "items" ("id", "name") VALUES (?, ?)');
  names.forEach((name, index) => insert.run(index + 1, name));
  const condition = textSearchCondition([sql.identifier('name')], rawText);
  const where = condition ? dialect.sqlToQuery(condition) : { sql: '1 = 1', params: [] as unknown[] };
  const rows = raw.prepare('SELECT "name" FROM "items" WHERE ' + where.sql + ' ORDER BY "id"').all(...(where.params as any[]));
  return rows.map((row: any) => row.name);
}

describe('normalizeSearchText', () => {
  it('trims both ends and keeps the inner spaces', () => {
    expect(normalizeSearchText('  1 người  ')).toBe('1 người');
    expect(normalizeSearchText('\t vé \n')).toBe('vé');
  });

  it('gives an empty text for nothing typed', () => {
    expect(normalizeSearchText(undefined)).toBe('');
    expect(normalizeSearchText(null)).toBe('');
    expect(normalizeSearchText('   ')).toBe('');
  });

  it('joins accents typed as separate marks (NFD) into the stored form (NFC)', () => {
    expect(normalizeSearchText('ngu\u031Bo\u031B\u0300i')).toBe('người');
  });
});

describe('escapeLikeText', () => {
  it('escapes %, _ and the escape character itself', () => {
    expect(escapeLikeText('50%')).toBe('50\\%');
    expect(escapeLikeText('a_b')).toBe('a\\_b');
    expect(escapeLikeText('c:\\x')).toBe('c:\\\\x');
    expect(escapeLikeText('vé thường')).toBe('vé thường');
  });
});

describe('searchTextVariants', () => {
  it('tries the text as typed, lower, UPPER, Sentence case and Title Case, without repeats', () => {
    expect(searchTextVariants('1 người')).toEqual(['1 người', '1 NGƯỜI', '1 Người']);
    expect(searchTextVariants('vÉ xEm')).toEqual(['vÉ xEm', 'vé xem', 'VÉ XEM', 'Vé xem', 'Vé Xem']);
    expect(searchTextVariants('123')).toEqual(['123']);
  });
});

describe('textSearchCondition', () => {
  it('is undefined for an empty search, so the caller adds no condition', () => {
    expect(textSearchCondition([sql.identifier('name')], '')).toBeUndefined();
    expect(textSearchCondition([sql.identifier('name')], '   ')).toBeUndefined();
    expect(textSearchCondition([], 'vé')).toBeUndefined();
  });

  it('binds the patterns as values and escapes with a backslash', () => {
    const query = dialect.sqlToQuery(textSearchCondition([sql.identifier('name')], ' 1 người ')!);
    expect(query.params).toEqual(['%1 người%', '%1 NGƯỜI%', '%1 Người%']);
    expect(query.sql).toContain("ESCAPE '\\'");
  });

  it('finds Vietnamese letters in any case, which SQLite LOWER() alone misses', () => {
    const names = ['VÉ XEM PHIM 1 NGƯỜI', 'Vé 1 Người', 'vé xem phim 1 người', 'Vé 2 người', null];
    expect(matchingNames(names, '1 người')).toEqual(['VÉ XEM PHIM 1 NGƯỜI', 'Vé 1 Người', 'vé xem phim 1 người']);
    expect(matchingNames(names, '  1 NGƯỜI  ')).toEqual(['VÉ XEM PHIM 1 NGƯỜI', 'Vé 1 Người', 'vé xem phim 1 người']);
    expect(matchingNames(names, 'vé xem')).toEqual(['VÉ XEM PHIM 1 NGƯỜI', 'vé xem phim 1 người']);
  });

  it('finds a name written in Sentence case or Title Case from any spelling', () => {
    const names = ['Ưu đãi tháng 12', 'Đặt Vé Đà Nẵng', 'Khác'];
    expect(matchingNames(names, 'ưu đãi')).toEqual(['Ưu đãi tháng 12']);
    expect(matchingNames(names, 'ƯU ĐÃI THÁNG')).toEqual(['Ưu đãi tháng 12']);
    expect(matchingNames(names, 'đặt vé đà')).toEqual(['Đặt Vé Đà Nẵng']);
  });

  it('treats % and _ as plain letters', () => {
    const names = ['Giảm 50% vé', 'Giảm 50 nghìn', 'MA_01', 'MAX01'];
    expect(matchingNames(names, '%')).toEqual(['Giảm 50% vé']);
    expect(matchingNames(names, '50%')).toEqual(['Giảm 50% vé']);
    expect(matchingNames(names, 'ma_')).toEqual(['MA_01']);
  });
});
