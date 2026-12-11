import React, { useEffect, useState } from 'react';
import { integer_draft, settle_integer } from '@/lib/integer-input';
import { notify } from './notify';
import { SuffixInput } from './SuffixInput';

/*
 * A whole-number box for every admin form (order, uses per customer, ticket expiry days, OTP settings ...).
 * Only digits can be typed and the box can be emptied to type again; when it is left empty or out of range it takes
 * the field's default / the nearest allowed value and a small note says so (rules in lib/integer-input.ts).
 * The parent keeps a number (or null while the box is empty); the typed text lives here.
 */

type IntegerInputProps = Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number | null | undefined;
  /** Called on every keystroke (null while the box is empty) and once more when the box is left */
  onValueChange: (value: number | null) => void;
  /** Field name for the note, e.g. "Thứ tự" */
  label: string;
  /** Value taken when the box is left empty; leave it out when the field may stay empty */
  fallback?: number;
  min?: number;
  max?: number;
  /** Unit shown inside on the right ("lượt", "ngày"); none = a plain box */
  suffix?: React.ReactNode;
  suffixWidthClass?: string;
  hasError?: boolean;
};

const text_of = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value));

export function IntegerInput({
  value,
  onValueChange,
  label,
  fallback,
  min,
  max,
  suffix = '',
  suffixWidthClass = 'pr-3',
  onBlur,
  onFocus,
  onKeyDown,
  ...props
}: IntegerInputProps) {
  const [draft, setDraft] = useState(text_of(value));
  const [focused, setFocused] = useState(false);

  // A value set from outside (form opened, data loaded) replaces the text, unless the user is typing in the box
  useEffect(() => {
    if (!focused) setDraft(text_of(value));
  }, [value, focused]);

  // An empty or out-of-range box takes its default or nearest limit, with a note (on a click outside or on Enter)
  const settle_draft = () => {
    const settled = settle_integer(draft, { fallback, min, max });
    setDraft(text_of(settled.value));
    if (settled.value !== (draft === '' ? null : Number(draft))) onValueChange(settled.value);
    if (settled.note) notify.info(`${label}: ${settled.note}`);
  };

  return (
    <SuffixInput
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={draft}
      suffix={suffix}
      suffixWidthClass={suffix ? suffixWidthClass : 'pr-3'}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onChange={(event) => {
        const next = integer_draft(event.target.value);
        setDraft(next);
        onValueChange(next === '' ? null : Number(next));
      }}
      onKeyDown={(event) => {
        // Enter submits the form without leaving the box: settle first, so the form saves the settled value
        if (event.key === 'Enter') settle_draft();
        onKeyDown?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        settle_draft();
        onBlur?.(event);
      }}
    />
  );
}
