import { describe, it, expect } from 'vitest';
import { formatDurationClock, formatDurationMinutes } from './duration';

describe('formatDurationMinutes', () => {
  it('writes whole minutes as minutes', () => {
    expect(formatDurationMinutes(120)).toBe('120 phút');
    expect(formatDurationMinutes('95')).toBe('95 phút');
  });

  it('turns a fraction of a minute into seconds', () => {
    expect(formatDurationMinutes(5.34)).toBe('5 phút 20 giây');
    expect(formatDurationMinutes(5.41)).toBe('5 phút 25 giây');
    expect(formatDurationMinutes(0.5)).toBe('30 giây');
    // A sum of lengths carries floating-point noise; it still reads as a whole second
    expect(formatDurationMinutes(33.120000000000005)).toBe('33 phút 7 giây');
  });

  it('gives nothing when there is no usable length', () => {
    expect(formatDurationMinutes(null)).toBe('');
    expect(formatDurationMinutes(undefined)).toBe('');
    expect(formatDurationMinutes(0)).toBe('');
    expect(formatDurationMinutes('abc')).toBe('');
  });
});

describe('formatDurationClock (the small film picture on the booking page)', () => {
  it('minutes and seconds, rounded like formatDurationMinutes', () => {
    expect(formatDurationClock(5.34)).toBe('5:20');
    expect(formatDurationClock(4.5)).toBe('4:30');
    expect(formatDurationClock(120)).toBe('120:00');
    expect(formatDurationClock('0.5')).toBe('0:30');
  });

  it('no length gives an empty text', () => {
    for (const value of [null, undefined, 0, -3, 'abc']) expect(formatDurationClock(value as any)).toBe('');
  });
});
