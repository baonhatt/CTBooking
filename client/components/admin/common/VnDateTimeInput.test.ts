import { afterEach, describe, it, expect } from 'vitest';
import {
  autoColonVnTime,
  autoFormatVnDateTime,
  localToVnDateTime,
  timeValueToVnTime,
  vnDateTimeToLocal,
  vnTimeToValue
} from './VnDateTimeInput';
import { formatToVNDatetimeLocal, vnDatetimeLocalToUTC } from '@/lib/utils';

describe('VnDateTimeInput date-time text', () => {
  it('shows yyyy-mm-ddTHH:mm as dd/mm/yyyy HH:mm', () => {
    expect(localToVnDateTime('2026-12-02T08:05')).toBe('02/12/2026 08:05');
    expect(localToVnDateTime('2026-12-02T23:59:30')).toBe('02/12/2026 23:59');
    expect(localToVnDateTime('')).toBe('');
    expect(localToVnDateTime(null)).toBe('');
    expect(localToVnDateTime('2026-12-02')).toBe('');
    expect(localToVnDateTime('02/12/2026 08:05')).toBe('');
  });

  it('reads dd/mm/yyyy HH:mm, short parts, other separators and 12 digits as yyyy-mm-ddTHH:mm', () => {
    expect(vnDateTimeToLocal('02/12/2026 08:05')).toBe('2026-12-02T08:05');
    expect(vnDateTimeToLocal('2/1/2026 8:05')).toBe('2026-01-02T08:05');
    expect(vnDateTimeToLocal(' 02-12-2026  23:59 ')).toBe('2026-12-02T23:59');
    expect(vnDateTimeToLocal('02.12.2026 00:00')).toBe('2026-12-02T00:00');
    expect(vnDateTimeToLocal('021220261430')).toBe('2026-12-02T14:30');
  });

  it('refuses days, hours and minutes that do not exist', () => {
    expect(vnDateTimeToLocal('')).toBeNull();
    expect(vnDateTimeToLocal('02/12/2026')).toBeNull();
    expect(vnDateTimeToLocal('02/12/2026 08')).toBeNull();
    expect(vnDateTimeToLocal('02/12/2026 24:00')).toBeNull();
    expect(vnDateTimeToLocal('02/12/2026 08:60')).toBeNull();
    expect(vnDateTimeToLocal('31/04/2026 08:00')).toBeNull();
    expect(vnDateTimeToLocal('29/02/2026 08:00')).toBeNull();
    expect(vnDateTimeToLocal('29/02/2100 08:00')).toBeNull();
    expect(vnDateTimeToLocal('00/12/2026 08:00')).toBeNull();
    expect(vnDateTimeToLocal('02/13/2026 08:00')).toBeNull();
    expect(vnDateTimeToLocal('02/12/26 08:00')).toBeNull();
    expect(vnDateTimeToLocal('2026-12-02T08:00')).toBeNull();
    expect(vnDateTimeToLocal('02/12/2026 8:00 PM')).toBeNull();
  });

  it('accepts 29 February in leap years', () => {
    expect(vnDateTimeToLocal('29/02/2028 12:00')).toBe('2028-02-29T12:00');
    expect(vnDateTimeToLocal('29/02/2000 12:00')).toBe('2000-02-29T12:00');
  });

  it('adds the separators while typing, not while deleting', () => {
    expect(autoFormatVnDateTime('0', '02')).toBe('02/');
    expect(autoFormatVnDateTime('02/1', '02/12')).toBe('02/12/');
    expect(autoFormatVnDateTime('02/12/202', '02/12/2026')).toBe('02/12/2026 ');
    expect(autoFormatVnDateTime('02/12/2026 0', '02/12/2026 08')).toBe('02/12/2026 08:');
    expect(autoFormatVnDateTime('02/12/2026 08:3', '02/12/2026 08:30')).toBe('02/12/2026 08:30');
    expect(autoFormatVnDateTime('02/', '02//')).toBe('02/');
    expect(autoFormatVnDateTime('02/12/2026 ', '02/12/2026  ')).toBe('02/12/2026 ');
    expect(autoFormatVnDateTime('02/12/2026 08:', '02/12/2026 08::')).toBe('02/12/2026 08:');
    expect(autoFormatVnDateTime('02/12/2026 ', '02/12/2026')).toBe('02/12/2026');
    expect(autoFormatVnDateTime('02/12/2026 08:', '02/12/2026 08')).toBe('02/12/2026 08');
  });

  it('typing digit by digit ends on the value the native input gave', () => {
    let text = '';
    for (const digit of '021220260830') text = autoFormatVnDateTime(text, text + digit);
    expect(text).toBe('02/12/2026 08:30');
    expect(vnDateTimeToLocal(text)).toBe('2026-12-02T08:30');
  });

  it('round-trips with the parent value format', () => {
    for (const value of ['2026-12-02T08:05', '2028-02-29T00:00', '1999-12-31T23:59', '2026-01-01T12:30']) {
      expect(vnDateTimeToLocal(localToVnDateTime(value))).toBe(value);
    }
    for (const text of ['02/12/2026 08:05', '29/02/2028 00:00', '31/12/1999 23:59']) {
      expect(localToVnDateTime(vnDateTimeToLocal(text))).toBe(text);
    }
  });
});

describe('VnTimeInput time text', () => {
  it('shows and reads HH:mm (24-hour)', () => {
    expect(timeValueToVnTime('08:05')).toBe('08:05');
    expect(timeValueToVnTime('23:59:59')).toBe('23:59');
    expect(timeValueToVnTime('')).toBe('');
    expect(timeValueToVnTime('8:05')).toBe('');
    expect(vnTimeToValue('08:05')).toBe('08:05');
    expect(vnTimeToValue('8:05')).toBe('08:05');
    expect(vnTimeToValue('8.05')).toBe('08:05');
    expect(vnTimeToValue('2359')).toBe('23:59');
    expect(vnTimeToValue('00:00')).toBe('00:00');
  });

  it('refuses hours over 23 and minutes over 59', () => {
    expect(vnTimeToValue('')).toBeNull();
    expect(vnTimeToValue('24:00')).toBeNull();
    expect(vnTimeToValue('12:60')).toBeNull();
    expect(vnTimeToValue('08')).toBeNull();
    expect(vnTimeToValue('8:5')).toBeNull();
  });

  it('adds the colon while typing, not while deleting', () => {
    expect(autoColonVnTime('0', '08')).toBe('08:');
    expect(autoColonVnTime('08:', '08::')).toBe('08:');
    expect(autoColonVnTime('08:', '08')).toBe('08');
    expect(autoColonVnTime('08:3', '08:30')).toBe('08:30');
  });
});

describe('Vietnam time whatever the browser time zone', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  // Zones far on both sides of Vietnam (UTC+7), and one where the day differs from Vietnam at the same moment
  const TIME_ZONES = ['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC', 'Asia/Ho_Chi_Minh'];

  it.each(TIME_ZONES)('the typed text, the value and what is sent do not shift under TZ=%s', (timeZone) => {
    process.env.TZ = timeZone;
    // The zone really changed for Date (guards against a runtime that ignores TZ)
    if (timeZone === 'America/Los_Angeles') expect(new Date(Date.UTC(2026, 11, 2)).getTimezoneOffset()).toBe(480);

    // Text <-> value never moves
    expect(vnDateTimeToLocal('02/12/2026 06:30')).toBe('2026-12-02T06:30');
    expect(localToVnDateTime('2026-12-02T06:30')).toBe('02/12/2026 06:30');

    // What the screens send: 06:30 in Vietnam is 23:30 UTC the day before
    expect(vnDatetimeLocalToUTC(vnDateTimeToLocal('02/12/2026 06:30') as string)).toBe('2026-12-01T23:30:00.000Z');
    // What the screens show for a stored UTC time: 17:05 UTC is 00:05 the next day in Vietnam
    expect(localToVnDateTime(formatToVNDatetimeLocal('2026-12-01T17:05:00.000Z'))).toBe('02/12/2026 00:05');
    // A stored time typed back unchanged is sent unchanged
    const stored = '2026-02-28T20:15:00.000Z';
    expect(vnDatetimeLocalToUTC(vnDateTimeToLocal(localToVnDateTime(formatToVNDatetimeLocal(stored))) as string)).toBe(stored);
  });
});
