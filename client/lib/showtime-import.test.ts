import { describe, it, expect } from 'vitest';
import { buildImportPreview, isImportReady } from './showtime-import';

const movies = [
  { id: 1, title: 'Sơn Hải Kinh', duration_min: 30 },
  { id: 2, title: 'Bay Qua Đông Nam Á', duration_min: 4.53 },
  { id: 3, title: 'Trùng Tên', duration_min: 10 },
  { id: 4, title: 'trung ten', duration_min: 10 }
];
const current: any[] = [
  { id: 11, branch_id: 1, movie_id: 1, start_time: '10:00', end_time: '10:30', movie_title: 'Sơn Hải Kinh' },
  { id: 12, branch_id: 1, movie_id: 1, start_time: '11:00', end_time: '11:30', movie_title: 'Sơn Hải Kinh' },
  { id: 13, branch_id: 1, movie_id: 2, start_time: '12:00', end_time: '12:30', movie_title: 'Bay Qua Đông Nam Á' }
];
const row = (row_no: number, start_text: string, end_text: string, movie_text: string) => ({ row_no, start_text, end_text, movie_text });

describe('buildImportPreview', () => {
  it('compares with the current schedule by start time: same, changed, new and dropped slots', () => {
    const preview = buildImportPreview(
      [row(2, '10:00', '10:30', 'Sơn Hải Kinh'), row(3, '11:00', '11:30', 'BAY QUA DONG NAM A'), row(4, '9:00', '', 'son hai kinh')],
      movies,
      current
    );
    expect(preview.rows.map((item) => item.status)).toEqual(['same', 'change', 'add']);
    expect(preview.rows[1].before).toBe('11:00 – 11:30 · Sơn Hải Kinh');
    // An empty end time comes from the movie's length
    expect(preview.rows[2]).toMatchObject({ start_time: '09:00', end_time: '09:30', end_auto: true, movie_id: 1 });
    expect(preview.removed.map((slot) => slot.id)).toEqual([13]);
    expect(preview.counts).toEqual({ add: 1, change: 1, same: 1, error: 0, removed: 1 });
    expect(preview.slots).toHaveLength(3);
    expect(isImportReady(preview)).toBe(true);
  });

  it('an unknown or shared movie name says which name; a clash says with what; the preview cannot be saved', () => {
    const preview = buildImportPreview(
      [row(2, '10:00', '10:30', 'Phim Lạ'), row(3, '13:00', '13:10', 'Trùng tên'), row(4, '14:00', '14:30', 'Sơn Hải Kinh'), row(5, '14:15', '', 'Sơn Hải Kinh')],
      movies,
      current
    );
    expect(preview.rows.map((item) => item.message)).toEqual([
      'Không có phim "Phim Lạ" ở chi nhánh này',
      'Có 2 phim cùng tên "Trùng tên": đổi tên phim trong trang Phim cho khác nhau',
      undefined,
      'Trùng giờ với suất 14:00 – 14:30 (dòng 4)'
    ]);
    expect(preview.counts.error).toBe(3);
    // The current 10:00 slot has an error row in the file: it is not listed as dropped
    expect(preview.removed.map((slot) => slot.id)).toEqual([12, 13]);
    expect(isImportReady(preview)).toBe(false);
  });

  it('an empty file is a problem of the whole file', () => {
    const preview = buildImportPreview([], movies, current);
    expect(preview.file_problems).toEqual(['Không có suất chiếu nào']);
    expect(isImportReady(preview)).toBe(false);
  });
});
