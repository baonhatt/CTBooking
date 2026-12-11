import { describe, expect, it } from 'vitest';
import { integer_draft, settle_integer } from './integer-input';

describe('integer_draft', () => {
  it('keeps digits only', () => {
    expect(integer_draft('12abc3')).toBe('123');
    expect(integer_draft('-5')).toBe('5');
    expect(integer_draft('1.5')).toBe('15');
    expect(integer_draft('1e3')).toBe('13');
    expect(integer_draft(' 4 2 ')).toBe('42');
  });

  it('may be emptied, drops leading zeros but keeps a single 0', () => {
    expect(integer_draft('')).toBe('');
    expect(integer_draft('abc')).toBe('');
    expect(integer_draft('007')).toBe('7');
    expect(integer_draft('0')).toBe('0');
    expect(integer_draft('000')).toBe('0');
  });

  it('keeps at most 9 digits', () => {
    expect(integer_draft('12345678901')).toBe('123456789');
  });
});

describe('settle_integer', () => {
  it('an empty box takes the default, with a note', () => {
    expect(settle_integer('', { fallback: 10 })).toEqual({ value: 10, note: 'Không được để trống, đã đặt lại 10' });
  });

  it('an empty box stays empty when the field has no default', () => {
    expect(settle_integer('', {})).toEqual({ value: null, note: '' });
  });

  it('brings a value back into range, with a note', () => {
    expect(settle_integer('0', { fallback: 1, min: 1 })).toEqual({ value: 1, note: 'Nhỏ nhất là 1, đã đặt lại 1' });
    expect(settle_integer('500', { fallback: 10, min: 1, max: 365 })).toEqual({ value: 365, note: 'Lớn nhất là 365, đã đặt lại 365' });
  });

  it('keeps a value in range as typed', () => {
    expect(settle_integer('42', { fallback: 10, min: 1, max: 365 })).toEqual({ value: 42, note: '' });
    expect(settle_integer('0', { fallback: 0, min: 0 })).toEqual({ value: 0, note: '' });
  });
});
