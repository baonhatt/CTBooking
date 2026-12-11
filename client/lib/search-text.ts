/*
 * Search text for the lists the admin filters in the browser (menu, show times, media, roles, staff picker...).
 * Like the server search: letter case and Vietnamese accents do not matter, so "nguoi", "người" and "NGƯỜI" all
 * find "VÉ XEM PHIM 1 NGƯỜI", and spaces around the typed text are ignored.
 *
 * In this file, in order:
 *   fold_search_text - lower case, no accents, đ -> d, single spaces
 *   text_matches     - does any of the fields contain the typed text
 */

/** Lower case without Vietnamese accents ("Hà Nội" -> "ha noi"), trimmed, inner spaces collapsed. */
export function fold_search_text(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when the typed text is empty, or one of the fields contains it (case and accents ignored). */
export function text_matches(typed_text: unknown, ...fields: unknown[]): boolean {
  const needle = fold_search_text(typed_text);
  if (!needle) return true;
  return fields.some((field) => fold_search_text(field).includes(needle));
}
