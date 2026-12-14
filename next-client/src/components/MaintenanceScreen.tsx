'use client';
import { Loader2, Mail, Phone, RefreshCw, Wrench } from 'lucide-react';
import { DEFAULT_CONTACT_EMAIL, DEFAULT_HOTLINE } from '@/lib/branch-hotline';
import { HOME_BUTTON_FILM, HOME_CARD } from '@/components/user/ui-kit';

/*
 * The page a customer sees while the site is under maintenance (C11): the site's navy look (design "Mẫu 1"), the logo,
 * one short sentence, how to reach us and a "Thử lại" button. The API is closed meanwhile, so the contact details are the
 * site-wide ones (a branch's own number cannot be read). Shown by MaintenanceGate, and by the /maintenance page.
 */

// ==== LOCAL CLASSES (system screens only, so they stay here rather than in ui-kit.ts) ====
/** One soft cyan light at the top: a plain gradient (no blur), so it costs nothing on weak phones */
const PAGE_GLOW = 'bg-[radial-gradient(60%_45%_at_50%_0%,rgba(34,211,238,0.10),transparent_70%)]';
/** The wrench chip above the title */
const ICON_CHIP = 'mx-auto mt-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-400/10 text-cyan-300';
/** A hotline / email link: cyan, 44 px tall (touch) */
const CONTACT_LINK = 'inline-flex min-h-[44px] items-center gap-2 font-semibold text-cyan-300 transition-colors hover:text-cyan-200';

interface MaintenanceScreenProps {
  /** "Thử lại": ask again now */
  onRetry: () => void;
  /** A check is running (the button shows it) */
  checking?: boolean;
  /** The customer was paying by transfer when the site closed: their money is still recorded */
  paymentInProgress?: boolean;
}

export function MaintenanceScreen({ onRetry, checking = false, paymentInProgress = false }: MaintenanceScreenProps) {
  return (
    <main className={`flex min-h-[100dvh] items-center justify-center bg-cs-navy px-4 py-10 text-white ${PAGE_GLOW}`}>
      <section className={`${HOME_CARD} w-full max-w-xl p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.45)] sm:p-10`}>
        <img src="/logo.svg" width={72} height={72} alt="Cinesphere" className="mx-auto h-14 w-auto sm:h-16" />

        <div className={ICON_CHIP}>
          <Wrench className="h-7 w-7" aria-hidden="true" />
        </div>

        <h1 className="mt-5 font-display text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-[34px]">
          Cinesphere đang bảo trì
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-slate-300 sm:text-base">
          Chúng tôi đang nâng cấp hệ thống, vui lòng quay lại sau ít phút.
        </p>

        {paymentInProgress && (
          <p className="mt-5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm leading-relaxed text-amber-100">
            Nếu bạn đã chuyển khoản, tiền vẫn được ghi nhận; vé sẽ được gửi qua email khi hệ thống hoạt động lại.
          </p>
        )}

        <button type="button" onClick={onRetry} disabled={checking} className={`${HOME_BUTTON_FILM} mt-7 px-7 text-sm`}>
          {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {checking ? 'Đang kiểm tra...' : 'Thử lại'}
        </button>
        <p className="mt-3 text-xs text-slate-400">Trang tự kiểm tra lại mỗi phút và mở lại khi hệ thống sẵn sàng.</p>

        <div className="mt-8 space-y-2 border-t border-white/10 pt-6 text-sm">
          <p className="text-slate-400">Cần hỗ trợ? Liên hệ</p>
          <div className="flex flex-col items-center justify-center gap-1 sm:flex-row sm:gap-6">
            <a href={`tel:${DEFAULT_HOTLINE.replace(/[^0-9+]/g, '')}`} className={CONTACT_LINK}>
              <Phone className="h-4 w-4" />
              {DEFAULT_HOTLINE}
            </a>
            <a href={`mailto:${DEFAULT_CONTACT_EMAIL}`} className={`${CONTACT_LINK} break-all`}>
              <Mail className="h-4 w-4 shrink-0" />
              {DEFAULT_CONTACT_EMAIL}
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
