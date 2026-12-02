import { useRef } from 'react';
import { cn } from '@/lib/utils';

// One box per OTP digit. Typing moves to the next box, Backspace on an empty box goes back, and a pasted or
// autofilled code fills the boxes from the first one.

type OtpBoxesProps = {
  /** One string per box ('' when empty); its length is the number of boxes */
  digits: string[];
  onChange: (digits: string[]) => void;
  disabled?: boolean;
  /** id of the first box, for a <Label htmlFor> */
  firstBoxId?: string;
};

export function OtpBoxes({ digits, onChange, disabled, firstBoxId }: OtpBoxesProps) {
  const boxRefs = useRef<(HTMLInputElement | null)[]>([]);
  const boxCount = digits.length;

  // Puts the digits into the boxes from startIndex on, and moves the focus after the last one
  const fillFrom = (startIndex: number, typed: string) => {
    const next = [...digits];
    for (let offset = 0; offset < typed.length && startIndex + offset < boxCount; offset++) {
      next[startIndex + offset] = typed[offset];
    }
    onChange(next);
    boxRefs.current[Math.min(startIndex + typed.length, boxCount - 1)]?.focus();
  };

  const handleChange = (index: number, value: string) => {
    const typed = value.replace(/\D/g, '');
    // An autofilled code arrives in one box
    if (typed.length > 1) {
      fillFrom(typed.length >= boxCount ? 0 : index, typed.slice(0, boxCount));
      return;
    }
    const next = [...digits];
    next[index] = typed;
    onChange(next);
    if (typed && index < boxCount - 1) boxRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      boxRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (event: React.ClipboardEvent) => {
    event.preventDefault();
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, boxCount);
    if (pasted) fillFrom(0, pasted);
  };

  return (
    <div className="flex gap-1.5">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            boxRefs.current[index] = element;
          }}
          id={index === 0 ? firstBoxId : undefined}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={boxCount}
          aria-label={`Chữ số OTP thứ ${index + 1}`}
          value={digit}
          disabled={disabled}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={handlePaste}
          className={cn(
            'h-10 w-9 rounded-md border text-center text-lg font-semibold text-slate-800 outline-none transition-colors',
            'border-slate-200 bg-slate-50 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100',
            'disabled:cursor-not-allowed disabled:opacity-50',
            digit && 'border-indigo-300 bg-white'
          )}
        />
      ))}
    </div>
  );
}
