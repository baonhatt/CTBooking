/*
 * The rules of a whole-number box (order, uses per customer, ticket expiry days, OTP settings ...):
 *   - while typing only digits stay (letters, signs, dots and spaces are dropped), and the box may be emptied;
 *   - when the box is left, an empty value takes the field's default and a value out of range is brought back to it,
 *     with a note saying what was changed.
 * In this file, in order: integer_draft, settle_integer.
 */

/** Longest number kept (9 digits stays a safe integer and fits every field) */
const MAX_DIGITS = 9;

/** What the box shows while typing: digits only, no leading zeros ("007" -> "7", "0" stays), at most 9 digits */
export function integer_draft(text: string): string {
  const digits = String(text ?? '').replace(/\D/g, '').slice(0, MAX_DIGITS);
  return digits.replace(/^0+(?=\d)/, '');
}

export type IntegerRules = {
  /** Value used when the box is left empty; undefined = the field may stay empty */
  fallback?: number;
  min?: number;
  max?: number;
};

export type SettledInteger = {
  /** The value the field keeps (null = empty, allowed only without a fallback) */
  value: number | null;
  /** Why the value was changed, '' when it was kept as typed */
  note: string;
};

/** The value kept when the box is left, and a note when it was not the one typed */
export function settle_integer(draft: string, rules: IntegerRules): SettledInteger {
  const { fallback, min, max } = rules;
  if (draft === '') {
    if (fallback === undefined) return { value: null, note: '' };
    return { value: fallback, note: `Không được để trống, đã đặt lại ${fallback}` };
  }
  const typed = Number(draft);
  if (min !== undefined && typed < min) return { value: min, note: `Nhỏ nhất là ${min}, đã đặt lại ${min}` };
  if (max !== undefined && typed > max) return { value: max, note: `Lớn nhất là ${max}, đã đặt lại ${max}` };
  return { value: typed, note: '' };
}
