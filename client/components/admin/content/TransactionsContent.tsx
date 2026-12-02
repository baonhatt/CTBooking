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
  CheckCheck,
  CheckIcon,
  Clock,
  Copy,
  TicketIcon,
  UserIcon,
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
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge, type StatusTone } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { VnDateInput } from '@/components/admin/common/VnDateInput';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton, InlineLoading } from '@/components/admin/common/EmptyState';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT
} from '@/components/admin/common/adminTokens';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { OrderItemsTable } from '@/components/admin/common/OrderItemsTable';
import { RefundSummary } from '@/components/admin/common/RefundFields';
import {
  type OrderItem,
  discountKindOfItems,
  movieLinesOf,
  orderItemLabel,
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
      className={`font-mono font-black text-[11px] px-2 py-0.5 rounded-full border -mb-[1px] tracking-tight ${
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

// Status shown in the list: payment status first, then the ticket use state of a paid order
const getTxListStatus = (tx: Tx): { text: string; tone: StatusTone } => {
  if (tx.paymentStatus === 'expired') return { text: 'Hết hạn thanh toán', tone: 'neutral' };
  if (tx.paymentStatus === 'failed' || tx.paymentStatus === 'cancelled') return { text: 'Đã hủy', tone: 'danger' };
  if (tx.paymentStatus === 'pending') return { text: 'Chờ thanh toán', tone: 'warning' };
  if (tx.paymentStatus === 'paid') {
    if (tx.is_used) return { text: 'Đã sử dụng', tone: 'info' };
    if (tx.expired) return { text: 'Vé hết hạn', tone: 'warning' };
    return { text: 'Chưa dùng', tone: 'success' };
  }
  return { text: 'Không rõ', tone: 'neutral' };
};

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

/** What a staff member last did on an order (audit_logs.action of the order, or of one of its money rows) */
const ORDER_ACTION_LABELS: Record<string, string> = {
  confirm_payment: 'xác nhận thanh toán',
  cancel_payment: 'hủy thanh toán',
  check_in: 'soát vé',
  force_checkin: 'vẫn cho vào dù vé đã hết hạn',
  resend_booking_email: 'gửi lại email vé',
  action_item_resolved: 'xử lý khoản tiền',
  unmatched_transfer_matched: 'gán chuyển khoản'
};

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

function OrderMoneyRows({ rows }: { rows: OrderMoneyRow[] }) {
  return (
    <div className="p-6">
      <p className="text-[11px] text-slate-400 uppercase font-bold mb-3">Các khoản tiền của đơn</p>
      <div className="space-y-2">
        {rows.map((row, index) => {
          const state = moneyRowState(row);
          return (
            <div key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2 text-[13px]">
              <span className="text-slate-700">
                <span className="font-bold">{row.amount === null ? 'Không rõ số tiền' : formatVnd(row.amount)}</span>
                {' · '}
                {MONEY_SOURCE_LABEL[row.source] || row.source}
                {row.bank_ref ? ` · mã GD ${row.bank_ref}` : ''}
                {row.transfer_at || row.created_at ? ` · ${formatVnDateTime(row.transfer_at || row.created_at)}` : ''}
              </span>
              <StatusBadge tone={state.tone}>{state.text}</StatusBadge>
              {row.note && <span className="w-full text-xs text-slate-500">{row.note}</span>}
              {row.refund_amount ? (
                <span className="w-full text-xs">
                  <RefundSummary refund={{ amount: row.refund_amount, at: row.refunded_at || null, bank_ref: row.refund_bank_ref || null }} />
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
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
  const [selectedTxSummary, setSelectedTxSummary] = useState<Tx | null>(null);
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

  // Header values come from the list row until the detail has loaded
  const headerBookingCode = txDetails?.booking_details?.booking_code || selectedTxSummary?.booking_code || '';
  const headerTotalPrice = txDetails?.booking_details?.total_price ?? selectedTxSummary?.totalPrice;

  // The lines of the opened order; an order kept without lines falls back to its stored ticket count
  const detailItems = orderItemsOf(txDetails);
  const detailMovieLines = movieLinesOf(detailItems);
  const detailVrLines = vrLinesOf(detailItems);
  const detailQuantity = orderItemsQuantity(detailItems) || Number(txDetails?.booking_details?.ticket_count || 0);
  const isVrOnlyDetail =
    detailMovieLines.length === 0 && (detailVrLines.length > 0 || txDetails?.booking_type === 'vr');

  // Voucher and sale attribution, shown inside the price section so the discount reads next to the amounts
  const renderVoucherSummary = () => {
    const voucher = txDetails?.voucher_info;
    if (!voucher?.voucher_code && !voucher?.sale_name) return null;
    const discountAmount = Number(voucher.voucher_discount_amount || 0);
    const saleLabel = voucher.sale_name
      ? `${voucher.sale_name}${voucher.sale_email ? ` (${voucher.sale_email})` : ''}`
      : 'Voucher chung';
    return (
      <div className="grid grid-cols-3 gap-3 border-t border-purple-200/40 pt-3">
        <InfoRow label="Mã voucher" value={voucher.voucher_code || EMPTY_VALUE} bold color="text-purple-700" />
        <InfoRow
          label={discountAmount > 0 ? voucherScopeLabel(discountKindOfItems(detailItems)) : 'Giảm giá'}
          value={discountAmount > 0 ? `-${formatVnd(discountAmount)}` : formatVnd(0)}
          bold
          color="text-emerald-700"
        />
        <InfoRow label="Nhân viên bán hàng phụ trách" value={saleLabel} bold color="text-blue-700" />
      </div>
    );
  };

  const handleViewDetails = (tx: Tx) => {
    setSelectedTxId(Number(tx.id));
    setSelectedTxSummary(tx);
    setIsDetailsOpen(true);
  };
  const SectionHeader = ({ color, title, icon }) => (
    <div className={`flex items-center gap-2 ${color} mb-2`}>
      {icon}
      <h3 className="font-semibold text-xs text-gray-500">{title}</h3>
    </div>
  );

  // Thêm dấu "?" sau tên các thuộc tính để TypeScript hiểu chúng không bắt buộc
  const InfoRow = ({
    label,
    value,
    color = 'text-gray-800',
    bold,
    large,
    tooltip
  }: {
    label: string;
    value: any;
    color?: string;
    bold?: boolean;
    large?: boolean;
    tooltip?: string;
  }) => (
    <div>
      <p className="text-xs text-gray-400 font-medium leading-tight">{label}</p>
      <p
        className={`
      ${large ? 'text-2xl font-black' : 'text-sm'} 
      ${bold ? 'font-bold' : 'font-medium'} 
      ${color} mt-0.5 ${tooltip ? 'cursor-help' : ''}
    `}
        title={tooltip || ''}
      >
        {value || '---'}
      </p>
    </div>
  );

  // One date format for the whole screen, always in Vietnam time
  const formatDate = (date) => formatVnDateTime(date);
  const CopyableText = ({ text, label }: { text: string; label?: string }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        notify.copied(label || '');
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // The clipboard can be blocked (no permission, not https), so say so instead of claiming success
        notify.error('Không sao chép được, hãy chọn và sao chép thủ công');
      }
    };

    return (
      <span
        onClick={handleCopy}
        className="group inline-flex cursor-pointer items-center gap-2 transition-all hover:opacity-80"
      >
        <span className="font-mono">{text}</span>
        {copied ? (
          <CheckCheck size={14} className="text-emerald-500" />
        ) : (
          <Copy size={14} className="text-slate-400 group-hover:text-blue-500" />
        )}
      </span>
    );
  };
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

  // One badge for the state of the open transaction, used in the modal title and in its payment section
  const renderTxStatusBadge = (showCountdown: boolean) => {
    const paymentStatus = txDetails?.payment_info?.payment_status;
    const isUsed = txDetails?.booking_details?.is_used;
    const isExpired = txDetails?.payment_info?.expired;
    if (paymentStatus === 'paid') {
      if (isUsed) return <StatusBadge tone="info">Đã sử dụng</StatusBadge>;
      if (isExpired) return <StatusBadge tone="warning">Vé hết hạn</StatusBadge>;
      return <StatusBadge tone="success">Chưa dùng</StatusBadge>;
    }
    if (paymentStatus === 'pending') {
      return (
        <span className="inline-flex items-center gap-2">
          {showCountdown && txDetails?.payment_expires_at && <CountdownTimer targetDate={txDetails.payment_expires_at} />}
          <StatusBadge status="pending" />
        </span>
      );
    }
    if (paymentStatus === 'expired') return <StatusBadge tone="neutral">Hết hạn thanh toán</StatusBadge>;
    if (paymentStatus === 'failed' || paymentStatus === 'cancelled') return <StatusBadge tone="danger">Đã hủy</StatusBadge>;
    return null;
  };

  const hasListFilter = Boolean(txQuery || fromDate || toDate || paymentMethod || bookingTypeFilter !== 'all');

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
              onClick={() => {
                setTxQuery('');
                setTxStatus?.('paid');
                setSortKey?.('created_at');
                setSortDir?.('desc');
                setPaymentMethod?.('');
                setFromDate?.('');
                setToDate?.('');
                setBookingTypeFilter?.('all');
                setPage(1);
                notify.info('Đã đặt lại bộ lọc');
              }}
            >
              <FilterX className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bảng dữ liệu đã tối ưu cột */}
      <div className={`${ADMIN_CARD} overflow-hidden`}>
        {/* Fixed column widths, so long names wrap inside their column; narrow screens scroll sideways */}
        <div className="overflow-x-auto">
          <Table className="w-full min-w-[1034px] table-fixed">
            <TableHeader className={ADMIN_TABLE_HEAD}>
              <TableRow className="hover:bg-transparent border-none">
                {/* Small columns (type, quantity, actions) are kept narrow; the space goes to the branch,
                    customer and product, which hold long names */}
                <TableHead className={`w-[100px] px-2 text-center ${ADMIN_TH}`}>Mã đặt vé</TableHead>
                <TableHead className={`w-[150px] px-2.5 ${ADMIN_TH}`}>Chi nhánh</TableHead>
                <TableHead className={`w-[160px] px-2.5 ${ADMIN_TH}`}>Khách hàng</TableHead>
                <TableHead className={`w-[84px] px-1 text-center ${ADMIN_TH}`}>Loại</TableHead>
                <TableHead className={`w-[190px] px-2.5 ${ADMIN_TH}`}>Sản phẩm</TableHead>
                <TableHead className={`w-[40px] whitespace-nowrap px-1 text-center ${ADMIN_TH}`}>SL</TableHead>
                <TableHead className={`w-[100px] px-2 ${ADMIN_TH}`}>Doanh thu</TableHead>
                <TableHead className={`w-[138px] px-2 ${ADMIN_TH}`}>Thời gian</TableHead>
                <TableHead className={`w-[72px] pl-1 pr-3 text-right ${ADMIN_TH}`}>{ADMIN_TEXT.actionColumn}</TableHead>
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
                    <EmptyState
                      title={hasListFilter ? 'Không tìm thấy đơn' : 'Chưa có đơn'}
                      description={hasListFilter ? 'Thử đổi từ khóa hoặc khoảng thời gian.' : undefined}
                    />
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
                        <TableCell className="font-mono text-xs text-gray-600 text-center px-2" title={`Mã đặt vé: ${t.booking_code || t.id}`}>
                          {t.booking_code || `#${t.id}`}
                        </TableCell>
                        <TableCell className="px-2.5 text-slate-600">
                          {branches.find((b) => b.id === t.branch_id)?.name ? (
                            <BranchName name={branches.find((b) => b.id === t.branch_id)!.name} />
                          ) : (
                            // The list of branches leaves out deleted ones; an order always had one branch
                            <span className="text-[12px] italic text-slate-400">
                              {t.branch_id ? 'Chi nhánh đã xóa' : 'Chưa có chi nhánh'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-2.5">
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
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 font-mono text-[11px] font-bold truncate max-w-[110px]" title={t.voucher_code}>
                                  <Tag size={10} className="mr-1 shrink-0" />
                                  {t.voucher_code}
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
                        <TableCell className="text-center px-1.5">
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
                        <TableCell className="px-2.5 font-medium text-[11px] text-slate-700 leading-tight">
                          {renderPackageCell(t)}
                        </TableCell>
                        <TableCell className="text-center font-semibold text-slate-800 text-xs px-1">
                          {t.ticketCount}
                        </TableCell>
                        <TableCell className="font-bold text-blue-700 text-xs px-2 whitespace-nowrap">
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
                        <TableCell className="text-[11px] text-slate-500 font-medium px-2">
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

                        <TableCell className="pl-1 pr-3 text-right">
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

      {/* --- MODAL CHI TIẾT ĐƠN --- */}
      <AdminDialog
        open={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        mode="view"
        size="lg"
        title="Chi tiết đơn"
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-2">
              Mã đặt vé:
              <span className="font-bold text-slate-900">
                <CopyableText text={headerBookingCode} label="mã đặt vé" />
              </span>
            </span>
            <span>
              Tổng tiền: <span className="font-bold text-emerald-700">{formatVnd(headerTotalPrice)}</span>
            </span>
          </span>
        }
        titleExtra={renderTxStatusBadge(true)}
        footer={<AdminDialogFooter onCancel={() => setIsDetailsOpen(false)} cancelText={ADMIN_TEXT.close} />}
      >
        <div>
            {isLoadingDetails ? (
              <InlineLoading />
            ) : detailsError ? (
              <div className="rounded-xl border border-red-100 bg-red-50 py-12 text-center text-sm font-semibold text-red-600">
                {detailsError}
              </div>
            ) : txDetails ? (
              <div className="space-y-8">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                  {/* Cột 1: Khách Hàng */}
                  <div className="space-y-4">
                    <SectionHeader color="text-blue-600" title="Khách hàng" icon={<UserIcon size={16} />} />
                    <div className="bg-slate-50 rounded-xl p-5 border border-slate-100 space-y-4 shadow-sm">
                      <InfoRow label="Họ và tên" value={txDetails.user?.fullname} bold />
                      <InfoRow label="Email" value={txDetails.user?.email} color="text-blue-600" />
                      <InfoRow
                        label="Email tài khoản"
                        value={txDetails.user?.email_auth ? txDetails.user?.email_auth : 'Khách vãng lai'}
                        color="text-red-600"
                      />
                      <div className="flex justify-between items-end border-t border-slate-200/60 pt-3 gap-2">
                        <InfoRow label="Số điện thoại" value={txDetails.user?.phone} />
                        <InfoRow
                          label="Chi nhánh"
                          value={txDetails.branch?.name || 'Chưa có chi nhánh'}
                          bold
                          color="text-slate-900"
                        />
                        <StatusBadge status={txDetails.user?.is_active ? 'active' : 'locked'} />
                      </div>
                    </div>
                  </div>

                  {/* Cột 2: Gói & Phim HOẶC Gói VR */}
                  <div className="space-y-4">
                    {isVrOnlyDetail ? (
                      <>
                        <SectionHeader color="text-purple-600" title="Trải nghiệm VR" icon={<Gamepad2 size={16} />} />
                        <div className="bg-purple-50/40 rounded-xl p-5 border border-purple-100 space-y-4 shadow-sm">
                          <div className="flex justify-between items-center">
                            <InfoRow label="Tổng gói VR" value={`${detailVrLines.length} loại`} bold />
                            <span className="text-[14px] font-bold text-slate-600">Tổng lượt chơi: {detailQuantity}</span>
                          </div>
                          <OrderItemsTable items={detailVrLines} kind="vr" />
                          {renderVoucherSummary()}
                          <div className="flex justify-between items-end border-t border-purple-200/30 pt-3">
                            <InfoRow
                              label="Tổng lượt chơi"
                              value={detailQuantity}
                              large
                              color="text-purple-700"
                            />
                            <div className="text-right">
                              <p className="text-[11px] text-purple-600 uppercase font-bold">Tổng tiền</p>
                              <p className="text-3xl font-black text-emerald-700">
                                {formatVnd(txDetails.booking_details?.total_price)}
                              </p>
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <SectionHeader
                          color="text-amber-600"
                          title={detailVrLines.length > 0 ? 'Gói vé & VR combo' : 'Gói & phim'}
                          icon={<TicketIcon size={16} />}
                        />
                        <div className="bg-blue-50/40 rounded-xl p-5 border border-blue-100 space-y-4 shadow-sm">
                          <OrderItemsTable items={detailMovieLines} kind="movie" />
                          {/* VR lines bought with the movie packages (combo) */}
                          {detailVrLines.length > 0 && (
                            <div className="space-y-1.5 border-t border-blue-200/30 pt-3">
                              <p className="text-[11px] text-gray-500 font-bold uppercase">Gói VR đi kèm:</p>
                              <OrderItemsTable items={detailVrLines} kind="vr" />
                            </div>
                          )}

                          {renderVoucherSummary()}
                          <div className="flex justify-between items-end border-t border-blue-200/30 pt-3">
                            <InfoRow
                              label="Số lượng vé"
                              value={detailQuantity}
                              large
                              color="text-blue-700"
                            />
                            <div className="text-right flex flex-col items-end">
                              <p className="text-[11px] text-blue-600 uppercase font-bold">Tổng tiền</p>
                              {txDetails.voucher_info?.voucher_discount_amount > 0 && (
                                <p className="text-[13px] line-through text-slate-400 font-medium">
                                  {formatVnd(txDetails.booking_details?.original_total_price)}
                                </p>
                              )}
                              <p className="text-3xl font-black text-emerald-700 drop-shadow-sm">
                                {formatVnd(txDetails.booking_details?.total_price)}
                              </p>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Phần 3: Trạng thái & Đối soát */}
                <div className="space-y-4">
                  <SectionHeader
                    color="text-emerald-600"
                    title="Đối soát & trạng thái"
                    icon={<CheckIcon size={16} />}
                  />
                  <div
                    className={`bg-white rounded-xl border shadow-sm divide-y divide-slate-100 overflow-hidden ${
                      txDetails.payment_info?.expired ? 'border-red-200' : 'border-slate-200'
                    }`}
                  >
                    {/* Hàng 1: Trạng thái và Check-in */}
                    <div
                      className={`flex justify-between p-5 items-center ${
                        txDetails.payment_info?.expired ? 'bg-red-50/30' : 'bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        {renderTxStatusBadge(false) ?? <StatusBadge tone="neutral">Không khả dụng</StatusBadge>}
                      </div>
                    </div>

                    {/* Hàng 2: Mã đặt vé & Đối soát */}
                    <div className="grid grid-cols-1 md:grid-cols-3 p-6 gap-8">
                      <div>
                        <p className="text-[11px] text-slate-400 uppercase font-bold mb-2">Phương thức</p>
                        <span className="text-[14px] font-bold text-slate-700">
                          {paymentMethodLabel(txDetails.payment_info?.payment_method)}
                        </span>
                      </div>

                      <div className="md:border-x md:px-8">
                        <p className="text-[11px] text-blue-500 uppercase font-bold mb-2 italic whitespace-nowrap">
                          Mã đặt vé
                        </p>
                        <div
                          className={`flex items-center gap-2 ${
                            txDetails.payment_info?.expired && !txDetails.booking_details?.is_used
                              ? 'opacity-40 grayscale pointer-events-none' // Làm mờ và chặn tương tác khi hết hạn
                              : ''
                          }`}
                        >
                          {txDetails.booking_details?.booking_code ? (
                            <CopyableText text={txDetails.booking_details.booking_code} label="mã đặt vé" />
                          ) : (
                            <span className="text-xs text-slate-400 font-medium italic">Chưa phát hành</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col md:items-end">
                        <p className="text-[11px] text-slate-400 uppercase font-bold mb-2">
                          Nội dung chuyển khoản (Đối soát)
                        </p>
                        <div className="bg-slate-100 text-slate-600 px-3 py-2 rounded border border-slate-200 text-[12px] font-mono">
                          <CopyableText
                            text={
                              txDetails.booking_details?.pay_txt_code || txDetails.payment_info?.transaction_id || ''
                            }
                            label="nội dung chuyển khoản"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Hàng 2b: every money row of the order (reconciliation with the bank statement) */}
                    {Array.isArray(txDetails.payment_rows) && txDetails.payment_rows.length > 0 && (
                      <OrderMoneyRows rows={txDetails.payment_rows} />
                    )}

                    {/* Hàng 3: Timeline, the same three dates for every status */}
                    {(() => {
                      const paymentStatus = txDetails.payment_info?.payment_status;
                      const isUsed = txDetails.booking_details?.is_used;
                      const updatedAt = txDetails.booking_details?.updated_at;
                      const isStopped = ['failed', 'cancelled'].includes(paymentStatus);

                      return (
                        <>
                          <div className="grid grid-cols-3 p-6 gap-3 bg-slate-50/30 text-center">
                            <InfoRow label="Ngày tạo" value={formatDate(txDetails.booking_details?.created_at)} />
                            <InfoRow label="Thanh toán" value={formatDate(txDetails.payment_info?.paid_at)} />
                            <InfoRow
                              label={isStopped ? 'Ngày hủy' : 'Cập nhật'}
                              value={formatDate((isStopped && txDetails.booking_details?.closed_at) || updatedAt)}
                              color={isStopped ? 'text-red-600' : 'text-gray-800'}
                            />
                          </div>

                          {/* Used: expiry, when it was used and who confirmed it */}
                          {isUsed && (
                            <div className="grid grid-cols-3 p-6 pt-0 gap-3 bg-slate-50/30 text-center">
                              <InfoRow
                                label="Hạn dùng"
                                value={formatDate(txDetails.payment_info?.expiry_date)}
                                color="text-red-500"
                              />
                              <InfoRow
                                label="Thời điểm sử dụng"
                                value={formatDate(txDetails.booking_details?.checked_in_at)}
                                color="text-blue-600"
                                bold
                              />
                              <InfoRow
                                label="Nhân viên soát vé"
                                value={txDetails.booking_details?.checked_in_by_staff_name || '-'}
                                color="text-green-600"
                              />
                            </div>
                          )}

                          {/* Paid and not used: expiry and days left */}
                          {!isUsed && paymentStatus === 'paid' && (
                            <div className="grid grid-cols-2 p-6 pt-0 gap-3 bg-slate-50/30 text-center">
                              <InfoRow
                                label="Hạn dùng"
                                value={formatDate(txDetails.payment_info?.expiry_date)}
                                color="text-red-500"
                              />
                              <InfoRow
                                label="Còn lại"
                                value={
                                  txDetails.payment_info?.expired
                                    ? 'Đã hết hạn sử dụng'
                                    : txDetails.payment_info?.days_left === 0
                                      ? 'Hết hạn hôm nay'
                                      : txDetails.payment_info?.days_left === null
                                        ? '---'
                                        : `${txDetails.payment_info?.days_left} ngày`
                                }
                                color={
                                  txDetails.payment_info?.expired
                                    ? 'text-red-600 font-black'
                                    : (txDetails.payment_info?.days_left ?? 0) <= 2
                                      ? 'text-orange-500'
                                      : 'text-emerald-600'
                                }
                                bold
                                tooltip={
                                  txDetails.payment_info?.expiry_date && !txDetails.payment_info?.expired
                                    ? `Hết hạn: ${formatDate(txDetails.payment_info.expiry_date)}`
                                    : ''
                                }
                              />
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Tracking Information */}
            {txDetails?.tracking && (
              <div className="mt-6 p-5 bg-slate-50/30 rounded-xl border border-slate-200">
                <h4 className="text-sm font-semibold text-slate-700 mb-4 flex items-center gap-2">
                  <Clock size={16} />
                  Thông tin tạo & cập nhật
                </h4>
                <div className="grid grid-cols-2 gap-4">
                  <InfoRow label="Tạo bởi" value={txDetails.tracking.created_by_staff_name || 'Khách (đặt trên web)'} />
                  <InfoRow
                    label="Cập nhật bởi"
                    value={
                      txDetails.tracking.updated_by_staff_name
                        ? `${txDetails.tracking.updated_by_staff_name}${
                            ORDER_ACTION_LABELS[txDetails.tracking.updated_action || ''] ? ` (${ORDER_ACTION_LABELS[txDetails.tracking.updated_action]})` : ''
                          }`
                        : '-'
                    }
                  />
                  <InfoRow
                    label="Xác nhận thanh toán tay"
                    value={
                      txDetails.booking_details?.confirmed_by_staff_name ||
                      txDetails.booking_details?.confirmed_by_staff?.fullname ||
                      '-'
                    }
                  />
                </div>
              </div>
            )}
        </div>
      </AdminDialog>
    </div>
  );
}
