import { describe, it, expect } from 'vitest';
import { periodLabel, periodValue, type DashboardFilters } from './dashboardPeriod';

// The "Kỳ xem" of the dashboard: the value sent to the server and the words of the "Đang xem" line

const filters: DashboardFilters = { branch: '', mode: 'month', day: '2026-12-10', month: '2026-12', year: 2026 };

describe('periodValue', () => {
  it('sends the day, the month or the year of the chosen mode', () => {
    expect(periodValue({ ...filters, mode: 'day' })).toBe('2026-12-10');
    expect(periodValue({ ...filters, mode: 'month' })).toBe('2026-12');
    expect(periodValue({ ...filters, mode: 'year', year: 2025 })).toBe('2025');
  });
});

describe('periodLabel', () => {
  it('names the period the way the screen says it', () => {
    expect(periodLabel({ ...filters, mode: 'day' })).toBe('Ngày 10/12/2026');
    expect(periodLabel({ ...filters, mode: 'month' })).toBe('Tháng 12/2026');
    expect(periodLabel({ ...filters, mode: 'year', year: 2025 })).toBe('Năm 2025');
  });
});
