import React, { useEffect, useState } from 'react';
import { formatVnd } from '@/lib/format';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/admin/common/FormField';
import { VnDateInput } from '@/components/admin/common/VnDateInput';
import { ADMIN_INPUT } from '@/components/admin/common/adminTokens';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';

/*
  The refund a staff member records when closing a money row: "Đã xử lý" in Đơn cần xử lý and "Bỏ qua" in Chuyển
  khoản chưa khớp, and the extra part of too much money accepted by "Xác nhận vé" / "Gán vào đơn". A "money was sent
  back" box, then the amount, the day and the bank reference of the refund. The server checks the same rules again
  (server/lib/payment-ledger.ts readRefund, server/routes/admin/confirm-booking.ts) and stores them on the payments row.
  In this file, in order: the value and its helpers, the fields, the one-line summary of a stored refund, the check of
  the amount before money is accepted by hand.
  A form that passes showError shows the problem of the amount only once the staff member changed it or pressed save
  (showError true); suggestedAmount fills the amount when the box is ticked.
*/

// ============================================================
// VALUE
// ============================================================

export type RefundInput = { enabled: boolean; amount: string; date: string; bank_ref: string };

/** A stored refund, as the lists send it */
export type StoredRefund = { amount: number; at: string | null; bank_ref: string | null };

/** Longest bank reference of a refund (same as the server) */
const REFUND_REF_MAX_LENGTH = 100;

/** Today's date in Vietnam as YYYY-MM-DD (the date input's value) */
function today_vn(): string {
  const shifted = new Date(Date.now() + 7 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function empty_refund(): RefundInput {
  return { enabled: false, amount: '', date: today_vn(), bank_ref: '' };
}

function amount_of(value: RefundInput): number {
  return Number(value.amount.replace(/[.,\s]/g, ''));
}

/** What the refund cap is: all the money of the row, or only the extra part when too much money is accepted */
export type RefundCap = 'received' | 'extra';

const CAP_LABELS: Record<RefundCap, string> = { received: 'số tiền đã nhận', extra: 'phần tiền dư' };

/** Why the refund cannot be saved yet, or '' when it can (or when no refund is recorded) */
export function refund_problem(value: RefundInput, max_amount: number | null, cap: RefundCap = 'received'): string {
  if (!value.enabled) return '';
  const amount = amount_of(value);
  if (!value.amount.trim()) return 'Nhập số tiền đã hoàn.';
  if (!Number.isInteger(amount) || amount <= 0) return 'Số tiền hoàn phải là số nguyên lớn hơn 0.';
  if (max_amount !== null && amount > max_amount)
    return `Không được lớn hơn ${CAP_LABELS[cap]} (${format_money(max_amount)}).`;
  if (!value.date) return 'Chọn ngày hoàn.';
  if (value.date > today_vn()) return 'Ngày hoàn không được sau hôm nay.';
  return '';
}

/** The fields sent to the server, or undefined when no refund is recorded */
export function refund_payload(value: RefundInput) {
  if (!value.enabled) return undefined;
  return { refund_amount: amount_of(value), refunded_at: value.date, refund_bank_ref: value.bank_ref.trim() };
}

function format_money(amount: number) {
  return formatVnd(Math.round(Number(amount) || 0));
}

/** The typed digits with thousands dots ("300000" -> "300.000"), as the amount box shows them */
function group_digits(digits: string) {
  return digits ? Number(digits).toLocaleString('vi-VN') : '';
}

function format_day(value: string | null) {
  if (!value) return '';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

// ============================================================
// FIELDS
// ============================================================

export function RefundFields(props: {
  value: RefundInput;
  onChange: (value: RefundInput) => void;
  /** The money of the row: the refund is never more */
  maxAmount: number | null;
  /** Whether maxAmount is all the money received or only the extra part (the wording of the limit) */
  cap?: RefundCap;
  idPrefix: string;
  /** Filled in when the box is ticked and no amount is typed yet (never above maxAmount) */
  suggestedAmount?: number | null;
  /**
   * Omitted: the problem shows at once (as before). Given: it shows only after the amount was changed, or when this is
   * true (the form's save was pressed).
   */
  showError?: boolean;
}) {
  const { value, onChange, maxAmount, cap = 'received', idPrefix, suggestedAmount = null, showError } = props;
  const [touched, set_touched] = useState(false);
  const problem = refund_problem(value, maxAmount, cap);
  const visible_problem = showError === undefined || showError || touched ? problem : '';
  const set = (patch: Partial<RefundInput>) => onChange({ ...value, ...patch });

  useEffect(() => {
    if (!value.enabled) set_touched(false);
  }, [value.enabled]);

  const toggle = (enabled: boolean) => {
    const suggested = suggestedAmount !== null && maxAmount !== null ? Math.min(suggestedAmount, maxAmount) : suggestedAmount;
    const fill = enabled && !value.amount && suggested !== null && suggested > 0;
    set({ enabled, amount: fill ? String(Math.round(suggested as number)) : value.amount });
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
      <label
        htmlFor={`${idPrefix}_enabled`}
        className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700"
      >
        <Checkbox
          id={`${idPrefix}_enabled`}
          checked={value.enabled}
          onCheckedChange={(checked) => toggle(checked === true)}
        />
        Đã hoàn tiền cho khách
      </label>
      {value.enabled && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField
            label="Số tiền hoàn (đ)"
            htmlFor={`${idPrefix}_amount`}
            required
            error={visible_problem}
            helper={maxAmount !== null ? `Tối đa ${format_money(maxAmount)}` : undefined}
          >
            <Input
              id={`${idPrefix}_amount`}
              inputMode="numeric"
              value={group_digits(value.amount)}
              onChange={(event) => {
                set_touched(true);
                set({ amount: event.target.value.replace(/[^\d]/g, '') });
              }}
              className={ADMIN_INPUT}
              placeholder="50.000"
            />
          </FormField>
          <FormField label="Ngày hoàn" htmlFor={`${idPrefix}_date`} required>
            <VnDateInput
              id={`${idPrefix}_date`}
              max={today_vn()}
              value={value.date}
              onChange={(date) => set({ date })}
              inputClassName={ADMIN_INPUT}
            />
          </FormField>
          <FormField
            label="Mã giao dịch hoàn"
            htmlFor={`${idPrefix}_bank_ref`}
            helper="Mã trên sao kê ngân hàng (không bắt buộc)"
            className="sm:col-span-2"
          >
            <Input
              id={`${idPrefix}_bank_ref`}
              value={value.bank_ref}
              onChange={(event) => set({ bank_ref: event.target.value })}
              className={`${ADMIN_INPUT} ${CODE_TEXT}`}
              maxLength={REFUND_REF_MAX_LENGTH}
              placeholder="FT26335XXXXX"
            />
          </FormField>
        </div>
      )}
    </div>
  );
}

// ============================================================
// SUMMARY
// ============================================================

/** "Đã hoàn 50.000 đ · 01/12/2026 · mã FT…" under a closed row */
export function RefundSummary({ refund }: { refund: StoredRefund | null | undefined }) {
  if (!refund || !refund.amount) return null;
  return (
    <p className="font-medium text-emerald-700">
      Đã hoàn {format_money(refund.amount)}
      {refund.at ? ` · ${format_day(refund.at)}` : ''}
      {refund.bank_ref ? (
        <>
          {' '}
          · mã <CodeText>{refund.bank_ref}</CodeText>
        </>
      ) : (
        ''
      )}
    </p>
  );
}

// ============================================================
// AMOUNT CHECK
// ============================================================

/** The part of the money above the price (0 when short, equal or unknown): the most that can be refunded */
export function extra_of(received: number | null, needed: number | null): number {
  if (received === null || needed === null) return 0;
  return Math.max(0, Math.round(Number(received)) - Math.round(Number(needed)));
}

/** "Nhận 210.000 đ · giá đơn 200.000 đ → dư 10.000 đ", shown before a staff member accepts money by hand */
export function AmountCheck({ received, needed }: { received: number | null; needed: number | null }) {
  if (received === null || needed === null) return null;
  const difference = Math.round(Number(received)) - Math.round(Number(needed));
  const verdict = difference === 0 ? 'đủ tiền' : difference < 0 ? `thiếu ${format_money(-difference)}` : `dư ${format_money(difference)}`;
  const tone = difference === 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900';
  // Each amount stays on one line: "đ" never falls onto a line of its own
  return (
    <p className={`rounded-xl border p-3 text-sm ${tone}`}>
      Nhận <b className="whitespace-nowrap">{format_money(received)}</b> · giá đơn{' '}
      <b className="whitespace-nowrap">{format_money(needed)}</b> → <b className="whitespace-nowrap">{verdict}</b>
    </p>
  );
}
