'use client';

import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import './globals.css';
import { fontVariables } from '@/lib/fonts';
import { HOME_BUTTON_FILM, HOME_BUTTON_QUIET } from '@/components/user/ui-kit';

// ==== LOCAL CLASSES (same as app/error.tsx; kept apart so this file needs nothing from a page that may be broken) ====
/** The red-tinted icon chip above the title */
const ERROR_ICON_CHIP = 'mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-red-400/25 bg-red-500/10 text-red-300';
/** The title: the site's page title type, centred */
const ERROR_TITLE = 'mt-5 font-display text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-[36px]';

// Shown when the root layout itself fails, so it brings its own <html> and <body> and cannot use the site layout; it
// imports the stylesheet and sets the site fonts itself (lib/fonts.ts). The inline navy and white keep it readable even
// if the stylesheet does not load.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Keeps the real cause in the browser console for support; the customer only sees the short sentence
    console.error(error);
  }, [error]);

  return (
    <html lang="vi" className={fontVariables}>
      <body className="bg-cs-navy font-sans text-white" style={{ backgroundColor: '#0B1430', color: '#ffffff' }}>
        <section className="flex min-h-[100dvh] items-center justify-center px-4 py-16">
          <div className="w-full max-w-lg text-center">
            <div className={ERROR_ICON_CHIP}>
              <AlertTriangle className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className={ERROR_TITLE}>Đã có lỗi xảy ra</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-300 sm:text-base">Trang này gặp sự cố khi hiển thị. Vui lòng thử lại.</p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <button type="button" onClick={() => reset()} className={`${HOME_BUTTON_FILM} px-6`}>
                Thử lại
              </button>
              {/* A plain link: a full page load rebuilds the broken layout from scratch */}
              <a href="/" className={`${HOME_BUTTON_QUIET} px-6`}>
                Về trang chủ
              </a>
            </div>
          </div>
        </section>
      </body>
    </html>
  );
}
