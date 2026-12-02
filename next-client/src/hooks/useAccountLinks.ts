'use client';
import { ReceiptText, UserCircle } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';

/**
 * The two parts of the account page the menus link to ("Đơn hàng của tôi", "Thông tin cá nhân"), opened by the hash
 * the page reads (app/account/page.tsx, readHash). Used by the account menu (UserMenu, also on phones) and the
 * slide-out phone menu (MobileMenu).
 */
const ACCOUNT_PAGE = '/account';

export const ACCOUNT_LINKS = [
  { label: 'Đơn hàng của tôi', hash: '#transaction', icon: ReceiptText },
  { label: 'Thông tin cá nhân', hash: '#profile', icon: UserCircle }
];

/**
 * Opens one part of the account page. On the account page already, only the hash changes: setting it fires
 * "hashchange", which the page listens to and switches the tab (a router push to the same page would change the
 * address without that event). From any other page the router opens the account page, which reads the hash on load.
 */
export function useOpenAccountPart() {
  const router = useRouter();
  const pathname = usePathname();
  return (hash: string) => {
    if (pathname === ACCOUNT_PAGE) {
      if (window.location.hash !== hash) window.location.hash = hash;
      return;
    }
    router.push(`${ACCOUNT_PAGE}${hash}`);
  };
}
