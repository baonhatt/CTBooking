import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Kết quả thanh toán',
  robots: { index: false, follow: false }
};

export default function SuccessPaymentLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
