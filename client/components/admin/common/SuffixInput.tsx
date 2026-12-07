import React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ADMIN_INPUT } from './adminTokens';

/*
 * A form box with a short unit inside on the right ("đ", "phút", "/ 10", "tự sinh"), so the label stays short and
 * the unit is read next to the number. `suffix` may also hold a small button (the pencil of the package code).
 */

// The up/down arrows of a number box would sit on top of the unit; arrow keys still change the number
const NO_SPIN_BUTTONS =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

type SuffixInputProps = React.ComponentProps<'input'> & {
  suffix: React.ReactNode;
  // Room kept on the right for the suffix (wider for "tự sinh ✎")
  suffixWidthClass?: string;
  hasError?: boolean;
};

export const SuffixInput = React.forwardRef<HTMLInputElement, SuffixInputProps>(
  ({ suffix, suffixWidthClass = 'pr-12', hasError = false, className, ...props }, ref) => (
    <div className="relative">
      <Input
        ref={ref}
        {...props}
        className={cn(ADMIN_INPUT, NO_SPIN_BUTTONS, suffixWidthClass, hasError && 'border-red-500', className)}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1 text-sm text-slate-500 [&_button]:pointer-events-auto">
        {suffix}
      </span>
    </div>
  )
);
SuffixInput.displayName = 'SuffixInput';
