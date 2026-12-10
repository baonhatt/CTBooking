import React from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ADMIN_CARD } from '@/components/admin/common/adminTokens';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

// ============================================================
// DASHBOARD: THE CARD EVERY PART SITS IN
//   White, one title style, at most one (i) per card, controls (tabs) at the right of the title.
//   Also the label and number styles the parts share, so every card reads the same way.
// ============================================================

/** A small label above a number ("Đã trả", "Tỷ lệ vé đã dùng") */
export const DASHBOARD_LABEL = 'text-sm font-medium text-slate-500';
/** A big number */
export const DASHBOARD_VALUE = 'text-2xl font-bold tabular-nums text-slate-900';
/** A line of explanation under a number */
export const DASHBOARD_HINT = 'text-xs leading-snug text-slate-500';

function InfoTip({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={text} className="rounded text-slate-400 transition-colors hover:text-slate-600">
            <Info className="h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[260px] text-xs font-normal">
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

type DashboardCardProps = {
  title: string;
  /** The one explanation of the card, behind an (i) */
  info?: string;
  /** At the right of the title: tabs or a link */
  actions?: React.ReactNode;
  /** Dims the content while newer numbers load */
  isRefreshing?: boolean;
  className?: string;
  children: React.ReactNode;
};

export function DashboardCard({ title, info, actions, isRefreshing = false, className, children }: DashboardCardProps) {
  return (
    <section className={cn(ADMIN_CARD, 'min-w-0 p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-1.5 text-base font-semibold text-slate-900">
          <span className="truncate">{title}</span>
          {info && <InfoTip text={info} />}
        </h2>
        {actions}
      </div>
      <div className={cn('mt-4 transition-opacity', isRefreshing && 'opacity-60')}>{children}</div>
    </section>
  );
}
