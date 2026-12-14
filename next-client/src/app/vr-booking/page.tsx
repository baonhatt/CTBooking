'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export default function VRBookingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    router.replace(`/booking?${searchParams.toString()}`);
  }, [router, searchParams]);

  // A quick hop to /booking: the site's navy and its small loading ring, without the header
  return (
    <div className="flex min-h-screen items-center justify-center bg-cs-navy px-4 text-white">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="relative h-10 w-10" aria-hidden="true">
          <div className="absolute inset-0 rounded-full border-2 border-cyan-400/20" />
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-cyan-400" />
        </div>
        <div className="text-sm text-slate-300">Đang chuyển hướng đến trang đặt vé...</div>
      </div>
    </div>
  );
}
