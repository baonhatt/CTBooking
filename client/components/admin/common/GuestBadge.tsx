import { UserX } from 'lucide-react';
import { cn } from '@/lib/utils';

// The one look for "this order has no account" (guest checkout, "khách vãng lai"): on the order detail and on the ticket
// check screen. Amber so staff see it at a glance: a guest cannot sign in to see the ticket, they only have the e-mail.
// The test for a guest is the same everywhere: the order's customer has no sign-in e-mail (account).

// sm: the smaller one for a table row (the order list), the same colours and words
const SIZE_CLASSES = {
  md: { badge: 'gap-1 px-2 py-0.5 text-xs', icon: 'h-3.5 w-3.5' },
  sm: { badge: 'gap-0.5 px-1.5 py-0 text-[11px]', icon: 'h-3 w-3' }
};

export function GuestBadge({ className, size = 'md' }: { className?: string; size?: 'md' | 'sm' }) {
  const sizeClasses = SIZE_CLASSES[size];
  return (
    <span
      title="Khách đặt không cần tài khoản: chỉ có vé qua email, không đăng nhập được"
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 font-semibold text-amber-800',
        sizeClasses.badge,
        className
      )}
    >
      <UserX className={sizeClasses.icon} aria-hidden="true" />
      Khách vãng lai
    </span>
  );
}
