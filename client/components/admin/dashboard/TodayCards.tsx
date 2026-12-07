import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { formatVnd } from '@/lib/format';
import type { DashboardToday } from '@/lib/api';
import { ChangeText, dayMonthLabel, dayRangeLabel } from './revenueChange';

// ============================================================
// DASHBOARD: THE CARDS AT THE TOP (numbers used every day)
//   Doanh thu hôm nay · Doanh thu tháng này · Đơn hôm nay · Việc cần xử lý · Vé sắp hết hạn
//   "Việc cần xử lý" is only shown to staff who may open that page; it opens /action-items.
// ============================================================

/** The action items count as the sidebar alert gets it (null = no right to see them) */
export type ActionItemsCount = { total: number; unmatched: number; orders: number; emails: number } | null;

type TodayCardsProps = {
  today: DashboardToday | null;
  actionItems: ActionItemsCount;
  isLoading: boolean;
};

const CARD_CLASS = 'min-w-0 rounded-xl border bg-white p-4 shadow-sm';
const LABEL_CLASS = 'text-[11px] font-bold uppercase tracking-wide text-slate-500';
const VALUE_CLASS = 'mt-1.5 text-xl font-bold tabular-nums text-slate-900 sm:text-2xl';
const HINT_CLASS = 'mt-1 text-xs leading-snug text-slate-500';

function CardShell({
  label,
  children,
  isLoading,
  className = 'border-slate-200',
  labelClassName = LABEL_CLASS,
  extra
}: {
  label: string;
  children: React.ReactNode;
  isLoading: boolean;
  className?: string;
  labelClassName?: string;
  extra?: React.ReactNode;
}) {
  return (
    <div className={`${CARD_CLASS} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={labelClassName}>{label}</p>
        {extra}
      </div>
      {isLoading ? <Skeleton className="mt-2 h-8 w-28 rounded-lg" /> : children}
    </div>
  );
}

/* ---------- Revenue ---------- */

function NoRevenueRight() {
  return (
    <>
      <p className={`${VALUE_CLASS} text-slate-300`}>—</p>
      <p className={HINT_CLASS}>Không có quyền xem doanh thu</p>
    </>
  );
}

function RevenueTodayCard({ today, isLoading }: { today: DashboardToday | null; isLoading: boolean }) {
  const revenue = today?.revenue;
  return (
    <CardShell label="Doanh thu hôm nay" isLoading={isLoading}>
      {!revenue ? (
        <NoRevenueRight />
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

function RevenueMonthCard({ today, isLoading }: { today: DashboardToday | null; isLoading: boolean }) {
  const revenue = today?.revenue;
  const monthNumber = today ? Number(today.date.slice(5, 7)) : null;
  return (
    <CardShell label={monthNumber ? `Doanh thu tháng ${monthNumber}` : 'Doanh thu tháng này'} isLoading={isLoading}>
      {!revenue ? (
        <NoRevenueRight />
      ) : (
        <>
          <p className={VALUE_CLASS}>{formatVnd(revenue.month)}</p>
          <p className={HINT_CLASS} title={`Cùng kỳ tháng trước: ${formatVnd(revenue.previous_month)}`}>
            <ChangeText current={revenue.month} previous={revenue.previous_month} /> so với{' '}
            {dayRangeLabel(revenue.previous_month_from, revenue.previous_month_to)}
          </p>
        </>
      )}
    </CardShell>
  );
}

/* ---------- Orders and tickets ---------- */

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

function ActionItemsCard({ actionItems, isLoading }: { actionItems: NonNullable<ActionItemsCount>; isLoading: boolean }) {
  const navigate = useNavigate();
  const hasWork = actionItems.total > 0;
  const parts = [
    actionItems.unmatched > 0 ? `${actionItems.unmatched} chuyển khoản chưa khớp` : '',
    actionItems.orders > 0 ? `${actionItems.orders} đơn chưa xác nhận` : '',
    actionItems.emails > 0 ? `${actionItems.emails} email lỗi` : ''
  ].filter(Boolean);
  return (
    <button
      type="button"
      onClick={() => navigate('/action-items')}
      className={`${CARD_CLASS} text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
        hasWork ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50' : 'border-slate-200 hover:bg-slate-50'
      }`}
      aria-label={`Việc cần xử lý: ${actionItems.total}. Bấm để mở danh sách.`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`${LABEL_CLASS} ${hasWork ? 'text-amber-700' : ''}`}>Việc cần xử lý</p>
        <span className={`text-[11px] font-bold ${hasWork ? 'text-amber-700' : 'text-blue-600'}`}>Mở →</span>
      </div>
      {isLoading ? (
        <Skeleton className="mt-2 h-8 w-16 rounded-lg" />
      ) : (
        <>
          <p className={`${VALUE_CLASS} ${hasWork ? 'text-amber-700' : 'text-emerald-600'}`}>{actionItems.total}</p>
          <p className={`${HINT_CLASS} ${hasWork ? 'text-amber-800' : ''}`}>{hasWork ? parts.join(' · ') : 'Không có việc tồn'}</p>
        </>
      )}
    </button>
  );
}

function ExpiringTicketsCard({ today, isLoading }: { today: DashboardToday | null; isLoading: boolean }) {
  const expiring = today?.expiring_soon;
  const days = expiring?.days ?? 3;
  const firstExpiry = expiring?.first_expiry ? new Date(expiring.first_expiry) : null;
  return (
    <CardShell label={`Vé sắp hết hạn (${days} ngày)`} isLoading={isLoading}>
      {!expiring || expiring.tickets === 0 ? (
        <>
          <p className={`${VALUE_CLASS} text-slate-400`}>0</p>
          <p className={HINT_CLASS}>Không có vé đã trả tiền sắp hết hạn</p>
        </>
      ) : (
        <>
          <p className={VALUE_CLASS}>
            {expiring.tickets} <span className="text-sm font-semibold text-slate-500">vé · {expiring.orders} đơn</span>
          </p>
          <p className={HINT_CLASS}>
            Đã trả tiền, chưa soát{firstExpiry ? ` · sớm nhất hết hạn ${dayMonthLabel(firstExpiry)}` : ''}
          </p>
        </>
      )}
    </CardShell>
  );
}

export function TodayCards({ today, actionItems, isLoading }: TodayCardsProps) {
  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 ${actionItems ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
      <RevenueTodayCard today={today} isLoading={isLoading} />
      <RevenueMonthCard today={today} isLoading={isLoading} />
      <OrdersTodayCard today={today} isLoading={isLoading} />
      {actionItems && <ActionItemsCard actionItems={actionItems} isLoading={isLoading} />}
      <ExpiringTicketsCard today={today} isLoading={isLoading} />
    </div>
  );
}
