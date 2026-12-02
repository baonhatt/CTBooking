import type { Metadata } from 'next';
import { MaintenancePageClient } from './MaintenancePageClient';

export const metadata: Metadata = {
  title: 'Cinesphere đang bảo trì',
  description: 'Chúng tôi đang nâng cấp hệ thống, vui lòng quay lại sau ít phút.',
  robots: { index: false, follow: false }
};

// The maintenance screen at its own address (the gate in providers.tsx shows the same screen on any page)
export default function Maintenance() {
  return <MaintenancePageClient />;
}
