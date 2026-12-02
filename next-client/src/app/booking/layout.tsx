import type { Metadata } from 'next';

import { siteConfig } from '@/config/site';

const SITE_URL = siteConfig.domain;

export const metadata: Metadata = {
  title: 'Đặt vé xem phim trực tuyến',
  description:
    'Đặt vé xem phim nhanh chóng tại Cinesphere. Chọn gói vé, chuyển khoản VietQR, nhận mã đặt vé qua email.',
  alternates: { canonical: `${SITE_URL}/booking` },
  openGraph: {
    title: 'Đặt vé xem phim | Cinesphere',
    description:
      'Đặt vé xem phim nhanh chóng tại Cinesphere. Chọn gói vé, chuyển khoản VietQR, nhận mã đặt vé qua email.',
    type: 'website',
    url: `${SITE_URL}/booking`,
    locale: 'vi_VN',
    siteName: 'Cinesphere',
    images: [{ url: '/og-default.jpg', width: 1200, height: 630, alt: 'Cinesphere - Đặt vé xem phim' }]
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Đặt vé xem phim | Cinesphere',
    description:
      'Đặt vé xem phim nhanh chóng tại Cinesphere. Chọn gói vé, chuyển khoản VietQR, nhận mã đặt vé qua email.',
    images: ['/og-default.jpg']
  }
};

export default function BookingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
