'use client';

import { useEffect } from 'react';
import './globals.css';
import { fontVariables } from '@/lib/fonts';

// Shown when the root layout itself fails, so it brings its own <html> and <body> and cannot use the site layout; it
// sets the site font itself (lib/fonts.ts). The inline colours keep it readable even if the stylesheet does not load.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Keeps the real cause in the browser console for support; the customer only sees the short sentence
    console.error(error);
  }, [error]);

  return (
    <html lang="vi" className={fontVariables}>
      <body className="bg-[#050915] font-sans text-white" style={{ backgroundColor: '#050915', color: '#ffffff' }}>
        <section className="flex min-h-screen items-center justify-center px-4 py-16">
          <div className="w-full max-w-lg text-center">
            <h1 className="text-4xl font-extrabold sm:text-5xl">Đã có lỗi xảy ra</h1>
            <p className="mt-3 text-gray-300">Trang này gặp sự cố khi hiển thị. Vui lòng thử lại.</p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => reset()}
                className="inline-flex h-11 items-center justify-center rounded-lg bg-gradient-to-r from-blue-500 to-purple-500 px-6 font-semibold text-white transition-colors hover:from-blue-600 hover:to-purple-600"
              >
                Thử lại
              </button>
              {/* A plain link: a full page load rebuilds the broken layout from scratch */}
              <a
                href="/"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-white/30 px-6 font-semibold text-white transition-colors hover:bg-white/10"
              >
                Về trang chủ
              </a>
            </div>
          </div>
        </section>
      </body>
    </html>
  );
}
