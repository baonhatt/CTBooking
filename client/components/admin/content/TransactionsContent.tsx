import React, { useState, useEffect } from 'react';
import { BranchName } from '@/components/admin/BranchName';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { useNavigate } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { getTransactionById, exportTransactions, resendBookingEmailApi } from '@/lib/api';
import { EMPTY_VALUE, formatVnd, formatVnDateTime, paymentMethodLabel } from '@/lib/format';
import { exportTransactionsData } from '@/lib/exportUtils';
import {
  ArrowRight,
  BadgeCheck,
  CheckCheck,
  Copy,
  TicketIcon,
  Loader2,
  Gamepad2,
  Film,
  Download,
  FileSpreadsheet,
  Send,
  Tag,
  UserRound
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { vi } from 'date-fns/locale';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge, type StatusTone } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton, InlineLoading } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { GuestBadge } from '@/components/admin/common/GuestBadge';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { Skeleton } from '@/components/ui/skeleton';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { OrderItemMovieList } from '@/components/admin/common/OrderItemMovieList';
import { formatDurationMinutes } from '@shared/duration';
import { RefundSummary } from '@/components/admin/common/RefundFields';
import {
  type OrderItem,
  discountKindOfItems,
  isOrderItemDiscounted,
  movieLinesOf,
  orderItemGross,
  orderItemLabel,
  orderItemName,
  orderItemTotal,
  orderItemsOf,
  orderItemsQuantity,
  vrLinesOf
} from '@/lib/order-items';
import { AdminFilterBar, DateRangeFilter, FilterGroup, FilterSearch, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, type useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import type { TransactionListFilters } from '@/pages/admin/Transactions';

interface Tx {
  id: string;
  booking_code?: string;
  /** The real booking code only (null until the order is paid); the Excel "Mã đặt vé" column reads it */
  real_booking_code?: string | null;
  email: string;
  phone?: string;
  userName: string;
  /** False for a guest order (the customer has no account): the list shows the "Khách vãng lai" badge */
  has_account?: boolean;
  /** The lines of the order (packages as bought), see lib/order-items */
  items: OrderItem[];
  ticketCount: number;
  totalPrice: number;
  originalTotalPrice?: number;
  paymentMethod: string;
  paymentStatus: string;
  is_used: boolean;
  createdAt: Date;
  paidAt?: Date | null;
  updatedAt?: Date | null;
  expired: boolean;
  branch_id?: number | null;
  booking_type?: 'movie' | 'vr' | string;
  voucher_code?: string | null;
  voucher_discount_amount?: number;
  sale_name?: string | null;
  sale_email?: string | null;
}

// Helper Countdown Component cho Transaction Modal
const CountdownTimer = ({ targetDate }: { targetDate: string }) => {
  const [timeLeft, setTimeLeft] = useState<{ minutes: number; seconds: number } | null>(null);

  useEffect(() => {
    if (!targetDate) return;
    const target = new Date(targetDate).getTime();

    const updateTimer = () => {
      const now = new Date().getTime();
      const diff = target - now;

      if (diff <= 0) {
        setTimeLeft({ minutes: 0, seconds: 0 });
      } else {
        const minutes = Math.floor(diff / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);
        setTimeLeft({ minutes, seconds });
      }
    };

    updateTimer();
    const t = setInterval(updateTimer, 1000);
    return () => clearInterval(t);
  }, [targetDate]);

  if (!timeLeft) return null;
  const isDanger = timeLeft.minutes === 0 && timeLeft.seconds < 30;

  return (
    <div
      className={`font-black tabular-nums text-[11px] px-2 py-0.5 rounded-full border -mb-[1px] tracking-tight ${
        isDanger ? 'bg-red-50 text-red-600 border-red-200 animate-pulse' : 'bg-orange-50 text-orange-600 border-orange-200'
      }`}
    >
      {String(timeLeft.minutes).padStart(2, '0')}:{String(timeLeft.seconds).padStart(2, '0')}
    </div>
  );
};

const PACKAGE_LINE_CLASS = 'line-clamp-2 whitespace-normal break-words text-slate-500 mt-0.5 text-[11px] max-w-full';

/** Kind of the order, read from its lines (the stored booking_type only for an order without lines). */
const orderKindLabel = (tx: Tx) => {
  const hasMovie = movieLinesOf(tx.items).length > 0;
  const hasVr = vrLinesOf(tx.items).length > 0;
  if ((hasMovie && hasVr) || (!hasMovie && !hasVr && tx.booking_type === 'combo_vr')) return 'Combo phim + VR';
  if (hasVr || (!hasMovie && tx.booking_type === 'vr')) return 'Trải nghiệm VR';
  return 'Gói vé phim';
};

/** The packages of an order in the list: the kind, then one row per line ("Gói A (x2)"), movie lines first. */
const renderPackageCell = (tx: Tx) => {
  const kindLabel = orderKindLabel(tx);
  const lines = [...movieLinesOf(tx.items), ...vrLinesOf(tx.items)];
  return (
    <div className="flex flex-col gap-0.5 max-w-full">
      <span className="font-bold text-slate-800 text-[11px] uppercase truncate" title={kindLabel}>
        {kindLabel}
      </span>
      {lines.length === 0 ? <span className={PACKAGE_LINE_CLASS}>• ---</span> : null}
      {lines.map((line, position) => (
        <span key={line.id ?? position} className={PACKAGE_LINE_CLASS} title={orderItemLabel(line)}>
          • {orderItemLabel(line)}
        </span>
      ))}
    </div>
  );
};

/**
 * The state of an order as one badge, the same words in the list and in the detail dialog:
 * payment status first, then the ticket use state of a paid order ("Chưa dùng / Đã dùng"). Null for an unknown status.
 */
const orderStatusOf = (
  paymentStatus: string | undefined,
  isUsed: boolean,
  isExpired: boolean
): { text: string; tone: StatusTone } | null => {
  if (paymentStatus === 'expired') return { text: 'Hết hạn thanh toán', tone: 'neutral' };
  if (paymentStatus === 'failed' || paymentStatus === 'cancelled') return { text: 'Đã hủy', tone: 'danger' };
  if (paymentStatus === 'pending') return { text: 'Chờ thanh toán', tone: 'warning' };
  if (paymentStatus === 'paid') {
    if (isUsed) return { text: 'Đã dùng', tone: 'info' };
    if (isExpired) return { text: 'Vé hết hạn', tone: 'warning' };
    return { text: 'Chưa dùng', tone: 'success' };
  }
  return null;
};

/** Two email addresses are the same one when they match trimmed and in lower case; an empty one matches nothing */
const isSameEmail = (first?: string | null, second?: string | null) => {
  const firstEmail = String(first || '').trim().toLowerCase();
  return firstEmail !== '' && firstEmail === String(second || '').trim().toLowerCase();
};

// Status shown in the list
const getTxListStatus = (tx: Tx): { text: string; tone: StatusTone } =>
  orderStatusOf(tx.paymentStatus, Boolean(tx.is_used), Boolean(tx.expired)) ?? { text: 'Không rõ', tone: 'neutral' };

// ============================================================
// MONEY ROWS OF AN ORDER (reconciliation)
// ============================================================

/** One money row of the order (payments) as the transaction detail receives it */
interface OrderMoneyRow {
  source: string;
  amount: number | null;
  bank_ref: string | null;
  account_number: string | null;
  transfer_at: string | null;
  result: string;
  issue: string | null;
  note: string | null;
  staff_name: string | null;
  resolved_at: string | null;
  refund_amount?: number | null;
  refunded_at?: string | null;
  refund_bank_ref?: string | null;
  created_at: string;
}

const MONEY_SOURCE_LABEL: Record<string, string> = {
  sepay: 'Chuyển khoản',
  manual: 'Xác nhận tay',
  free: 'Đơn 0 đ',
  legacy: 'Dữ liệu cũ'
};

/** What became of a money row: accepted, or why it waits / was set aside */
const moneyRowState = (row: OrderMoneyRow): { text: string; tone: StatusTone } => {
  // Paid automatically, but into another account than the branch's: waits for staff until marked handled
  if (row.result === 'matched' && row.issue === 'wrong_account') {
    return row.resolved_at
      ? { text: 'Đã nhận · sai tài khoản chi nhánh, đã xử lý', tone: 'success' }
      : { text: 'Đã nhận · sai tài khoản chi nhánh, chờ xử lý', tone: 'warning' };
  }
  if (row.result === 'matched') return { text: row.staff_name ? `Đã nhận (${row.staff_name})` : 'Đã nhận', tone: 'success' };
  const reason: Record<string, string> = {
    insufficient: 'Chuyển thiếu',
    overpaid: 'Chuyển dư',
    late: 'Tiền về sau hạn',
    duplicate: 'Chuyển trùng',
    ignored: 'Bỏ qua'
  };
  const text = reason[row.result] || row.result;
  return row.resolved_at ? { text: `${text} · đã xử lý`, tone: 'neutral' } : { text: `${text} · chờ xử lý`, tone: 'warning' };
};

// ============================================================
// ORDER DETAIL DIALOG ("Chi tiết đơn", layout A)
//   header: "Đơn" + the order code + copy + status, branch and booking time under it
//   strip:  Tổng tiền | Đã nhận | Soát vé / Hạn dùng / Hạn thanh toán / Ngày hủy | Nội dung CK (2 x 2 on a phone)
//   left:   Gói đã mua (one row per line, totals) and Các khoản tiền của đơn
//   right:  Khách hàng and Lịch sử đơn (timeline from the server, a hollow dot for the next expected step)
// ============================================================

/** The one label style of the dialog: small, sentence case, slate-500 */
const DETAIL_LABEL = 'text-xs font-medium text-slate-500';
/** A white card with a thin border */
const DETAIL_CARD = 'rounded-xl border border-slate-200 bg-white px-4 py-3.5';
/** The heading above a card ("Gói đã mua", "Khách hàng" ...) */
const DETAIL_SECTION_TITLE = 'mb-2 text-[13px] font-bold text-slate-700';
/** A row inside a card, with a thin line between rows: the text on the left, the amount or badge on the right */
const DETAIL_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-slate-100 py-2.5 first:border-t-0 first:pt-0 last:pb-0';
/** The borders between the four cells of the strip: a 2 x 2 grid on a phone, one row from sm */
const STRIP_CELL_BORDERS = ['', 'border-l', 'border-t sm:border-l sm:border-t-0', 'border-l border-t sm:border-t-0'];
/** The kind tag before a package name */
const LINE_KIND_TAG = {
  movie: 'bg-blue-50 text-blue-700',
  vr: 'bg-violet-50 text-violet-700'
};
/** The dot of a history step; the others are blue */
const HISTORY_DOT: Record<string, string> = {
  money_issue: 'bg-amber-500',
  cancel_payment: 'bg-red-500',
  cancelled: 'bg-red-500',
  payment_expired: 'bg-slate-400'
};

/** One step of "Lịch sử đơn" as the transaction detail receives it (oldest first) */
interface OrderHistoryStep {
  at: string;
  kind: string;
  text: string;
  staff_name: string | null;
  detail: string | null;
}

/** One cell of the strip under the header */
interface SummaryCell {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** Size and colour of the value; text-sm semibold when left out */
  valueClass?: string;
}

/** "07/12 09:07": the dialog's date and time without the year, for the small lines of the strip */
const formatShortDateTime = (value?: string | null) => formatVnDateTime(value).replace(/\/\d{4}/, '');

/** "07/12" */
const formatShortDate = (value?: string | null) => formatShortDateTime(value).split(' ')[0];

/** The parts that have a value, joined with " · " */
const joinParts = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(' · ');

/** A code in the code font with a copy button next to it; says so when the clipboard refuses */
function CopyableText({ text, label, className }: { text: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify.copied(label);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The clipboard can be blocked (no permission, not https), so say so instead of claiming success
      notify.error('Không sao chép được, hãy chọn và sao chép thủ công');
    }
  };

  return (
    // flex-wrap: in a narrow cell (the strip on a phone) the copy button moves under the code before the code is cut
    <span className={`inline-flex min-w-0 max-w-full flex-wrap items-center gap-1 ${className || ''}`}>
      <CodeText className="min-w-0 break-all">{text}</CodeText>
      <button
        type="button"
        onClick={handleCopy}
        title={`Sao chép ${label}`}
        aria-label={`Sao chép ${label}`}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-blue-600"
      >
        {copied ? <CheckCheck className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </span>
  );
}

// ---------- SUMMARY STRIP ----------

function OrderSummaryStrip({ cells }: { cells: SummaryCell[] }) {
  return (
    <div className="mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-4">
      {cells.map((cell, position) => (
        <div key={cell.label} className={`min-w-0 border-slate-200 px-3 py-3 sm:px-4 ${STRIP_CELL_BORDERS[position]}`}>
          <p className={DETAIL_LABEL}>{cell.label}</p>
          <div className={`mt-0.5 break-words ${cell.valueClass || 'text-sm font-semibold text-slate-900'}`}>{cell.value}</div>
          {cell.note ? <div className="mt-0.5 text-xs text-slate-500">{cell.note}</div> : null}
        </div>
      ))}
    </div>
  );
}

/** "Đã nhận": the money accepted for the order (its matched money rows), or "Chưa nhận" */
function receivedCellOf(details: any): SummaryCell {
  const rows: OrderMoneyRow[] = Array.isArray(details.payment_rows) ? details.payment_rows : [];
  const matched = rows.filter((row) => row.result === 'matched' && row.amount !== null);
  const method = paymentMethodLabel(details.payment_info?.payment_method);
  const receivedClass = 'text-xl font-bold text-emerald-700';
  if (matched.length > 0) {
    const last = matched[matched.length - 1];
    const how = last.source === 'sepay' ? method : MONEY_SOURCE_LABEL[last.source] || method;
    return {
      label: 'Đã nhận',
      value: formatVnd(matched.reduce((sum, row) => sum + Number(row.amount || 0), 0)),
      valueClass: receivedClass,
      note: joinParts(how, formatShortDateTime(last.transfer_at || last.created_at))
    };
  }
  // An order paid before money rows were kept has none: it was paid in full
  if (details.payment_info?.payment_status === 'paid') {
    return {
      label: 'Đã nhận',
      value: formatVnd(details.booking_details?.total_price),
      valueClass: receivedClass,
      note: joinParts(method, details.payment_info?.paid_at && formatShortDateTime(details.payment_info.paid_at))
    };
  }
  return { label: 'Đã nhận', value: 'Chưa nhận', valueClass: 'text-sm font-medium text-slate-400' };
}

/** What is left of a paid ticket's validity, in the words the dialog always used */
function daysLeftNote(paymentInfo: any): React.ReactNode {
  if (paymentInfo?.expired) return <span className="font-semibold text-red-600">Đã hết hạn sử dụng</span>;
  const daysLeft = paymentInfo?.days_left;
  if (daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft === 0) return <span className="font-medium text-orange-600">Hết hạn hôm nay</span>;
  return <span className={`font-medium ${daysLeft <= 2 ? 'text-orange-600' : 'text-emerald-700'}`}>còn {daysLeft} ngày</span>;
}

/** The third cell follows the order's state: checked in, paid and waiting, closed, or waiting for the money */
function stateCellOf(details: any): SummaryCell {
  const paymentInfo = details.payment_info || {};
  const bookingDetails = details.booking_details || {};
  const status = paymentInfo.payment_status;
  if (bookingDetails.is_used) {
    return {
      label: 'Soát vé',
      value: formatVnDateTime(bookingDetails.checked_in_at),
      note: joinParts(bookingDetails.checked_in_by_staff_name, paymentInfo.expiry_date && `hạn tới ${formatShortDate(paymentInfo.expiry_date)}`)
    };
  }
  if (status === 'paid') {
    return { label: 'Hạn dùng', value: formatVnDateTime(paymentInfo.expiry_date), note: daysLeftNote(paymentInfo) };
  }
  if (status === 'failed' || status === 'cancelled') {
    return {
      label: 'Ngày hủy',
      value: formatVnDateTime(bookingDetails.closed_at || bookingDetails.updated_at),
      valueClass: 'text-sm font-semibold text-red-600'
    };
  }
  return {
    label: 'Hạn thanh toán',
    value: formatVnDateTime(details.payment_expires_at),
    note: status === 'expired' ? 'đã quá hạn' : null
  };
}

function summaryCellsOf(details: any): SummaryCell[] {
  const discount = Number(details.voucher_info?.voucher_discount_amount || 0);
  const transferText = details.booking_details?.pay_txt_code || details.payment_info?.transaction_id || '';
  return [
    {
      label: 'Tổng tiền',
      value: formatVnd(details.booking_details?.total_price),
      valueClass: 'text-xl font-bold text-slate-900',
      note: discount > 0 ? `đã trừ voucher ${formatVnd(discount)}` : null
    },
    receivedCellOf(details),
    stateCellOf(details),
    {
      label: 'Nội dung CK',
      value: transferText ? <CopyableText text={transferText} label="nội dung chuyển khoản" /> : EMPTY_VALUE,
      valueClass: 'text-[13px] font-semibold text-slate-900'
    }
  ];
}

// ---------- PACKAGES ----------

/** One line of the order: kind, name and line total, then code · unit price × quantity · length, and its movies */
function OrderLineRow({ item }: { item: OrderItem }) {
  const isVr = item.package_type === 'vr';
  const discounted = isOrderItemDiscounted(item);
  const meta = joinParts(
    item.package_code,
    `${formatVnd(item.unit_price)} × ${Number(item.quantity || 0)}`,
    isVr && formatDurationMinutes(item.duration_min)
  );
  return (
    <div className={DETAIL_ROW}>
      <p className="min-w-0 break-words text-sm font-semibold text-slate-900">
        <span className={`mr-1.5 rounded px-1.5 py-px text-[11px] font-bold ${LINE_KIND_TAG[isVr ? 'vr' : 'movie']}`}>
          {isVr ? 'VR' : 'Phim'}
        </span>
        {orderItemName(item)}
      </p>
      <p className="flex flex-col items-end whitespace-nowrap text-right text-sm font-semibold text-slate-900">
        {discounted ? <span className="text-xs font-normal text-slate-400 line-through">{formatVnd(orderItemGross(item))}</span> : null}
        {formatVnd(orderItemTotal(item))}
      </p>
      <div className="col-span-2 text-xs text-slate-500">
        {meta}
        {discounted ? <span className="text-emerald-700"> · được giảm {formatVnd(item.voucher_discount_amount)}</span> : null}
        <OrderItemMovieList item={item} />
      </div>
    </div>
  );
}

/** "Tạm tính" and the voucher only for an order with a voucher, then "Tổng tiền" */
function OrderTotals({ details, items }: { details: any; items: OrderItem[] }) {
  const voucher = details.voucher_info || {};
  const hasVoucher = Boolean(voucher.voucher_code || voucher.sale_name);
  const discount = Number(voucher.voucher_discount_amount || 0);
  const total = Number(details.booking_details?.total_price || 0);
  const subtotal = Number(details.booking_details?.original_total_price || 0) || total + discount;
  const saleLabel = voucher.sale_name ? `${voucher.sale_name}${voucher.sale_email ? ` (${voucher.sale_email})` : ''}` : 'Voucher chung';
  return (
    <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-dashed border-slate-300 pt-2.5 text-sm">
      {hasVoucher ? (
        <>
          <span className="text-slate-600">Tạm tính</span>
          <span className="whitespace-nowrap text-right text-slate-700">{formatVnd(subtotal)}</span>
          <span className="min-w-0 text-slate-600">
            {discount > 0 ? voucherScopeLabel(discountKindOfItems(items)) : 'Giảm giá'}
            {voucher.voucher_code ? (
              <>
                {' · '}
                <CodeText className="text-xs text-purple-700">{voucher.voucher_code}</CodeText>
              </>
            ) : null}
          </span>
          <span className="whitespace-nowrap text-right font-medium text-emerald-700">
            {discount > 0 ? `-${formatVnd(discount)}` : formatVnd(0)}
          </span>
          <span className="col-span-2 text-xs text-slate-500">Nhân viên bán hàng phụ trách: {saleLabel}</span>
        </>
      ) : null}
      <span className="text-base font-bold text-slate-900">Tổng tiền</span>
      <span className="whitespace-nowrap text-right text-base font-bold text-slate-900">{formatVnd(total)}</span>
    </div>
  );
}

// ---------- MONEY ROWS ----------

/** Every money row of the order (reconciliation with the bank statement), one row each, the state badge on the right */
function OrderMoneyRows({ rows }: { rows: OrderMoneyRow[] }) {
  return (
    <div className={DETAIL_CARD}>
      {rows.map((row, index) => {
        const state = moneyRowState(row);
        return (
          <div key={index} className={`${DETAIL_ROW} text-[13px]`}>
            {/* On a phone the badge goes under the text, so the bank reference keeps the row's full width */}
            <p className="col-span-2 min-w-0 break-words text-slate-700 sm:col-span-1">
              <span className="font-bold text-slate-900">{row.amount === null ? 'Không rõ số tiền' : formatVnd(row.amount)}</span>
              {' · '}
              {MONEY_SOURCE_LABEL[row.source] || row.source}
              {row.bank_ref ? (
                <>
                  {' · mã GD '}
                  {/* break-words: the whole code moves to the next line, it is cut only when longer than a line */}
                  <CodeText className="break-words text-xs">{row.bank_ref}</CodeText>
                </>
              ) : null}
            </p>
            <StatusBadge
              tone={state.tone}
              className="col-span-2 h-fit max-w-[11rem] justify-self-start whitespace-normal text-center leading-snug sm:col-span-1 sm:justify-self-auto"
            >
              {state.text}
            </StatusBadge>
            <p className="col-span-2 text-xs text-slate-500">{joinParts(formatVnDateTime(row.transfer_at || row.created_at), row.note)}</p>
            {row.refund_amount ? (
              <div className="col-span-2 text-xs">
                <RefundSummary refund={{ amount: row.refund_amount, at: row.refunded_at || null, bank_ref: row.refund_bank_ref || null }} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

// ---------- CUSTOMER ----------

function CustomerCard({ user }: { user: any }) {
  // An order without an account (guest checkout) has no sign-in email
  const isGuest = !user?.email_auth;
  const termClass = `${DETAIL_LABEL} pt-0.5`;
  return (
    <div className={DETAIL_CARD}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className={termClass}>Họ tên</dt>
        <dd className="break-words font-medium text-slate-900">
          {user?.fullname || EMPTY_VALUE}
          {isGuest ? <GuestBadge className="ml-2 align-[1px]" /> : null}
        </dd>
        <dt className={termClass}>Email</dt>
        <dd className="break-all font-medium">
          {user?.email ? (
            <a href={`mailto:${user.email}`} className="text-blue-600 hover:underline">
              {user.email}
            </a>
          ) : (
            EMPTY_VALUE
          )}
        </dd>
        {/* The sign-in email only when it is not the same address as the order email */}
        {!isGuest && !isSameEmail(user.email_auth, user.email) ? (
          <>
            <dt className={termClass}>Email tài khoản</dt>
            <dd className="break-all font-medium text-slate-900">{user.email_auth}</dd>
          </>
        ) : null}
        <dt className={termClass}>Điện thoại</dt>
        <dd className="font-medium text-slate-900">{user?.phone || EMPTY_VALUE}</dd>
      </dl>
    </div>
  );
}

// ---------- HISTORY ----------

/** The step the order waits for, shown as a hollow last dot: the payment of an unpaid order, the check-in of a paid one */
function nextStepOf(details: any): { text: string; detail: string | null } | null {
  const status = details.payment_info?.payment_status;
  if (status === 'pending') {
    return {
      text: 'Chờ khách thanh toán',
      detail: details.payment_expires_at ? `hạn thanh toán tới ${formatVnDateTime(details.payment_expires_at)}` : null
    };
  }
  if (status === 'paid' && !details.booking_details?.is_used && !details.payment_info?.expired) {
    const expiry = details.payment_info?.expiry_date;
    return { text: 'Chưa soát vé', detail: expiry ? `hạn dùng tới ${formatVnDateTime(expiry)}` : null };
  }
  return null;
}

function HistoryItem({
  text,
  when,
  staffName,
  detail,
  dotClass,
  hollow = false,
  isLast
}: {
  text: string;
  when: string | null;
  staffName: string | null;
  detail: string | null;
  dotClass?: string;
  hollow?: boolean;
  isLast: boolean;
}) {
  const parts: React.ReactNode[] = [];
  if (when) parts.push(when);
  if (staffName) parts.push(<span className="text-slate-700">{staffName}</span>);
  if (detail) parts.push(detail);
  return (
    <li className={`relative pl-5 ${isLast ? '' : 'pb-3'}`}>
      <span
        aria-hidden
        className={`absolute left-1 top-1.5 h-2 w-2 rounded-full ${hollow ? 'border-[1.5px] border-slate-400 bg-white' : dotClass || 'bg-blue-600'}`}
      />
      {isLast ? null : <span aria-hidden className="absolute bottom-0 left-[7.5px] top-4 w-px bg-slate-200" />}
      <p className={`text-sm font-medium ${hollow ? 'text-slate-500' : 'text-slate-900'}`}>{text}</p>
      {parts.length > 0 ? (
        <p className="text-xs text-slate-500">
          {parts.map((part, position) => (
            <React.Fragment key={position}>
              {position > 0 ? ' · ' : null}
              {part}
            </React.Fragment>
          ))}
        </p>
      ) : null}
    </li>
  );
}

function OrderHistoryCard({ details }: { details: any }) {
  const steps: OrderHistoryStep[] = Array.isArray(details.history) ? details.history : [];
  const next = nextStepOf(details);
  if (steps.length === 0 && !next) {
    return <div className={`${DETAIL_CARD} text-sm text-slate-400`}>Chưa có lịch sử</div>;
  }
  return (
    <div className={DETAIL_CARD}>
      <ol>
        {steps.map((step, position) => (
          <HistoryItem
            key={`${step.at}-${position}`}
            text={step.text}
            when={formatVnDateTime(step.at)}
            staffName={step.staff_name}
            detail={step.detail}
            dotClass={HISTORY_DOT[step.kind]}
            isLast={!next && position === steps.length - 1}
          />
        ))}
        {next ? <HistoryItem text={next.text} when={null} staffName={null} detail={next.detail} hollow isLast /> : null}
      </ol>
    </div>
  );
}

/** The list filters as the API reads them (the Excel export sends the same) */
export function transaction_api_filters(filters: TransactionListFilters) {
  return {
    searchText: filters.q,
    status: filters.status || 'all',
    booking_type: (filters.type || 'all') as 'all' | 'movie' | 'vr' | 'combo',
    branch_id: filters.branch ? Number(filters.branch) : undefined,
    date_field: (filters.date_field === 'paid' ? 'paid' : 'created') as 'created' | 'paid',
    from: filters.from || undefined,
    to: filters.to || undefined,
    use_state: filters.use_state as '' | 'unused' | 'used' | 'expired' | 'expiring',
    sort: (filters.sort || 'created_at') as 'created_at' | 'paid_at' | 'total_price' | 'ticket_count',
    dir: (filters.dir === 'asc' ? 'asc' : 'desc') as 'asc' | 'desc'
  };
}

// ============================================================
// LIST: filter choices, sorting, row helpers
// ============================================================

const STATUS_OPTIONS = [
  { value: '', label: 'Mọi trạng thái thanh toán' },
  { value: 'pending', label: 'Chờ thanh toán' },
  { value: 'paid', label: 'Đã thanh toán' },
  { value: 'cancelled', label: 'Đã hủy' },
  { value: 'expired', label: 'Hết hạn thanh toán' }
];

// Same order as the voucher scopes: movie, then VR. The three never overlap: a combo order is under "Combo" only
// (server/routes/admin/payments.ts BOOKING_TYPE_VALUES).
const TYPE_OPTIONS = [
  { value: '', label: 'Mọi loại đơn' },
  { value: 'movie', label: 'Chỉ vé phim' },
  { value: 'vr', label: 'Chỉ VR' },
  { value: 'combo', label: 'Combo phim + VR' }
];

// "Quá hạn", not "hết hạn": "Hết hạn thanh toán" in the payment status beside it is an order nobody paid in time
const USE_STATE_OPTIONS = [
  { value: '', label: 'Mọi tình trạng vé' },
  { value: 'unused', label: 'Vé chưa dùng' },
  { value: 'used', label: 'Vé đã dùng' },
  { value: 'expired', label: 'Vé quá hạn, chưa dùng' },
  { value: 'expiring', label: 'Vé sắp quá hạn (chưa dùng)' }
];

// By the payment date only paid orders have one, so the others drop out of the list
const DATE_FIELD_OPTIONS = [
  { value: 'created', label: 'Theo ngày tạo đơn' },
  { value: 'paid', label: 'Theo ngày thanh toán (chỉ đơn đã trả)' }
];

/** The filters "Bỏ lọc" clears (sorting is not a filter; the date field only matters with dates) */
const CLEARED_FILTERS: Partial<TransactionListFilters> = {
  q: '',
  status: '',
  type: '',
  branch: '',
  from: '',
  to: '',
  use_state: '',
  date_field: 'created'
};

const COUNTED_FILTERS: Array<keyof TransactionListFilters> = ['q', 'status', 'type', 'branch', 'use_state'];

/** How many filters are on: the date range counts once */
const active_filter_count = (filters: TransactionListFilters) =>
  COUNTED_FILTERS.filter((name) => filters[name]).length + (filters.from || filters.to ? 1 : 0);

// The first click on a number or date column shows the largest / newest first
const SORT_FIRST_DIR: Record<string, SortDir> = { created_at: 'desc', paid_at: 'desc', total_price: 'desc', ticket_count: 'desc' };

/** An order whose list code is the BK<id> stand-in has nothing the ticket check screen can look up */
const lookup_code_of = (tx: Tx): string => {
  if (tx.real_booking_code) return tx.real_booking_code;
  const code = String(tx.booking_code || '');
  return code && code !== `BK${tx.id}` ? code : '';
};

const QUICK_ACTION_CLASS =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-40';

/** The time cell: how long ago (the payment of a paid order, the stop of a closed one), then the exact times */
function TimeCell({ tx }: { tx: Tx }) {
  const status = getTxListStatus(tx);
  const isStopped = ['failed', 'cancelled', 'expired'].includes(tx.paymentStatus);
  const dateToUse = tx.paymentStatus === 'paid' && tx.paidAt ? tx.paidAt : isStopped ? tx.updatedAt : tx.createdAt;
  const titleLabel = tx.paymentStatus === 'paid' && tx.paidAt ? 'Thanh toán lúc' : isStopped ? 'Hủy hoặc hết hạn lúc' : 'Tạo lúc';
  return (
    <div className="flex cursor-help flex-col gap-0.5" title={`${titleLabel}: ${formatVnDateTime(dateToUse)}`}>
      <span className="text-[11px] font-bold text-slate-700">
        {dateToUse ? formatDistanceToNow(new Date(dateToUse), { addSuffix: true, locale: vi }) : '---'}
      </span>
      {/* Exact times, because staff reconcile against the bank statement */}
      <span className="whitespace-nowrap text-[11px] font-normal text-slate-500">Tạo: {formatVnDateTime(tx.createdAt)}</span>
      {tx.paidAt && <span className="whitespace-nowrap text-[11px] font-normal text-slate-500">TT: {formatVnDateTime(tx.paidAt)}</span>}
      <StatusBadge tone={status.tone} className="w-fit">
        {status.text}
      </StatusBadge>
    </div>
  );
}

function TypeBadge({ bookingType }: { bookingType?: string }) {
  if (bookingType === 'combo_vr') {
    return (
      <StatusBadge tone="warning" className="gap-1 px-1.5 text-[11px]">
        <Film size={9} /> Phim, VR
      </StatusBadge>
    );
  }
  if (bookingType === 'vr') {
    return (
      <StatusBadge tone="neutral" className="gap-1 px-1.5 text-[11px]">
        <Gamepad2 size={9} /> VR
      </StatusBadge>
    );
  }
  return (
    <StatusBadge tone="info" className="gap-1 px-1.5 text-[11px]">
      <Film size={9} /> Phim
    </StatusBadge>
  );
}

function CustomerCell({ tx }: { tx: Tx }) {
  return (
    <div className="flex min-w-0 max-w-full flex-col">
      <span className="line-clamp-2 whitespace-normal break-words text-xs font-semibold text-gray-900" title={tx.userName || 'Khách vãng lai'}>
        {tx.userName || 'Khách vãng lai'}
      </span>
      {tx.has_account === false && <GuestBadge size="sm" className="my-0.5 w-fit" />}
      <span className="truncate text-[11px] text-gray-500" title={tx.email}>
        {tx.email}
      </span>
      {tx.phone && (
        <span className="truncate text-[11px] text-gray-500" title={tx.phone}>
          {tx.phone}
        </span>
      )}
      {tx.voucher_code && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <span className="inline-flex max-w-[110px] items-center rounded bg-purple-100 px-1.5 py-0.5 text-[11px] text-purple-700" title={tx.voucher_code}>
            <Tag size={10} className="mr-1 shrink-0" />
            <CodeText className="min-w-0 truncate">{tx.voucher_code}</CodeText>
          </span>
          {tx.sale_name && (
            <span className="max-w-[55px] truncate text-[11px] font-semibold text-blue-600" title={tx.sale_name}>
              {tx.sale_name}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function RevenueCell({ tx }: { tx: Tx }) {
  return (
    <>
      <div>{formatVnd(tx.totalPrice)}</div>
      {tx.voucher_discount_amount && tx.voucher_discount_amount > 0 ? (
        <div className="text-[11px] font-medium text-emerald-600">-{formatVnd(tx.voucher_discount_amount)}</div>
      ) : null}
      {/* The payment method sits under the amount (it had its own column, too wide for 1366 px screens) */}
      <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{paymentMethodLabel(tx.paymentMethod)}</div>
    </>
  );
}

interface Props {
  data: Tx[];
  totalPages: number;
  // Filters, page and page size, kept in the address bar
  list: ListFilters<TransactionListFilters>;
  // The real number of orders matching the filters (not the rows of this page)
  transactionsLength: number;
  onRefresh: () => void;
  branchOptions: ReturnType<typeof useBranchOptions>;
  isLoading?: boolean;
}

export default function TransactionsContent({ data, totalPages, list, transactionsLength, onRefresh, branchOptions, isLoading = false }: Props) {
  const navigate = useNavigate();
  const hasPermission = useHasStaffPermission();
  const { filters, setFilter, setFilters } = list;
  const branches = branchOptions.branches;
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedTxId, setSelectedTxId] = useState<number | null>(null);
  // The opened row's booking code, so the title shows it while the order itself is loading
  const [selectedTxCode, setSelectedTxCode] = useState('');
  const [txDetails, setTxDetails] = useState<any>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const loadDetails = async (id: number, keepShown = false) => {
    try {
      if (!keepShown) {
        setIsLoadingDetails(true);
        setTxDetails(null);
      }
      setDetailsError(null);
      setTxDetails(await getTransactionById(id));
    } catch (err) {
      setDetailsError('Không tải được thông tin đơn');
      console.error('Lỗi load transaction details:', err);
    } finally {
      setIsLoadingDetails(false);
    }
  };

  useEffect(() => {
    if (isDetailsOpen && selectedTxId) loadDetails(selectedTxId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDetailsOpen, selectedTxId]);

  // The lines of the opened order; an order kept without lines falls back to its stored ticket count
  const detailItems = orderItemsOf(txDetails);
  const detailMovieLines = movieLinesOf(detailItems);
  const detailVrLines = vrLinesOf(detailItems);
  const detailQuantity = orderItemsQuantity(detailItems) || Number(txDetails?.booking_details?.ticket_count || 0);
  const isVrOnlyDetail = detailMovieLines.length === 0 && (detailVrLines.length > 0 || txDetails?.booking_type === 'vr');
  // "3 vé", "2 lượt" (VR only) or "3 vé / lượt" (both kinds)
  const detailQuantityLabel = `${detailQuantity} ${isVrOnlyDetail ? 'lượt' : detailVrLines.length > 0 ? 'vé / lượt' : 'vé'}`;
  // The order's code in the title: the booking code, or the payment reference of an order not paid yet (no booking code)
  const detailBookingCode: string = txDetails?.booking_details?.booking_code || '';
  const detailTitleCode: string = detailBookingCode || txDetails?.booking_details?.pay_txt_code || '';

  const handleViewDetails = (tx: Tx) => {
    // Clear the previous order first, so it never shows for a frame before the new one loads
    setTxDetails(null);
    setDetailsError(null);
    setIsLoadingDetails(true);
    setSelectedTxCode(tx.real_booking_code || '');
    setSelectedTxId(Number(tx.id));
    setIsDetailsOpen(true);
  };

  const canScan = hasPermission('ticket_check', 'scan');
  const canValidate = hasPermission('ticket_check', 'validate');
  const canExport = hasPermission('transactions', 'export');
  const canViewCustomers = hasPermission('users', 'view');

  // ==== FILTERS ====
  const filterCount = active_filter_count(filters);
  const isFiltered = filterCount > 0;
  const clear_filters = () => setFilters(CLEARED_FILTERS);

  // A ticket state is about the tickets of paid orders (the server lists paid orders only for it, payments.ts
  // transactionUseStateCondition): picking one puts the payment status on "Đã thanh toán", and picking any other
  // payment status afterwards drops the ticket state, so the two never ask for an empty list.
  const set_use_state = (value: string) => setFilters({ use_state: value, status: value ? 'paid' : filters.status });
  const set_payment_status = (value: string) => setFilters({ status: value, use_state: value === 'paid' ? filters.use_state : '' });

  const sortState = { sort: filters.sort || 'created_at', dir: (filters.dir as SortDir) || 'desc' };
  const sort_by = (column: string) => {
    const next = next_sort(sortState, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort === 'created_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
  };
  const sortProps = { ...sortState, onSort: sort_by };
  // "Thời gian" sorts by the date the filter reads, so the newest paid orders come first when filtering by payment
  const timeColumn = filters.date_field === 'paid' ? 'paid_at' : 'created_at';

  const change_date_field = (value: string) => {
    const isTimeSort = sortState.sort === 'created_at' || sortState.sort === 'paid_at';
    if (!isTimeSort) {
      setFilter('date_field', value);
      return;
    }
    const nextSort = value === 'paid' ? 'paid_at' : 'created_at';
    setFilters({ date_field: value, sort: nextSort === 'created_at' && sortState.dir === 'desc' ? '' : nextSort });
  };

  // ==== EXPORT ====
  const handleExportAll = async () => {
    try {
      setIsExporting(true);
      notify.info('Đang chuẩn bị dữ liệu xuất...');
      const res = await exportTransactions(transaction_api_filters(filters));
      const items = res?.items || [];
      if (items.length === 0) {
        notify.error('Không có đơn nào khớp bộ lọc');
        return;
      }
      exportTransactionsData(items, branches, 'danh_sach_don_hang_tat_ca');
      if (res?.truncated) {
        notify.warning(`Chỉ xuất ${items.length} trong ${res.total} dòng`, 'Hãy thu hẹp bộ lọc (khoảng ngày, chi nhánh) rồi xuất lại phần còn lại.');
      } else {
        notify.success(`Đã xuất ${items.length} đơn ra file Excel`);
      }
    } catch (err: any) {
      notify.error(err, 'Không xuất được dữ liệu');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCurrentPage = () => {
    if (!data || data.length === 0) {
      notify.error('Không có dữ liệu trên trang hiện tại để xuất');
      return;
    }
    exportTransactionsData(data, branches, `danh_sach_don_hang_trang_${list.page}`);
    notify.success(`Đã xuất ${data.length} đơn của trang ${list.page} ra file Excel`);
  };

  // ==== DETAIL ACTIONS ====
  const handleResendEmail = async () => {
    if (!selectedTxId || isResending) return;
    setIsResending(true);
    try {
      const res = await resendBookingEmailApi(selectedTxId);
      notify.success('Đã gửi lại email vé', res?.message);
      // The history shows the new email
      await loadDetails(selectedTxId, true);
    } catch (err) {
      notify.error(err, 'Không gửi lại được email, vui lòng thử lại');
    } finally {
      setIsResending(false);
    }
  };

  // The state of the open order, shown once: in the dialog title (with the payment countdown while it waits)
  const renderTxStatusBadge = () => {
    const paymentStatus = txDetails?.payment_info?.payment_status;
    const status = orderStatusOf(paymentStatus, Boolean(txDetails?.booking_details?.is_used), Boolean(txDetails?.payment_info?.expired));
    if (!status) return null;
    const badge = <StatusBadge tone={status.tone}>{status.text}</StatusBadge>;
    if (paymentStatus === 'pending' && txDetails?.payment_expires_at) {
      return (
        <span className="inline-flex items-center gap-2">
          <CountdownTimer targetDate={txDetails.payment_expires_at} />
          {badge}
        </span>
      );
    }
    return badge;
  };

  // ==== PAGE HEADER ====
  const renderExportMenu = () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={isExporting} className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:opacity-50`}>
          {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          <span>Xuất Excel</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-xl border-slate-200 p-1.5 shadow-lg">
        <DropdownMenuItem onClick={handleExportAll} className="cursor-pointer gap-2.5 rounded-lg px-3 py-2.5 text-xs font-medium hover:bg-slate-50">
          <Download className="h-4 w-4 text-slate-600" />
          <div className="flex flex-col">
            <span className="font-semibold">Xuất toàn bộ theo bộ lọc</span>
            <span className="text-[11px] text-slate-400">({transactionsLength} đơn)</span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleExportCurrentPage}
          className="cursor-pointer gap-2.5 rounded-lg border-t border-slate-100 px-3 py-2.5 text-xs font-medium hover:bg-slate-50"
        >
          <FileSpreadsheet className="h-4 w-4 text-slate-600" />
          <div className="flex flex-col">
            <span className="font-semibold">Xuất trang hiện tại</span>
            <span className="text-[11px] text-slate-400">({data.length} đơn)</span>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // ==== FILTER BAR ====
  // Line 1: search, status, ticket state | type, branch. Line 2: which date, from - to. At 1024 the groups wrap whole.
  const renderToolbar = () => (
    <AdminFilterBar
      summary={isFiltered ? loading_count_text(isLoading, transactionsLength, `${transactionsLength} kết quả`) : undefined}
      activeCount={filterCount}
      onClear={clear_filters}
      secondRow={
        <FilterGroup>
          <FilterSelect
            label="Lọc ngày theo"
            value={filters.date_field === 'paid' ? 'paid' : 'created'}
            onChange={change_date_field}
            options={DATE_FIELD_OPTIONS}
            neutralValue="created"
            widthClass="w-52"
          />
          <DateRangeFilter from={filters.from} to={filters.to} onChange={(from, to) => setFilters({ from, to })} />
        </FilterGroup>
      }
    >
      <FilterGroup>
        <FilterSearch
          value={filters.q}
          onSearch={(text) => setFilter('q', text)}
          placeholder="Mã đặt vé, nội dung CK (CS…), SĐT, email, mã voucher"
          className="sm:w-64"
        />
        <FilterSelect label="Trạng thái thanh toán" value={filters.status} onChange={set_payment_status} options={STATUS_OPTIONS} widthClass="w-44" />
        <FilterSelect
          label="Tình trạng vé"
          value={filters.use_state}
          onChange={set_use_state}
          options={USE_STATE_OPTIONS}
          widthClass="w-48"
        />
      </FilterGroup>
      <FilterGroup>
        <FilterSelect label="Loại đơn" value={filters.type} onChange={(value) => setFilter('type', value)} options={TYPE_OPTIONS} widthClass="w-40" />
        <BranchFilterSelect
          value={filters.branch}
          onChange={(value) => setFilter('branch', value)}
          branches={branches}
          loading={branchOptions.loading}
          failed={branchOptions.failed}
        />
      </FilterGroup>
    </AdminFilterBar>
  );

  // ==== TABLE ====
  // Pending: "Xác nhận thanh toán" (done on the ticket check screen, which needs the confirm right). Paid, unused, not
  // expired: "Soát vé nhanh". Not shown for an order with only the BK<id> stand-in code: there is nothing to look up.
  const renderQuickAction = (tx: Tx) => {
    const code = lookup_code_of(tx);
    if (!code || tx.is_used || tx.expired) return null;
    const isPending = tx.paymentStatus === 'pending';
    if (!isPending && tx.paymentStatus !== 'paid') return null;
    const allowed = isPending ? canScan && canValidate : canScan;
    const label = isPending ? 'Xác nhận thanh toán' : 'Soát vé nhanh';
    const reason = isPending ? 'Cần quyền "Soát vé – Tra cứu" và "Soát vé – Xác nhận vé"' : 'Cần quyền "Soát vé – Tra cứu"';
    const Icon = isPending ? BadgeCheck : TicketIcon;
    return (
      <span title={allowed ? label : `${label}: ${reason}`}>
        <button
          type="button"
          disabled={!allowed}
          onClick={(event) => {
            event.stopPropagation();
            navigate('/ticket-check?code=' + encodeURIComponent(code));
          }}
          aria-label={label}
          className={`${QUICK_ACTION_CLASS} ${
            isPending ? 'text-amber-600 hover:border-amber-200 hover:bg-amber-50' : 'text-teal-600 hover:border-teal-200 hover:bg-teal-50'
          }`}
        >
          <Icon className="h-4 w-4" />
        </button>
      </span>
    );
  };

  const renderBranchCell = (tx: Tx) => {
    // Orders can arrive before the branch names: no "Chi nhánh đã xóa" on every row meanwhile
    if (branchOptions.loading && tx.branch_id) return <Skeleton className="h-4 w-24" />;
    const branch = branches.find((item) => item.id === tx.branch_id);
    if (branch) return <BranchName name={branch.name} />;
    // The list of branches leaves out deleted ones; an order always had one branch
    return <span className="text-[12px] italic text-slate-400">{tx.branch_id ? 'Chi nhánh đã xóa' : 'Chưa có chi nhánh'}</span>;
  };

  const renderRow = (tx: Tx) => (
    <TableRow key={tx.id} className="min-h-[52px] border-b border-gray-200 transition-colors hover:bg-gray-50">
      <TableCell className={`px-2 text-xs text-gray-600 ${ADMIN_COL_TEXT}`} title={`Mã đặt vé: ${tx.booking_code || tx.id}`}>
        {tx.booking_code ? <CodeText>{tx.booking_code}</CodeText> : `#${tx.id}`}
      </TableCell>
      <TableCell className={`px-2.5 text-slate-600 ${ADMIN_COL_TEXT}`}>{renderBranchCell(tx)}</TableCell>
      <TableCell className={`px-2.5 ${ADMIN_COL_TEXT}`}>
        <CustomerCell tx={tx} />
      </TableCell>
      <TableCell className={`px-1.5 ${ADMIN_COL_CHIP}`}>
        <TypeBadge bookingType={tx.booking_type} />
      </TableCell>
      <TableCell className={`px-2.5 text-[11px] font-medium leading-tight text-slate-700 ${ADMIN_COL_TEXT}`}>{renderPackageCell(tx)}</TableCell>
      <TableCell className={`px-1 text-xs font-semibold text-slate-800 ${ADMIN_COL_CHIP}`}>{tx.ticketCount}</TableCell>
      <TableCell className={`whitespace-nowrap px-2 text-xs font-bold text-blue-700 ${ADMIN_COL_NUM}`}>
        <RevenueCell tx={tx} />
      </TableCell>
      <TableCell className={`px-2 text-[11px] font-medium text-slate-500 ${ADMIN_COL_TEXT}`}>
        <TimeCell tx={tx} />
      </TableCell>
      <TableCell className={`pl-1 pr-3 ${ADMIN_COL_ACTIONS}`}>
        <RowActions>
          {renderQuickAction(tx)}
          <RowActionButton action="view" label={`Xem chi tiết đơn ${tx.booking_code || ''}`.trim()} onClick={() => handleViewDetails(tx)} />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTableBody = () => {
    if (isLoading) {
      return (
        <TableRow>
          <TableCell colSpan={9} className="p-0">
            <TableSkeleton rows={5} />
          </TableCell>
        </TableRow>
      );
    }
    if (data.length === 0) {
      return (
        <TableRow>
          <TableCell colSpan={9} className="p-0">
            {filterCount > 0 ? (
              <EmptyState title="Không có đơn khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
            ) : (
              <EmptyState title="Chưa có đơn nào" />
            )}
          </TableCell>
        </TableRow>
      );
    }
    return data.map(renderRow);
  };

  // Short columns have a fixed width; branch, customer and product take what is left, so a wider screen widens only them.
  // Below 1040px the table scrolls sideways. Widths measured on real rows 04/12; the code column fits 14 characters.
  const renderTable = () => (
    <div className="overflow-x-auto">
      <Table className="w-full min-w-[1040px] table-fixed">
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <TableHead className={`w-[136px] px-2 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Mã đặt vé</TableHead>
            <TableHead className={`px-2.5 min-[1700px]:w-[16%] ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Chi nhánh</TableHead>
            <TableHead className={`px-2.5 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Khách hàng</TableHead>
            <TableHead className={`w-[86px] px-1.5 ${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Loại</TableHead>
            <TableHead className={`w-[17%] px-2.5 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Sản phẩm</TableHead>
            <SortableHead label="SL" column="ticket_count" align={ADMIN_COL_CHIP} className="w-[52px] whitespace-nowrap px-1" {...sortProps} />
            <SortableHead label="Doanh thu" column="total_price" align={ADMIN_COL_NUM} className="w-[116px] px-2 min-[1700px]:w-[140px]" {...sortProps} />
            <SortableHead label="Thời gian" column={timeColumn} className="w-[150px] px-2 min-[1700px]:w-[190px]" {...sortProps} />
            <TableHead className={`w-[80px] pl-1 pr-3 ${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{renderTableBody()}</TableBody>
      </Table>
    </div>
  );

  // ==== DETAIL DIALOG ====
  const renderDetailActions = () => {
    if (!txDetails) return undefined;
    const customerEmail = String(txDetails.user?.email || '').trim();
    const isPaid = txDetails.payment_info?.payment_status === 'paid';
    const customerBlock = !canViewCustomers ? 'Cần quyền "Khách hàng – Xem"' : !customerEmail ? 'Đơn không có email khách' : '';
    const resendBlock = !canValidate ? 'Cần quyền "Soát vé – Xác nhận vé"' : !isPaid ? 'Chỉ gửi lại email cho đơn đã thanh toán' : !customerEmail ? 'Đơn không có email' : '';
    // A guest (no account, same test as the "vãng lai" chip) has nothing to open under Khách hàng, so the button is left out
    const isGuestOrder = !txDetails.user?.email_auth;
    return (
      <div className="mr-auto flex flex-wrap items-center gap-2">
        {!isGuestOrder && (
        <span title={customerBlock || `Mở Khách hàng, lọc theo ${customerEmail}`}>
          <button
            type="button"
            disabled={Boolean(customerBlock)}
            onClick={() => {
              setIsDetailsOpen(false);
              navigate('/users?q=' + encodeURIComponent(customerEmail));
            }}
            className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <UserRound className="h-4 w-4" />
            Xem khách hàng
          </button>
        </span>
        )}
        <span title={resendBlock || `Gửi lại email vé tới ${customerEmail}`}>
          <button
            type="button"
            disabled={Boolean(resendBlock) || isResending}
            onClick={handleResendEmail}
            className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isResending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Gửi lại email vé
          </button>
        </span>
        {detailBookingCode ? (
          <span title={canScan ? 'Mở đơn ở màn Soát vé' : 'Cần quyền "Soát vé – Tra cứu"'}>
            <button
              type="button"
              disabled={!canScan}
              onClick={() => {
                setIsDetailsOpen(false);
                navigate('/ticket-check?code=' + encodeURIComponent(detailBookingCode));
              }}
              className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              Mở ở Soát vé
              <ArrowRight className="h-4 w-4" />
            </button>
          </span>
        ) : null}
      </div>
    );
  };

  const renderDetailBody = () => {
    if (isLoadingDetails) return <InlineLoading />;
    if (detailsError) {
      return <div className="rounded-xl border border-red-100 bg-red-50 py-12 text-center text-sm font-semibold text-red-600">{detailsError}</div>;
    }
    if (!txDetails) return null;
    return (
      <>
        <OrderSummaryStrip cells={summaryCellsOf(txDetails)} />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Left: what was bought and the money of the order */}
          <div className="min-w-0 space-y-5">
            <section>
              <h3 className={DETAIL_SECTION_TITLE}>Gói đã mua · {detailQuantityLabel}</h3>
              <div className={DETAIL_CARD}>
                {detailItems.length === 0 ? (
                  <p className="text-sm text-slate-400">Không có chi tiết gói</p>
                ) : (
                  [...detailMovieLines, ...detailVrLines].map((item, position) => <OrderLineRow key={item.id ?? position} item={item} />)
                )}
                <OrderTotals details={txDetails} items={detailItems} />
              </div>
            </section>

            {Array.isArray(txDetails.payment_rows) && txDetails.payment_rows.length > 0 ? (
              <section>
                <h3 className={DETAIL_SECTION_TITLE}>Các khoản tiền của đơn</h3>
                <OrderMoneyRows rows={txDetails.payment_rows} />
              </section>
            ) : null}
          </div>

          {/* Right: who ordered and what happened to the order */}
          <div className="min-w-0 space-y-5">
            <section>
              <h3 className={DETAIL_SECTION_TITLE}>Khách hàng</h3>
              <CustomerCard user={txDetails.user} />
            </section>
            <section>
              <h3 className={DETAIL_SECTION_TITLE}>Lịch sử đơn</h3>
              <OrderHistoryCard details={txDetails} />
            </section>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Đơn hàng"
        description={loading_count_text(
          isLoading,
          transactionsLength,
          isFiltered ? `${transactionsLength} đơn khớp bộ lọc` : `Tổng cộng ${transactionsLength} đơn`
        )}
        actions={
          <>
            <RefreshButton onClick={onRefresh} loading={isLoading} />
            {canExport && renderExportMenu()}
          </>
        }
      />

      {renderToolbar()}

      <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

      <AdminPagination
        page={list.page}
        totalPages={totalPages}
        onPageChange={list.setPage}
        totalLabel={loading_count_text(isLoading, transactionsLength, `${transactionsLength} đơn`)}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />

      {/* --- MODAL CHI TIẾT ĐƠN (layout A) --- */}
      <AdminDialog
        open={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        mode="view"
        size="lg"
        flushBody
        title={
          (txDetails ? detailTitleCode : selectedTxCode) ? (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              Đơn
              <CopyableText
                text={txDetails ? detailTitleCode : selectedTxCode}
                label={!txDetails || detailBookingCode ? 'mã đặt vé' : 'nội dung chuyển khoản'}
              />
            </span>
          ) : (
            'Chi tiết đơn'
          )
        }
        titleExtra={txDetails ? renderTxStatusBadge() : null}
        subtitle={
          txDetails ? (
            // The dot stays after the branch, so a phone wraps the booking time onto its own line without a leading dot
            <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-[13px]">
              {txDetails.branch?.name ? (
                <span className="inline-flex items-baseline gap-x-1.5">
                  <BranchName name={txDetails.branch.name} layout="inline" />
                  <span aria-hidden>·</span>
                </span>
              ) : null}
              <span>đặt trên web lúc {formatVnDateTime(txDetails.booking_details?.created_at)}</span>
            </span>
          ) : undefined
        }
        footer={
          // Not the footer's "leading" slot: it does not wrap, and three buttons do not fit a phone on one line
          <>
            {renderDetailActions()}
            <AdminDialogFooter onCancel={() => setIsDetailsOpen(false)} cancelText={ADMIN_TEXT.close} />
          </>
        }
      >
        <div className="px-4 py-5 sm:p-6">{renderDetailBody()}</div>
      </AdminDialog>
    </div>
  );
}
