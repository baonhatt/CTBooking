'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import UserLayout from '@/layouts/UserLayout';

// If the jump to the result page has not happened after this long, a link is offered
const SLOW_REDIRECT_MS = 5000;

export default function SuccessPayment() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showLink, setShowLink] = useState(false);

  // Passes every query parameter on to /checkout, the result page
  const queryString = searchParams.toString();
  const target = `/checkout${queryString ? `?${queryString}` : ''}`;

  useEffect(() => {
    router.replace(target);
  }, [router, target]);

  useEffect(() => {
    const timer = setTimeout(() => setShowLink(true), SLOW_REDIRECT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <UserLayout hideFooter>
      <section className="flex min-h-screen items-center justify-center px-4 pb-10 pt-28">
        <div className="space-y-4 text-center">
          {/* The site's small loading ring (the same on /vr-booking and the loading screens) */}
          <div className="relative mx-auto h-10 w-10" aria-hidden="true">
            <div className="absolute inset-0 rounded-full border-2 border-cyan-400/20" />
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-cyan-400" />
          </div>
          <p className="text-lg text-white">Đang chuyển tới kết quả thanh toán...</p>
          {showLink && (
            <p className="text-sm text-slate-300">
              Nếu trang chưa tự chuyển,{' '}
              <Link href={target} className="inline-flex min-h-[44px] items-center text-cyan-300 underline hover:text-cyan-200">
                bấm vào đây
              </Link>
              .
            </p>
          )}
        </div>
      </section>
    </UserLayout>
  );
}
