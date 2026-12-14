'use client';
import type { ReactNode } from 'react';
import { Ticket, UserCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AUTH_DIALOG_CLASS } from '@/components/constants';
import { cn } from '@/lib/utils';

// The frame of the login, register, forgot-password and OTP dialogs: a phone gets a bottom sheet with the form only; from
// the md breakpoint up the dialog has two columns, a brand panel on the left and the form on the right.

// What an account gives the customer (shown in the brand panel)
const ACCOUNT_BENEFITS = [
  { icon: Ticket, text: 'Xem lại vé và mã đặt vé đã mua bất cứ lúc nào' },
  { icon: UserCheck, text: 'Điền sẵn thông tin khi đặt vé' }
];

interface AuthDialogShellProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  // Text over the picture in the brand panel
  asideTitle: string;
  asideText: string;
  // The account benefits under the text (not for forgot password: the customer already has an account)
  showBenefits?: boolean;
  // The OTP dialog opens on top of the login dialog, so it sits one layer higher
  layerClass?: string;
  children: ReactNode;
}

// ---------------------------------------------------------------------------------------------------------------
// BRAND PANEL (LEFT COLUMN, HIDDEN ON A PHONE)
// ---------------------------------------------------------------------------------------------------------------
export function AuthAside({
  asideTitle,
  asideText,
  showBenefits = true
}: {
  asideTitle: string;
  asideText: string;
  showBenefits?: boolean;
}) {
  return (
    // Navy family of the site: the deep band colour, the picture kept faint under a navy fade and one soft cyan glow at
    // the top as a plain CSS gradient (no blur, light on weak phones)
    <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-white/10 bg-cs-deep p-8 md:flex">
      <img src="/images/1.webp" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-25" />
      <div className="absolute inset-0 bg-gradient-to-t from-cs-deep via-cs-deep/80 to-cs-navy/40" />
      <div className="absolute inset-0 bg-[radial-gradient(70%_50%_at_0%_0%,rgba(34,211,238,0.14),transparent_70%)]" />

      <img src="/logo.svg" alt="Cinesphere" className="relative h-10 w-auto self-start" />

      <div className="relative space-y-5">
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.01em] text-white">{asideTitle}</h2>
          <p className="text-sm leading-relaxed text-slate-300">{asideText}</p>
        </div>
        {showBenefits && (
          <ul className="space-y-3">
            {ACCOUNT_BENEFITS.map((benefit) => (
              <li key={benefit.text} className="flex items-center gap-3 text-sm text-slate-200">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-cyan-300">
                  <benefit.icon className="h-4 w-4" />
                </span>
                {benefit.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// DIALOG FRAME
// ---------------------------------------------------------------------------------------------------------------
export function AuthDialogShell({
  isOpen,
  onOpenChange,
  title,
  description,
  asideTitle,
  asideText,
  showBenefits = true,
  layerClass = 'z-[9999]',
  children
}: AuthDialogShellProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          // The dialog's own navy panel, border and shadow show; only the padding moves into the columns
          'gap-0 overflow-hidden p-0 sm:max-w-[820px]',
          layerClass,
          AUTH_DIALOG_CLASS
        )}
      >
        <div className="grid max-h-[inherit] overflow-y-auto md:grid-cols-[5fr_6fr]">
          <AuthAside asideTitle={asideTitle} asideText={asideText} showBenefits={showBenefits} />

          <div className="relative px-5 pb-6 pt-3 sm:px-8 sm:py-8">
            {/* Grip of the bottom sheet on a phone */}
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" aria-hidden="true" />

            <div className="mb-5 flex flex-col items-center gap-3 md:items-start">
              <img src="/icon.svg" alt="" aria-hidden="true" className="h-12 w-12 md:hidden" />
              <div className="space-y-1 text-center md:text-left">
                <DialogTitle className="text-xl sm:text-2xl">{title}</DialogTitle>
                <DialogDescription>{description}</DialogDescription>
              </div>
            </div>

            <div className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300">{children}</div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
