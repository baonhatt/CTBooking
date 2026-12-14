/**
 * The Excel import of a branch's schedule, before anything is sent: the rows read from the file are matched to the
 * branch's movies, checked with the shared rules and compared with the current schedule, for the preview dialog.
 *
 * In this file, in order: types, movie matching, one row, the whole preview.
 */
import { findScheduleProblems, isScheduleTime, normalizeScheduleTime, type ScheduleProblem } from '@shared/showtime-schedule';
import type { ShowtimeItem } from '@/lib/api/showtimes';
import { fold_search_text } from '@/lib/search-text';

// ==== TYPES ====
/** One row of the file as text: "Giờ bắt đầu", "Giờ kết thúc", "Phim" */
export type ScheduleFileRow = { row_no: number; start_text: string; end_text: string; movie_text: string };

/** A movie a slot may use: the branch's active movies, plus the movies already in its schedule */
export type MovieChoice = { id: number; title: string; duration_min?: number | null };

export type ImportRowStatus = 'add' | 'change' | 'same' | 'error';

export type ImportRow = {
  row_no: number;
  start_time: string;
  end_time: string;
  /** The end time was empty in the file and comes from the movie's length */
  end_auto: boolean;
  movie_text: string;
  movie_id: number | null;
  movie_title: string;
  status: ImportRowStatus;
  /** The problem of an error row */
  message?: string;
  /** The slot it replaces, for a changed row: "10:00 – 10:30 · Movie" */
  before?: string;
};

export type ImportPreview = {
  rows: ImportRow[];
  /** Slots of the current schedule the file no longer has */
  removed: ShowtimeItem[];
  /** Problems of the file as a whole (no slot at all, too many slots) */
  file_problems: string[];
  counts: Record<ImportRowStatus | 'removed', number>;
  /** What is sent when the preview has no error */
  slots: Array<{ row_no: number; movie_id: number; start_time: string; end_time: string }>;
};

// ==== MOVIE MATCHING ====
/** Movies by folded title (case, accents and spaces do not count); a title shared by two movies keeps both */
function movieLookupOf(movies: MovieChoice[]): Map<string, MovieChoice[]> {
  const lookup = new Map<string, MovieChoice[]>();
  for (const movie of movies) {
    const key = fold_search_text(movie.title);
    lookup.set(key, [...(lookup.get(key) || []), movie]);
  }
  return lookup;
}

function addMinutes(time: string, minutes: number): string {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + Math.round(minutes);
  if (total >= 24 * 60) return '';
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ==== ONE ROW ====
/** A file row with its times cleaned, its movie found and the end time filled from the movie's length when empty */
function readRow(fileRow: ScheduleFileRow, movieLookup: Map<string, MovieChoice[]>): ImportRow {
  const start_time = normalizeScheduleTime(fileRow.start_text);
  let end_time = normalizeScheduleTime(fileRow.end_text);
  const movie_text = fileRow.movie_text.trim();
  const matches = movie_text ? movieLookup.get(fold_search_text(movie_text)) || [] : [];
  const movie = matches.length === 1 ? matches[0] : null;

  let end_auto = false;
  if (!end_time && movie?.duration_min && isScheduleTime(start_time)) {
    end_time = addMinutes(start_time, movie.duration_min);
    end_auto = Boolean(end_time);
  }

  let message: string | undefined;
  if (movie_text && matches.length === 0) message = `Không có phim "${movie_text}" ở chi nhánh này`;
  if (matches.length > 1) message = `Có ${matches.length} phim cùng tên "${movie_text}": đổi tên phim trong trang Phim cho khác nhau`;

  return {
    row_no: fileRow.row_no,
    start_time,
    end_time,
    end_auto,
    movie_text,
    movie_id: movie ? movie.id : null,
    movie_title: movie ? movie.title : movie_text,
    status: message ? 'error' : 'add',
    message
  };
}

function describeSlot(slot: ShowtimeItem): string {
  return `${slot.start_time} – ${slot.end_time}${slot.movie_title ? ` · ${slot.movie_title}` : ''}`;
}

// ==== THE WHOLE PREVIEW ====
/**
 * Everything the preview shows: each row with its status (error, new, changed or the same as now), the current slots
 * the file drops, and the slots to send. A slot is compared with the current one that starts at the same time.
 */
export function buildImportPreview(fileRows: ScheduleFileRow[], movies: MovieChoice[], current: ShowtimeItem[]): ImportPreview {
  const movieLookup = movieLookupOf(movies);
  const rows = fileRows.map((fileRow) => readRow(fileRow, movieLookup));

  // The shared rules (times, end after start, a movie, clashes) on the rows whose movie was found
  const problems: ScheduleProblem[] = findScheduleProblems(
    rows.map((row) => ({ row_no: row.row_no, start_time: row.start_time, end_time: row.end_time, movie_id: row.movie_id }))
  );
  const file_problems = problems.filter((problem) => problem.row_no === 0).map((problem) => problem.message);
  for (const problem of problems) {
    const row = rows.find((candidate) => candidate.row_no === problem.row_no);
    // A movie name that matched nothing already says so: "Thiếu phim" would hide which name
    if (row && !row.message) {
      row.status = 'error';
      row.message = problem.message;
    }
  }

  const currentByStart = new Map(current.map((slot) => [slot.start_time, slot]));
  const keptStarts = new Set<string>();
  for (const row of rows) {
    if (row.status === 'error') continue;
    const before = currentByStart.get(row.start_time);
    if (!before) continue;
    keptStarts.add(row.start_time);
    const isSame = before.end_time === row.end_time && Number(before.movie_id) === row.movie_id;
    row.status = isSame ? 'same' : 'change';
    if (!isSame) row.before = describeSlot(before);
  }
  // A current slot whose start time has an error row is not counted as dropped: the file still means to keep it
  const errorStarts = new Set(rows.filter((row) => row.status === 'error').map((row) => row.start_time));
  const removed = current.filter((slot) => !keptStarts.has(slot.start_time) && !errorStarts.has(slot.start_time));

  const counts = { add: 0, change: 0, same: 0, error: 0, removed: removed.length };
  for (const row of rows) counts[row.status] += 1;

  const slots = rows
    .filter((row) => row.status !== 'error' && row.movie_id)
    .map((row) => ({ row_no: row.row_no, movie_id: row.movie_id as number, start_time: row.start_time, end_time: row.end_time }));

  return { rows, removed, file_problems, counts, slots };
}

/** The preview may be saved: no error row and no problem of the whole file */
export function isImportReady(preview: ImportPreview): boolean {
  return preview.counts.error === 0 && preview.file_problems.length === 0 && preview.slots.length > 0;
}
