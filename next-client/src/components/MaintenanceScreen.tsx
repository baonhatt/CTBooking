'use client';
import { Loader2, Mail, Phone, RefreshCw, Wrench } from 'lucide-react';
import { DEFAULT_CONTACT_EMAIL, DEFAULT_HOTLINE } from '@/lib/branch-hotline';

/*
 * The page a customer sees while the site is under maintenance (C11): the site's dark look, the logo, one short
 * sentence, how to reach us and a "Thử lại" button. The API is closed meanwhile, so the contact details are the
 * site-wide ones (a branch's own number cannot be read). Shown by MaintenanceGate, and by the /maintenance page.
 */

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
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#050915] px-4 py-10 text-white">
      {/* Soft background lights, as on the rest of the site */}
      <div className="pointer-events-none absolute left-1/4 top-1/4 h-72 w-72 rounded-full bg-blue-500/10 blur-3xl sm:h-96 sm:w-96" />
      <div className="pointer-events-none absolute bottom-1/4 right-1/4 h-72 w-72 rounded-full bg-purple-500/10 blur-3xl sm:h-96 sm:w-96" />

      <section className="relative z-10 w-full max-w-xl rounded-3xl border border-white/15 bg-[#0f1a33]/90 p-6 text-center shadow-2xl sm:p-10">
        <img
          src="/logo.svg"
          width={72}
          height={72}
          alt="Cinesphere"
          className="mx-auto h-14 w-auto drop-shadow-[0_0_20px_rgba(59,130,246,0.5)] sm:h-16"
        />

        <div className="mx-auto mt-6 flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-tr from-blue-500/20 to-purple-500/20">
          <Wrench className="h-8 w-8 text-cyan-300" />
        </div>

        <h1 className="mt-5 bg-gradient-to-r from-blue-400 via-purple-400 to-pink-400 bg-clip-text text-3xl font-extrabold text-transparent sm:text-4xl">
          Cinesphere đang bảo trì
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-300 sm:text-lg">
          Chúng tôi đang nâng cấp hệ thống, vui lòng quay lại sau ít phút.
        </p>

        {paymentInProgress && (
          <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-100">
            Nếu bạn đã chuyển khoản, tiền vẫn được ghi nhận; vé sẽ được gửi qua email khi hệ thống hoạt động lại.
          </p>
        )}

        <button
          type="button"
          onClick={onRetry}
          disabled={checking}
          className="mt-7 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 px-7 text-sm font-bold text-white shadow-lg transition hover:brightness-110 disabled:opacity-70"
        >
          {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {checking ? 'Đang kiểm tra...' : 'Thử lại'}
        </button>
        <p className="mt-3 text-xs text-slate-500">Trang tự kiểm tra lại mỗi phút và mở lại khi hệ thống sẵn sàng.</p>

        <div className="mt-8 space-y-2 border-t border-white/10 pt-6 text-sm">
          <p className="text-slate-400">Cần hỗ trợ? Liên hệ</p>
          <div className="flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-6">
            <a
              href={`tel:${DEFAULT_HOTLINE.replace(/[^0-9+]/g, '')}`}
              className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <Phone className="h-4 w-4" />
              {DEFAULT_HOTLINE}
            </a>
            <a
              href={`mailto:${DEFAULT_CONTACT_EMAIL}`}
              className="inline-flex min-h-[44px] items-center gap-2 break-all font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <Mail className="h-4 w-4 shrink-0" />
              {DEFAULT_CONTACT_EMAIL}
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
