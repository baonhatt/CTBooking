import React from 'react';
import { CalendarClock, Clock } from 'lucide-react';
import { isoDateOf, VnPickerField, type VnPickerFormat, type VnPickerInputProps } from './VnDateInput';

// Date-time and time fields in the Vietnamese format, built on the same text field as VnDateInput: the visible
// field shows and accepts "dd/mm/yyyy HH:mm" (24-hour) or "HH:mm", and a hidden native datetime-local / time input
// only opens the browser's picker. The value exchanged with the parent stays the native input's value
// ("yyyy-mm-ddTHH:mm" / "HH:mm", '' when empty), so each screen keeps turning it into what it sends exactly as before.
// The value is wall-clock time with no time zone: the screens read and write it as Vietnam time
// (formatToVNDatetimeLocal / vnDatetimeLocalToUTC in lib/utils). Nothing here goes through Date, so the browser's
// time zone never shifts it.
// In this file, in order: the time text, the date-time text, VnDateTimeInput, VnTimeInput.

// ============================================================
// TIME TEXT
// ============================================================

/** HH:mm of an hour (0-23) and a minute (0-59), or null when either does not exist */
function timeOf(hour: number, minute: number): string | null {
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** HH:mm (also HH:mm:ss, the seconds dropped) -> HH:mm; '' for an empty or malformed value. */
export function timeValueToVnTime(value?: string | null): string {
  const match = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec((value || '').trim());
  if (!match) return '';
  return `${match[1]}:${match[2]}`;
}

/** HH:mm (also H:mm, with : or ., or 4 digits HHmm) -> HH:mm; null when the hour or minute does not exist. */
export function vnTimeToValue(text?: string | null): string | null {
  const trimmed = (text || '').trim();
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(trimmed) || /^(\d{2})(\d{2})$/.exec(trimmed);
  if (!match) return null;
  return timeOf(Number(match[1]), Number(match[2]));
}

/** Adds the ":" after a two-digit hour while typing ("08" -> "08:"), not while deleting; "08:" + ":" stays "08:". */
export function autoColonVnTime(previousText: string, nextText: string): string {
  if (nextText.length <= previousText.length) return nextText;
  const text = nextText.replace(/:{2,}/g, ':');
  if (/^\d{2}$/.test(text)) return `${text}:`;
  return text;
}

// ============================================================
// DATE-TIME TEXT
// ============================================================

/** yyyy-mm-ddTHH:mm (also with seconds, dropped) -> dd/mm/yyyy HH:mm; '' for an empty or malformed value. */
export function localToVnDateTime(value?: string | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec((value || '').trim());
  if (!match) return '';
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

/**
 * dd/mm/yyyy HH:mm (also d/m/yyyy H:mm, with / . or - in the date, or 12 digits ddmmyyyyHHmm) -> yyyy-mm-ddTHH:mm.
 * null when the text is empty, is not in that shape, or the day, hour or minute does not exist.
 */
export function vnDateTimeToLocal(text?: string | null): string | null {
  const trimmed = (text || '').trim();
  const match =
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s+(\d{1,2})[:.](\d{2})$/.exec(trimmed) ||
    /^(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const date = isoDateOf(Number(match[3]), Number(match[2]), Number(match[1]));
  const time = timeOf(Number(match[4]), Number(match[5]));
  if (!date || !time) return null;
  return `${date}T${time}`;
}

/**
 * Adds the separators while typing: "/" after the day and the month, a space after the year, ":" after the hour
 * ("02" -> "02/", "02/12/2026" -> "02/12/2026 ", "02/12/2026 08" -> "02/12/2026 08:"). Only when the text got longer,
 * so Backspace can delete them; a separator typed right after an added one is dropped.
 */
export function autoFormatVnDateTime(previousText: string, nextText: string): string {
  if (nextText.length <= previousText.length) return nextText;
  const text = nextText.replace(/\/{2,}/g, '/').replace(/ {2,}/g, ' ').replace(/:{2,}/g, ':');
  if (/^\d{2}$/.test(text) || /^\d{1,2}\/\d{2}$/.test(text)) return `${text}/`;
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) return `${text} `;
  if (/^\d{1,2}\/\d{1,2}\/\d{4} \d{2}$/.test(text)) return `${text}:`;
  return text;
}

// ============================================================
// FIELDS
// ============================================================

const DATE_TIME_FORMAT: VnPickerFormat = {
  nativeType: 'datetime-local',
  placeholder: 'dd/mm/yyyy HH:mm',
  allowedChars: /[^\d/.\-: ]/g,
  toText: localToVnDateTime,
  toValue: vnDateTimeToLocal,
  autoFormat: autoFormatVnDateTime,
  invalidMessage: 'Ngày giờ không hợp lệ, hãy nhập theo dạng dd/mm/yyyy HH:mm (giờ 0-23)',
  pickerLabel: 'Chọn ngày giờ',
  icon: CalendarClock
};

const TIME_FORMAT: VnPickerFormat = {
  nativeType: 'time',
  placeholder: 'HH:mm',
  allowedChars: /[^\d:.]/g,
  toText: timeValueToVnTime,
  toValue: vnTimeToValue,
  autoFormat: autoColonVnTime,
  invalidMessage: 'Giờ không hợp lệ, hãy nhập theo dạng HH:mm (giờ 0-23)',
  pickerLabel: 'Chọn giờ',
  icon: Clock
};

/** Shows and accepts dd/mm/yyyy HH:mm; the value is yyyy-mm-ddTHH:mm ('' when empty), as with datetime-local */
export function VnDateTimeInput(props: VnPickerInputProps) {
  return <VnPickerField format={DATE_TIME_FORMAT} {...props} />;
}

/** Shows and accepts HH:mm (24-hour); the value is HH:mm ('' when empty), as with <input type="time"> */
export function VnTimeInput(props: VnPickerInputProps) {
  return <VnPickerField format={TIME_FORMAT} {...props} />;
}
