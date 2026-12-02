import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Thanh toán thành công',
  robots: { index: false, follow: false }
};

export default function SuccessPaymentLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
