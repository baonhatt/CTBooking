import React from 'react';
import { TrendingUp } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/common/EmptyState';
import { VnDateInput, VnMonthInput } from '@/components/admin/common/VnDateInput';
import { BranchName } from '@/components/admin/BranchName';
import { formatVnd } from '@/lib/format';
import type { RevenueSeries, RevenueSeriesMode } from '@/lib/api';
import { ChangeText, dayRangeLabel } from './revenueChange';

// ============================================================
// DASHBOARD: "PHÂN TÍCH DOANH THU"
//   In this file, in order: constants, the period picker, the totals, the bars, the split per branch, the card.
//   Ngày  = the 14 days up to the chosen day (the chosen day dark blue)
//   Tháng = each day of the month; grey bars = the same day of the month before
//   Năm   = each month; grey bars = the same month of the year before
//   Days or months still to come have no blue bar. Data: GET /api/admin/dashboard/revenue-series.
// ============================================================

/** Height of the bar area */
const CHART_HEIGHT_CLASS = 'h-44';
/** Month view: the day numbers written under the bars (the last day is always written) */
const MONTH_LABEL_DAYS = [1, 5, 10, 15, 20, 25];

const MODE_BUTTONS: Array<{ mode: RevenueSeriesMode; label: string }> = [
  { mode: 'day', label: 'Ngày' },
  { mode: 'month', label: 'Tháng' },
  { mode: 'year', label: 'Năm' }
];

const PICKER_INPUT_CLASS =
  'h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-blue-500/20';

type RevenueAnalysisCardProps = {
  canViewRevenue: boolean;
  mode: RevenueSeriesMode;
  onModeChange: (mode: RevenueSeriesMode) => void;
  day: string;
  onDayChange: (day: string) => void;
  month: string;
  onMonthChange: (month: string) => void;
  year: number;
  onYearChange: (year: number) => void;
  yearOptions: number[];
  series: RevenueSeries | null;
  isLoading: boolean;
  /** Every branch is selected: the split per branch is shown under the bars */
  showBranchSplit: boolean;
};

/* ---------- Labels ---------- */

function isoParts(isoDay: string) {
  const [year, month, day] = isoDay.split('-');
  return { year, month, day };
}

/** The title of the chosen period above the total */
function periodTitle(series: RevenueSeries) {
  const from = isoParts(series.from);
  if (series.mode === 'day') return `Ngày ${from.day}/${from.month}/${from.year}`;
  if (series.mode === 'month') return `Tháng ${from.month}/${from.year}`;
  return `Năm ${from.year}`;
}

/** The text under one bar, or '' when that bar has no label */
function barLabel(mode: RevenueSeriesMode, key: string, index: number, count: number) {
  if (mode === 'year') return `T${Number(key.slice(5, 7))}`;
  const day = Number(key.slice(8, 10));
  if (mode === 'month') return MONTH_LABEL_DAYS.includes(day) || index === count - 1 ? String(day) : '';
  // Day view: every other day, counted back from the chosen (last) day
  return (count - 1 - index) % 2 === 0 ? `${key.slice(8, 10)}/${key.slice(5, 7)}` : '';
}

/** The first line of the tooltip of a bar */
function barTitle(mode: RevenueSeriesMode, key: string) {
  if (mode === 'year') return `Tháng ${Number(key.slice(5, 7))}/${key.slice(0, 4)}`;
  const { year, month, day } = isoParts(key);
  return mode === 'day' ? `${day}/${month}/${year}` : `${day}/${month}`;
}

/** The legend names of the two bar colours */
function legendNames(series: RevenueSeries) {
  const from = isoParts(series.from);
  const previous = isoParts(series.previous.from);
  if (series.mode === 'year') return { current: `Năm ${from.year}`, previous: `Năm ${previous.year}` };
  if (series.mode === 'month') return { current: `Tháng ${Number(from.month)}`, previous: `Tháng ${Number(previous.month)}` };
  return { current: 'Doanh thu theo ngày', previous: null };
}

/* ---------- Period picker ---------- */

function PeriodPicker(props: RevenueAnalysisCardProps) {
  const { mode, day, onDayChange, month, onMonthChange, year, onYearChange, yearOptions } = props;
  if (mode === 'day') {
    return <VnDateInput value={day} onChange={(value) => value && onDayChange(value)} aria-label="Chọn ngày" inputClassName={PICKER_INPUT_CLASS} />;
  }
  if (mode === 'month') {
    return (
      <VnMonthInput value={month} onChange={(value) => value && onMonthChange(value)} aria-label="Chọn tháng" inputClassName={PICKER_INPUT_CLASS} />
    );
  }
  return (
    <select
      value={year}
      onChange={(event) => onYearChange(Number(event.target.value))}
      aria-label="Chọn năm"
      className={`${PICKER_INPUT_CLASS} cursor-pointer`}
    >
      {yearOptions.map((option) => (
        <option key={option} value={option}>
          Năm {option}
        </option>
      ))}
    </select>
  );
}

function ModeTabs({ mode, onModeChange }: { mode: RevenueSeriesMode; onModeChange: (mode: RevenueSeriesMode) => void }) {
  return (
    <div className="flex items-center rounded-xl bg-slate-100/80 p-1" role="tablist" aria-label="Xem doanh thu theo">
      {MODE_BUTTONS.map((button) => (
        <button
          key={button.mode}
          type="button"
          role="tab"
          aria-selected={mode === button.mode}
          onClick={() => onModeChange(button.mode)}
          className={`whitespace-nowrap rounded-lg px-4 py-1.5 text-xs font-bold transition-colors ${
            mode === button.mode ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          {button.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Totals ---------- */

function TotalsRow({ series }: { series: RevenueSeries }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{periodTitle(series)}</p>
      <div className="mt-1 flex flex-wrap items-end gap-x-4 gap-y-2">
        <p className="whitespace-nowrap text-3xl font-bold tabular-nums text-slate-900">{formatVnd(series.total)}</p>
        <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs">
          <span
            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600"
            title={`${dayRangeLabel(series.previous.from, series.previous.to)}: ${formatVnd(series.previous.total)}`}
          >
            <ChangeText current={series.total} previous={series.previous.total} /> so với{' '}
            {dayRangeLabel(series.previous.from, series.previous.to)}
          </span>
          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-700">{series.orders} đơn</span>
          {series.discount > 0 && (
            <span className="rounded-full bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-600" title="Tổng tiền đã giảm cho khách">
              Đã giảm {formatVnd(series.discount)}
            </span>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
        <span>
          Vé phim <b className="text-slate-800">{formatVnd(series.split.movie)}</b>
        </span>
        <span>
          Vé VR <b className="text-slate-800">{formatVnd(series.split.vr)}</b>
        </span>
      </div>
    </div>
  );
}

/* ---------- Bars ---------- */

function BarTooltip({ series, point }: { series: RevenueSeries; point: RevenueSeries['points'][number] }) {
  return (
    <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-white shadow-xl group-hover:block">
      <p className="font-bold">{barTitle(series.mode, point.key)}</p>
      <p>{point.revenue === null ? 'Chưa tới' : `${formatVnd(point.revenue)} · ${point.orders} đơn`}</p>
      {point.previous_revenue !== null && <p className="text-slate-300">Kỳ trước: {formatVnd(point.previous_revenue)}</p>}
    </div>
  );
}

/** Height of a bar in % of the chart; a 0 bar keeps a thin line so the day still reads as "nothing" */
function barHeight(value: number, max: number) {
  if (value <= 0) return '2px';
  return `${Math.max((value / max) * 100, 2)}%`;
}

function RevenueBars({ series }: { series: RevenueSeries }) {
  const points = series.points;
  const showPrevious = series.mode !== 'day';
  const max = Math.max(1, ...points.map((point) => Math.max(point.revenue ?? 0, showPrevious ? point.previous_revenue ?? 0 : 0)));
  const chosenKey = series.mode === 'day' ? points[points.length - 1]?.key : null;
  const legend = legendNames(series);

  return (
    <div className="mt-5">
      <div className={`relative flex ${CHART_HEIGHT_CLASS} items-end gap-[3px] border-b border-slate-200 sm:gap-1`}>
        {/* Two faint guide lines */}
        <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-slate-100" />
        <div className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-slate-100" />
        {points.map((point) => (
          <div key={point.key} className="group relative flex h-full min-w-0 flex-1 items-end justify-center gap-px">
            {showPrevious && point.previous_revenue !== null && (
              <div
                className="w-full max-w-5 rounded-t-sm bg-slate-200"
                style={{ height: barHeight(point.previous_revenue, max) }}
              />
            )}
            {point.revenue !== null && (
              <div
                className={`w-full max-w-5 rounded-t-sm ${
                  point.revenue <= 0 ? 'bg-slate-200' : point.key === chosenKey ? 'bg-blue-700' : 'bg-blue-500 group-hover:bg-blue-600'
                }`}
                style={{ height: barHeight(point.revenue, max) }}
              />
            )}
            <BarTooltip series={series} point={point} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[3px] sm:gap-1">
        {points.map((point, index) => (
          <span key={point.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-[10px] text-slate-400">
            {barLabel(series.mode, point.key, index, points.length)}
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-500" />
          {legend.current}
        </span>
        {legend.previous && (
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-200" />
            {legend.previous} (kỳ trước)
          </span>
        )}
        <span className="ml-auto hidden sm:inline">Rê chuột vào cột để xem số</span>
      </div>
    </div>
  );
}

/* ---------- Split per branch ---------- */

function BranchSplit({ series }: { series: RevenueSeries }) {
  const rows = series.by_branch;
  const max = Math.max(1, ...rows.map((row) => row.revenue));
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <p className="mb-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">Doanh thu theo chi nhánh</p>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400">Chưa có doanh thu trong kỳ này</p>
      ) : (
        <div className="grid grid-cols-1 gap-x-8 gap-y-3 md:grid-cols-2">
          {rows.map((row) => (
            <div key={row.branch_id ?? 'none'} className="min-w-0">
              <div className="flex items-start justify-between gap-3 text-xs">
                <BranchName name={row.branch_name} layout="inline" className="text-slate-700" />
                <b className="shrink-0 tabular-nums text-slate-900">{formatVnd(row.revenue)}</b>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100">
                <div className="h-2 rounded-full bg-blue-500" style={{ width: `${(row.revenue / max) * 100}%` }} />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {series.total > 0 ? `${Math.round((row.revenue / series.total) * 100)}% · ` : ''}
                {row.orders} đơn
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- The card ---------- */

export function RevenueAnalysisCard(props: RevenueAnalysisCardProps) {
  const { canViewRevenue, mode, onModeChange, series, isLoading, showBranchSplit } = props;
  return (
    <section className="relative rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 whitespace-nowrap text-lg font-bold text-slate-900">
          <span className="rounded-lg bg-blue-50 p-2 text-blue-600">
            <TrendingUp size={18} />
          </span>
          Phân tích doanh thu
        </h2>
        {canViewRevenue && (
          <div className="flex flex-wrap items-center gap-2">
            <ModeTabs mode={mode} onModeChange={onModeChange} />
            <PeriodPicker {...props} />
          </div>
        )}
      </div>

      {!canViewRevenue ? (
        <div className="py-10">
          <EmptyState title="Không có quyền xem doanh thu" icon={<TrendingUp className="h-6 w-6" />} />
        </div>
      ) : !series ? (
        <div className="mt-5 space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : (
        <div className={isLoading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="mt-4">
            <TotalsRow series={series} />
          </div>
          <RevenueBars series={series} />
          {showBranchSplit && <BranchSplit series={series} />}
        </div>
      )}
    </section>
  );
}
