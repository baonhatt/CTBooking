import { describe, it, expect } from 'vitest';
import {
  phone_digits,
  normalizePhone,
  isValidVnPhone,
  PHONE_INVALID_MESSAGE,
  PHONE_MAX_DIGITS,
  contact_phone_chars,
  contactPhoneError,
  CONTACT_PHONE_CHARS_MESSAGE,
  CONTACT_PHONE_LENGTH_MESSAGE
} from './phone';
import { isValidStaffPhone, STAFF_PHONE_INVALID_MESSAGE } from './staff-profile';

describe('contact numbers (branch phone and hotline)', () => {
  it('keep digits and separators while typing, a + only at the start', () => {
    expect(contact_phone_chars('036.6431.179')).toBe('036.6431.179');
    expect(contact_phone_chars('1900 abc 1234')).toBe('1900  1234');
    expect(contact_phone_chars('+84 (28) 3812-3456')).toBe('+84 (28) 3812-3456');
    expect(contact_phone_chars('0901+234')).toBe('0901234');
    expect(contact_phone_chars('hotline: 1900')).toBe(' 1900');
  });

  it('need 8 to 15 digits; empty is fine', () => {
    expect(contactPhoneError('')).toBe('');
    expect(contactPhoneError('1900 1234')).toBe('');
    expect(contactPhoneError('036 643 1179')).toBe('');
    expect(contactPhoneError('1900')).toBe(CONTACT_PHONE_LENGTH_MESSAGE);
    expect(contactPhoneError('0901abc234')).toBe(CONTACT_PHONE_CHARS_MESSAGE);
    expect(contactPhoneError('0123456789012345')).toBe(CONTACT_PHONE_LENGTH_MESSAGE);
  });
});

describe('phone_digits (what a phone box keeps while typing)', () => {
  it('drops letters and symbols', () => {
    expect(phone_digits('09a01b23c4567')).toBe('0901234567');
    expect(phone_digits('abc')).toBe('');
    expect(phone_digits('0901*234#567!')).toBe('0901234567');
  });

  it('drops spaces, dots and dashes', () => {
    expect(phone_digits('0901 234 567')).toBe('0901234567');
    expect(phone_digits('0901.234.567')).toBe('0901234567');
    expect(phone_digits('0901-234-567')).toBe('0901234567');
  });

  it('turns a pasted +84 into 0', () => {
    expect(phone_digits('+84901234567')).toBe('0901234567');
    expect(phone_digits('+84 901 234 567')).toBe('0901234567');
    expect(phone_digits('(+84) 901 234 567')).toBe('0901234567');
    expect(phone_digits('+84 0901234567')).toBe('0901234567');
  });

  it('keeps +84 while it is typed key by key, then turns it into 0', () => {
    expect(phone_digits('+')).toBe('+');
    expect(phone_digits('+8')).toBe('+8');
    expect(phone_digits('+84')).toBe('+84');
    expect(phone_digits('+849')).toBe('09');
    expect(phone_digits('+1')).toBe('1');
  });

  it('a +84 number pasted into a box that already holds digits replaces them', () => {
    expect(phone_digits('0+84 901 234 567')).toBe('0901234567');
    expect(phone_digits('090+84901234567')).toBe('0901234567');
  });

  it('stops at 11 digits', () => {
    expect(PHONE_MAX_DIGITS).toBe(11);
    expect(phone_digits('090123456789')).toBe('09012345678');
  });

  it('copes with empty values', () => {
    expect(phone_digits('')).toBe('');
    expect(phone_digits(null)).toBe('');
    expect(phone_digits(undefined)).toBe('');
  });
});

describe('normalizePhone (what is stored)', () => {
  it('keeps only the digits of a valid number', () => {
    expect(normalizePhone(' 0901 234 567 ')).toBe('0901234567');
    expect(normalizePhone('0901.234.567')).toBe('0901234567');
    expect(normalizePhone('(028) 3812-3456')).toBe('02838123456');
    expect(normalizePhone('+84 901 234 567')).toBe('0901234567');
  });
});

describe('isValidVnPhone (the one rule)', () => {
  it('accepts 10-digit mobiles', () => {
    expect(isValidVnPhone('0901234567')).toBe(true);
    expect(isValidVnPhone('0381234567')).toBe(true);
  });

  it('accepts 11 digits, e.g. a landline starting 02', () => {
    expect(isValidVnPhone('02838123456')).toBe(true);
    expect(isValidVnPhone('028 3812 3456')).toBe(true);
  });

  it('accepts spaces, dots, dashes and +84', () => {
    expect(isValidVnPhone('0901 234 567')).toBe(true);
    expect(isValidVnPhone('0901.234.567')).toBe(true);
    expect(isValidVnPhone('0901-234-567')).toBe(true);
    expect(isValidVnPhone('+84901234567')).toBe(true);
    expect(isValidVnPhone('+84 901 234 567')).toBe(true);
  });

  it('rejects letters and symbols', () => {
    expect(isValidVnPhone('09012345ab')).toBe(false);
    expect(isValidVnPhone('0901234567a')).toBe(false);
    expect(isValidVnPhone('0901#234567')).toBe(false);
  });

  it('rejects numbers without the leading 0', () => {
    expect(isValidVnPhone('901234567')).toBe(false);
    expect(isValidVnPhone('84901234567')).toBe(false);
  });

  it('rejects 9 digits (too short) and 12 digits (too long)', () => {
    expect(isValidVnPhone('090123456')).toBe(false);
    expect(isValidVnPhone('090123456789')).toBe(false);
    expect(isValidVnPhone('+8490123456789')).toBe(false);
  });

  it('rejects an empty value', () => {
    expect(isValidVnPhone('')).toBe(false);
    expect(isValidVnPhone('   ')).toBe(false);
    expect(isValidVnPhone(null)).toBe(false);
  });

  it('a number a phone box keeps is valid exactly when isValidVnPhone says so', () => {
    for (const typed of ['0901 234 567', '+84 901 234 567', '028.3812.3456', '090123456']) {
      expect(isValidVnPhone(phone_digits(typed))).toBe(isValidVnPhone(typed));
    }
  });
});

describe('the staff names still work', () => {
  it('isValidStaffPhone follows isValidVnPhone and the message is the same', () => {
    expect(STAFF_PHONE_INVALID_MESSAGE).toBe(PHONE_INVALID_MESSAGE);
    for (const phone of ['0901234567', '+84901234567', '02838123456', '090123456', '0901abc567', '']) {
      expect(isValidStaffPhone(phone)).toBe(isValidVnPhone(phone));
    }
  });
});
