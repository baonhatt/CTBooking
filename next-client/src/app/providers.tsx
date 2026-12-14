'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import React, { useEffect, useState } from 'react';
import { checkCustomerSession, clearCustomerProfile, hasStoredProfile, removeLegacyTokens } from '@/lib/customer-session';
import { MaintenanceGate } from '@/components/MaintenanceGate';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useContactMenuButtonCount, useFloatingButtonCount } from '@/components/user/FloatingActions';

// ==== TOASTS ====
// One look for every toast (approved 11/12): a solid dark panel, white title, slate description; the type's colour is
// only in the small round icon. One toast at a time. Computers: bottom right. Phones: top centre, just under the fixed
// header (56 px tall below the sm breakpoint).
const PHONE_QUERY = '(max-width: 639px)';
const PHONE_HEADER_PX = 56;
// Computers: 24px from the corner. Where the round floating buttons are shown (FloatingActions, home page: back-to-top
// over contact, 44px each, 12px apart, 24px from the corner), the toast sits 16px above their stack instead
const DESKTOP_EDGE_PX = 24;
const FLOATING_BUTTON_PX = 44;
const FLOATING_GAP_PX = 12;
const ABOVE_FLOATING_PX = 16;

function desktopToastBottom(floatingButtonCount: number): number {
  if (floatingButtonCount === 0) return DESKTOP_EDGE_PX;
  const stackHeight = floatingButtonCount * FLOATING_BUTTON_PX + (floatingButtonCount - 1) * FLOATING_GAP_PX;
  return DESKTOP_EDGE_PX + stackHeight + ABOVE_FLOATING_PX;
}
// sonner 1.7 takes one duration for every type (no per-type setting), so the call sites keep theirs and the rest get a
// middle value between the wanted ~3 s for success and ~6 s for errors
const TOAST_DURATION_MS = 4500;

/** Phone or computer, decided on the client after the first render, so the server and the first client render match */
function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY);
    const update = () => setIsPhone(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return isPhone;
}

function ToastIcon({ className, children }: React.PropsWithChildren<{ className: string }>) {
  return <span className={cn('flex h-8 w-8 items-center justify-center rounded-full', className)}>{children}</span>;
}

const TOAST_ICONS = {
  success: (
    <ToastIcon className="bg-emerald-500/15 text-emerald-400">
      <Check className="h-4 w-4" strokeWidth={3} />
    </ToastIcon>
  ),
  error: (
    <ToastIcon className="bg-red-500/15 text-red-400">
      <X className="h-4 w-4" strokeWidth={3} />
    </ToastIcon>
  ),
  info: (
    <ToastIcon className="bg-sky-500/15 text-sky-400">
      <Info className="h-4 w-4" strokeWidth={2.5} />
    </ToastIcon>
  ),
  warning: (
    <ToastIcon className="bg-amber-500/15 text-amber-400">
      <AlertTriangle className="h-4 w-4" strokeWidth={2.5} />
    </ToastIcon>
  ),
  close: <X className="h-4 w-4" />
};

// sonner's own sheet styles the close button with long attribute selectors, so those few classes need "!" to win
const TOAST_CLASS_NAMES = {
  toast:
    'flex w-full items-start gap-3 rounded-xl border border-white/10 bg-cs-toast py-3.5 pl-4 pr-12 text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)]',
  icon: '!m-0 !h-8 !w-8 shrink-0',
  content: 'min-w-0 flex-1 self-center',
  title: 'text-sm font-semibold leading-snug text-white',
  description: 'mt-0.5 text-[13px] leading-snug text-slate-300',
  actionButton:
    'mt-0.5 shrink-0 self-center rounded-lg px-2 py-1.5 text-sm font-semibold text-cyan-300 transition-colors hover:bg-white/[0.06] hover:text-cyan-200',
  cancelButton:
    'mt-0.5 shrink-0 self-center rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/[0.06]',
  closeButton:
    '!left-auto !right-1 !top-1 !h-11 !w-11 !transform-none !rounded-full !border-0 !bg-transparent !text-slate-400 hover:!bg-white/[0.06] hover:!text-white'
};

function SiteToaster() {
  const isPhone = useIsPhone();
  // The open contact menu's buttons stack on top of the round ones, so the toast goes above them too
  const desktopBottom = desktopToastBottom(useFloatingButtonCount() + useContactMenuButtonCount());
  return (
    <Toaster
      position={isPhone ? 'top-center' : 'bottom-right'}
      theme="dark"
      expand={false}
      richColors={false}
      visibleToasts={1}
      closeButton
      duration={TOAST_DURATION_MS}
      offset={isPhone ? { top: PHONE_HEADER_PX + 8 } : { bottom: desktopBottom, right: DESKTOP_EDGE_PX }}
      mobileOffset={{ top: PHONE_HEADER_PX + 8, left: 12, right: 12 }}
      icons={TOAST_ICONS}
      toastOptions={{ unstyled: true, classNames: TOAST_CLASS_NAMES }}
    />
  );
}

export default function Providers({ children }: React.PropsWithChildren) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 60 * 5,
            gcTime: 1000 * 60 * 30,
            refetchOnWindowFocus: false
          }
        }
      })
  );

  // Member-only packages are only sent to signed-in customers. The home page is drawn for visitors, so a signed-in
  // customer reloads the package lists once on arrival, and everybody reloads them after signing in or out.
  useEffect(() => {
    const reloadPackageLists = () => {
      queryClient.invalidateQueries({ queryKey: ['activeTickets'] });
      queryClient.invalidateQueries({ queryKey: ['vrPackages'] });
    };
    // Token copies kept by the old login are removed. A saved profile is checked once against the API: a session that
    // ended while the site was closed signs the header out; a valid one reloads the lists with member-only packages.
    removeLegacyTokens();
    if (hasStoredProfile()) {
      checkCustomerSession().then((sessionState) => {
        if (sessionState === 'invalid') {
          clearCustomerProfile();
          window.dispatchEvent(new Event('user-auth-changed'));
        } else if (sessionState === 'valid') {
          reloadPackageLists();
        }
      });
    }
    window.addEventListener('user-auth-changed', reloadPackageLists);
    return () => window.removeEventListener('user-auth-changed', reloadPackageLists);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <TooltipProvider>
        <SiteToaster />
        {/* Under maintenance the gate shows the maintenance page instead of the site (C11) */}
        <MaintenanceGate>{children as any}</MaintenanceGate>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
