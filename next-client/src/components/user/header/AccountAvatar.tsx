'use client';

import { cn } from '@/lib/utils';

/**
 * The signed-in customer in the header. It follows the navy pill of the cart and branch buttons:
 * - HEADER_PILL: the shared header button (32px tall on phones, 40px from sm), used by the cart, branch, menu, account
 *   and login buttons. Its invisible ::before ring adds 6px on every side, so the tap area is at least 44px while the
 *   phone bar stays 56px tall;
 * - AccountAvatar: the first letter of the given name on a quiet cyan circle (no gradient, glow or status dot);
 * - givenName: the name shown beside it on desktop.
 * A signed-out visitor sees a "Đăng nhập" pill with a person icon instead, so the two states cannot be confused.
 */
export const HEADER_PILL =
  "relative inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] text-xs font-semibold text-slate-200 transition-colors duration-200 before:absolute before:-inset-1.5 before:content-[''] hover:border-white/20 hover:bg-white/[0.1] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40 lg:text-[13px] touch-manipulation select-none active:scale-95";

/** The last word of a Vietnamese name is the given name: "Nguyễn Thị Lan" -> "Lan" */
export function givenName(userName?: string | null): string {
  const words = String(userName || '').trim().split(/\s+/).filter(Boolean);
  return words[words.length - 1] || '';
}

export function nameInitial(userName?: string | null): string {
  return (givenName(userName)[0] || '?').toLocaleUpperCase('vi-VN');
}

export default function AccountAvatar({ userName, size = 'md' }: { userName?: string | null; size?: 'xs' | 'sm' | 'md' }) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-cyan-300/15 font-bold text-cyan-200 ring-1 ring-cyan-300/30',
        size === 'xs' && 'h-6 w-6 text-[11px]',
        size === 'sm' && 'h-8 w-8 text-sm',
        size === 'md' && 'h-10 w-10 text-base'
      )}
      aria-hidden="true"
    >
      {nameInitial(userName)}
    </span>
  );
}
