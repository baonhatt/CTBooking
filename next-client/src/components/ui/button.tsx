import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

/*
 * The buttons of the customer site, in its look (design "Mẫu 1", src/components/user/ui-kit.ts HOME_BUTTON_*), so a page
 * that uses them looks right before its own redesign. The variant and size names keep their meaning:
 *   default = the main action (the cyan → blue gradient of HOME_BUTTON_FILM), destructive = red,
 *   outline / secondary = the quiet action next to a main one (HOME_BUTTON_QUIET), ghost = the same without a frame,
 *   link = cyan text. Sizes: default and icon are 44 px tall (touch), sm stays 36 px for tight rows.
 */

/**
 * The background of the default variant. Kept out of the variant so a caller that paints its own background wins:
 * tailwind-merge does not see bg-red-600 as a rival of bg-gradient-to-r (one is a colour, the other an image), so
 * without this the gradient would cover the colour the caller asked for (many callers pass bg-blue-600 / bg-red-600).
 */
const DEFAULT_SURFACE = 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110';

/** A class that paints a background: bg-red-600, bg-white/10, bg-[#0f172a], bg-gradient-to-r, from-cyan-400… (not bg-clip-text, bg-cover…) */
const OWN_BACKGROUND =
  /^(bg-(?!(clip|origin|repeat|no-repeat|fixed|local|scroll|blend|opacity|auto|cover|contain|center|top|bottom|left|right)(-|$))|from-)/;

const buttonVariantsBase = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold ring-offset-cs-navy transition-[color,background-color,border-color,opacity,filter,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-60 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'font-bold text-white',
        destructive: 'bg-red-600 font-bold text-white hover:bg-red-500',
        outline: 'border border-white/15 bg-white/5 text-slate-100 hover:bg-white/10 hover:text-white',
        secondary: 'border border-white/15 bg-white/5 text-slate-100 hover:bg-white/10 hover:text-white',
        ghost: 'text-slate-200 hover:bg-white/[0.08] hover:text-white',
        link: 'text-cyan-300 underline-offset-4 hover:text-cyan-200 hover:underline'
      },
      size: {
        default: 'h-11 px-4 py-2',
        sm: 'h-9 px-3',
        lg: 'h-12 px-8',
        icon: 'h-11 w-11'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
);

type ButtonVariantsOptions = Parameters<typeof buttonVariantsBase>[0];

/** True when the caller's classes paint a background of their own (only plain classes count, not hover:… ones) */
function hasOwnBackground(classes: unknown): boolean {
  if (typeof classes !== 'string') return false;
  return classes.split(/\s+/).some((token) => OWN_BACKGROUND.test(token.replace(/^!/, '')));
}

/** The classes of a button; same call as the shadcn cva function (variant, size, className) */
function buttonVariants(options?: ButtonVariantsOptions): string {
  const isDefaultVariant = !options?.variant || options.variant === 'default';
  const callerClasses = options?.className ?? options?.class;
  const surface = isDefaultVariant && !hasOwnBackground(callerClasses) ? DEFAULT_SURFACE : '';
  return cn(surface, buttonVariantsBase(options));
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...(props as any)} />;
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
