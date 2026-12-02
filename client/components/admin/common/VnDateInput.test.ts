import { describe, it, expect } from 'vitest';
import { autoSlashVnDate, isoToVnDate, vnDateToIso } from './VnDateInput';

describe('VnDateInput date text', () => {
  it('shows yyyy-mm-dd as dd/mm/yyyy', () => {
    expect(isoToVnDate('2026-12-02')).toBe('02/12/2026');
    expect(isoToVnDate('')).toBe('');
    expect(isoToVnDate(null)).toBe('');
    expect(isoToVnDate('02/12/2026')).toBe('');
  });

  it('reads dd/mm/yyyy, d/m/yyyy, other separators and 8 digits as yyyy-mm-dd', () => {
    expect(vnDateToIso('02/12/2026')).toBe('2026-12-02');
    expect(vnDateToIso('2/1/2026')).toBe('2026-01-02');
    expect(vnDateToIso(' 02-12-2026 ')).toBe('2026-12-02');
    expect(vnDateToIso('02.12.2026')).toBe('2026-12-02');
    expect(vnDateToIso('02122026')).toBe('2026-12-02');
  });

  it('refuses text that is not a real day', () => {
    expect(vnDateToIso('')).toBeNull();
    expect(vnDateToIso('02/12')).toBeNull();
    expect(vnDateToIso('02/12/26')).toBeNull();
    expect(vnDateToIso('31/02/2026')).toBeNull();
    expect(vnDateToIso('29/02/2026')).toBeNull();
    expect(vnDateToIso('13/13/2026')).toBeNull();
    expect(vnDateToIso('00/12/2026')).toBeNull();
    expect(vnDateToIso('01/12/0202')).toBeNull();
    expect(vnDateToIso('2026-12-02')).toBeNull();
    expect(vnDateToIso('ab/cd/efgh')).toBeNull();
  });

  it('accepts 29 February in a leap year', () => {
    expect(vnDateToIso('29/02/2028')).toBe('2028-02-29');
  });

  it('adds the slashes while typing, not while deleting', () => {
    expect(autoSlashVnDate('0', '02')).toBe('02/');
    expect(autoSlashVnDate('02/1', '02/12')).toBe('02/12/');
    expect(autoSlashVnDate('2/1', '2/12')).toBe('2/12/');
    expect(autoSlashVnDate('02/', '02//')).toBe('02/');
    expect(autoSlashVnDate('02/', '02')).toBe('02');
    expect(autoSlashVnDate('02/12/', '02/12')).toBe('02/12');
    expect(autoSlashVnDate('02/12/202', '02/12/2026')).toBe('02/12/2026');
  });
});
