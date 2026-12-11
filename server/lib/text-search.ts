import { and, asc, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';

// Search boxes (admin and customer site): "contains" matching that ignores letter case AND Vietnamese accents, the
// way Google does: "nguoi", "người", "NGƯỜI" all find "VÉ XEM PHIM 1 NGƯỜI"; "nguyen van a" finds "Nguyễn Văn A".
// Code only, no stored folded column. SQLite (D1) has no ICU and LOWER() folds ASCII letters only, a REPLACE() chain
// folding a column in SQL took seconds on 20k rows, and D1 refuses LIKE / GLOB patterns over 50 bytes. So two steps:
// 1. matchingIds: read the id and the searched columns of the rows passing the list's other filters and a cheap LIKE
//    (the parts of the text no accent can change, at most 50 bytes), fold them in JS and keep the ids that contain
//    the folded text. The ids holding the text as typed (any case) are kept apart for the ranking.
// 2. The list's own query (filters, sort, paging, count) adds idsCondition, and idsRankOrder in its default order.
//
// Columns: text (names, titles, descriptions, contents...) and plain (ASCII codes, emails, phones, bank refs). Both are
// folded the same way in JS; the split only says what may carry accents.
// Not folded: accented letters of other languages (ñ, ç...) where the LIKE step reads them as other letters.

/** The escape character used in every LIKE built here */
const LIKE_ESCAPE = '\\';

/** D1 refuses a LIKE or GLOB pattern longer than this (SQLITE_LIMIT_LIKE_PATTERN_LENGTH), in UTF-8 bytes */
export const MAX_LIKE_PATTERN_BYTES = 50;

/** Folded letters that stand for accented letters too ("a" for "ấ", "d" for "đ"); other characters are stored as is */
const LETTERS_WITH_ACCENTS = /[aeiouyd]+/;

/** Columns of a search: a bare array = text columns */
export type SearchColumns = SQLWrapper[] | { text?: SQLWrapper[]; plain?: SQLWrapper[] };

/** Where step 1 reads: a table, its id column, the searched columns, and the list's other filters on them */
export interface SearchSource {
  from: any;
  id: SQLWrapper;
  text?: SQLWrapper[];
  plain?: SQLWrapper[];
  /** The list's other filters (optional: fewer rows to read). Only columns of `from` and of the joins. */
  where?: SQL;
  /** Adds joins, for searched columns of another table: (query) => query.leftJoin(...) */
  join?: (query: any) => any;
}

/** The rows a search found: every matching id, and those holding the text as typed (for the ranking) */
export interface SearchMatch {
  ids: number[];
  exactIds: number[];
}

// ============================================================
// THE SEARCH TEXT
// ============================================================

/**
 * The search text as typed, trimmed at both ends ('' = no search). NFC so a word typed with combining accents (some
 * keyboards) matches the same word stored precomposed.
 */
export function normalizeSearchText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFC')
    .trim();
}

/** A stored text without accents and in lower case ("Đà Nẵng" -> "da nang"), spaces kept as they are */
export function foldText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd')
    .toLowerCase();
}

/** The search text folded like foldText, trimmed, inner spaces collapsed to one: "  NGƯỜI   Đà " -> "nguoi da" */
export function foldSearchText(raw: unknown): string {
  return foldText(raw).trim().replace(/\s+/g, ' ');
}

/** The text with %, _ and the escape character escaped, so they match themselves in LIKE ... ESCAPE '\' */
export function escapeLikeText(text: string): string {
  return text.replace(/[\\%_]/g, (character) => LIKE_ESCAPE + character);
}

/** The UTF-8 size of a text, the unit of D1's pattern limit */
function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * A LIKE pattern every row holding the folded text passes, at most 50 bytes: the runs of the text without a letter
 * an accent can change, in order, each run contiguous ("nguyen van" -> "%ng%n v%n%", "6x31" -> "%6x31%"). LIKE ignores
 * the ASCII case. Runs are dropped from the end, then the last run is cut, until the pattern fits (fewer letters still
 * pass every match). Undefined when no run is left ("ao"): then step 1 reads every row passing the other filters.
 */
export function foldedLikePrefilter(folded: string): string | undefined {
  const runs = folded.split(LETTERS_WITH_ACCENTS).filter((run) => run !== '');
  const patternOf = (parts: string[]) => '%' + parts.map(escapeLikeText).join('%') + '%';
  while (runs.length > 1 && byteLength(patternOf(runs)) > MAX_LIKE_PATTERN_BYTES) runs.pop();
  // One run left and still too long: keep its start
  while (runs.length === 1 && runs[0] && byteLength(patternOf(runs)) > MAX_LIKE_PATTERN_BYTES) {
    runs[0] = [...runs[0]].slice(0, -1).join('');
  }
  return runs.length && runs[0] ? patternOf(runs) : undefined;
}

// ============================================================
// STEP 1: THE MATCHING IDS
// ============================================================

/** The text and plain columns of a search */
function splitColumns(columns: SearchColumns): { text: SQLWrapper[]; plain: SQLWrapper[] } {
  if (Array.isArray(columns)) return { text: columns, plain: [] };
  return { text: columns.text || [], plain: columns.plain || [] };
}

/** "column LIKE pattern ESCAPE '\'" */
function likeEscaped(column: SQLWrapper, pattern: string): SQL {
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`;
}

/** "%folded text%" for a plain column, or undefined when it is over D1's limit */
function plainLikePattern(folded: string): string | undefined {
  const pattern = `%${escapeLikeText(folded)}%`;
  return byteLength(pattern) <= MAX_LIKE_PATTERN_BYTES ? pattern : undefined;
}

/**
 * The cheap SQL part of a search: one of the columns passes its LIKE. A plain (ASCII) column takes the whole folded
 * text when it fits, which is already the exact match; a text column takes the prefilter. Undefined when one column
 * has no pattern (the text has no run without accent letters): then the rows are only filtered in JS.
 */
export function searchPrefilterCondition(columns: SearchColumns, folded: string): SQL | undefined {
  const runsPattern = foldedLikePrefilter(folded);
  const plainPattern = plainLikePattern(folded) || runsPattern;
  const { text, plain } = splitColumns(columns);
  if ((text.length > 0 && !runsPattern) || (plain.length > 0 && !plainPattern) || text.length + plain.length === 0) {
    return undefined;
  }
  return or(...text.map((column) => likeEscaped(column, runsPattern!)), ...plain.map((column) => likeEscaped(column, plainPattern!)));
}

/**
 * For a search over plain (ASCII) columns only: the exact condition in SQL, "one column contains the folded text"
 * (LIKE ignores the ASCII case), with no step 1. Undefined without a search or when the pattern is over D1's limit;
 * then use matchingIds.
 */
export function plainSearchCondition(columns: SQLWrapper[], rawText: unknown): SQL | undefined {
  const folded = foldSearchText(rawText);
  const pattern = folded ? plainLikePattern(folded) : undefined;
  if (!pattern || columns.length === 0) return undefined;
  return or(...columns.map((column) => likeEscaped(column, pattern)));
}

/**
 * Step 1: the ids of the rows where one of the columns contains the search text, ignoring letter case and Vietnamese
 * accents. Undefined when nothing is typed (no search: the caller adds no condition). exactIds is filled only when
 * the text has an accent or an upper case letter: the rows holding it as typed (any case) are ranked first.
 */
export async function matchingIds(db: any, source: SearchSource, rawText: unknown): Promise<SearchMatch | undefined> {
  const text = normalizeSearchText(rawText);
  const folded = foldSearchText(text);
  const columns = [...(source.text || []), ...(source.plain || [])];
  if (!folded || columns.length === 0) return undefined;

  const fields: Record<string, SQLWrapper> = { id: source.id };
  columns.forEach((column, index) => {
    fields['column_' + index] = column;
  });
  let query = db.select(fields).from(source.from);
  if (source.join) query = source.join(query);
  const where = and(source.where, searchPrefilterCondition({ text: source.text, plain: source.plain }, folded));
  const rows: any[] = await (where ? query.where(where) : query);

  // "As typed" ignores the case only; asked for only when the text has an accent or a capital (else all are as typed)
  const typed = text.toLowerCase();
  const wantExact = text !== folded;
  const ids = new Set<number>();
  const exactIds = new Set<number>();
  for (const row of rows) {
    const values = columns.map((_column, index) => row['column_' + index]).filter((value) => value !== null && value !== undefined);
    if (!values.some((value) => foldText(value).includes(folded))) continue;
    ids.add(Number(row.id));
    if (wantExact && values.some((value) => String(value).normalize('NFC').toLowerCase().includes(typed))) {
      exactIds.add(Number(row.id));
    }
  }
  return { ids: [...ids], exactIds: [...exactIds] };
}

// ============================================================
// STEP 2: THE LIST'S QUERY
// ============================================================

/** The ids as one bound JSON value, so a long list never runs into D1's limit of 100 bound values */
function sqlIdList(ids: number[]): SQL {
  return sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`;
}

/**
 * "The row is one of the ids found". No id: a constant false, which SQLite answers without reading a row, so the
 * list returns its usual empty page and total 0.
 */
export function idsCondition(idColumn: SQLWrapper, ids: number[]): SQL {
  return ids.length ? sql`${idColumn} IN ${sqlIdList(ids)}` : sql`1 = 0`;
}

/** The search condition of a list: undefined without a search, else idsCondition of the ids found */
export function matchCondition(idColumn: SQLWrapper, match: SearchMatch | undefined): SQL | undefined {
  return match ? idsCondition(idColumn, match.ids) : undefined;
}

/**
 * Google-like ranking for a list in its default order: rows holding the text as typed (any case) before rows that
 * match only once accents are ignored. Empty when there is nothing to tell apart.
 * Use as orderBy(...idsRankOrder(table.id, match), ...defaultOrder).
 */
export function idsRankOrder(idColumn: SQLWrapper, match: SearchMatch | undefined): SQL[] {
  if (!match || match.exactIds.length === 0 || match.exactIds.length === match.ids.length) return [];
  return [asc(sql`CASE WHEN ${idColumn} IN ${sqlIdList(match.exactIds)} THEN 0 ELSE 1 END`)];
}
