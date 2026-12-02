import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Xác nhận thanh toán',
  robots: { index: false, follow: false }
};

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
