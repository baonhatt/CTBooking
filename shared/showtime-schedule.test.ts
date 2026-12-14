import { describe, it, expect } from 'vitest';
import { findScheduleProblems, normalizeScheduleTime, MAX_SCHEDULE_SLOTS } from './showtime-schedule';

const slot = (row_no: number, start_time: string, end_time: string, movie_id: number | null = 1) => ({ row_no, start_time, end_time, movie_id });

describe('normalizeScheduleTime', () => {
  it('reads 9:05, 09:05 and 09:05:00 as 09:05 and leaves other text alone', () => {
    expect(['9:05', '09:05', '09:05:00', ' 9:05 '].map(normalizeScheduleTime)).toEqual(['09:05', '09:05', '09:05', '09:05']);
    expect(normalizeScheduleTime('9h05')).toBe('9h05');
    expect(normalizeScheduleTime(null)).toBe('');
  });
});

describe('findScheduleProblems', () => {
  it('a good schedule has no problem, in any row order, slots touching end to start', () => {
    expect(findScheduleProblems([slot(3, '10:30', '11:00'), slot(2, '10:00', '10:30')])).toEqual([]);
  });

  it('one problem per row, in row order', () => {
    const problems = findScheduleProblems([
      slot(2, '', '10:30'),
      slot(3, '10:00', ''),
      slot(4, '7h', '08:00'),
      slot(5, '12:00', '11:00'),
      slot(6, '13:00', '13:30', null)
    ]);
    expect(problems.map((problem) => problem.row_no)).toEqual([2, 3, 4, 5, 6]);
    expect(problems.map((problem) => problem.message)).toEqual([
      'Thiếu giờ bắt đầu',
      'Thiếu giờ kết thúc',
      'Giờ bắt đầu "7h" không đúng dạng 10:00',
      'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày (không có suất qua nửa đêm)',
      'Thiếu phim'
    ]);
  });

  it('a clash names the slot it overlaps, also a slot inside a long one', () => {
    const problems = findScheduleProblems([slot(2, '10:00', '12:00'), slot(3, '10:30', '11:00'), slot(4, '11:30', '12:30')]);
    expect(problems).toEqual([
      { row_no: 3, message: 'Trùng giờ với suất 10:00 – 12:00 (dòng 2)' },
      { row_no: 4, message: 'Trùng giờ với suất 10:00 – 12:00 (dòng 2)' }
    ]);
  });

  it('an empty schedule and a schedule too long are refused as a whole', () => {
    expect(findScheduleProblems([])).toEqual([{ row_no: 0, message: 'Không có suất chiếu nào' }]);
    const many = Array.from({ length: MAX_SCHEDULE_SLOTS + 1 }, (_, index) => slot(index + 2, '10:00', '10:01'));
    expect(findScheduleProblems(many)).toHaveLength(1);
  });
});
