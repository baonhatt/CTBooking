'use client';

import { useEffect } from 'react';
import Link from 'next/link';

// Shown in place of a page that failed while rendering; the root layout around it still works.
// Same look as not-found; no header here, since the failing part may be the header itself.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Keeps the real cause in the browser console for support; the customer only sees the short sentence
    console.error(error);
  }, [error]);

  return (
    <section className="flex min-h-[80vh] items-center justify-center bg-[#050915] px-4 py-16">
      <div className="w-full max-w-lg text-center">
        <h1 className="bg-gradient-to-r from-blue-400 via-purple-400 to-pink-400 bg-clip-text text-4xl font-extrabold text-transparent sm:text-5xl">
          Đã có lỗi xảy ra
        </h1>
        <p className="mt-3 text-gray-300">Trang này gặp sự cố khi hiển thị. Vui lòng thử lại.</p>

        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-gradient-to-r from-blue-500 to-purple-500 px-6 font-semibold text-white transition-colors hover:from-blue-600 hover:to-purple-600"
          >
            Thử lại
          </button>
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center rounded-lg border border-white/30 px-6 font-semibold text-white transition-colors hover:bg-white/10"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </section>
  );
}
