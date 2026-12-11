import { or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';

// Admin search boxes: "contains" matching that ignores letter case, Vietnamese letters included.
// SQLite (D1) LIKE and LOWER() fold ASCII letters only: LOWER('NGƯỜI') is 'ngƯỜi', so "1 người" missed
// "VÉ XEM PHIM 1 NGƯỜI". JS toLowerCase / toUpperCase do fold Vietnamese, so the text is tried in its common
// spellings (as typed, lower, UPPER, Sentence case, Title Case) and LIKE folds the ASCII letters around them.
// Still missed: a stored text that mixes cases of accented letters inside the matched part ("ƯU đãi").

/** The escape character used in every LIKE built here */
const LIKE_ESCAPE = '\\';

/**
 * The search text as staff typed it, trimmed at both ends ('' = no search). NFC so a word typed with combining
 * accents (some keyboards) matches the same word stored precomposed.
 */
export function normalizeSearchText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFC')
    .trim();
}

/** The text with %, _ and the escape character escaped, so they match themselves in LIKE ... ESCAPE '\' */
export function escapeLikeText(text: string): string {
  return text.replace(/[\\%_]/g, (character) => LIKE_ESCAPE + character);
}

/** The first letter upper case, the rest lower case ("ƯU ĐÃI" -> "Ưu đãi"), the usual way names are written */
function sentenceCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** Each word's first letter upper case, the rest lower case ("1 NGƯỜI" -> "1 Người") */
function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|\s)(\S)/gu, (_match, space: string, letter: string) => space + letter.toUpperCase());
}

/** The spellings tried for one search text, without repeats: as typed, lower, UPPER, Sentence case, Title Case */
export function searchTextVariants(text: string): string[] {
  return [...new Set([text, text.toLowerCase(), text.toUpperCase(), sentenceCase(text), titleCase(text)])];
}

/**
 * The condition "one of the columns contains the search text, in any letter case". Undefined when the text is
 * empty after trimming, so the caller adds no condition. NULL columns simply do not match.
 * Built with or(), which brackets the group, so it is safe inside and() next to branch limits.
 */
export function textSearchCondition(columns: SQLWrapper[], rawText: unknown): SQL | undefined {
  const text = normalizeSearchText(rawText);
  if (!text || columns.length === 0) return undefined;
  const patterns = searchTextVariants(text).map((variant) => `%${escapeLikeText(variant)}%`);
  const matches: SQL[] = [];
  for (const column of columns) {
    for (const pattern of patterns) {
      matches.push(sql`${column} LIKE ${pattern} ESCAPE '\\'`);
    }
  }
  return or(...matches);
}
