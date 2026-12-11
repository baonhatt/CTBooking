// The one phone-number rule for customers and staff: the customer site, the admin and the server all use it.
//
// A Vietnamese number is a leading 0 followed by 9 or 10 digits (10-11 digits in all): mobiles 09x/08x/07x/05x/03x and
// 11-digit landlines 02x. "+84" in front means the same as the 0. Spaces, dots, dashes and brackets may be typed or
// pasted and are dropped; any other character (a letter, a symbol) makes the number invalid.
//
// A branch's own phone and hotline are contact numbers shown to customers as typed ("036.6431.179", "1900 1234"):
// they keep their separators and follow the looser contact-number rule at the end of this file.
//
// In this file, in order: constants, phone_digits (what an input box keeps while typing), normalizePhone (what is
// stored), isValidVnPhone (the check), contact numbers (contact_phone_chars, contactPhoneError).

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
 * Letters and symbols never reach the box; only "+", "+8" or "+84" is kept while the country code is being typed.
 */
export function phone_digits(text: unknown): string {
  let raw = String(text ?? '').trim();
  // A "+" after other text means a number was pasted into a box that held some digits: the pasted number wins
  const plusAt = raw.lastIndexOf('+');
  if (plusAt > 0) raw = raw.slice(plusAt);
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) {
    // "+", "+8" and "+84" stay as typed, so the country code can be typed key by key
    if ('84'.startsWith(digits)) return `+${digits}`;
    if (digits.startsWith('84')) return replaceCountryCode(digits).slice(0, PHONE_MAX_DIGITS);
  }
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

// ==== CONTACT NUMBERS (branch phone, hotline) ====

/** Shown when a contact number holds a character other than digits and separators */
export const CONTACT_PHONE_CHARS_MESSAGE = 'Chỉ nhập số, dấu cách, dấu chấm hoặc dấu gạch ngang';

/** Shown when a contact number is too short or too long (a hotline like 1900 1234 has 8 digits) */
export const CONTACT_PHONE_LENGTH_MESSAGE = 'Số điện thoại phải có từ 8 đến 15 chữ số';

/** What a contact-number box keeps while typing: digits, spaces, dots, dashes, brackets, and a + only at the start */
export function contact_phone_chars(text: unknown): string {
  const kept = String(text ?? '').replace(/[^0-9\s.\-()+]/g, '');
  const plusFirst = kept.trimStart().startsWith('+');
  const withoutPlus = kept.replace(/\+/g, '');
  return plusFirst ? `+${withoutPlus.trimStart()}` : withoutPlus;
}

/** The error of a contact number, or '' when it is empty or valid (8 to 15 digits, separators and a leading + allowed) */
export function contactPhoneError(text: unknown): string {
  const value = String(text ?? '').trim();
  if (!value) return '';
  if (!/^\+?[0-9\s.\-()]+$/.test(value)) return CONTACT_PHONE_CHARS_MESSAGE;
  const digitCount = value.replace(/\D/g, '').length;
  if (digitCount < 8 || digitCount > 15) return CONTACT_PHONE_LENGTH_MESSAGE;
  return '';
}
