import React, { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Date fields that show and accept the Vietnamese format, whatever the browser locale. A native <input type="date">
// follows the browser locale (an English browser shows mm/dd/yyyy), so the visible field is a text input and
// the native input is kept hidden, only to open the browser's calendar from the calendar button.
// The value exchanged with the parent stays the native input's value ('' when empty), so callers do not change.
// In this file, in order: the date text (dd/mm/yyyy <-> yyyy-mm-dd), the month text (mm/yyyy <-> yyyy-mm), the shared
// text field with its hidden picker (VnPickerField, also used by VnDateTimeInput.tsx), VnDateInput, VnMonthInput.
// None of the text helpers goes through Date, so the browser's time zone never shifts a value.

// Years outside this range are taken as typing mistakes
export const MIN_YEAR = 1900;
export const MAX_YEAR = 9999;

// ============================================================
// DATE TEXT
// ============================================================

/** Number of days in a month (1-12), leap years included */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeapYear ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** The yyyy-mm-dd of a day, or null when the year, month or day does not exist */
export function isoDateOf(year: number, month: number, day: number): string | null {
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** yyyy-mm-dd -> dd/mm/yyyy; '' for an empty or malformed value. */
export function isoToVnDate(iso?: string | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (!match) return '';
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

/**
 * dd/mm/yyyy (also d/m/yyyy, with / . or - between the parts, or 8 digits ddmmyyyy) -> yyyy-mm-dd.
 * null when the text is empty, is not in that shape, or is not a real calendar day (31/02/2026).
 */
export function vnDateToIso(text?: string | null): string | null {
  const trimmed = (text || '').trim();
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed) || /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
  if (!match) return null;
  return isoDateOf(Number(match[3]), Number(match[2]), Number(match[1]));
}

/**
 * Adds the "/" while typing: after a two-digit day ("01" -> "01/") and a two-digit month ("01/12" -> "01/12/").
 * Only when the text got longer, so deleting a slash with Backspace does not put it back. A "/" typed right
 * after an added one is dropped ("01/" + "/" stays "01/").
 */
export function autoSlashVnDate(previousText: string, nextText: string): string {
  if (nextText.length <= previousText.length) return nextText;
  const text = nextText.replace(/\/{2,}/g, '/');
  if (/^\d{2}$/.test(text) || /^\d{1,2}\/\d{2}$/.test(text)) return `${text}/`;
  return text;
}

// ============================================================
// MONTH TEXT
// ============================================================

/** yyyy-mm -> mm/yyyy; '' for an empty or malformed value. */
export function isoToVnMonth(iso?: string | null): string {
  const match = /^(\d{4})-(\d{2})$/.exec((iso || '').trim());
  if (!match) return '';
  return `${match[2]}/${match[1]}`;
}

/** mm/yyyy (also m/yyyy, with / . or -, or 6 digits mmyyyy) -> yyyy-mm; null when it is not a real month. */
export function vnMonthToIso(text?: string | null): string | null {
  const trimmed = (text || '').trim();
  const match = /^(\d{1,2})[/.-](\d{4})$/.exec(trimmed) || /^(\d{2})(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const iso = isoDateOf(Number(match[2]), Number(match[1]), 1);
  return iso ? iso.slice(0, 7) : null;
}

/** Adds the "/" after a two-digit month while typing ("12" -> "12/"), like autoSlashVnDate. */
export function autoSlashVnMonth(previousText: string, nextText: string): string {
  if (nextText.length <= previousText.length) return nextText;
  const text = nextText.replace(/\/{2,}/g, '/');
  if (/^\d{2}$/.test(text)) return `${text}/`;
  return text;
}

// ============================================================
// SHARED FIELD
// ============================================================

/** How one kind of field turns its value into text and back */
export interface VnPickerFormat {
  /** Type of the hidden native input that opens the browser's picker */
  nativeType: 'date' | 'month' | 'datetime-local' | 'time';
  /** Shown in the empty field, and the longest text allowed */
  placeholder: string;
  /** Characters kept from what is typed or pasted (everything else is dropped) */
  allowedChars: RegExp;
  /** Value -> visible text ('' when empty or malformed) */
  toText: (value?: string | null) => string;
  /** Visible text -> value, or null when the text is not a full valid value */
  toValue: (text?: string | null) => string | null;
  /** Adds the separators while typing */
  autoFormat: (previousText: string, nextText: string) => string;
  invalidMessage: string;
  /** Name of the picker button ("Chọn ngày") */
  pickerLabel: string;
  icon: LucideIcon;
}

/** Why a valid value is outside min / max, or '' when it is inside (values of one kind compare as plain text) */
export function rangeProblem(format: VnPickerFormat, value: string, min?: string, max?: string): string {
  if (!value) return '';
  if (min && value < min) return `Không được trước ${format.toText(min)}`;
  if (max && value > max) return `Không được sau ${format.toText(max)}`;
  return '';
}

export interface VnPickerInputProps {
  /** The native input's value, or '' when nothing is chosen */
  value: string;
  /** Called with the value when a full valid one is typed or picked, and with '' when the field is cleared */
  onChange: (value: string) => void;
  /** Earliest and latest value, in the value's own format: the picker stops there, a typed value outside is marked */
  min?: string;
  max?: string;
  'aria-label'?: string;
  /** Marks the field wrong for a problem the screen found (the field marks its own text problems itself) */
  'aria-invalid'?: boolean;
  'aria-required'?: boolean;
  /** Tooltip of the field (a wrong value shows its problem instead) */
  title?: string;
  id?: string;
  disabled?: boolean;
  /** Classes of the outer box (width, margins) */
  className?: string;
  /** Classes of the text field (height, colours, font size) */
  inputClassName?: string;
}

export function VnPickerField({
  format,
  value,
  onChange,
  min,
  max,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-required': ariaRequired,
  title,
  id,
  disabled = false,
  className,
  inputClassName
}: VnPickerInputProps & { format: VnPickerFormat }) {
  const [text, setText] = useState(() => format.toText(value));
  const [isFocused, setIsFocused] = useState(false);
  const textRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const maxLength = format.placeholder.length;

  // A value set from outside (reset filters, saved filters, the picker) replaces the text, unless the text
  // already means that value ("1/12/2026" while typing stays as typed)
  useEffect(() => {
    const textValue = format.toValue(text) ?? '';
    if (textValue !== (value || '')) setText(format.toText(value));
    // Only a new value from the parent should rewrite the text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // A full text that is not a valid value is shown as wrong at once; a shorter one only after leaving the field.
  // A valid value outside min / max is passed on (as a native input does) but shown as wrong too.
  const isBadText =
    text.trim() !== '' && format.toValue(text) === null && (!isFocused || text.trim().length >= maxLength);
  const outOfRange = rangeProblem(format, value || '', min, max);
  const problem = isBadText ? format.invalidMessage : outOfRange;

  // Like a native input out of its range, the field stops a surrounding form from being sent
  useEffect(() => {
    textRef.current?.setCustomValidity(outOfRange);
  }, [outOfRange]);

  const handleTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const typed = event.target.value.replace(format.allowedChars, '').slice(0, maxLength);
    const nextText = format.autoFormat(text, typed);
    setText(nextText);
    if (nextText.trim() === '') {
      if (value) onChange('');
      return;
    }
    const nextValue = format.toValue(nextText);
    if (nextValue && nextValue !== value) onChange(nextValue);
  };

  // Leaving the field shows the applied value in full (01/12/2026); a wrong or unfinished text goes back to it
  const settleText = () => setText(format.toText(value));

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === 'Escape') settleText();
  };

  // The picker's value goes through the text format too, so seconds a picker may add are dropped
  const handlePickerChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const pickedText = format.toText(event.target.value);
    onChange(pickedText ? (format.toValue(pickedText) ?? '') : '');
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker || disabled) return;
    // A browser without this kind of picker turns the hidden input into a plain text box: type in the field instead
    if (picker.type !== format.nativeType) {
      textRef.current?.focus();
      return;
    }
    try {
      picker.showPicker();
    } catch {
      // Browsers without showPicker(): focusing the native input still lets the user pick from the keyboard
      picker.focus();
    }
  };

  const Icon = format.icon;
  return (
    <div className={cn('relative', className)}>
      <Input
        ref={textRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={format.placeholder}
        maxLength={maxLength}
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={problem || ariaInvalid ? true : undefined}
        aria-required={ariaRequired}
        aria-describedby={problem ? errorId : undefined}
        title={problem || title}
        onChange={handleTextChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setIsFocused(false);
          settleText();
        }}
        onKeyDown={handleKeyDown}
        className={cn('w-full pr-7 tabular-nums', inputClassName, problem && 'ring-2 ring-red-400 focus-visible:ring-red-400')}
      />
      {problem && (
        <span id={errorId} role="alert" className="sr-only">
          {problem}
        </span>
      )}
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label={ariaLabel ? `${format.pickerLabel}: ${ariaLabel}` : format.pickerLabel}
        title={format.pickerLabel}
        className="absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:pointer-events-none disabled:opacity-50"
      >
        <Icon className="h-3.5 w-3.5" />
      </button>
      {/* Hidden native input: only opens the browser's picker, anchored under this field. It never holds a value
          outside min / max, so it cannot block a form on its own. */}
      <input
        ref={pickerRef}
        type={format.nativeType}
        tabIndex={-1}
        aria-hidden="true"
        value={outOfRange ? '' : value || ''}
        min={min}
        max={max}
        disabled={disabled}
        onChange={handlePickerChange}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </div>
  );
}

// ============================================================
// DATE AND MONTH FIELDS
// ============================================================

const DATE_FORMAT: VnPickerFormat = {
  nativeType: 'date',
  placeholder: 'dd/mm/yyyy',
  allowedChars: /[^\d/.-]/g,
  toText: isoToVnDate,
  toValue: vnDateToIso,
  autoFormat: autoSlashVnDate,
  invalidMessage: 'Ngày không hợp lệ, hãy nhập theo dạng dd/mm/yyyy',
  pickerLabel: 'Chọn ngày',
  icon: CalendarDays
};

const MONTH_FORMAT: VnPickerFormat = {
  nativeType: 'month',
  placeholder: 'mm/yyyy',
  allowedChars: /[^\d/.-]/g,
  toText: isoToVnMonth,
  toValue: vnMonthToIso,
  autoFormat: autoSlashVnMonth,
  invalidMessage: 'Tháng không hợp lệ, hãy nhập theo dạng mm/yyyy',
  pickerLabel: 'Chọn tháng',
  icon: CalendarDays
};

/** Shows and accepts dd/mm/yyyy; the value is yyyy-mm-dd ('' when empty), as with <input type="date"> */
export function VnDateInput(props: VnPickerInputProps) {
  return <VnPickerField format={DATE_FORMAT} {...props} />;
}

/** Shows and accepts mm/yyyy; the value is yyyy-mm ('' when empty), as with <input type="month"> */
export function VnMonthInput(props: VnPickerInputProps) {
  return <VnPickerField format={MONTH_FORMAT} {...props} />;
}
