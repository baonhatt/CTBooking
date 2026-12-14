import { Suspense } from 'react';
import Link from 'next/link';
import { Film, Newspaper, Ticket } from 'lucide-react';
import UserLayout from '@/layouts/UserLayout';
import { DocumentTitle } from '@/components/DocumentTitle';
import { HOME_BUTTON_FILM, HOME_BUTTON_QUIET, HOME_EYEBROW, PAGE_BOTTOM, PAGE_TOP } from '@/components/user/ui-kit';

// Where a lost visitor can go next
const SUGGESTIONS = [
  { href: '/#films', label: 'Phim đang chiếu', icon: Film },
  { href: '/#promotions', label: 'Giá vé', icon: Ticket },
  { href: '/bai-viet', label: 'Tin tức', icon: Newspaper }
];

// ==== LOCAL CLASSES (system screens only, so they stay here rather than in ui-kit.ts) ====
/** One soft cyan light behind the number: a plain gradient (no blur), so it costs nothing on weak phones */
const PAGE_GLOW = 'bg-[radial-gradient(45%_40%_at_50%_30%,rgba(34,211,238,0.10),transparent_70%)]';
/** The big number: calm white display type; the middle "0" carries the cyan accent */
const NUMBER_404 = 'font-display text-[88px] font-bold leading-none tracking-[-0.04em] text-white sm:text-[128px]';
/** A "Có thể bạn đang tìm" link: a quiet flat card, 48 px tall (touch) */
const SUGGESTION_LINK =
  'flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/10 bg-cs-flat px-3 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-300/40 hover:text-white';

export default function NotFound() {
  return (
    // The header reads the address, so it sits in a Suspense boundary like the other pages
    <Suspense fallback={null}>
      {/* A not-found page cannot export metadata: without this the tab shows the site's default title */}
      <DocumentTitle title="Không tìm thấy trang | Cinesphere" />
      <UserLayout>
        <section className={`flex min-h-[80vh] items-center justify-center px-4 ${PAGE_TOP} ${PAGE_BOTTOM} ${PAGE_GLOW}`}>
          <div className="w-full max-w-xl text-center">
            <h1 className={NUMBER_404}>
              4<span className="text-cyan-300">0</span>4
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-300 sm:text-base">
              Trang bạn tìm không tồn tại hoặc đã được di chuyển.
            </p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/" className={`${HOME_BUTTON_FILM} px-6`}>
                Về trang chủ
              </Link>
              <Link href="/booking" className={`${HOME_BUTTON_QUIET} px-6`}>
                Đặt vé
              </Link>
            </div>

            <div className="mt-12 border-t border-white/10 pt-8">
              <p className={`${HOME_EYEBROW} mb-4 justify-center text-cyan-300`}>Có thể bạn đang tìm</p>
              <ul className="grid gap-3 sm:grid-cols-3">
                {SUGGESTIONS.map((suggestion) => (
                  <li key={suggestion.href}>
                    <Link href={suggestion.href} className={SUGGESTION_LINK}>
                      <suggestion.icon className="h-4 w-4 shrink-0 text-cyan-300" />
                      {suggestion.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </UserLayout>
    </Suspense>
  );
}
