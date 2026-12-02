import React, { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// A date field that shows and accepts dd/mm/yyyy, whatever the browser locale. A native <input type="date">
// follows the browser locale (an English browser shows mm/dd/yyyy), so the visible field is a text input and
// the native date input is kept hidden, only to open the browser's calendar from the calendar button.
// The value exchanged with the parent stays yyyy-mm-dd ('' when empty), the same as a native date input.

// Years outside this range are taken as typing mistakes
const MIN_YEAR = 1900;
const MAX_YEAR = 9999;

const INVALID_MESSAGE = 'Ngày không hợp lệ, hãy nhập theo dạng dd/mm/yyyy';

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
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) return null;
  // The day must exist in that month (leap years included)
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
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

interface VnDateInputProps {
  /** yyyy-mm-dd, or '' when no date is chosen */
  value: string;
  /** Called with yyyy-mm-dd when a full valid date is typed or picked, and with '' when the field is cleared */
  onChange: (value: string) => void;
  'aria-label'?: string;
  id?: string;
  disabled?: boolean;
  /** Classes of the outer box (width, margins) */
  className?: string;
  /** Classes of the text field (height, colours, font size) */
  inputClassName?: string;
}

export function VnDateInput({
  value,
  onChange,
  'aria-label': ariaLabel,
  id,
  disabled = false,
  className,
  inputClassName
}: VnDateInputProps) {
  const [text, setText] = useState(() => isoToVnDate(value));
  const [isFocused, setIsFocused] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  // A value set from outside (reset filters, saved filters, the calendar) replaces the text, unless the text
  // already means that date ("1/12/2026" while typing stays as typed)
  useEffect(() => {
    const textIso = vnDateToIso(text) ?? '';
    if (textIso !== (value || '')) setText(isoToVnDate(value));
    // Only a new value from the parent should rewrite the text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // A full text that is not a real date is shown as wrong at once; a shorter one only after leaving the field
  const isInvalid = text.trim() !== '' && vnDateToIso(text) === null && (!isFocused || text.trim().length >= 10);

  const handleTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // Digits and the date separators only
    const typed = event.target.value.replace(/[^\d/.-]/g, '').slice(0, 10);
    const nextText = autoSlashVnDate(text, typed);
    setText(nextText);
    if (nextText.trim() === '') {
      if (value) onChange('');
      return;
    }
    const iso = vnDateToIso(nextText);
    if (iso && iso !== value) onChange(iso);
  };

  // Leaving the field shows the applied date in full (01/12/2026); a wrong or unfinished text goes back to it
  const settleText = () => setText(isoToVnDate(value));

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === 'Escape') settleText();
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker || disabled) return;
    try {
      picker.showPicker();
    } catch {
      // Browsers without showPicker(): focusing the date input still lets the user pick from the keyboard
      picker.focus();
    }
  };

  return (
    <div className={cn('relative', className)}>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={isInvalid || undefined}
        aria-describedby={isInvalid ? errorId : undefined}
        title={isInvalid ? INVALID_MESSAGE : undefined}
        onChange={handleTextChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setIsFocused(false);
          settleText();
        }}
        onKeyDown={handleKeyDown}
        className={cn('w-full pr-7 tabular-nums', inputClassName, isInvalid && 'ring-2 ring-red-400 focus-visible:ring-red-400')}
      />
      {isInvalid && (
        <span id={errorId} role="alert" className="sr-only">
          {INVALID_MESSAGE}
        </span>
      )}
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label={ariaLabel ? `Chọn ngày: ${ariaLabel}` : 'Chọn ngày'}
        title="Chọn ngày"
        className="absolute right-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:pointer-events-none disabled:opacity-50"
      >
        <CalendarDays className="h-3.5 w-3.5" />
      </button>
      {/* Hidden native date input: only opens the browser's calendar, anchored under this field */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </div>
  );
}
