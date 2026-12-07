import React from 'react';
import { formatVnDateTime } from '@/lib/format';

// ============================================================
// DASHBOARD: "SO VỚI KỲ TRƯỚC" HELPERS
//   ChangeText:     "▲ 18%" / "▼ 6%" / "Mới" against the period before
//   dayRangeLabel:  a period as the screen names it ("06/12", "1–7/11", "tháng 11/2026", "năm 2025")
//   dayMonthLabel:  "08/12 19:00" (Vietnam time)
// ============================================================

/** Change in percent, rounded; null when there is nothing to compare with (both 0) */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? null : Infinity;
  return Math.round(((current - previous) / previous) * 100);
}

/** The change chip text and colour against the period before */
export function ChangeText({ current, previous }: { current: number; previous: number }) {
  const change = percentChange(current, previous);
  if (change === null) return <b className="font-bold text-slate-400">0%</b>;
  if (change === Infinity) return <b className="font-bold text-emerald-600">▲ Mới</b>;
  if (change === 0) return <b className="font-bold text-slate-500">0%</b>;
  return change > 0 ? (
    <b className="font-bold text-emerald-600">▲ {change}%</b>
  ) : (
    <b className="font-bold text-rose-600">▼ {Math.abs(change)}%</b>
  );
}

function partsOf(isoDay: string) {
  const [year, month, day] = isoDay.split('-').map(Number);
  return { year, month, day };
}

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** A period of whole days ("YYYY-MM-DD" to "YYYY-MM-DD") in the words of the screen */
export function dayRangeLabel(from: string, to: string): string {
  const start = partsOf(from);
  const end = partsOf(to);
  if (from === to) return `${pad2(start.day)}/${pad2(start.month)}`;

  const sameMonth = start.year === end.year && start.month === end.month;
  if (sameMonth && start.day === 1 && end.day === lastDayOfMonth(end.year, end.month)) {
    return `tháng ${end.month}/${end.year}`;
  }
  if (sameMonth) return `${start.day}–${end.day}/${end.month}`;

  const wholeYear = start.year === end.year && from.endsWith('-01-01') && to.endsWith('-12-31');
  if (wholeYear) return `năm ${start.year}`;
  if (start.year === end.year) return `${start.day}/${start.month}–${end.day}/${end.month}/${end.year}`;
  return `${start.day}/${start.month}/${start.year}–${end.day}/${end.month}/${end.year}`;
}

/** "08/12 19:00" in Vietnam time */
export function dayMonthLabel(value: Date | string): string {
  const text = formatVnDateTime(value);
  return text.length >= 16 ? `${text.slice(0, 5)} ${text.slice(11)}` : text;
}
