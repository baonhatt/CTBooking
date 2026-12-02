import type { Metadata } from 'next';

export const metadata: Metadata = {
  // /account opens on the orders; #profile is set in the browser (the server never sees the hash)
  title: 'Đơn hàng của tôi',
  robots: { index: false, follow: false }
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
