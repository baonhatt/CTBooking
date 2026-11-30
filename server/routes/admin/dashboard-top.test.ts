import { describe, it, expect } from 'vitest';
import { topPackagesFromRows } from './dashboard';

// "Top gói" of the dashboard: line totals grouped by package, newest name shown, lines without a package kept.

describe('topPackagesFromRows', () => {
  it('adds up the rows of one package and shows the name of its most recent line', () => {
    const top = topPackagesFromRows([
      { package_id: 7, package_name: 'Vé 1 người ', revenue: 500000, count: 2, last_at: '2026-09-07T10:10:06Z' },
      { package_id: 7, package_name: 'VÉ XEM PHIM 1 NGƯỜI', revenue: 400000, count: 2, last_at: '2026-11-10T07:32:12Z' }
    ]);
    expect(top).toEqual([{ id: 7, title: 'VÉ XEM PHIM 1 NGƯỜI', revenue: 900000, count: 4 }]);
  });

  it('keeps lines whose package is gone, grouped by the name they were bought under (id 0)', () => {
    const top = topPackagesFromRows([
      { package_id: null, package_name: 'Gói đã xóa', revenue: 300000, count: 1, last_at: '2026-10-01' },
      { package_id: null, package_name: 'Gói đã xóa', revenue: 300000, count: 1, last_at: '2026-10-02' },
      { package_id: null, package_name: 'Gói cũ khác', revenue: 100000, count: 1, last_at: '2026-10-03' },
      { package_id: 3, package_name: 'Nhóm 4', revenue: 550000, count: 1, last_at: '2026-10-04' }
    ]);
    expect(top).toEqual([
      { id: 0, title: 'Gói đã xóa', revenue: 600000, count: 2 },
      { id: 3, title: 'Nhóm 4', revenue: 550000, count: 1 },
      { id: 0, title: 'Gói cũ khác', revenue: 100000, count: 1 }
    ]);
  });

  it('keeps the 5 that brought the most', () => {
    const rows = Array.from({ length: 8 }, (_, index) => ({
      package_id: index + 1,
      package_name: `Gói ${index + 1}`,
      revenue: (index + 1) * 1000,
      count: 1,
      last_at: '2026-10-01'
    }));
    expect(topPackagesFromRows(rows).map((row) => row.id)).toEqual([8, 7, 6, 5, 4]);
  });
});
