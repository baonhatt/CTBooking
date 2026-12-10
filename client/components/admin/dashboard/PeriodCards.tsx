import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Users } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatVnd } from '@/lib/format';
import { EmptyState } from '@/components/admin/common/EmptyState';
import { FilterSegment } from '@/components/admin/common/AdminFilterBar';
import { BranchName } from '@/components/admin/BranchName';
import type { DashboardMetrics } from '@/lib/api/dashboard';
import { DashboardCard, DASHBOARD_HINT, DASHBOARD_LABEL, DASHBOARD_VALUE } from './DashboardCard';

// ============================================================
// DASHBOARD: THE CARDS OF THE "KỲ XEM"
//   In this file, in order: shared pieces, Top 5 gói vé, Khách chi nhiều nhất, Vé & đơn, Khi nào khách đến.
//   Every number here covers the period and the branch chosen at the top of the page.
// ============================================================

/** Hours written under the booking-hours chart */
const HOUR_TICKS = ['00h', '06h', '12h', '18h', '23h'];
/** Weekday names, Sunday first (the order the server counts in) */
const WEEKDAY_NAMES = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** Height of the small charts */
const SMALL_CHART_HEIGHT = 'h-32';

const ROW_CLASS = 'flex items-center gap-3 rounded-lg px-2 py-2.5';
const ROW_LINK_CLASS = 'transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40';

type MetricsCardProps = { metrics: DashboardMetrics | null; isLoading: boolean; className?: string };

/* ---------- Shared pieces ---------- */

function ListSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-7 w-7 rounded-md" />
          <div className="flex-1">
            <Skeleton className="mb-1.5 h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function RankBadge({ rank }: { rank: number }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-bold tabular-nums text-slate-600">
      {rank}
    </span>
  );
}

/** A list row: a link when `to` is given, plain otherwise */
function ListRow({ to, title, children }: { to: string | null; title?: string; children: React.ReactNode }) {
  if (!to) return <div className={ROW_CLASS}>{children}</div>;
  return (
    <Link to={to} title={title} className={cn(ROW_CLASS, ROW_LINK_CLASS)}>
      {children}
    </Link>
  );
}

/** Bars from a list of counts; the tooltip of each bar names it */
function CountBars({ counts, names, unit }: { counts: number[]; names: string[]; unit: string }) {
  const max = Math.max(1, ...counts);
  return (
    <div className={cn('flex items-end gap-[3px] border-b border-slate-200', SMALL_CHART_HEIGHT)}>
      {counts.map((value, index) => (
        <div key={index} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
          <div
            className={cn('w-full max-w-8 rounded-t-sm', value > 0 ? 'bg-blue-500 group-hover:bg-blue-600' : 'bg-slate-200')}
            style={{ height: value > 0 ? `${Math.max((value / max) * 100, 3)}%` : '2px' }}
          />
          <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow-lg group-hover:block">
            <b>{names[index]}:</b> {value} {unit}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Top 5 packages ---------- */

export function TopPackagesCard({ metrics, isLoading, canOpenPackages, className }: MetricsCardProps & { canOpenPackages: boolean }) {
  const packages = metrics?.topPackages || [];
  return (
    <DashboardCard
      title="Top 5 gói vé"
      className={className}
      info="Gói mang lại nhiều doanh thu nhất trong kỳ xem, tính theo lúc khách trả tiền. Bấm một gói để mở Gói vé."
      isRefreshing={isLoading && !!metrics}
    >
      {!metrics ? (
        <ListSkeleton />
      ) : packages.length === 0 ? (
        <EmptyState title="Chưa có gói nào được mua trong kỳ này" icon={<Package className="h-6 w-6" />} />
      ) : (
        <div className="-mx-2 space-y-0.5">
          {packages.map((item, index) => (
            <ListRow
              key={`${item.id}-${item.title}`}
              to={canOpenPackages && item.code ? `/tickets?q=${encodeURIComponent(item.code)}` : null}
              title={item.code ? `Mở gói ${item.code}` : undefined}
            >
              <RankBadge rank={index + 1} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-800">{item.title}</p>
                {item.branchNames.length > 0 && (
                  <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                    {item.branchNames.map((branchName) => (
                      <BranchName key={branchName} name={branchName} layout="inline" className="text-xs text-slate-500" />
                    ))}
                  </div>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums text-slate-900">{item.count} vé</p>
                {item.revenue !== undefined && <p className="text-xs tabular-nums text-slate-500">{formatVnd(item.revenue)}</p>}
              </div>
            </ListRow>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}

/* ---------- Top customers ---------- */

export function TopCustomersCard({ metrics, isLoading, canOpenCustomers, className }: MetricsCardProps & { canOpenCustomers: boolean }) {
  const customers = metrics?.topVipUsers || [];
  return (
    <DashboardCard
      title="Khách chi nhiều nhất"
      className={className}
      info="Theo tổng tiền đã trả trong kỳ xem. Bấm tên khách có tài khoản để mở Khách hàng."
      isRefreshing={isLoading && !!metrics}
    >
      {!metrics ? (
        <ListSkeleton />
      ) : metrics.revenue_hidden ? (
        <EmptyState title="Không có quyền xem doanh thu" icon={<Users className="h-6 w-6" />} />
      ) : customers.length === 0 ? (
        <EmptyState title="Chưa có khách trả tiền trong kỳ này" icon={<Users className="h-6 w-6" />} />
      ) : (
        <div className="-mx-2 space-y-0.5">
          {customers.map((customer, index) => (
            <ListRow
              key={`${customer.userId ?? 'guest'}-${customer.email}`}
              // Guests have no account, so the customer list cannot find them
              to={canOpenCustomers && customer.userId ? `/users?q=${encodeURIComponent(customer.email)}` : null}
              title={customer.userId ? 'Mở khách hàng' : 'Khách không có tài khoản'}
            >
              <RankBadge rank={index + 1} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-800">{customer.name || customer.email.split('@')[0]}</p>
                <p className="truncate text-xs text-slate-500" title={customer.email}>
                  {customer.email}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums text-slate-900">{formatVnd(customer.totalSpent)}</p>
                <p className="text-xs tabular-nums text-slate-500">{customer.bookingCount} đơn</p>
              </div>
            </ListRow>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}

/* ---------- Tickets and orders ---------- */

function OutcomeNumber({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-between rounded-lg bg-slate-50 px-2 py-2.5">
      {/* Wraps instead of cutting the label: the three boxes are narrow at 1366 */}
      <p className="text-xs font-medium leading-tight text-slate-500" title={hint}>
        {label}
      </p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

export function TicketsCard({ metrics, isLoading, className }: MetricsCardProps) {
  if (!metrics) {
    return (
      <DashboardCard title="Vé & đơn" className={className}>
        <Skeleton className="h-36 w-full rounded-lg" />
      </DashboardCard>
    );
  }
  const { used, total } = metrics.ticketUsage;
  const usedPercent = total > 0 ? Math.round((used / total) * 100) : 0;
  const outcomes = metrics.orderOutcomes;
  return (
    <DashboardCard
      title="Vé & đơn"
      className={className}
      info="Vé đã dùng: trong số vé của các đơn đã trả tiền trong kỳ, bao nhiêu vé đã được soát. Đơn: các đơn được tạo trong kỳ; khách bỏ dở là đơn hết hạn mà khách chưa trả tiền (thường là mã QR bị bỏ)."
      isRefreshing={isLoading}
    >
      <p className={DASHBOARD_LABEL}>Vé đã dùng</p>
      <div className="mt-1 flex items-baseline justify-between gap-3">
        <p className={DASHBOARD_VALUE}>{usedPercent}%</p>
        <p className="text-sm tabular-nums text-slate-500">
          {used} / {total} vé
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-blue-500" style={{ width: `${usedPercent}%` }} />
      </div>

      <p className={cn('mt-5', DASHBOARD_LABEL)}>Đơn đặt trong kỳ</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <OutcomeNumber label="Đã trả" value={outcomes.paid} hint="Đơn đã thanh toán" />
        <OutcomeNumber label="Khách bỏ dở" value={outcomes.abandoned} hint="Hết hạn mà khách chưa trả tiền" />
        <OutcomeNumber label="Đã hủy" value={outcomes.cancelled} hint="Nhân viên hoặc khách đã hủy" />
      </div>
      {outcomes.pending > 0 && <p className={cn('mt-2', DASHBOARD_HINT)}>Còn {outcomes.pending} đơn đang chờ thanh toán</p>}
    </DashboardCard>
  );
}

/* ---------- When customers come ---------- */

type VisitTab = 'hours' | 'weekdays';

const VISIT_TABS = [
  { value: 'hours', label: 'Giờ đặt vé' },
  { value: 'weekdays', label: 'Thứ soát vé' }
];

export function VisitTimesCard({ metrics, isLoading, className }: MetricsCardProps) {
  const [tab, setTab] = useState<VisitTab>('hours');
  return (
    <DashboardCard
      title="Khi nào khách đến"
      className={className}
      info="Giờ đặt vé: số đơn đã trả theo giờ khách đặt. Thứ soát vé: số lượt soát vé tại rạp theo thứ trong tuần."
      actions={<FilterSegment value={tab} onChange={(value) => setTab(value as VisitTab)} options={VISIT_TABS} label="Xem theo" />}
      isRefreshing={isLoading && !!metrics}
    >
      {!metrics ? (
        <Skeleton className="h-36 w-full rounded-lg" />
      ) : tab === 'hours' ? (
        <>
          <CountBars counts={metrics.bookingHours} names={metrics.bookingHours.map((_, hour) => `${hour}h`)} unit="đơn" />
          <div className="mt-1 flex justify-between text-xs text-slate-400">
            {HOUR_TICKS.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
        </>
      ) : (
        <>
          <CountBars counts={metrics.checkinTraffic} names={WEEKDAY_NAMES} unit="lượt soát" />
          <div className="mt-1 flex gap-[3px] text-xs text-slate-400">
            {WEEKDAY_NAMES.map((name) => (
              <span key={name} className="min-w-0 flex-1 text-center">
                {name}
              </span>
            ))}
          </div>
        </>
      )}
    </DashboardCard>
  );
}
