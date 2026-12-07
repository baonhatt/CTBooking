import React, { useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/*
 * A list of short words typed one by one (features of a package, genres of a movie). Each word becomes a chip:
 * Enter or a comma adds it, Backspace in an empty box removes the last one, leaving the box adds what was typed.
 * Pasting "a, b, c" adds three chips.
 */

// What separates two words when they are typed or pasted
const CHIP_SEPARATOR = /[,;\n]/;

type ChipInputProps = {
  id?: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  // Colour of the chips: blue for movie things, purple for VR
  tone?: 'blue' | 'purple';
  ariaLabel?: string;
};

const CHIP_TONE = {
  blue: 'border-blue-100 bg-blue-50 text-blue-700',
  purple: 'border-purple-100 bg-purple-50 text-purple-700'
} as const;

/** The words of a value that may still be the old comma text ("a, b") or already a list. */
export function chip_list_of(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((word) => String(word).trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(CHIP_SEPARATOR).map((word) => word.trim()).filter(Boolean);
  return [];
}

export function ChipInput({ id, value, onChange, placeholder, tone = 'blue', ariaLabel }: ChipInputProps) {
  const [draft, setDraft] = useState('');

  // Adds the typed words that are not in the list yet (same word in another case counts as the same)
  const add_words = (text: string) => {
    const words = chip_list_of(text);
    if (words.length === 0) return;
    const known = new Set(value.map((word) => word.toLowerCase()));
    const fresh = words.filter((word) => !known.has(word.toLowerCase()));
    if (fresh.length > 0) onChange([...value, ...fresh]);
  };

  const remove_word = (word: string) => onChange(value.filter((item) => item !== word));

  const handle_key_down = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add_words(draft);
      setDraft('');
      return;
    }
    if (event.key === 'Backspace' && draft === '' && value.length > 0) remove_word(value[value.length - 1]);
  };

  const handle_change = (event: React.ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value;
    // A pasted or typed separator closes the words before it
    if (CHIP_SEPARATOR.test(text)) {
      const parts = text.split(CHIP_SEPARATOR);
      add_words(parts.slice(0, -1).join(','));
      setDraft(parts[parts.length - 1]);
      return;
    }
    setDraft(text);
  };

  return (
    <div
      className={cn(
        'flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2 py-1.5',
        'focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20'
      )}
    >
      {value.map((word) => (
        <span
          key={word}
          className={cn('inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold', CHIP_TONE[tone])}
        >
          <span className="truncate">{word}</span>
          <button
            type="button"
            onClick={() => remove_word(word)}
            className="rounded opacity-70 hover:opacity-100"
            aria-label={`Bỏ ${word}`}
            title={`Bỏ ${word}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={handle_change}
        onKeyDown={handle_key_down}
        onBlur={() => {
          add_words(draft);
          setDraft('');
        }}
        placeholder={value.length === 0 ? placeholder : 'Gõ rồi Enter...'}
        aria-label={ariaLabel}
        className="h-7 min-w-[8rem] flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-slate-400"
      />
    </div>
  );
}
