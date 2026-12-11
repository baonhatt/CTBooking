import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatVnd } from '@/lib/format';
import { ADMIN_CARD } from '@/components/admin/common/adminTokens';
import type { DashboardToday } from '@/lib/api/dashboard';
import { ChangeText, dayMonthLabel } from './revenueChange';
import { DASHBOARD_HINT } from './DashboardCard';

// ============================================================
// DASHBOARD: THE "HÔM NAY" CARDS (numbers used every day, not tied to the "Kỳ xem")
//   Doanh thu hôm nay · Đơn hôm nay · Việc cần xử lý · Vé sắp quá hạn
//   The revenue of the month is in the "Doanh thu" chart (Kỳ xem = Tháng), not here.
//   "Việc cần xử lý" is only shown to staff who may open that page; it opens /action-items.
//   "Vé sắp quá hạn" opens the orders list filtered on those tickets when the staff member may open it.
// ============================================================

/** The action items count as the sidebar alert gets it (null = no right to see them) */
export type ActionItemsCount = { total: number; unmatched: number; orders: number; emails: number } | null;

type TodayCardsProps = {
  today: DashboardToday | null;
  actionItems: ActionItemsCount;
  /** The staff member may see "Việc cần xử lý": its slot is kept (as a skeleton) while the count loads */
  showActionItems: boolean;
  isLoading: boolean;
  /** Where "Vé sắp quá hạn" leads, or null when the staff member may not open the orders list */
  expiringLink: string | null;
};

const CARD_CLASS = cn(ADMIN_CARD, 'min-w-0 p-4');
const CLICKABLE_CLASS =
  'text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40';
const LABEL_CLASS = 'text-sm font-medium text-slate-600';
const VALUE_CLASS = 'mt-1.5 text-xl font-bold tabular-nums text-slate-900 sm:text-2xl';
const HINT_CLASS = cn('mt-1', DASHBOARD_HINT);

/* ---------- Card shells ---------- */

function CardHead({ label, linkText, labelClassName }: { label: string; linkText?: string; labelClassName?: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className={cn(LABEL_CLASS, labelClassName)}>{label}</p>
      {linkText && <span className="shrink-0 text-xs font-semibold text-blue-600">{linkText}</span>}
    </div>
  );
}

function CardShell({ label, isLoading, children }: { label: string; isLoading: boolean; children: React.ReactNode }) {
  return (
    <div className={CARD_CLASS}>
      <CardHead label={label} />
      {isLoading ? <Skeleton className="mt-2 h-8 w-28 rounded-lg" /> : children}
    </div>
  );
}

/** A card that opens another screen */
function LinkCard({
  label,
  to,
  ariaLabel,
  className,
  labelClassName,
  linkText = 'Mở →',
  isLoading,
  children
}: {
  label: string;
  to: string;
  ariaLabel: string;
  className?: string;
  labelClassName?: string;
  linkText?: string;
  isLoading: boolean;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(to)} className={cn(CARD_CLASS, CLICKABLE_CLASS, className)} aria-label={ariaLabel}>
      <CardHead label={label} linkText={linkText} labelClassName={labelClassName} />
      {isLoading ? <Skeleton className="mt-2 h-8 w-16 rounded-lg" /> : children}
    </button>
  );
}

/* ---------- Revenue ---------- */

function RevenueTodayCard({ today, isLoading }: { today: DashboardToday | null; isLoading: boolean }) {
  const revenue = today?.revenue;
  return (
    <CardShell label="Doanh thu hôm nay" isLoading={isLoading}>
      {!revenue ? (
        <>
          <p className={cn(VALUE_CLASS, 'text-slate-300')}>—</p>
          <p className={HINT_CLASS}>Không có quyền xem doanh thu</p>
        </>
      ) : (
        <>
          <p className={VALUE_CLASS}>{formatVnd(revenue.today)}</p>
          <p className={HINT_CLASS}>
            <ChangeText current={revenue.today} previous={revenue.yesterday} /> so với hôm qua ({formatVnd(revenue.yesterday)})
          </p>
        </>
      )}
    </CardShell>
  );
}

/* ---------- Orders ---------- */

function OrdersTodayCard({ today, isLoading }: { today: DashboardToday | null; isLoading: boolean }) {
  const orders = today?.orders_today;
  return (
    <CardShell label="Đơn hôm nay" isLoading={isLoading}>
      <p className={VALUE_CLASS}>
        {orders?.paid ?? 0} <span className="text-sm font-semibold text-slate-500">đã thanh toán</span>
      </p>
      <p className={HINT_CLASS}>
        {orders?.pending ?? 0} đơn chờ thanh toán · {orders?.tickets ?? 0} vé
      </p>
    </CardShell>
  );
}

/* ---------- Action items ---------- */

function ActionItemsCard({ actionItems, isLoading }: { actionItems: NonNullable<ActionItemsCount>; isLoading: boolean }) {
  const hasWork = actionItems.total > 0;
  const parts = [
    actionItems.unmatched > 0 ? `${actionItems.unmatched} chuyển khoản chưa khớp` : '',
    actionItems.orders > 0 ? `${actionItems.orders} đơn chưa xác nhận` : '',
    actionItems.emails > 0 ? `${actionItems.emails} email lỗi` : ''
  ].filter(Boolean);
  return (
    <LinkCard
      label="Việc cần xử lý"
      to="/action-items"
      ariaLabel={`Việc cần xử lý: ${actionItems.total}. Bấm để mở danh sách.`}
      className={hasWork ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50' : undefined}
      labelClassName={hasWork ? 'text-amber-800' : undefined}
      isLoading={isLoading}
    >
      <p className={cn(VALUE_CLASS, hasWork ? 'text-amber-700' : 'text-emerald-600')}>{actionItems.total}</p>
      <p className={cn(HINT_CLASS, hasWork && 'text-amber-800')}>{hasWork ? parts.join(' · ') : 'Không có việc tồn'}</p>
    </LinkCard>
  );
}

/* ---------- Tickets about to expire ---------- */

function ExpiringNumbers({ today }: { today: DashboardToday | null }) {
  const expiring = today?.expiring_soon;
  if (!expiring || expiring.tickets === 0) {
    return (
      <>
        <p className={cn(VALUE_CLASS, 'text-slate-400')}>0</p>
        <p className={HINT_CLASS}>Không có vé đã trả tiền sắp hết hạn</p>
      </>
    );
  }
  const firstExpiry = expiring.first_expiry ? new Date(expiring.first_expiry) : null;
  return (
    <>
      <p className={VALUE_CLASS}>
        {expiring.tickets} <span className="text-sm font-semibold text-slate-500">vé · {expiring.orders} đơn</span>
      </p>
      <p className={HINT_CLASS}>Đã trả tiền, chưa soát{firstExpiry ? ` · sớm nhất hết hạn ${dayMonthLabel(firstExpiry)}` : ''}</p>
    </>
  );
}

function ExpiringTicketsCard({ today, isLoading, link }: { today: DashboardToday | null; isLoading: boolean; link: string | null }) {
  // No number of days before the first answer, so the label does not change from the default to the real one
  const days = today ? (today.expiring_soon?.days ?? 3) : null;
  // Same words as the orders filter it opens ("Vé sắp quá hạn (chưa dùng)"), not "hết hạn" (an unpaid order's state)
  const label = days === null ? 'Vé sắp quá hạn' : `Vé sắp quá hạn (${days} ngày)`;
  if (!link) {
    return (
      <CardShell label={label} isLoading={isLoading}>
        <ExpiringNumbers today={today} />
      </CardShell>
    );
  }
  return (
    <LinkCard label={label} to={link} ariaLabel={`${label}. Bấm để mở danh sách đơn.`} linkText="Xem đơn →" isLoading={isLoading}>
      <ExpiringNumbers today={today} />
    </LinkCard>
  );
}

/* ---------- The row ---------- */

export function TodayCards({ today, actionItems, showActionItems, isLoading, expiringLink }: TodayCardsProps) {
  // While the count loads the slot is reserved, so the row does not reflow from 3 to 4 cards when it arrives
  const isActionItemsPending = showActionItems && !actionItems && isLoading;
  const hasActionItemsSlot = Boolean(actionItems) || isActionItemsPending;
  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:gap-4', hasActionItemsSlot ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
      <RevenueTodayCard today={today} isLoading={isLoading} />
      <OrdersTodayCard today={today} isLoading={isLoading} />
      {actionItems && <ActionItemsCard actionItems={actionItems} isLoading={isLoading} />}
      {isActionItemsPending && <CardShell label="Việc cần xử lý" isLoading>{null}</CardShell>}
      <ExpiringTicketsCard today={today} isLoading={isLoading} link={expiringLink} />
    </div>
  );
}
