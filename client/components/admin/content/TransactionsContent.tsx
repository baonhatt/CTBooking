import React, { useState, useEffect } from 'react';
import { BranchName } from '@/components/admin/BranchName';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useNavigate } from 'react-router-dom';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { getTransactionById, exportTransactions } from '@/lib/api';
import { EMPTY_VALUE, formatVnd, formatVnDateTime, paymentMethodLabel } from '@/lib/format';
import { exportTransactionsData } from '@/lib/exportUtils';
import {
  ArrowRight,
  CheckCheck,
  Copy,
  TicketIcon,
  Search,
  Loader2,
  RefreshCw,
  SortAsc,
  SortDesc,
  FilterX,
  Gamepad2,
  Film,
  Download,
  FileSpreadsheet,
  Tag
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { vi } from 'date-fns/locale';
import { useStaffPermission, useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge, type StatusTone } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { VnDateInput } from '@/components/admin/common/VnDateInput';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton, InlineLoading } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS
} from '@/components/admin/common/adminTokens';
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

interface Tx {
  id: string;
  booking_code?: string;
  /** The real booking code only (null until the order is paid); the Excel "Mã đặt vé" column reads it */
  real_booking_code?: string | null;
  email: string;
  phone?: string;
  userName: string;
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

const FILTER_SELECT_CLASS =
  'h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 shadow-sm outline-none focus:ring-2 focus:ring-blue-600/20';

// The date range fields (dd/mm/yyyy text with a calendar button)
const DATE_FILTER_INPUT_CLASS = 'h-7 rounded-lg border-0 bg-white pl-2 text-xs shadow-sm';

const ICON_BUTTON_CLASS =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition-all hover:bg-slate-50 active:scale-95';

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
          {isGuest ? (
            <span className="ml-1.5 inline-flex rounded-full border border-slate-200 bg-slate-100 px-2 py-px text-[11px] font-medium text-slate-600">
              vãng lai
            </span>
          ) : null}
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

interface Props {
  data: Tx[];
  totalPages: number;
  currentPage: number;
  setPage: (p: number) => void;
  txQuery: string;
  setTxQuery: (q: string) => void;
  transactionsLength: number;
  onRefresh: () => void;
  txStatus?: 'paid' | 'all';
  setTxStatus?: (status: 'paid' | 'all') => void;
  sortKey?: 'created_at' | 'paid_at';
  sortDir?: 'asc' | 'desc';
  setSortKey?: (k: 'created_at' | 'paid_at') => void;
  setSortDir?: (d: 'asc' | 'desc') => void;
  paymentMethod?: string;
  setPaymentMethod?: (m: string) => void;
  fromDate?: string;
  toDate?: string;
  setFromDate?: (v: string) => void;
  setToDate?: (v: string) => void;
  bookingTypeFilter?: 'all' | 'movie' | 'vr';
  setBookingTypeFilter?: (v: 'all' | 'movie' | 'vr') => void;
  isLoading?: boolean;
  branches?: any[];
  selectedBranchId?: number | 'all' | null;
  setSelectedBranchId?: (id: number | 'all' | null) => void;
}

export default function TransactionsContent({
  data,
  totalPages,
  currentPage,
  setPage,
  txQuery,
  setTxQuery,
  transactionsLength,
  onRefresh,
  txStatus = 'paid',
  setTxStatus,
  sortKey = 'created_at',
  sortDir = 'desc',
  setSortKey = () => {},
  setSortDir = () => {},
  paymentMethod = '',
  setPaymentMethod = () => {},
  fromDate = '',
  toDate = '',
  setFromDate = () => {},
  setToDate = () => {},
  bookingTypeFilter = 'all',
  setBookingTypeFilter = () => {},
  isLoading = false,
  branches = [],
  selectedBranchId = null,
  setSelectedBranchId = () => {}
}: Props) {
  const navigate = useNavigate();
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedTxId, setSelectedTxId] = useState<number | null>(null);
  const [txDetails, setTxDetails] = useState<any>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  useEffect(() => {
    if (isDetailsOpen && selectedTxId) {
      (async () => {
        try {
          setIsLoadingDetails(true);
          setDetailsError(null);
          setTxDetails(null);
          const details = await getTransactionById(selectedTxId);
          setTxDetails(details);
        } catch (err) {
          setDetailsError('Không tải được thông tin đơn');
          console.error('Lỗi load transaction details:', err);
        } finally {
          setIsLoadingDetails(false);
        }
      })();
    }
  }, [isDetailsOpen, selectedTxId]);

  // The lines of the opened order; an order kept without lines falls back to its stored ticket count
  const detailItems = orderItemsOf(txDetails);
  const detailMovieLines = movieLinesOf(detailItems);
  const detailVrLines = vrLinesOf(detailItems);
  const detailQuantity = orderItemsQuantity(detailItems) || Number(txDetails?.booking_details?.ticket_count || 0);
  const isVrOnlyDetail =
    detailMovieLines.length === 0 && (detailVrLines.length > 0 || txDetails?.booking_type === 'vr');
  // "3 vé", "2 lượt" (VR only) or "3 vé / lượt" (both kinds)
  const detailQuantityLabel = `${detailQuantity} ${
    isVrOnlyDetail ? 'lượt' : detailVrLines.length > 0 ? 'vé / lượt' : 'vé'
  }`;
  // The order's code in the title: the booking code, or the payment reference of an order not paid yet (no booking code)
  const detailBookingCode: string = txDetails?.booking_details?.booking_code || '';
  const detailTitleCode: string = detailBookingCode || txDetails?.booking_details?.pay_txt_code || '';

  const handleViewDetails = (tx: Tx) => {
    setSelectedTxId(Number(tx.id));
    setIsDetailsOpen(true);
  };
  // "Mở ở Soát vé" in the dialog footer, for staff who may check tickets in
  const canOpenTicketCheck = useStaffPermission('ticket_check', 'scan');
  const isSuperAdmin = useIsSuperAdmin();
  const permissions = useStaffPermissions();
  const canExport =
    isSuperAdmin ||
    permissions.some(
      (p) => (p.module === 'transactions' || p.module === '*') && (p.action === 'export' || p.action === '*')
    );
  const [localTxQuery, setLocalTxQuery] = useState(txQuery);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    setLocalTxQuery(txQuery);
  }, [txQuery]);

  const handleSearchTx = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setTxQuery(localTxQuery);
    setPage(1);
  };

  const handleExportAll = async () => {
    try {
      setIsExporting(true);
      notify.info('Đang chuẩn bị dữ liệu xuất...');
      const res = await exportTransactions({
        searchText: txQuery,
        status: txStatus,
        sort: sortKey,
        dir: sortDir,
        payment_method: paymentMethod || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        branch_id: selectedBranchId,
        booking_type: bookingTypeFilter
      });
      const items = res?.items || [];
      if (items.length === 0) {
        notify.error('Không có đơn nào khớp bộ lọc');
        return;
      }
      exportTransactionsData(items, branches, 'danh_sach_don_hang_tat_ca');
      if (res?.truncated) {
        notify.warning(
          `Chỉ xuất ${items.length} trong ${res.total} dòng`,
          'Hãy thu hẹp bộ lọc (khoảng ngày, chi nhánh) rồi xuất lại phần còn lại.'
        );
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
    exportTransactionsData(data, branches, `danh_sach_don_hang_trang_${currentPage}`);
    notify.success(`Đã xuất ${data.length} đơn của trang ${currentPage} ra file Excel`);
  };

  // The state of the open order, shown once: in the dialog title (with the payment countdown while it waits)
  const renderTxStatusBadge = () => {
    const paymentStatus = txDetails?.payment_info?.payment_status;
    const status = orderStatusOf(
      paymentStatus,
      Boolean(txDetails?.booking_details?.is_used),
      Boolean(txDetails?.payment_info?.expired)
    );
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

  // The branch counts as a filter only for the siêu quản trị (other staff always see their own branch)
  const hasBranchFilter = isSuperAdmin && selectedBranchId !== null && selectedBranchId !== 'all';
  // The "Đã thanh toán" switch hides unpaid orders, so it is a filter too (the page opens with it off)
  const hasListFilter = Boolean(
    txQuery || fromDate || toDate || paymentMethod || bookingTypeFilter !== 'all' || hasBranchFilter || txStatus === 'paid'
  );

  // "Xóa bộ lọc" in the toolbar and "Bỏ lọc" in the empty list: every filter back to its start value
  const clear_filters = () => {
    setTxQuery('');
    setTxStatus?.('all');
    setSortKey?.('created_at');
    setSortDir?.('desc');
    setPaymentMethod?.('');
    setFromDate?.('');
    setToDate?.('');
    setBookingTypeFilter?.('all');
    if (isSuperAdmin) setSelectedBranchId('all');
    setPage(1);
    notify.info('Đã đặt lại bộ lọc');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Đơn hàng"
        description={`${transactionsLength} đơn. Tra cứu, đối soát và xuất Excel.`}
        actions={
          <>
            {canExport && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={isExporting}
                    className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:opacity-50`}
                  >
                    {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span>Xuất Excel</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 rounded-xl border-slate-200 p-1.5 shadow-lg">
                  <DropdownMenuItem
                    onClick={handleExportAll}
                    className="cursor-pointer gap-2.5 rounded-lg px-3 py-2.5 text-xs font-medium hover:bg-slate-50"
                  >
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
            )}

            <button type="button" onClick={onRefresh} className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}>
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              {ADMIN_TEXT.refresh}
            </button>
          </>
        }
      />

      <div className={`${ADMIN_CARD} flex flex-col gap-4 p-4`}>
        {/* ROW 1: Primary — tìm kiếm + phân loại + trạng thái */}
        <div className="flex flex-wrap items-center gap-3">
          <form
            onSubmit={handleSearchTx}
            className="flex flex-1 min-w-[260px] max-w-md gap-2"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <Input
                aria-label="Tìm email, số điện thoại hoặc mã đặt vé"
                placeholder="Tìm email, SĐT hoặc mã đặt vé..."
                value={localTxQuery}
                onChange={(e) => setLocalTxQuery(e.target.value)}
                className="h-10 rounded-xl border-slate-200 bg-slate-50 pl-10 transition-all focus:bg-white focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <button type="submit" className={`${ADMIN_BTN_PRIMARY} inline-flex shrink-0 items-center gap-2`}>
              <Search className="h-4 w-4" />
              {ADMIN_TEXT.search}
            </button>
          </form>

          {/* Pills loại booking */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 h-10">
            <button
              onClick={() => { setBookingTypeFilter?.('all'); setPage(1); }}
              className={`px-3 h-7 rounded-lg text-xs font-bold transition-all ${bookingTypeFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >Tất cả</button>
            <button
              onClick={() => { setBookingTypeFilter?.('movie'); setPage(1); }}
              className={`px-3 h-7 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${bookingTypeFilter === 'movie' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600'}`}
            ><Film size={11} /> Vé phim</button>
            <button
              onClick={() => { setBookingTypeFilter?.('vr'); setPage(1); }}
              className={`px-3 h-7 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${bookingTypeFilter === 'vr' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-500 hover:text-purple-600'}`}
            ><Gamepad2 size={11} /> Trải nghiệm VR</button>
          </div>

          {/* Toggle đã thanh toán */}
          <div className="flex items-center gap-2.5 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 h-10">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Đã thanh toán</span>
            <Switch
              checked={txStatus === 'paid'}
              onCheckedChange={(val) => setTxStatus?.(val ? 'paid' : 'all')}
              className="data-[state=checked]:bg-green-500 data-[state=unchecked]:bg-gray-300 cursor-pointer"
            />
          </div>
        </div>

        {/* DIVIDER */}
        <div className="h-px bg-slate-100" />

        {/* ROW 2: Secondary — lọc theo điều kiện */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Date range */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 rounded-xl border border-slate-200 h-10">
              <span className="text-[11px] font-medium text-slate-400">Từ</span>
              <VnDateInput
                value={fromDate}
                aria-label="Từ ngày"
                onChange={(value) => setFromDate?.(value)}
                className="w-32"
                inputClassName={DATE_FILTER_INPUT_CLASS}
              />
              <span className="text-slate-300">—</span>
              <span className="text-[11px] font-medium text-slate-400">Đến</span>
              <VnDateInput
                value={toDate}
                aria-label="Đến ngày"
                onChange={(value) => setToDate?.(value)}
                className="w-32"
                inputClassName={DATE_FILTER_INPUT_CLASS}
              />
            </div>

            {/* Sắp xếp theo */}
            <select
              value={sortKey}
              aria-label="Sắp xếp theo"
              onChange={(e) => setSortKey(e.target.value as any)}
              className={`${FILTER_SELECT_CLASS} w-44`}
            >
              <option value="created_at">Thời gian tạo</option>
              <option value="paid_at">Thời gian thanh toán</option>
            </select>

            {/* Phương thức thanh toán */}
            <select
              value={paymentMethod}
              aria-label="Phương thức thanh toán"
              onChange={(e) => setPaymentMethod?.(e.target.value)}
              className={`${FILTER_SELECT_CLASS} w-40`}
            >
              <option value="">Tất cả phương thức</option>
              <option value="vietqr">VietQR</option>
            </select>

            {/* Chi nhánh */}
            {branches.length > 0 ? (
              <select
                value={selectedBranchId || 'all'}
                aria-label="Chi nhánh"
                onChange={(e) => setSelectedBranchId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className={`${FILTER_SELECT_CLASS} w-40`}
              >
                {isSuperAdmin && <option value="all">Tất cả chi nhánh</option>}
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-2 h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                <span>Đang tải chi nhánh...</span>
              </div>
            )}
          </div>

          {/* Sort dir + Clear */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSortDir?.(sortDir === 'asc' ? 'desc' : 'asc')}
              className={ICON_BUTTON_CLASS}
              title={sortDir === 'asc' ? 'Tăng dần' : 'Giảm dần'}
              aria-label={sortDir === 'asc' ? 'Tăng dần' : 'Giảm dần'}
            >
              {sortDir === 'desc' ? <SortDesc className="h-4 w-4" /> : <SortAsc className="h-4 w-4" />}
            </button>
            <button
              type="button"
              className={ICON_BUTTON_CLASS}
              title="Xóa bộ lọc"
              aria-label="Xóa bộ lọc"
              onClick={clear_filters}
            >
              <FilterX className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bảng dữ liệu đã tối ưu cột */}
      <div className={`${ADMIN_CARD} overflow-hidden`}>
        {/* Short columns have a fixed width; branch, customer and product take what is left, so a wider screen widens
            only them. Below 1040px the table scrolls sideways */}
        <div className="overflow-x-auto">
          <Table className="w-full min-w-[1040px] table-fixed">
            <TableHeader className={ADMIN_TABLE_HEAD}>
              <TableRow className="hover:bg-transparent border-none">
                {/* Fixed (measured on real rows 04/12): code, type, quantity, revenue, time, actions. The product takes 17%
                    (about its old 190px at 1440); branch and customer share the rest, so a wider screen widens only the
                    three text columns. From 1700px the branch stops at 16% (its names are short) and revenue / time get
                    the room (user 04/12). The code sits on the left and is 136px wide, so a 14-character code fits
                    (07/12) */}
                <TableHead className={`w-[136px] px-2 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Mã đặt vé</TableHead>
                <TableHead className={`px-2.5 min-[1700px]:w-[16%] ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Chi nhánh</TableHead>
                <TableHead className={`px-2.5 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Khách hàng</TableHead>
                <TableHead className={`w-[86px] px-1.5 ${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Loại</TableHead>
                <TableHead className={`w-[17%] px-2.5 ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Sản phẩm</TableHead>
                <TableHead className={`w-[44px] whitespace-nowrap px-1 ${ADMIN_TH} ${ADMIN_COL_CHIP}`}>SL</TableHead>
                <TableHead className={`w-[116px] px-2 min-[1700px]:w-[140px] ${ADMIN_TH} ${ADMIN_COL_NUM}`}>Doanh thu</TableHead>
                <TableHead className={`w-[150px] px-2 min-[1700px]:w-[190px] ${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Thời gian</TableHead>
                <TableHead className={`w-[80px] pl-1 pr-3 ${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={9} className="p-0">
                    <TableSkeleton rows={5} />
                  </TableCell>
                </TableRow>
              ) : data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="p-0">
                    {hasListFilter ? (
                      <EmptyState title="Không có đơn khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
                    ) : (
                      <EmptyState title="Chưa có đơn nào" />
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                data.map((t) => {
                    const config = getTxListStatus(t);
                    return (
                      <TableRow
                        key={t.id}
                        className="hover:bg-gray-50 transition-colors border-b border-gray-200 min-h-[52px]"
                      >
                        <TableCell className={`text-xs text-gray-600 px-2 ${ADMIN_COL_TEXT}`} title={`Mã đặt vé: ${t.booking_code || t.id}`}>
                          {t.booking_code ? <CodeText>{t.booking_code}</CodeText> : `#${t.id}`}
                        </TableCell>
                        <TableCell className={`px-2.5 text-slate-600 ${ADMIN_COL_TEXT}`}>
                          {branches.find((b) => b.id === t.branch_id)?.name ? (
                            <BranchName name={branches.find((b) => b.id === t.branch_id)!.name} />
                          ) : (
                            // The list of branches leaves out deleted ones; an order always had one branch
                            <span className="text-[12px] italic text-slate-400">
                              {t.branch_id ? 'Chi nhánh đã xóa' : 'Chưa có chi nhánh'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className={`px-2.5 ${ADMIN_COL_TEXT}`}>
                          <div className="flex min-w-0 flex-col max-w-full">
                            <span className="line-clamp-2 whitespace-normal break-words font-semibold text-xs text-gray-900" title={t.userName || 'Khách vãng lai'}>
                              {t.userName || 'Khách vãng lai'}
                            </span>
                            <span className="text-[11px] text-gray-500 truncate" title={t.email}>{t.email}</span>
                            {t.phone && (
                              <span className="text-[11px] text-gray-500 truncate" title={t.phone}>{t.phone}</span>
                            )}
                            {t.voucher_code && (
                              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[11px] max-w-[110px]" title={t.voucher_code}>
                                  <Tag size={10} className="mr-1 shrink-0" />
                                  <CodeText className="min-w-0 truncate">{t.voucher_code}</CodeText>
                                </span>
                                {t.sale_name && (
                                  <span className="text-[11px] text-blue-600 font-semibold truncate max-w-[55px]" title={t.sale_name}>
                                    {t.sale_name}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className={`px-1.5 ${ADMIN_COL_CHIP}`}>
                          {t.booking_type === 'combo_vr' ? (
                            <StatusBadge tone="warning" className="gap-1 px-1.5 text-[11px]">
                              <Film size={9} /> Phim, VR
                            </StatusBadge>
                          ) : t.booking_type === 'vr' ? (
                            <StatusBadge tone="neutral" className="gap-1 px-1.5 text-[11px]">
                              <Gamepad2 size={9} /> VR
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="info" className="gap-1 px-1.5 text-[11px]">
                              <Film size={9} /> Phim
                            </StatusBadge>
                          )}
                        </TableCell>
                        <TableCell className={`px-2.5 font-medium text-[11px] text-slate-700 leading-tight ${ADMIN_COL_TEXT}`}>
                          {renderPackageCell(t)}
                        </TableCell>
                        <TableCell className={`font-semibold text-slate-800 text-xs px-1 ${ADMIN_COL_CHIP}`}>
                          {t.ticketCount}
                        </TableCell>
                        <TableCell className={`font-bold text-blue-700 text-xs px-2 whitespace-nowrap ${ADMIN_COL_NUM}`}>
                          <div>{formatVnd(t.totalPrice)}</div>
                          {t.voucher_discount_amount && t.voucher_discount_amount > 0 ? (
                            <div className="text-[11px] text-emerald-600 font-medium">
                              -{formatVnd(t.voucher_discount_amount)}
                            </div>
                          ) : null}
                          {/* The payment method sits under the amount (it had its own column, too wide for 1366 px screens) */}
                          <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            {paymentMethodLabel(t.paymentMethod)}
                          </div>
                        </TableCell>
                        <TableCell className={`text-[11px] text-slate-500 font-medium px-2 ${ADMIN_COL_TEXT}`}>
                          {(() => {
                            // Cancelled, failed and expired orders show when they stopped, paid orders when they were paid
                            const isStopped = ['failed', 'cancelled', 'expired'].includes(t.paymentStatus);
                            const dateToUse =
                              t.paymentStatus === 'paid' && t.paidAt ? t.paidAt : isStopped ? t.updatedAt : t.createdAt;
                            const titleLabel =
                              t.paymentStatus === 'paid' && t.paidAt ? 'Thanh toán lúc' : isStopped ? 'Hủy hoặc hết hạn lúc' : 'Tạo lúc';

                            return (
                              <div
                                className="flex flex-col gap-0.5 cursor-help"
                                title={`${titleLabel}: ${formatVnDateTime(dateToUse)}`}
                              >
                                <span className="text-slate-700 font-bold text-[11px]">
                                  {dateToUse
                                    ? formatDistanceToNow(new Date(dateToUse), { addSuffix: true, locale: vi })
                                    : '---'}
                                </span>
                                {/* Exact times, because staff reconcile against the bank statement */}
                                <span className="text-[11px] font-normal text-slate-500 whitespace-nowrap">
                                  Tạo: {formatVnDateTime(t.createdAt)}
                                </span>
                                {t.paidAt && (
                                  <span className="text-[11px] font-normal text-slate-500 whitespace-nowrap">
                                    TT: {formatVnDateTime(t.paidAt)}
                                  </span>
                                )}
                                <StatusBadge tone={config.tone} className="w-fit">
                                  {config.text}
                                </StatusBadge>
                              </div>
                            );
                          })()}
                        </TableCell>

                        <TableCell className={`pl-1 pr-3 ${ADMIN_COL_ACTIONS}`}>
                          <RowActions>
                            {(t.paymentStatus === 'paid' || t.paymentStatus === 'pending') && !t.is_used && !t.expired && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate('/ticket-check?code=' + t.booking_code);
                                }}
                                title="Soát vé nhanh"
                                aria-label="Soát vé nhanh"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-teal-600 transition-colors hover:border-teal-200 hover:bg-teal-50"
                              >
                                <TicketIcon className="h-4 w-4" />
                              </button>
                            )}
                            <RowActionButton action="view" onClick={() => handleViewDetails(t)} />
                          </RowActions>
                        </TableCell>
                      </TableRow>
                    );
                  })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <AdminPagination
        page={currentPage}
        totalPages={totalPages}
        onPageChange={setPage}
        totalLabel={`${transactionsLength} đơn`}
      />

      {/* --- MODAL CHI TIẾT ĐƠN (layout A) --- */}
      <AdminDialog
        open={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        mode="view"
        size="lg"
        flushBody
        title={
          txDetails && detailTitleCode ? (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              Đơn
              <CopyableText text={detailTitleCode} label={detailBookingCode ? 'mã đặt vé' : 'nội dung chuyển khoản'} />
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
          <>
            {canOpenTicketCheck && detailBookingCode ? (
              <button
                type="button"
                onClick={() => {
                  setIsDetailsOpen(false);
                  navigate('/ticket-check?code=' + encodeURIComponent(detailBookingCode));
                }}
                className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-1.5`}
              >
                Mở ở Soát vé
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : null}
            <AdminDialogFooter onCancel={() => setIsDetailsOpen(false)} cancelText={ADMIN_TEXT.close} />
          </>
        }
      >
        <div className="px-4 py-5 sm:p-6">
          {isLoadingDetails ? (
            <InlineLoading />
          ) : detailsError ? (
            <div className="rounded-xl border border-red-100 bg-red-50 py-12 text-center text-sm font-semibold text-red-600">
              {detailsError}
            </div>
          ) : txDetails ? (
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
                        [...detailMovieLines, ...detailVrLines].map((item, position) => (
                          <OrderLineRow key={item.id ?? position} item={item} />
                        ))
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
          ) : null}
        </div>
      </AdminDialog>
    </div>
  );
}
