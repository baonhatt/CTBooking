/**
 * The Excel file of a branch's schedule (Showtimes screen): writing it for "Xuất Excel" and reading it back for
 * "Nhập từ Excel". The Excel library is only loaded when one of the two buttons is used.
 *
 * In this file, in order: the file layout, writing, reading cells, reading the file.
 */
import type { ShowtimeItem } from '@/lib/api/showtimes';
import type { MovieChoice, ScheduleFileRow } from '@/lib/showtime-import';
import { fold_search_text } from '@/lib/search-text';
import { formatDurationMinutes } from '@shared/duration';

// ==== THE FILE LAYOUT ====
const SCHEDULE_SHEET = 'Lịch chiếu';
const MOVIES_SHEET = 'Danh sách phim';
const GUIDE_SHEET = 'Hướng dẫn';
const HEADERS = ['Giờ bắt đầu', 'Giờ kết thúc', 'Phim'];
/** Empty rows after the slots that already have the text format and the movie list, for slots added in Excel */
const SPARE_ROWS = 200;
/** Marks the file as a schedule of a branch: "cinesphere-showtimes:<branch id>" (in the file's subject) */
const SUBJECT_PREFIX = 'cinesphere-showtimes:';

const GUIDE_LINES = [
  'Mỗi dòng ở trang "Lịch chiếu" là một suất trong ngày. Lịch giống nhau mọi ngày.',
  'Giờ ghi dạng 24 giờ: 09:30, 14:00. Không có suất qua nửa đêm.',
  'Để trống "Giờ kết thúc": hệ thống tự tính theo thời lượng phim.',
  'Cột "Phim": chọn trong danh sách thả xuống (trang "Danh sách phim" là các phim của chi nhánh).',
  'Thêm dòng để thêm suất, xóa dòng để bỏ suất. Thứ tự các dòng không quan trọng.',
  'Khi nhập lại: lịch hiện tại của chi nhánh được THAY bằng toàn bộ file, sau bước xem trước.'
];

async function loadExcel() {
  const module: any = await import('exceljs');
  return module.default ?? module;
}

// ==== WRITING ====
/** "lich-chieu-hcm-cn-van-hanh-mall-20261214.xlsx": the branch name without accents, and the day */
function fileNameOf(branch: { id: number; name: string }): string {
  const today = new Date();
  const stamp = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const name = fold_search_text(branch.name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || String(branch.id);
  return `lich-chieu-${name}-${stamp}.xlsx`;
}

function addScheduleSheet(workbook: any, slots: ShowtimeItem[], movieCount: number) {
  const sheet = workbook.addWorksheet(SCHEDULE_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [{ width: 14 }, { width: 14 }, { width: 44 }];
  const header = sheet.getRow(1);
  header.values = HEADERS;
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
  header.alignment = { vertical: 'middle' };
  header.height = 22;

  slots.forEach((slot, index) => {
    sheet.getRow(index + 2).values = [slot.start_time, slot.end_time, slot.movie_title || ''];
  });

  // Text format on the time cells, so "10:00" typed in Excel stays "10:00" (not a fraction of a day), and the movie list
  const lastRow = slots.length + 1 + SPARE_ROWS;
  for (let rowNo = 2; rowNo <= lastRow; rowNo += 1) {
    const row = sheet.getRow(rowNo);
    row.getCell(1).numFmt = '@';
    row.getCell(2).numFmt = '@';
    if (movieCount > 0) {
      row.getCell(3).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'${MOVIES_SHEET}'!$A$2:$A$${movieCount + 1}`],
        showErrorMessage: true,
        errorTitle: 'Phim không có trong danh sách',
        error: 'Chọn một phim trong trang "Danh sách phim".'
      };
    }
  }
}

function addMoviesSheet(workbook: any, movies: MovieChoice[]) {
  const sheet = workbook.addWorksheet(MOVIES_SHEET);
  sheet.columns = [{ width: 44 }, { width: 18 }];
  const header = sheet.getRow(1);
  header.values = ['Tên phim', 'Thời lượng'];
  header.font = { bold: true };
  // The length as people say it ("5 phút 20 giây"): the stored 5.34 minutes would read as 5 min 34 s
  movies.forEach((movie, index) => {
    sheet.getRow(index + 2).values = [movie.title, formatDurationMinutes(movie.duration_min)];
  });
}

function addGuideSheet(workbook: any, branchName: string) {
  const sheet = workbook.addWorksheet(GUIDE_SHEET);
  sheet.columns = [{ width: 110 }];
  sheet.getRow(1).values = [`Lịch chiếu chi nhánh ${branchName}`];
  sheet.getRow(1).font = { bold: true, size: 13 };
  GUIDE_LINES.forEach((line, index) => {
    sheet.getRow(index + 3).values = [`• ${line}`];
  });
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads the branch's schedule as .xlsx: the slots, the branch's movies (the list of the "Phim" column), a guide */
export async function downloadScheduleWorkbook(
  branch: { id: number; name: string },
  slots: ShowtimeItem[],
  movies: MovieChoice[]
) {
  const ExcelJS = await loadExcel();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Cinesphere';
  workbook.title = `Lịch chiếu ${branch.name}`;
  workbook.subject = `${SUBJECT_PREFIX}${branch.id}`;
  addScheduleSheet(workbook, slots, movies.length);
  addMoviesSheet(workbook, movies);
  addGuideSheet(workbook, branch.name);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  saveBlob(blob, fileNameOf(branch));
}

// ==== READING CELLS ====
function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** A time Excel keeps as a fraction of a day (0.4166… is 10:00); a date and time keeps only the time */
function timeOfDayFraction(value: number): string {
  const minutes = Math.round((value - Math.floor(value)) * 24 * 60) % (24 * 60);
  return `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;
}

/** The text of a cell, whatever Excel stored: text, number, time, rich text, formula result or link */
function cellText(value: any): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    // Excel times come back as a date on 30/12/1899, in UTC
    const minutes = Math.round((value.getUTCHours() * 3600 + value.getUTCMinutes() * 60 + value.getUTCSeconds()) / 60);
    return `${twoDigits(Math.floor(minutes / 60) % 24)}:${twoDigits(minutes % 60)}`;
  }
  if (typeof value === 'number') return timeOfDayFraction(value);
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map((part: any) => part.text).join('');
    if ('result' in value) return cellText(value.result);
    if ('text' in value) return cellText(value.text);
    return '';
  }
  return String(value).trim();
}

/** A movie name is text even when it looks like a number: only the time columns read numbers as times */
function movieCellText(value: any): string {
  if (typeof value === 'number') return String(value);
  return cellText(value);
}

// ==== READING THE FILE ====
export type ScheduleFile = {
  rows: ScheduleFileRow[];
  /** The branch the file was exported from, when it came from "Xuất Excel" */
  branch_id: number | null;
};

/** Finds the three columns by their header, in any order (case and accents do not count) */
function columnsOf(headerValues: any[]): { start: number; end: number; movie: number } | null {
  // Excel rows are counted from 1: the first item of the list is empty (Array.from fills that gap with '')
  const headers = Array.from(headerValues, (value) => fold_search_text(cellText(value)));
  const find = (words: string) => headers.findIndex((header) => header.includes(words));
  const start = find('bat dau');
  const end = find('ket thuc');
  const movie = headers.findIndex((header) => header === 'phim' || header.startsWith('phim') || header.includes('ten phim'));
  if (start < 0 || end < 0 || movie < 0) return null;
  return { start, end, movie };
}

/** Reads the slots of a schedule file. Throws an Error with a message for staff when the file is not a schedule. */
export async function readScheduleWorkbook(file: File): Promise<ScheduleFile> {
  const ExcelJS = await loadExcel();
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error('Không đọc được file. Hãy chọn file .xlsx (Excel), ví dụ file tải về bằng "Xuất Excel".');
  }
  const sheet = workbook.getWorksheet(SCHEDULE_SHEET) || workbook.worksheets[0];
  if (!sheet) throw new Error('File không có trang tính nào.');

  const headerValues = (sheet.getRow(1).values as any[]) || [];
  const columns = columnsOf(headerValues);
  if (!columns) {
    throw new Error('File không đúng mẫu: dòng đầu cần các cột "Giờ bắt đầu", "Giờ kết thúc", "Phim". Hãy dùng file tải bằng "Xuất Excel".');
  }

  const rows: ScheduleFileRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row: any, rowNo: number) => {
    if (rowNo === 1) return;
    const values = row.values as any[];
    const fileRow = {
      row_no: rowNo,
      start_text: cellText(values[columns.start]),
      end_text: cellText(values[columns.end]),
      movie_text: movieCellText(values[columns.movie])
    };
    if (fileRow.start_text || fileRow.end_text || fileRow.movie_text) rows.push(fileRow);
  });

  const subject = String(workbook.subject || '');
  const branch_id = subject.startsWith(SUBJECT_PREFIX) ? Number(subject.slice(SUBJECT_PREFIX.length)) || null : null;
  return { rows, branch_id };
}
