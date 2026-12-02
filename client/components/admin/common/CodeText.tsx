import React from 'react';
import { cn } from '@/lib/utils';

// The one look for a code staff read character by character: booking code, transfer content CS…, bank account
// number, transaction / reference code (FT…), voucher code, and a generated password shown once. Same font, weight
// and letter spacing on every screen, like the customer site's `code-text` (C24). Everything else uses Inter.
// Each place sets only the size (prop or the parent's size) and the colour (inherited from the parent).
// Show it only around a real code: an empty value ("-", "Chưa cập nhật") stays in the normal font.

/** For an <input> where a code is typed (a span cannot wrap an input) */
export const CODE_TEXT = 'font-mono font-bold tracking-[0.15em] tabular-nums';

const CODE_SIZE = {
  sm: 'text-xs',
  base: 'text-sm',
  lg: 'text-lg'
} as const;

type CodeTextProps = {
  children: React.ReactNode;
  /** Omitted: the parent's size */
  size?: keyof typeof CODE_SIZE;
  /** Layout or a colour only (truncate, max-w, text-*); never a font, weight or letter spacing */
  className?: string;
  title?: string;
};

export function CodeText({ children, size, className, title }: CodeTextProps) {
  return (
    <span className={cn(CODE_TEXT, size && CODE_SIZE[size], className)} title={title}>
      {children}
    </span>
  );
}
