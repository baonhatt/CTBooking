import { describe, it, expect } from 'vitest';
import { getVnParts } from '../../lib/date-utils';

// Vietnam day and weekday of an instant, which the dashboard numbers rely on

describe('getVnParts', () => {
  it('correctly maps 01:00 VN time (18:00 UTC previous day) to the correct VN day without drifting backwards', () => {
    // 2026-09-21 18:00:00 UTC -> 2026-09-22 01:00:00 VN Time
    const parts = getVnParts(new Date('2026-09-21T18:00:00.000Z'));
    expect(parts?.year).toBe(2026);
    expect(parts?.month).toBe(9);
    expect(parts?.day).toBe(22);
    expect(parts?.hour).toBe(1);
    expect(parts?.dateString).toBe('2026-09-22');
  });

  it('correctly shifts to next day string when given the exact 00:00:00 VN time crossing (17:00:00 UTC)', () => {
    // 2026-09-21 17:00:00 UTC -> 2026-09-22 00:00:00 VN Time
    const partsPreviousMinute = getVnParts(new Date('2026-09-21T16:59:59.999Z'));
    expect(partsPreviousMinute?.dateString).toBe('2026-09-21');
    expect(partsPreviousMinute?.hour).toBe(23);

    const partsCrossing = getVnParts(new Date('2026-09-21T17:00:00.000Z'));
    expect(partsCrossing?.dateString).toBe('2026-09-22');
    expect(partsCrossing?.hour).toBe(0);
  });

  it('correctly maps weekday to Sunday (0) when VN time is Sunday early morning, even though UTC date is still Saturday', () => {
    // 2026-09-20 is Sunday VN Time (and UTC). Let's pick 01:00 VN Time on Sunday 2026-09-20
    // UTC time will be 2026-09-19T18:00:00.000Z (Saturday)
    const dateSaturdayUTC = new Date('2026-09-19T18:00:00.000Z');
    
    // Default UTC behavior returns 6 for Saturday (Saturday 18:00 UTC is still Saturday)
    expect(dateSaturdayUTC.getUTCDay()).toBe(6);

    const parts = getVnParts(dateSaturdayUTC);
    
    // In VN Time, it has passed midnight onto Sunday (dayOfWeek 0)
    expect(parts?.dayOfWeek).toBe(0);
    expect(parts?.hour).toBe(1);
    // Explicitly confirm it is Sun from the weekday name map logic internally
    expect(parts?.dateString).toBe('2026-09-20');
  });
});

