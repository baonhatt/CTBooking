'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

// The four steps of buying a ticket, in the order the customer meets them
export const BOOKING_STEP_LABELS = ['Giỏ hàng', 'Thông tin', 'Thanh toán', 'Hoàn tất'];

// Index of each step, so a page says which one it is without a bare number
export const BOOKING_STEP = { cart: 0, details: 1, payment: 2, done: 3 } as const;

interface BookingStepsProps {
  // The step the customer is on; a number past the last step (the labels' length) marks them all as finished
  current: number;
  // Called when the first step (the cart) is pressed; without it the step is plain text
  onCartClick?: () => void;
}

/**
 * The progress line at the top of /booking, /qr-payment and /checkout: a numbered circle per step joined by thin lines.
 * The current step is cyan with a soft ring, done steps are green with a check, the rest are outlined.
 */
export default function BookingSteps({ current, onCartClick }: BookingStepsProps) {
  return (
    <ol className="flex items-center gap-1.5 md:gap-3" aria-label="Các bước đặt vé">
      {BOOKING_STEP_LABELS.map((label, index) => {
        const isDone = index < current;
        const isCurrent = index === current;
        const isCartStep = index === BOOKING_STEP.cart && onCartClick;
        const marker = (
          <>
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-display text-[13px] font-bold transition-colors',
                isDone && 'bg-emerald-500 text-white',
                isCurrent && 'bg-cyan-300 text-cs-navy ring-4 ring-cyan-300/20',
                !isDone && !isCurrent && 'border border-white/15 text-slate-400'
              )}
            >
              {isDone ? <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" /> : index + 1}
            </span>
            <span
              className={cn(
                'whitespace-nowrap text-[13px] md:text-sm',
                isCurrent ? 'font-bold text-white' : isDone ? 'font-semibold text-slate-300' : 'font-medium text-slate-400',
                // On a narrow phone only the current step keeps its name (all four names need about 440px)
                !isCurrent && 'hidden min-[480px]:inline'
              )}
            >
              {label}
            </span>
          </>
        );
        return (
          // Each step is as wide as its circle and name, and the free width goes to the lines between them, so a
          // name never runs into the next step's circle (equal-width steps were too narrow for "Thanh toán" on a phone)
          <li key={label} className="flex flex-auto items-center gap-1.5 md:gap-3" aria-current={isCurrent ? 'step' : undefined}>
            {isCartStep ? (
              <button
                type="button"
                onClick={onCartClick}
                className="-mx-2 flex min-h-[44px] items-center gap-2 rounded-lg px-2 transition-colors hover:bg-white/[0.05]"
              >
                {marker}
              </button>
            ) : (
              <span className="flex min-h-[44px] items-center gap-2">{marker}</span>
            )}
            {index < BOOKING_STEP_LABELS.length - 1 && (
              <span
                aria-hidden="true"
                className={cn('h-0.5 min-w-[8px] flex-1 rounded-full transition-colors', isDone ? 'bg-emerald-500/60' : 'bg-white/10')}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
