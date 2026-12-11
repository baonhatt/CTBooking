// The one phone-number rule for customers and staff: the customer site, the admin and the server all use it.
//
// A Vietnamese number is a leading 0 followed by 9 or 10 digits (10-11 digits in all): mobiles 09x/08x/07x/05x/03x and
// 11-digit landlines 02x. "+84" in front means the same as the 0. Spaces, dots, dashes and brackets may be typed or
// pasted and are dropped; any other character (a letter, a symbol) makes the number invalid.
//
// In this file, in order: constants, phone_digits (what an input box keeps while typing), normalizePhone (what is
// stored), isValidVnPhone (the check).

// ==== CONSTANTS ====

/** Shown under a phone box, or returned by the server, when the number does not follow isValidVnPhone */
export const PHONE_INVALID_MESSAGE = 'Số điện thoại không hợp lệ (ví dụ 0901234567)';

/** Placeholder of every phone box */
export const PHONE_PLACEHOLDER = 'Ví dụ: 0901234567';

/** Longest valid number (0 + 10 digits): the box stops there */
export const PHONE_MAX_DIGITS = 11;

// Separators a person may type or paste between the digits
const PHONE_SEPARATORS = /[\s.\-()]/g;

// ==== HELPERS ====

// "+84..." (or "84" left once the + is gone) becomes "0...": +84 901 234 567 -> 0901234567; +84 0901... keeps one 0
function replaceCountryCode(digitsAfterPlus: string): string {
  const rest = digitsAfterPlus.slice(2);
  return rest.startsWith('0') ? rest : `0${rest}`;
}

// ==== TYPING ====

/**
 * What a phone box keeps while typing or pasting: digits only, a leading +84 turned into 0, at most PHONE_MAX_DIGITS.
 * Letters and symbols never reach the box.
 */
export function phone_digits(text: unknown): string {
  const raw = String(text ?? '').trim();
  let digits = raw.replace(/\D/g, '');
  if (/^\(?\+84/.test(raw.replace(/[\s.\-]/g, ''))) digits = replaceCountryCode(digits);
  return digits.slice(0, PHONE_MAX_DIGITS);
}

// ==== STORING ====

/**
 * The number as stored: separators dropped and +84 turned into 0 (" 0901.234.567 " -> "0901234567").
 * Call it after isValidVnPhone; for an invalid text it returns the cleaned text, which may still hold other characters.
 */
export function normalizePhone(text: unknown): string {
  const cleaned = String(text ?? '').replace(PHONE_SEPARATORS, '');
  if (/^\+84\d/.test(cleaned)) return replaceCountryCode(cleaned.slice(1));
  return cleaned;
}

// ==== CHECK ====

/** True for a leading 0 then 9 or 10 digits, after normalizePhone (so "+84 901 234 567" and "0901-234-567" pass) */
export function isValidVnPhone(text: unknown): boolean {
  return /^0\d{9,10}$/.test(normalizePhone(text));
}
