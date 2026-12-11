import { describe, it, expect } from 'vitest';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import { asc, sql } from 'drizzle-orm';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import {
  escapeLikeText,
  foldSearchText,
  foldText,
  foldedLikePrefilter,
  idsCondition,
  idsRankOrder,
  matchingIds,
  MAX_LIKE_PATTERN_BYTES,
  normalizeSearchText,
  plainSearchCondition,
  searchPrefilterCondition
} from './text-search';

// The shared search: folding the text, the LIKE step within D1's 50-byte limit, the JS step, and the ids condition
// and ranking of the list's query, run on a real in-memory SQLite that refuses long patterns like D1.

const dialect = new SQLiteSyncDialect();
const packages: any = (schema as any).ticket_packages;

/** Every accented Vietnamese letter, lower case, written out by hand */
const VIETNAMESE_LETTERS = 'áàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵđ';

/** Its folded letter, by hand: the same order as VIETNAMESE_LETTERS */
const FOLDED_LETTERS = 'a'.repeat(17) + 'e'.repeat(11) + 'i'.repeat(5) + 'o'.repeat(17) + 'u'.repeat(11) + 'y'.repeat(5) + 'd';

/** A 200-letter Vietnamese search, far over D1's pattern limit once escaped */
const LONG_SEARCH = 'Vé xem phim 1 người lớn tại chi nhánh Đà Nẵng, giảm 50% cuối tuần_'.repeat(4).slice(0, 200);

/** A database of packages with these names (code CODE<n>, description and type empty) */
function packagesNamed(names: Array<string | null>, codes: string[] = []) {
  const { db, raw } = makeSqliteDb(['ticket_packages']);
  insertRows(
    raw,
    'ticket_packages',
    names.map((name, index) => ({ id: index + 1, name, code: codes[index] ?? 'CODE' + (index + 1) }))
  );
  return db;
}

/** The ids of the packages whose name (text) or code (plain) holds the search */
async function found(db: any, rawText: unknown) {
  return matchingIds(db, { from: packages, id: packages.id, text: [packages.name], plain: [packages.code] }, rawText);
}

/** Every bound value of a condition */
function paramsOf(condition: any): unknown[] {
  return condition ? dialect.sqlToQuery(condition).params : [];
}

describe('normalizeSearchText', () => {
  it('trims both ends, keeps the inner spaces, joins accents typed as separate marks', () => {
    expect(normalizeSearchText('  1 người  ')).toBe('1 người');
    expect(normalizeSearchText(undefined)).toBe('');
    expect(normalizeSearchText('   ')).toBe('');
    expect(normalizeSearchText('ngu\u031Bo\u031B\u0300i')).toBe('người');
  });
});

describe('foldText and foldSearchText', () => {
  it('drop the accents and lower the case; the search text is also trimmed with inner spaces collapsed', () => {
    expect(foldSearchText('  NGƯỜI   Đà  Nẵng ')).toBe('nguoi da nang');
    expect(foldSearchText('NgƯời')).toBe('nguoi');
    expect(foldSearchText('ngu\u031Bo\u031B\u0300i')).toBe('nguoi');
    expect(foldSearchText(null)).toBe('');
    expect(foldText(' Đà  Nẵng ')).toBe(' da  nang ');
  });

  it('fold every Vietnamese letter, both cases, to its base letter', () => {
    const letters = [...VIETNAMESE_LETTERS];
    const folded = [...FOLDED_LETTERS];
    expect(letters.length).toBe(67);
    letters.forEach((letter, index) => {
      expect(foldText(letter)).toBe(folded[index]);
      expect(foldText(letter.toUpperCase())).toBe(folded[index]);
    });
  });
});

describe('escapeLikeText', () => {
  it('escapes %, _ and the escape character itself', () => {
    expect(escapeLikeText('50%')).toBe('50\\%');
    expect(escapeLikeText('a_b')).toBe('a\\_b');
    expect(escapeLikeText('c:\\x')).toBe('c:\\\\x');
  });
});

describe('the LIKE patterns stay within D1 limit of 50 bytes', () => {
  it('the prefilter keeps the runs no accent can change, in order', () => {
    expect(foldedLikePrefilter('nguyen van')).toBe('%ng%n v%n%');
    expect(foldedLikePrefilter('6x31')).toBe('%6x31%');
    expect(foldedLikePrefilter('50%_')).toBe('%50\\%\\_%');
    expect(foldedLikePrefilter('ao')).toBeUndefined();
  });

  it('a 200-letter Vietnamese search gives patterns of at most 50 bytes', () => {
    const folded = foldSearchText(LONG_SEARCH);
    expect(folded.length).toBe(200);
    const prefilter = foldedLikePrefilter(folded)!;
    expect(Buffer.byteLength(prefilter)).toBeLessThanOrEqual(MAX_LIKE_PATTERN_BYTES);
    expect(prefilter.startsWith('%v% x%m ph%m 1 ng%')).toBe(true);
    // A long single run is cut to fit
    expect(Buffer.byteLength(foldedLikePrefilter('x'.repeat(80))!)).toBe(MAX_LIKE_PATTERN_BYTES);
    expect(Buffer.byteLength(foldedLikePrefilter('%'.repeat(80))!)).toBeLessThanOrEqual(MAX_LIKE_PATTERN_BYTES);
    // Every value bound next to a LIKE
    const condition = searchPrefilterCondition({ text: [packages.name], plain: [packages.code] }, folded);
    for (const value of paramsOf(condition)) expect(Buffer.byteLength(String(value))).toBeLessThanOrEqual(MAX_LIKE_PATTERN_BYTES);
    // Too long for the plain columns' exact LIKE: the caller uses matchingIds instead
    expect(plainSearchCondition([packages.code], LONG_SEARCH)).toBeUndefined();
    expect(paramsOf(plainSearchCondition([packages.code], ' 6X31 '))).toEqual(['%6x31%']);
  });

  it('the test database refuses a longer pattern, as D1 does', async () => {
    const db = packagesNamed(['A']);
    const tooLong = '%' + 'x'.repeat(50) + '%';
    const error: any = await db.select().from(packages).where(sql`${packages.name} LIKE ${tooLong}`).catch((caught: any) => caught);
    // drizzle wraps the database error in "Failed query", as on D1
    expect(String(error?.cause?.message)).toMatch(/pattern too complex/);
  });

  it('a 200-letter search runs on the test database and finds the name', async () => {
    const db = packagesNamed([LONG_SEARCH.toUpperCase(), 'Khác']);
    expect((await found(db, LONG_SEARCH))!.ids).toEqual([1]);
  });
});

describe('matchingIds', () => {
  it('is undefined without a search text, so the caller adds no condition', async () => {
    const db = packagesNamed(['Vé']);
    expect(await found(db, '')).toBeUndefined();
    expect(await found(db, '   ')).toBeUndefined();
    expect(await matchingIds(db, { from: packages, id: packages.id }, 'vé')).toBeUndefined();
  });

  it('finds "1 NGƯỜI" from nguoi, người, NGƯỜI and NgƯời, and not another word', async () => {
    const db = packagesNamed(['VÉ XEM PHIM 1 NGƯỜI', 'Vé 1 Người', 'vé xem phim 1 người', 'Vé 2 nguội', 'Vé 2 ngày', null]);
    for (const typed of ['nguoi', 'người', 'NGƯỜI', 'NgƯời']) expect((await found(db, typed))!.ids).toEqual([1, 2, 3, 4]);
    expect((await found(db, '  1 NGUOI '))!.ids).toEqual([1, 2, 3]);
  });

  it('finds every Vietnamese letter, both cases, from the letter, its other case or its base letter', async () => {
    const letters = [...VIETNAMESE_LETTERS];
    const folded = [...FOLDED_LETTERS];
    const db = packagesNamed(letters.flatMap((letter) => ['x' + letter + 'z', 'x' + letter.toUpperCase() + 'z']));
    for (const [index, letter] of letters.entries()) {
      const both = [index * 2 + 1, index * 2 + 2];
      // The plain 'x?z' of another letter folding the same way matches too
      const sameBase = letters.flatMap((other, otherIndex) => (folded[otherIndex] === folded[index] ? [otherIndex * 2 + 1, otherIndex * 2 + 2] : []));
      expect((await found(db, 'x' + folded[index] + 'z'))!.ids).toEqual(sameBase);
      expect((await found(db, 'X' + letter.toUpperCase() + 'Z'))!.ids).toEqual(sameBase);
      expect(sameBase).toEqual(expect.arrayContaining(both));
    }
  });

  it('finds names typed without accents; đ and Đ are d; spaces typed twice are one', async () => {
    const db = packagesNamed(['Nguyễn Văn A', 'NGUYỄN VĂN AN', 'Trần Thị Đào', 'Đặt Vé Đà Nẵng', 'Khác']);
    expect((await found(db, 'nguyen van a'))!.ids).toEqual([1, 2]);
    expect((await found(db, 'dao'))!.ids).toEqual([3]);
    expect((await found(db, 'ĐÀ NẴNG'))!.ids).toEqual([4]);
    expect((await found(db, 'dat  ve'))!.ids).toEqual([4]);
  });

  it('finds part of a code in any case, and a code typed with accents', async () => {
    const db = packagesNamed(['A', 'B', 'C'], ['6X310', 'AB6X3', 'GOI-01']);
    expect((await found(db, '6x31'))!.ids).toEqual([1]);
    expect((await found(db, 'gói-0'))!.ids).toEqual([3]);
  });

  it('treats %, _ and \\ as plain letters', async () => {
    const db = packagesNamed(['Giảm 50% vé', 'Giảm 50 nghìn', 'MA_01', 'MAX01', 'C:\\VE', 'C:VE']);
    expect((await found(db, '%'))!.ids).toEqual([1]);
    expect((await found(db, '50%'))!.ids).toEqual([1]);
    expect((await found(db, 'ma_'))!.ids).toEqual([3]);
    expect((await found(db, ':\\v'))!.ids).toEqual([5]);
  });

  it('keeps the list other filters and searches every column given', async () => {
    const { db, raw } = makeSqliteDb(['ticket_packages']);
    insertRows(raw, 'ticket_packages', [
      { id: 1, name: 'Vé thường', code: 'STD', is_active: 1 },
      { id: 2, name: 'Vé Thường cũ', code: 'OLD', is_active: 0 },
      { id: 3, name: 'Combo', code: 'CB', description: 'Vé thường và bắp', is_active: 1 }
    ]);
    const source = { from: packages, id: packages.id, text: [packages.name, packages.description], plain: [packages.code] };
    expect((await matchingIds(db, source, 've thuong'))!.ids).toEqual([1, 2, 3]);
    expect((await matchingIds(db, { ...source, where: sql`${packages.is_active} = 1` }, 've thuong'))!.ids).toEqual([1, 3]);
  });

  it('notes the ids holding the text as typed (any case) only when the text has an accent or a capital', async () => {
    const db = packagesNamed(['Vé nguội', 'Vé 1 NGUOI', 'VÉ XEM PHIM 1 NGƯỜI', 'Người lớn']);
    expect(await found(db, 'người')).toEqual({ ids: [1, 2, 3, 4], exactIds: [3, 4] });
    expect(await found(db, 'NGUOI')).toEqual({ ids: [1, 2, 3, 4], exactIds: [2] });
    expect(await found(db, 'nguoi')).toEqual({ ids: [1, 2, 3, 4], exactIds: [] });
  });
});

describe('idsCondition and idsRankOrder', () => {
  /** The package ids a list query keeps and their order, run on SQLite */
  async function listIds(db: any, ids: number[], rank: ReturnType<typeof idsRankOrder>) {
    const rows = await db
      .select({ id: packages.id })
      .from(packages)
      .where(idsCondition(packages.id, ids))
      .orderBy(...rank, asc(packages.id));
    return rows.map((row: any) => row.id);
  }

  it('keeps the ids found with one bound value, whatever their number; none gives an empty list', async () => {
    const db = packagesNamed(Array.from({ length: 150 }, (_unused, index) => 'Gói ' + index));
    const many = Array.from({ length: 120 }, (_unused, index) => index + 1);
    expect(paramsOf(idsCondition(packages.id, many))).toEqual([JSON.stringify(many)]);
    expect(await listIds(db, many, [])).toEqual(many);
    expect(await listIds(db, [], [])).toEqual([]);
  });

  it('puts the rows holding the text as typed first; nothing when all or none do', async () => {
    const db = packagesNamed(['Vé nguội', 'Vé 1 NGUOI', 'VÉ XEM PHIM 1 NGƯỜI', 'Người lớn']);
    const match = (await found(db, 'người'))!;
    expect(await listIds(db, match.ids, idsRankOrder(packages.id, match))).toEqual([3, 4, 1, 2]);
    expect(idsRankOrder(packages.id, { ids: [1, 2], exactIds: [] })).toEqual([]);
    expect(idsRankOrder(packages.id, { ids: [1, 2], exactIds: [2, 1] })).toEqual([]);
    expect(idsRankOrder(packages.id, undefined)).toEqual([]);
  });
});
