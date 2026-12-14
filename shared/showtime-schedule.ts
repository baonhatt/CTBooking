/**
 * A branch's whole day schedule sent at once (the Excel import of the Showtimes screen): the rules each slot and the
 * slots together must follow. The admin screen runs them on the file before anything is sent, so staff see every
 * problem in the preview; the server runs them again before it replaces the schedule.
 *
 * In this file, in order: time helpers, the rules of one slot, clashes between slots, all problems of a schedule.
 */

// ==== TIME HELPERS ====
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "9:05", "09:05" or "09:05:00" as "09:05"; anything else comes back unchanged (trimmed) */
export function normalizeScheduleTime(value: unknown): string {
  const text = String(value ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text);
  if (!match) return text;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function isScheduleTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

function minutesOfDay(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

// ==== ONE SLOT ====
export type ScheduleSlot = {
  /** Where the slot came from, for the messages: the Excel row number */
  row_no: number;
  start_time: string;
  end_time: string;
  /** null: no movie, or a name that matches no movie of the branch */
  movie_id: number | null;
};

export type ScheduleProblem = { row_no: number; message: string };

/** The most slots one schedule may have (a day has 1440 minutes; real schedules have a few dozen) */
export const MAX_SCHEDULE_SLOTS = 300;

/** What is wrong with one slot on its own, or '' */
function slotProblem(slot: ScheduleSlot): string {
  if (!slot.start_time) return 'Thiếu giờ bắt đầu';
  if (!isScheduleTime(slot.start_time)) return `Giờ bắt đầu "${slot.start_time}" không đúng dạng 10:00`;
  if (!slot.end_time) return 'Thiếu giờ kết thúc';
  if (!isScheduleTime(slot.end_time)) return `Giờ kết thúc "${slot.end_time}" không đúng dạng 10:00`;
  if (minutesOfDay(slot.end_time) <= minutesOfDay(slot.start_time)) {
    return 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày (không có suất qua nửa đêm)';
  }
  if (!slot.movie_id) return 'Thiếu phim';
  return '';
}

// ==== CLASHES ====
/** Slots that overlap an earlier one (by start time); only slots that are fine on their own are compared */
function clashProblems(slots: ScheduleSlot[]): ScheduleProblem[] {
  const sorted = [...slots].sort((first, second) => minutesOfDay(first.start_time) - minutesOfDay(second.start_time));
  const problems: ScheduleProblem[] = [];
  let latest: ScheduleSlot | null = null;
  for (const slot of sorted) {
    if (latest && minutesOfDay(slot.start_time) < minutesOfDay(latest.end_time)) {
      problems.push({
        row_no: slot.row_no,
        message: `Trùng giờ với suất ${latest.start_time} – ${latest.end_time} (dòng ${latest.row_no})`
      });
    }
    if (!latest || minutesOfDay(slot.end_time) > minutesOfDay(latest.end_time)) latest = slot;
  }
  return problems;
}

// ==== ALL PROBLEMS ====
/**
 * Every problem of a schedule, one per slot at most, in row order. Movie names that match no movie of the branch are
 * the caller's to report (it knows the names); a slot without movie_id here reads "Thiếu phim".
 */
export function findScheduleProblems(slots: ScheduleSlot[]): ScheduleProblem[] {
  if (slots.length === 0) return [{ row_no: 0, message: 'Không có suất chiếu nào' }];
  if (slots.length > MAX_SCHEDULE_SLOTS) {
    return [{ row_no: 0, message: `Tối đa ${MAX_SCHEDULE_SLOTS} suất một ngày (đang có ${slots.length})` }];
  }
  const problems: ScheduleProblem[] = [];
  const validSlots: ScheduleSlot[] = [];
  for (const slot of slots) {
    const message = slotProblem(slot);
    if (message) problems.push({ row_no: slot.row_no, message });
    else validSlots.push(slot);
  }
  problems.push(...clashProblems(validSlots));
  return problems.sort((first, second) => first.row_no - second.row_no);
}
