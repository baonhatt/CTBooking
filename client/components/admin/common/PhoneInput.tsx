import React from 'react';
import { Input } from '@/components/ui/input';
import { phone_digits, PHONE_PLACEHOLDER } from '@shared/phone';

/*
 * The phone box of every admin form (staff create/edit, own profile). Only digits can be typed: letters and symbols
 * never appear, a pasted "+84 901 234 567" becomes 0901234567, and it stops at 11 digits. The form still checks the
 * number with isValidVnPhone (shared/phone.ts) before saving and shows PHONE_INVALID_MESSAGE in its own error spot.
 * A stored number with spaces shows as it is until it is edited.
 */

type PhoneInputProps = Omit<React.ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'inputMode'> & {
  value: string | null | undefined;
  /** Called with the digits kept (phone_digits) on every change */
  onValueChange: (digits: string) => void;
};

export const PhoneInput = React.forwardRef<HTMLInputElement, PhoneInputProps>(
  ({ value, onValueChange, placeholder = PHONE_PLACEHOLDER, autoComplete = 'tel', ...props }, ref) => (
    <Input
      {...props}
      ref={ref}
      type="tel"
      inputMode="numeric"
      autoComplete={autoComplete}
      placeholder={placeholder}
      value={value ?? ''}
      // phone_digits keeps the digits and stops at PHONE_MAX_DIGITS (11). No maxLength attribute: the browser would cut a
      // paste or an autofill ("+84 901 234 567", 15 characters) before the digits are taken out of it.
      onChange={(event) => onValueChange(phone_digits(event.target.value))}
    />
  )
);
PhoneInput.displayName = 'PhoneInput';
