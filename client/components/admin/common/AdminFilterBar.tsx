import React, { useEffect, useRef, useState } from 'react';
import { FilterX, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ADMIN_CARD } from './adminTokens';
import { VnDateInput } from './VnDateInput';

// The filter bar of every admin list, and the controls that go in it.
//
// In this file, in order:
//   AdminFilterBar   the card: filters on the left, "N kết quả · Bỏ lọc (n)" at the end
//   FilterGroup      keeps controls that belong together on one line when the bar wraps (1024px)
//   FilterSearch     search box: searches 400 ms after typing stops, Enter at once, ✕ clears, spaces trimmed
//   FilterSelect     select with a fixed width, highlighted when it filters; options may come in groups (option.group)
//   FilterSegment    pill buttons for 2-4 choices (Tất cả / Vé phim / VR)
//   DateRangeFilter  Từ - Đến with Hôm nay / 7 ngày / 30 ngày
//
// Page buttons (Thêm, Đã xóa, Làm mới, Xuất Excel) never go in the bar: they go in PageHeader actions.

// ==== CONSTANTS ====
const SEARCH_DELAY_MS = 400; // wait after the last key before searching
const CONTROL_HEIGHT = 'h-10';

const SELECT_BASE =
  'h-10 truncate rounded-xl border px-3 pr-8 text-sm shadow-sm outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:opacity-60';
const SELECT_IDLE = 'border-slate-200 bg-white text-slate-700';
const SELECT_ACTIVE = 'border-blue-300 bg-blue-50 font-medium text-blue-800';

// ==== FILTER BAR ====
interface AdminFilterBarProps {
  children: React.ReactNode;
  // Optional second line (dates), under the first
  secondRow?: React.ReactNode;
  // Right end, e.g. "48 phim"
  summary?: React.ReactNode;
  // How many filters are on; the "Bỏ lọc" button is greyed out at 0
  activeCount?: number;
  onClear?: () => void;
  className?: string;
}

export function AdminFilterBar({ children, secondRow, summary, activeCount = 0, onClear, className }: AdminFilterBarProps) {
  const trailing = (summary || onClear) && (
    <div className="ml-auto flex items-center gap-3">
      {summary && <span className="whitespace-nowrap text-sm text-slate-500">{summary}</span>}
      {onClear && <ClearFiltersInline count={activeCount} onClick={onClear} />}
    </div>
  );
  return (
    <div className={cn(ADMIN_CARD, 'p-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        {!secondRow && trailing}
      </div>
      {secondRow && (
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
          {secondRow}
          {trailing}
        </div>
      )}
    </div>
  );
}

function ClearFiltersInline({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={count === 0}
      className={cn(
        CONTROL_HEIGHT,
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition-colors',
        'text-blue-700 hover:bg-blue-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent'
      )}
    >
      <FilterX className="h-4 w-4" />
      Bỏ lọc{count > 0 ? ` (${count})` : ''}
    </button>
  );
}

export function FilterGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  // max-w-full: a group inside the bar never gets wider than the bar, so its controls wrap on a phone
  return <div className={cn('flex min-w-0 max-w-full flex-wrap items-center gap-2', className)}>{children}</div>;
}

// ==== SEARCH ====
interface FilterSearchProps {
  // The search applied now (from useListFilters)
  value: string;
  onSearch: (text: string) => void;
  // Say what can be found, e.g. "Mã đặt vé, nội dung CK (CS…), SĐT, email"
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
}

export function FilterSearch({ value, onSearch, placeholder, className, autoFocus }: FilterSearchProps) {
  const [text, set_text] = useState(value);
  const last_sent = useRef(value);

  // The applied search changed from outside (Bỏ lọc, Back): show it
  useEffect(() => {
    if (value !== last_sent.current) {
      last_sent.current = value;
      set_text(value);
    }
  }, [value]);

  const send = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === last_sent.current) return;
    last_sent.current = trimmed;
    onSearch(trimmed);
  };

  useEffect(() => {
    if (text.trim() === last_sent.current) return;
    const timer = window.setTimeout(() => send(text), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <div className={cn('relative w-full min-w-[220px] sm:w-72', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={text}
        autoFocus={autoFocus}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(event) => set_text(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            send(text);
          }
        }}
        className={cn(
          CONTROL_HEIGHT,
          'w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 shadow-sm outline-none transition-colors',
          'placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 [&::-webkit-search-cancel-button]:hidden',
          value && 'border-blue-300 bg-blue-50/40'
        )}
      />
      {text && (
        <button
          type="button"
          aria-label="Xóa từ khóa"
          title="Xóa từ khóa"
          onClick={() => {
            set_text('');
            send('');
          }}
          className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

// ==== SELECT ====
export interface FilterOption {
  value: string;
  label: string;
  // Options next to each other with the same group are listed under that heading (<optgroup>); none = no heading
  group?: string;
}

// Consecutive options of the same group together, in the given order
function group_options(options: FilterOption[]): Array<{ group?: string; options: FilterOption[] }> {
  const runs: Array<{ group?: string; options: FilterOption[] }> = [];
  for (const option of options) {
    const last = runs[runs.length - 1];
    if (last && last.group === option.group) last.options.push(option);
    else runs.push({ group: option.group, options: [option] });
  }
  return runs;
}

interface FilterSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  // Read by screen readers and shown on hover, e.g. "Trạng thái"
  label: string;
  // The "no filter" value; the select is highlighted when another value is chosen (default: the first option)
  neutralValue?: string;
  // Smallest width (default w-44); the select grows to show its longest option in full
  widthClass?: string;
  disabled?: boolean;
}

export function FilterSelect({ value, onChange, options, label, neutralValue, widthClass = 'w-44', disabled }: FilterSelectProps) {
  const neutral = neutralValue ?? options[0]?.value ?? '';
  const chosen = options.find((option) => option.value === value);
  // One grid cell holds the select and two invisible sizers: the widthClass floor and every option label (with the
  // select's padding, border and the bold "active" font). pr-[3.25rem] = the select's pr-8 plus ~20px that Chrome's
  // own arrow takes on top of the padding (measured 10/12). The cell takes the widest of them, so whichever option is
  // chosen shows in full. max-w-full + the sizer's overflow-hidden let it shrink (and truncate) on a phone.
  return (
    <span className="inline-grid max-w-full align-middle">
      <span aria-hidden className={cn('invisible col-start-1 row-start-1 h-0', widthClass)} />
      <span aria-hidden className="invisible col-start-1 row-start-1 h-0 overflow-hidden border pl-3 pr-[3.25rem] text-sm font-medium">
        {options.map((option) => (
          <span key={option.value} className="block whitespace-nowrap">
            {option.label}
          </span>
        ))}
      </span>
      <select
        value={value}
        aria-label={label}
        title={chosen ? `${label}: ${chosen.label}` : label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(SELECT_BASE, 'col-start-1 row-start-1 w-full min-w-0', value !== neutral ? SELECT_ACTIVE : SELECT_IDLE)}
      >
        {group_options(options).map((run, run_index) => {
          const items = run.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ));
          return run.group ? (
            <optgroup key={`${run_index}-${run.group}`} label={run.group}>
              {items}
            </optgroup>
          ) : (
            <React.Fragment key={`${run_index}-plain`}>{items}</React.Fragment>
          );
        })}
      </select>
    </span>
  );
}

// ==== SEGMENT ====
export interface SegmentOption {
  value: string;
  label: string;
  icon?: React.ElementType;
  // A small number after the label, e.g. waiting items
  count?: number;
}

interface FilterSegmentProps {
  value: string;
  onChange: (value: string) => void;
  options: SegmentOption[];
  label: string;
}

export function FilterSegment({ value, onChange, options, label }: FilterSegmentProps) {
  return (
    // max-w-full + horizontal scroll: on a phone a long segment scrolls instead of pushing the page wider
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(CONTROL_HEIGHT, 'inline-flex max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden rounded-xl border border-slate-200 bg-slate-100 p-1')}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-all',
              selected ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5" />}
            {option.label}
            {option.count !== undefined && option.count > 0 && (
              <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', selected ? 'bg-red-100 text-red-700' : 'bg-slate-200 text-slate-600')}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ==== DATE RANGE ====
// Today in Vietnam as yyyy-mm-dd (the value VnDateInput reads), whatever the computer's time zone
export function vn_today_iso(offset_days = 0): string {
  const shifted = new Date(Date.now() + offset_days * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(shifted);
}

const QUICK_RANGES: Array<{ label: string; days: number }> = [
  { label: 'Hôm nay', days: 0 },
  { label: '7 ngày', days: 6 },
  { label: '30 ngày', days: 29 }
];

interface DateRangeFilterProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  // Shown before the dates, e.g. "Ngày tạo"
  label?: string;
  showQuickRanges?: boolean;
}

export function DateRangeFilter({ from, to, onChange, label, showQuickRanges = true }: DateRangeFilterProps) {
  const today = vn_today_iso();
  const active = Boolean(from || to);
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div
        className={cn(
          CONTROL_HEIGHT,
          'flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 shadow-sm',
          active ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white'
        )}
      >
        {label && <span className="whitespace-nowrap text-xs font-medium text-slate-500">{label}</span>}
        <VnDateInput
          value={from}
          aria-label="Từ ngày"
          max={to || undefined}
          onChange={(value) => onChange(value, to)}
          className="w-[7.5rem] sm:w-32"
          inputClassName="h-7 rounded-lg border-0 bg-white pl-2 text-xs shadow-sm"
        />
        <span className="text-slate-300">–</span>
        <VnDateInput
          value={to}
          aria-label="Đến ngày"
          min={from || undefined}
          onChange={(value) => onChange(from, value)}
          className="w-[7.5rem] sm:w-32"
          inputClassName="h-7 rounded-lg border-0 bg-white pl-2 text-xs shadow-sm"
        />
      </div>
      {showQuickRanges && (
        <div className="flex items-center gap-1">
          {QUICK_RANGES.map((range) => {
            const range_from = vn_today_iso(-range.days);
            const selected = from === range_from && to === today;
            return (
              <button
                key={range.label}
                type="button"
                onClick={() => (selected ? onChange('', '') : onChange(range_from, today))}
                className={cn(
                  'h-8 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors',
                  selected ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                )}
              >
                {range.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
