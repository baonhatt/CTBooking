import * as React from 'react';

import { cn } from '@/lib/utils';

/*
 * The customer site's text field (FIELD_INPUT of src/components/user/ui-kit.ts): navy field, white/15 border, cyan focus
 * ring, 48 px tall. The text is 16 px on phones (a smaller one makes iOS zoom the page on focus) and 15 px from md.
 * A className from the caller still wins (cn order): forms pass their own height and colours today.
 */
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-12 w-full rounded-xl border border-white/15 bg-cs-field px-4 py-2 text-base text-white ring-offset-cs-navy transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-white placeholder:text-slate-500 focus-visible:border-cyan-300/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/25 disabled:cursor-not-allowed disabled:opacity-60 md:text-[15px]',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export { Input };
