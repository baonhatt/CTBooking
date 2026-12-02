import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Cinesphere đang bảo trì',
  robots: { index: false, follow: false }
};

export default function MaintenanceLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
