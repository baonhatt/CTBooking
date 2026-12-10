import React from 'react';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { AdminFilterBar, FilterGroup, FilterSegment, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, branch_option_label, type BranchOption } from '@/components/admin/common/BranchFilterSelect';
import { VnDateInput, VnMonthInput } from '@/components/admin/common/VnDateInput';
import { formatVnDate } from '@/lib/format';
import type { DashboardMetrics, DashboardPeriodMode, DashboardToday, RevenueSeries } from '@/lib/api/dashboard';
import { TodayCards, type ActionItemsCount } from '@/components/admin/dashboard/TodayCards';
import { RevenueAnalysisCard } from '@/components/admin/dashboard/RevenueAnalysisCard';
import { TicketsCard, TopCustomersCard, TopPackagesCard, VisitTimesCard } from '@/components/admin/dashboard/PeriodCards';
import { periodLabel, vnTodayIso, yearChoices, type DashboardFilters } from '@/components/admin/dashboard/dashboardPeriod';

// ============================================================
// DASHBOARD: THE PAGE
//   In this file, in order: the "Kỳ xem" bar, the "Hôm nay" row, the cards of the period, the page.
//   One period and one branch at the top drive everything except the "Hôm nay" cards.
// ============================================================

const MODE_OPTIONS = [
  { value: 'day', label: 'Ngày' },
  { value: 'month', label: 'Tháng' },
  { value: 'year', label: 'Năm' }
];

/** Same height and corners as the other filter controls (pl only: the field keeps its right padding for the icon) */
const PICKER_INPUT_CLASS =
  'h-10 rounded-xl border border-slate-200 bg-white pl-3 text-sm text-slate-700 shadow-sm outline-none focus-visible:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/20';

export interface DashboardContentProps {
  filters: DashboardFilters;
  onFiltersChange: (changes: Partial<DashboardFilters>) => void;
  branches: BranchOption[];
  branchesLoading: boolean;
  branchesFailed: boolean;
  isSuperAdmin: boolean;
  today: DashboardToday | null;
  actionItems: ActionItemsCount;
  isTodayLoading: boolean;
  series: RevenueSeries | null;
  isSeriesLoading: boolean;
  metrics: DashboardMetrics | null;
  isMetricsLoading: boolean;
  onRefresh: () => void;
  canViewRevenue: boolean;
  canOpenOrders: boolean;
  canOpenPackages: boolean;
  canOpenCustomers: boolean;
}

/* ---------- The "Kỳ xem" bar ---------- */

/** "Tất cả chi nhánh", "Tất cả chi nhánh của tôi" or the branch's short name */
function branchLabel(props: DashboardContentProps) {
  const { filters, branches, isSuperAdmin } = props;
  const chosen = branches.find((branch) => String(branch.id) === filters.branch);
  if (chosen) return branch_option_label(chosen.name);
  if (isSuperAdmin) return 'Tất cả chi nhánh';
  // One branch: the select is hidden, so the line names it
  if (branches.length === 1) return branch_option_label(branches[0].name);
  return 'Tất cả chi nhánh của tôi';
}

function PeriodPicker({ filters, onFiltersChange }: Pick<DashboardContentProps, 'filters' | 'onFiltersChange'>) {
  const today = vnTodayIso();
  if (filters.mode === 'day') {
    return (
      <VnDateInput
        value={filters.day}
        onChange={(value) => value && onFiltersChange({ day: value })}
        max={today}
        aria-label="Chọn ngày"
        className="w-40"
        inputClassName={PICKER_INPUT_CLASS}
      />
    );
  }
  if (filters.mode === 'month') {
    return (
      <VnMonthInput
        value={filters.month}
        onChange={(value) => value && onFiltersChange({ month: value })}
        max={today.slice(0, 7)}
        aria-label="Chọn tháng"
        className="w-36"
        inputClassName={PICKER_INPUT_CLASS}
      />
    );
  }
  return (
    <FilterSelect
      value={String(filters.year)}
      onChange={(value) => onFiltersChange({ year: Number(value) })}
      options={yearChoices().map((year) => ({ value: String(year), label: `Năm ${year}` }))}
      label="Chọn năm"
      neutralValue={String(filters.year)}
      widthClass="w-40"
    />
  );
}

function PeriodBar(props: DashboardContentProps) {
  const { filters, onFiltersChange, branches, branchesLoading, branchesFailed } = props;
  return (
    <AdminFilterBar
      summary={
        <span className="whitespace-normal">
          Đang xem: <b className="font-semibold text-slate-800">{periodLabel(filters)}</b> · {branchLabel(props)}
        </span>
      }
    >
      <FilterGroup>
        <BranchFilterSelect
          value={filters.branch}
          onChange={(branch) => onFiltersChange({ branch })}
          branches={branches}
          loading={branchesLoading}
          failed={branchesFailed}
        />
      </FilterGroup>
      <FilterGroup>
        <span className="text-sm font-medium text-slate-600">Kỳ xem</span>
        <FilterSegment
          value={filters.mode}
          onChange={(mode) => onFiltersChange({ mode: mode as DashboardPeriodMode })}
          options={MODE_OPTIONS}
          label="Kỳ xem"
        />
        <PeriodPicker filters={filters} onFiltersChange={onFiltersChange} />
      </FilterGroup>
    </AdminFilterBar>
  );
}

/* ---------- Section headings ---------- */

function SectionHeading({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <h2 className="text-base font-semibold text-slate-800">{title}</h2>
      {note && <span className="text-sm text-slate-500">{note}</span>}
    </div>
  );
}

/* ---------- The page ---------- */

export default function DashboardContent(props: DashboardContentProps) {
  const { filters, today, metrics, isMetricsLoading, isTodayLoading, isSeriesLoading } = props;
  // The orders list shows the same branch as the dashboard
  const expiringLink = props.canOpenOrders
    ? `/transactions?use_state=expiring${filters.branch ? `&branch=${filters.branch}` : ''}`
    : null;
  const isRefreshing = isTodayLoading || isSeriesLoading || isMetricsLoading;

  return (
    <div className="min-w-0 space-y-5 font-sans">
      <div>
        <PageHeader
          title="Bảng điều khiển"
          description="Doanh thu tính theo lúc khách trả tiền"
          actions={<RefreshButton onClick={props.onRefresh} loading={isRefreshing} />}
        />
        <PeriodBar {...props} />
      </div>

      <section className="space-y-3">
        <SectionHeading title="Hôm nay" note={today ? `${formatVnDate(today.date)} · không theo kỳ xem` : 'không theo kỳ xem'} />
        <TodayCards today={today} actionItems={props.actionItems} isLoading={isTodayLoading} expiringLink={expiringLink} />
      </section>

      <section className="space-y-3">
        <SectionHeading title={`Theo kỳ xem · ${periodLabel(filters)}`} />
        {/* Revenue and Top 5 side by side from 1280px; below that each takes the full width (at 1024 the Top 5 column
            was too narrow for a package name) */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="min-w-0 xl:col-span-2">
            <RevenueAnalysisCard
              canViewRevenue={props.canViewRevenue}
              series={props.series}
              isLoading={isSeriesLoading}
              showBranchSplit={filters.branch === '' && props.branches.length > 1}
            />
          </div>
          <TopPackagesCard metrics={metrics} isLoading={isMetricsLoading} canOpenPackages={props.canOpenPackages} />
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          <TopCustomersCard metrics={metrics} isLoading={isMetricsLoading} canOpenCustomers={props.canOpenCustomers} className="h-full" />
          <TicketsCard metrics={metrics} isLoading={isMetricsLoading} className="h-full" />
          {/* At 2 columns the third card takes the whole row instead of sitting alone in half of it */}
          <VisitTimesCard metrics={metrics} isLoading={isMetricsLoading} className="h-full md:col-span-2 xl:col-span-1" />
        </div>
      </section>
    </div>
  );
}
