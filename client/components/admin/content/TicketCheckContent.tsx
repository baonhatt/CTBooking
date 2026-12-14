import React, { useState, useEffect, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  confirmBookingApi,
  getBookingByCodeApi,
  useTicketApi,
  checkSepayTransactionApi,
  resendBookingEmailApi
} from '@/lib/api';
import { getAdminBranchOptions } from '@/lib/api/branches';
import { Skeleton } from '@/components/ui/skeleton';
import { InlineLoading } from '@/components/admin/common/EmptyState';
import { formatVnDateTime, formatVnd, paymentMethodLabel } from '@/lib/format';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { OrderItemsTable } from '@/components/admin/common/OrderItemsTable';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';
import { GuestBadge } from '@/components/admin/common/GuestBadge';
import {
  type OrderItem,
  discountKindOfItems,
  movieLinesOf,
  orderItemName,
  orderItemsOf,
  orderItemsQuantity,
  vrLinesOf
} from '@/lib/order-items';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Phone,
  User,
  Film,
  Search,
  CheckCircle2,
  Mail,
  Ticket,
  Info,
  Loader2,
  Clock,
  X,
  Gamepad2,
  Tag,
  Percent,
  MapPin
} from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_CARD, ADMIN_TEXT } from '@/components/admin/common/adminTokens';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { Link, useSearchParams } from 'react-router-dom';

/** This computer's branch of the ticket check (a counter keeps its branch after a reload) */
const TICKET_CHECK_BRANCH_KEY = 'cinesphere_ticket_check_branch';

// How the latest confirmation email of an order is shown to staff
const EMAIL_STATE_LABEL: Record<string, string> = {
  sent: 'đã gửi',
  failed: 'gửi không thành công',
  pending: 'đang gửi',
  none: 'chưa gửi'
};
const EMAIL_STATE_COLOR: Record<string, string> = {
  sent: 'text-green-600',
  failed: 'text-red-600',
  pending: 'text-amber-600',
  none: 'text-amber-600'
};

interface TicketInfo {
  id: number;
  booking_code: string;
  payment_status: string;
  user_id: number;
  /** false = a guest order (no account, "vãng lai"); null / missing = not known */
  has_account?: boolean | null;
  branch_id?: number | null;
  branch_name?: string | null;
  name: string;
  phone: string;
  email: string;
  ticket_count: number;
  total_price: number | string;
  original_total_price?: number | string | null;
  voucher_discount_amount?: number | string | null;
  voucher_code_snapshot?: string | null;
  voucher_details?: {
    scope?: string | null;
    applicable_ids?: unknown;
  } | null;
  created_at: string;
  paid_at: string | null;
  expiry_date: string | null;
  checked_in_at: string | null;
  checked_in_by_staff_name?: string | null;
  payment_method: string | null;
  is_used: boolean;
  valid: boolean;
  can_use: boolean;
  pay_txt_code?: string;
  /** The bank's reference for the transfer, when the bank reported one for this order */
  transaction_id?: string | null;
  /** Money of this order still waiting for staff (late, short, too much): staff choose which to accept */
  waiting_payments?: WaitingPayment[];
  expired: boolean;
  booking_type?: 'movie' | 'vr' | 'combo_vr' | string | null;
  /** The lines of the order (packages as bought, with their movies and their share of the voucher) */
  items?: OrderItem[];
  /** The latest confirmation email of this order */
  email_status?: { state: 'sent' | 'failed' | 'pending' | 'none'; at: string | null };
}

// "80.000 đ" like the rest of the admin; an empty or unreadable amount shows 0 đ
const formatMoney = (n: number | string | null | undefined) => {
  const num = Number(n ?? 0);
  return formatVnd(Number.isFinite(num) ? num : 0);
};

// ============================================================
// WAITING MONEY: what staff accept when they confirm an order by hand
// ============================================================

/** One transfer of the order still waiting for staff (late, short, too much); id is only the value chosen */
interface WaitingPayment {
  id: number;
  issue: string;
  amount: number | null;
  bank_ref: string | null;
  transfer_at: string | null;
}

const WAITING_ISSUE_LABEL: Record<string, string> = {
  late: 'Tiền về sau hạn',
  insufficient: 'Chuyển thiếu',
  overpaid: 'Chuyển dư'
};

/**
 * The order's waiting money as ticks in the confirm dialog: every row ticked at first. The accepted money becomes the
 * order's payment; money left unticked stays in "Việc cần xử lý" (for example to refund). Nothing ticked: the
 * confirmation itself is recorded as the payment, at the order's price.
 */
function WaitingPaymentChoice({
  rows,
  accepted,
  onChange,
  orderPrice
}: {
  rows: WaitingPayment[];
  accepted: number[];
  onChange: (ids: number[]) => void;
  orderPrice: number;
}) {
  const toggle = (id: number, on: boolean) => onChange(on ? [...accepted, id] : accepted.filter((other) => other !== id));
  const acceptedTotal = rows.filter((row) => accepted.includes(row.id)).reduce((total, row) => total + Number(row.amount || 0), 0);
  return (
    <span className="mt-3 block rounded-xl border border-slate-200 bg-slate-50 p-3 text-left text-xs text-slate-700">
      <span className="block font-bold text-slate-900">Khoản tiền khách đã chuyển cho đơn này</span>
      <span className="mt-1 block text-slate-500">Chọn khoản được chấp nhận. Khoản không chọn vẫn nằm ở "Việc cần xử lý".</span>
      {rows.map((row) => (
        <label key={row.id} className="mt-2 flex cursor-pointer items-start gap-2">
          <Checkbox checked={accepted.includes(row.id)} onCheckedChange={(on) => toggle(row.id, !!on)} className="mt-0.5" />
          <span>
            <span className="font-semibold">{formatMoney(row.amount)}</span> · {WAITING_ISSUE_LABEL[row.issue] || row.issue}
            {row.bank_ref ? (
              <>
                {' '}
                · mã GD <CodeText>{row.bank_ref}</CodeText>
              </>
            ) : (
              ''
            )}
            {row.transfer_at ? ` · ${formatVnDateTime(row.transfer_at)}` : ''}
          </span>
        </label>
      ))}
      <span className="mt-2 block font-semibold text-slate-900">
        {accepted.length > 0
          ? `Chấp nhận ${formatMoney(acceptedTotal)} / giá đơn ${formatMoney(orderPrice)}`
          : `Không chọn khoản nào: đơn được ghi là bạn đã thu ${formatMoney(orderPrice)} (xác nhận tay).`}
      </span>
    </span>
  );
}

// ============================================================
// VERDICT: the answer at the top of the result (what staff do with the customer at the counter)
// ============================================================

/**
 * One state per order, checked in this order: used, not paid (cancelled / payment expired / waiting), ticket expired,
 * valid, and a paid order that still cannot be used (no payment date or no expiry). An unpaid order is never read as
 * an expired ticket: it has no ticket yet.
 */
type Verdict = 'valid' | 'used' | 'ticket_expired' | 'cancelled' | 'payment_expired' | 'unpaid' | 'not_usable';

function verdictOf(ticket: TicketInfo): Verdict {
  const paymentStatus = String(ticket.payment_status || '').toLowerCase();
  if (ticket.is_used) return 'used';
  if (paymentStatus !== 'paid') {
    if (paymentStatus === 'failed') return 'cancelled';
    if (paymentStatus === 'expired') return 'payment_expired';
    return 'unpaid';
  }
  if (ticket.expired) return 'ticket_expired';
  if (ticket.can_use) return 'valid';
  return 'not_usable';
}

const VERDICT_LOOK: Record<
  Verdict,
  { title: string; border: string; headBg: string; text: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  valid: { title: 'Vé hợp lệ', border: 'border-green-500', headBg: 'bg-green-50', text: 'text-green-700', Icon: CheckCircle2 },
  used: { title: 'Vé đã dùng', border: 'border-red-300', headBg: 'bg-red-50', text: 'text-red-600', Icon: AlertCircle },
  ticket_expired: { title: 'Vé hết hạn', border: 'border-amber-400', headBg: 'bg-amber-50', text: 'text-amber-700', Icon: AlertTriangle },
  cancelled: { title: 'Đơn đã hủy', border: 'border-red-300', headBg: 'bg-red-50', text: 'text-red-600', Icon: AlertCircle },
  payment_expired: {
    title: 'Đơn hết hạn thanh toán',
    border: 'border-amber-400',
    headBg: 'bg-amber-50',
    text: 'text-amber-700',
    Icon: AlertTriangle
  },
  unpaid: { title: 'Chưa thanh toán', border: 'border-amber-400', headBg: 'bg-amber-50', text: 'text-amber-700', Icon: Clock },
  not_usable: { title: 'Vé chưa dùng được', border: 'border-slate-300', headBg: 'bg-slate-50', text: 'text-slate-600', Icon: AlertCircle }
};

/** The line under the verdict: why the ticket is in this state (nothing for a valid ticket) */
function VerdictNote({
  ticket,
  verdict,
  formatDate
}: {
  ticket: TicketInfo;
  verdict: Verdict;
  formatDate: (value: string | null) => string;
}) {
  const hasWaitingMoney = (ticket.waiting_payments || []).length > 0;
  let note: React.ReactNode = null;
  if (verdict === 'used') {
    note = ticket.checked_in_at ? (
      <>
        Vào lúc <span className="font-semibold whitespace-nowrap">{formatDate(ticket.checked_in_at)}</span>
        {ticket.checked_in_by_staff_name ? ` · Nhân viên soát: ${ticket.checked_in_by_staff_name}` : ''}
      </>
    ) : (
      'Vé này đã được dùng.'
    );
  } else if (verdict === 'ticket_expired') {
    note = 'Vé đã hết hạn nhưng chưa được dùng.';
  } else if (verdict === 'cancelled') {
    note = 'Đơn này đã hủy, vé không dùng được.';
  } else if (verdict === 'payment_expired') {
    note = hasWaitingMoney
      ? 'Tiền về sau khi đơn hết hạn thanh toán. Khách chưa vào được cho tới khi đơn được xác nhận.'
      : 'Khách không thanh toán kịp trước hạn. Khách chưa vào được.';
  } else if (verdict === 'unpaid') {
    note = hasWaitingMoney
      ? 'Có tiền chuyển cho đơn nhưng chưa khớp (thiếu, dư hoặc trễ). Kiểm tra rồi xác nhận.'
      : 'Khách chưa thanh toán đơn này.';
  } else if (verdict === 'not_usable') {
    note = 'Đơn đã thanh toán nhưng thiếu ngày thanh toán hoặc hạn dùng. Kiểm tra ở trang Đơn hàng.';
  }
  if (!note) return null;
  return <p className="mt-0.5 text-sm text-slate-700">{note}</p>;
}

/** The person at the counter: name, phone on one line, e-mail */
function CustomerBlock({ ticket }: { ticket: TicketInfo }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium text-slate-500">Khách hàng</p>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-bold leading-tight text-slate-900 break-words">
        <span className="min-w-0 break-words">{ticket.name || '—'}</span>
        {ticket.has_account === false && <GuestBadge />}
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
        {ticket.phone && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-slate-800">
            <Phone className="h-3.5 w-3.5 text-slate-400" />
            {ticket.phone}
          </span>
        )}
        {ticket.email && (
          <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-slate-500" title={ticket.email}>
            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{ticket.email}</span>
          </span>
        )}
      </p>
    </div>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Dùng được tới 17/12/2026 23:59 · còn 9 ngày": orange in the last day, red once expired */
function ValidityLine({ expiryDate, formatDate }: { expiryDate: string | null; formatDate: (value: string | null) => string }) {
  if (!expiryDate) return <p className="text-slate-600">Dùng được: không thời hạn</p>;
  const expiresAt = new Date(expiryDate);
  const msLeft = expiresAt.getTime() - Date.now();
  // Rounded up, as the order detail and the customer's account page count it (9 days less a few minutes is "còn 9 ngày")
  const days = Math.ceil(msLeft / DAY_MS);
  const left = Number.isNaN(msLeft)
    ? null
    : msLeft < 0
      ? { text: 'đã hết hạn', tone: 'text-red-600' }
      : msLeft < DAY_MS
        ? { text: 'còn dưới 1 ngày', tone: 'text-orange-600' }
        : { text: `còn ${days} ngày`, tone: 'text-green-700' };
  return (
    <p className="text-slate-600">
      Dùng được tới <span className="font-semibold text-slate-800 whitespace-nowrap">{formatDate(expiryDate)}</span>
      {left && <span className={`font-semibold whitespace-nowrap ${left.tone}`}> · {left.text}</span>}
    </p>
  );
}

/** The money of an unpaid order still waiting for staff, and how it compares with the price */
function WaitingMoneySummary({ rows, orderPrice }: { rows: WaitingPayment[]; orderPrice: number }) {
  const receivedTotal = rows.reduce((total, row) => total + Number(row.amount || 0), 0);
  const difference = receivedTotal - orderPrice;
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm">
      <p className="text-slate-800">
        Nhận <span className="font-bold whitespace-nowrap">{formatMoney(receivedTotal)}</span> / cần{' '}
        <span className="whitespace-nowrap">{formatMoney(orderPrice)}</span>
        {difference !== 0 && (
          <span className={`font-semibold whitespace-nowrap ${difference < 0 ? 'text-red-600' : 'text-orange-600'}`}>
            {' '}
            → {difference < 0 ? 'thiếu' : 'dư'} {formatMoney(Math.abs(difference))}
          </span>
        )}
      </p>
      <ul className="mt-1 space-y-0.5 text-xs text-slate-500">
        {rows.map((row) => (
          <li key={row.id}>
            {formatMoney(row.amount)} · {WAITING_ISSUE_LABEL[row.issue] || row.issue}
            {row.transfer_at ? ` · ${formatVnDateTime(row.transfer_at)}` : ''}
            {row.bank_ref ? (
              <>
                {' '}
                · mã GD <CodeText>{row.bank_ref}</CodeText>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TicketCheckContent() {
  const [ticketInfo, setTicketInfo] = useState<TicketInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useLoading, setUseLoading] = useState(false);
  const isActionSubmittingRef = useRef(false);
  const [resendLoading, setResendLoading] = useState(false);
  // The text of a lookup that found nothing: offered as a search in "Đơn hàng" (a phone or an email is found there)
  const [notFoundCode, setNotFoundCode] = useState('');

  // ?code= in the address: a link from another screen (Đơn hàng) looks the order up at once, and every lookup writes its
  // code there, so a reload or Back shows the same order again
  const [searchParams, setSearchParams] = useSearchParams();
  const initCode = (searchParams.get('code') || '').trim().toUpperCase();
  // Starts with the code of a deep link, so the box is filled from the first frame
  const [code, setCode] = useState(initCode);
  // The code already looked up for the address, so writing ?code= after a lookup does not look it up a second time
  const lookedUpCodeRef = useRef('');

  // BRANCH WHERE THE TICKETS ARE CHECKED
  // Only compared with the ticket's branch to show the "other branch" warning; nothing is sent to the server (paying and
  // letting in always act on the order itself). Saved on this computer, so a counter keeps its branch after a reload.
  // The Super Admin starts on "every branch" (no warning); a staff member of one branch has nothing to choose.
  const isSuperAdmin = useIsSuperAdmin();
  const [branches, setBranches] = useState<any[]>([]);
  const [currentBranchId, setCurrentBranchId] = useState<number | null>(null);
  // Until the branches are known the branch box is a placeholder and a looked-up order waits (its branch warning
  // depends on them), so neither pops in later
  const [branchesLoading, setBranchesLoading] = useState(true);

  const chooseBranch = (branchId: number | null) => {
    setCurrentBranchId(branchId);
    try {
      if (branchId) localStorage.setItem(TICKET_CHECK_BRANCH_KEY, String(branchId));
      else localStorage.removeItem(TICKET_CHECK_BRANCH_KEY);
    } catch {
      // Storage blocked (private window): the choice lasts until the page is reloaded
    }
  };

  // Load branch options, then the branch saved on this computer if it is still one of them
  useEffect(() => {
    (async () => {
      try {
        const res = await getAdminBranchOptions();
        const items = res?.items || [];
        setBranches(items);
        let savedId: number | null = null;
        try {
          savedId = Number(localStorage.getItem(TICKET_CHECK_BRANCH_KEY)) || null;
        } catch {
          savedId = null;
        }
        if (savedId && items.some((branch: any) => Number(branch.id) === savedId)) setCurrentBranchId(savedId);
        else if (!isSuperAdmin && items.length > 0) setCurrentBranchId(items[0].id);
        else setCurrentBranchId(null);
      } catch (e) {
        console.error('Failed to load branch options:', e);
      } finally {
        setBranchesLoading(false);
      }
    })();
  }, [isSuperAdmin]);

  // States cho Alert Dialog
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmType, setConfirmType] = useState<'checkin' | 'payment' | 'force_checkin' | 'force_payment'>('checkin');
  const [allowConfirmCancelled, setAllowConfirmCancelled] = useState(false);
  const [sepayCheckError, setSepayCheckError] = useState<string | null>(null);
  // The waiting money the staff member accepts when confirming the order (all of it unless they untick some)
  const [acceptedPaymentIds, setAcceptedPaymentIds] = useState<number[]>([]);
  useEffect(() => {
    setAcceptedPaymentIds((ticketInfo?.waiting_payments || []).map((row) => row.id));
  }, [ticketInfo?.id, ticketInfo?.waiting_payments]);
  // Why the staff member confirms the payment by hand (required by the server, 3 to 300 characters)
  const [paymentNote, setPaymentNote] = useState('');
  const isPaymentConfirm = confirmType === 'payment' || (confirmType as string) === 'force_payment';

  const permissions = useStaffPermissions();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };
  const canViewOrders = hasPermission('transactions', 'view');
  
  // Waits for the rights to load (a reload starts with none); the code goes to handleSearch directly, no state round trip
  useEffect(() => {
    if (!initCode || initCode === lookedUpCodeRef.current) return;
    if (!isSuperAdmin && permissions.length === 0) return;
    lookedUpCodeRef.current = initCode;
    setCode(initCode);
    void handleSearch(initCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initCode, permissions, isSuperAdmin]);

  /** Writes the looked-up code into the address (replace: Back leaves the screen, it does not step through codes) */
  const remember_code_in_address = (lookedUpCode: string) => {
    lookedUpCodeRef.current = lookedUpCode;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (lookedUpCode) next.set('code', lookedUpCode);
        else next.delete('code');
        return next;
      },
      { replace: true }
    );
  };

  const clear_result = () => {
    setCode('');
    setTicketInfo(null);
    setError(null);
    remember_code_in_address('');
    notify.info('Đã xóa kết quả, sẵn sàng soát vé tiếp theo');
  };

  // Send the confirmation email of a paid order again, then reload the order to show the new email status
  const handleResendEmail = async () => {
    if (!ticketInfo || resendLoading) return;
    setResendLoading(true);
    try {
      const res = await resendBookingEmailApi(ticketInfo.id);
      notify.success('Thành công', res.message);
      await handleSearch();
    } catch (err: any) {
      notify.error(err, 'Không gửi lại được email, vui lòng thử lại');
    } finally {
      setResendLoading(false);
    }
  };

  const handleSearch = async (overrideCode?: string | React.MouseEvent) => {
    if (!hasPermission('ticket_check', 'scan')) {
      setError('Bạn không có quyền tra cứu vé');
      return;
    }
    
    const targetCode = typeof overrideCode === 'string' ? overrideCode : code;
    let searchCode = targetCode.trim().toUpperCase();

    if (!searchCode) {
      setError('Vui lòng nhập mã đặt vé hoặc nội dung chuyển khoản');
      return;
    }

    setIsLoading(true);
    setError(null);
    setNotFoundCode('');
    if (searchCode !== initCode) remember_code_in_address(searchCode);
    try {
      const data = await getBookingByCodeApi(searchCode);
      setTicketInfo(data);
    } catch (err: any) {
      setError(err.message || 'Không tìm thấy đơn');
      setNotFoundCode(searchCode);
      setTicketInfo(null);
    } finally {
      setIsLoading(false);
    }
  };

  const executeAction = async () => {
    if (!ticketInfo || useLoading || isActionSubmittingRef.current) return;
    isActionSubmittingRef.current = true;
    setUseLoading(true); // Bật hiệu ứng loading trên button

    try {
      if (confirmType === 'checkin' || (confirmType as string) === 'force_checkin') {
        // 1. Xử lý xác nhận vào cổng (hỗ trợ cả vé bình thường và vé quá hạn)
          const isForce = (confirmType as string) === 'force_checkin';
        const res = await useTicketApi(ticketInfo.booking_code, isForce);
        if (res?.status === 'success') {
          const isVR = vrLinesOf(orderItemsOf(ticketInfo)).length > 0 || ticketInfo.booking_type === 'vr';
          notify.success(
            'Thành công',
            isForce
              ? 'Đã cho khách vào dù vé đã hết hạn.'
              : isVR
                ? 'Đã xác nhận khách vào phòng / trải nghiệm'
                : 'Đã cho khách vào'
          );

          // Cập nhật giao diện ngay lập tức
          setTicketInfo({
            ...ticketInfo,
            is_used: true,
            can_use: false,
            valid: false,
            expired: false,
            // The server's check-in time and staff name (the browser clock is only a fallback)
            checked_in_at: res?.booking?.checked_in_at || new Date().toISOString(),
            checked_in_by_staff_name: res?.booking?.checked_in_by_staff_name ?? null
          });

          // CHỈ ĐÓNG MODAL KHI THÀNH CÔNG
          setConfirmOpen(false);
        }
      } else if (confirmType === 'payment' || (confirmType as string) === 'force_payment') {
        if (confirmType === 'payment') {
          try {
            const checkCode = ticketInfo.pay_txt_code || ticketInfo.booking_code || '';
            const checkRes = await checkSepayTransactionApi(checkCode, Number(ticketInfo.total_price));
            if (!checkRes.success) {
              setSepayCheckError(checkRes.message);
              setConfirmType('force_payment' as any);
              setUseLoading(false);
              return;
            }
          } catch (e: any) {
            setSepayCheckError(e.message || 'Không kết nối được SePay để kiểm tra tiền');
            setConfirmType('force_payment' as any);
            setUseLoading(false);
            return;
          }
        }

        // 2. Xử lý xác nhận thanh toán
        const payload = {
          user_id: ticketInfo.user_id,
          payment_id: ticketInfo.id,
          payment_status: 'paid',
          transaction_id: null,
          paid_at: new Date().toISOString(),
          // the waiting money the staff member accepts (none ticked = the confirmation itself is the money row)
          ...(ticketInfo.waiting_payments ? { payment_ids: acceptedPaymentIds } : {}),
          note: paymentNote.trim()
        };
        const res = await confirmBookingApi(payload);
        notify.success('Thành công', res.message);

        // Load lại dữ liệu mới nhất từ server
        await handleSearch();

        // CHỈ ĐÓNG MODAL KHI THÀNH CÔNG
        setConfirmOpen(false);
      }
    } catch (err: any) {
      notify.error(err, 'Không thực hiện được thao tác');
      // Không đóng modal khi lỗi để nhân viên có thể xem thông báo lỗi
    } finally {
      setUseLoading(false); // Tắt hiệu ứng loading
      isActionSubmittingRef.current = false;
    }
  };

  // Always Vietnam time, the same format as the other admin screens
  const formatDate = (str: string | null) => (str ? formatVnDateTime(str) : '---');

  const parseJsonData = (data: string | undefined) => {
    if (!data) return [];
    try {
      return JSON.parse(data);
    } catch {
      return [];
    }
  };

  const selectedBranchObj = branches.find((b) => Number(b.id) === Number(currentBranchId));
  const currentBranchName = selectedBranchObj?.name || 'Chi nhánh';
  const isBranchMismatch = Boolean(
    ticketInfo &&
      ticketInfo.branch_id &&
      currentBranchId &&
      Number(ticketInfo.branch_id) !== Number(currentBranchId)
  );
  // The branch box beats until the checker does something: changes the branch (a new key), presses any button on the
  // page (let in, confirm, clear, look up) or opens the branch box. The same ticket at the same branch then stays still.
  const branchHintKey = isBranchMismatch ? `${ticketInfo?.id ?? ''}_${currentBranchId ?? ''}` : '';
  const [branchHintStoppedKey, setBranchHintStoppedKey] = useState('');
  const isBranchHintBeating = isBranchMismatch && branchHintKey !== branchHintStoppedKey;

  return (
    <div
      className="max-w-7xl mx-auto space-y-5 pb-20 animate-in fade-in duration-500"
      // Stops before the action happens: a press on a button, or on the branch box (its open list follows the box,
      // so a beating box made the list slide left and right, 04/12), or the keyboard reaching that box
      onPointerDownCapture={(event) => {
        if (isBranchHintBeating && (event.target as HTMLElement).closest('button, select')) {
          setBranchHintStoppedKey(branchHintKey);
        }
      }}
      onFocusCapture={(event) => {
        if (isBranchHintBeating && (event.target as HTMLElement).tagName === 'SELECT') setBranchHintStoppedKey(branchHintKey);
      }}
    >
      <PageHeader
        title="Soát vé"
        description="Nhập mã đặt vé hoặc nội dung chuyển khoản để tra cứu đơn và trạng thái vé."
        actions={
          <>
            {branchesLoading ? (
              <Skeleton className="h-10 w-64 max-w-full rounded-xl" />
            ) : branches.length > 0 && (
              // Amber ring while the ticket is of another branch: the warning points here to change the branch
              <div
                id="div_ticket_check_branch"
                className={`flex h-10 min-w-0 max-w-full origin-right items-center gap-2 rounded-xl border bg-white px-3 shadow-sm transition-shadow ${
                  isBranchMismatch ? 'border-amber-400 ring-4 ring-amber-200' : 'border-slate-200'
                } ${isBranchHintBeating ? 'motion-safe:animate-attention-pulse' : ''}`}
              >
                <Building2 className="h-4 w-4 shrink-0 text-blue-600" />
                <span className="shrink-0 text-xs font-semibold text-slate-600">Chi nhánh soát vé:</span>
                {!isSuperAdmin && branches.length === 1 ? (
                  // One branch: nothing to choose, the name only
                  <span className="min-w-0 truncate text-xs font-bold text-slate-800">{branches[0].name}</span>
                ) : (
                <select
                  value={currentBranchId || ''}
                  onChange={(e) => chooseBranch(e.target.value ? Number(e.target.value) : null)}
                  aria-label="Chi nhánh soát vé"
                  className="min-w-0 max-w-full cursor-pointer truncate bg-transparent pr-2 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  {isSuperAdmin && <option value="">Mọi chi nhánh (không cảnh báo)</option>}
                  {branches.map((b) => {
                    const bId = b.id;
                    return (
                      <option key={bId} value={bId}>
                        {b.name}
                      </option>
                    );
                  })}
                </select>
                )}
              </div>
            )}
            {/* X, not the refresh arrows: it empties the screen for the next customer, it does not reload anything */}
            <Button variant="outline" onClick={clear_result} className={ADMIN_BTN_OUTLINE} title="Xóa kết quả để soát khách tiếp theo">
              <X className="mr-1.5 h-4 w-4" />
              Xóa kết quả
            </Button>
          </>
        }
      />

      {/* SEARCH */}
      <div>
        <div className="flex gap-3">
          <div className="relative flex-1 group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
            <Input
              className={`${code ? CODE_TEXT : ''} pl-12 h-14 text-lg shadow-xl shadow-slate-100/50 border-slate-200 focus:ring-4 focus:ring-blue-100 rounded-2xl transition-all`}
              placeholder="Quét hoặc nhập mã đặt vé, nội dung CK (CS…)"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </div>
          <Button
            onClick={handleSearch}
            disabled={isLoading || !hasPermission('ticket_check', 'scan')}
            className={`${ADMIN_BTN_PRIMARY} h-14 px-6 sm:px-8 text-base`}
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Tra cứu'}
          </Button>
        </div>
        {/* One line of help while nothing is shown; gone once an order is on screen (it pushed the result down) */}
        {!ticketInfo && (
          <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>
              Nhập mã đặt vé khách đưa (ví dụ <CodeText className="text-slate-700">8XK64QA9</CodeText>) hoặc nội
              dung chuyển khoản bắt đầu bằng <CodeText className="text-slate-700">CS</CodeText> (ví dụ{' '}
              <CodeText className="text-slate-700">CS172543883901</CodeText>). Khách chỉ nhớ SĐT hoặc email?{' '}
              {canViewOrders ? (
                <Link to="/transactions" className="font-semibold text-blue-700 hover:underline">
                  Tìm ở Đơn hàng
                </Link>
              ) : (
                <span title='Cần quyền "Đơn hàng – Xem"'>Tìm ở Đơn hàng (cần quyền xem đơn hàng)</span>
              )}
              .
            </span>
          </p>
        )}
      </div>

      {error && (
        <Alert variant="error" className="max-w-md animate-in fade-in zoom-in duration-300">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            {error}
            {notFoundCode && canViewOrders ? (
              <>
                {' '}
                <Link to={`/transactions?q=${encodeURIComponent(notFoundCode)}`} className="font-semibold underline">
                  Tìm “{notFoundCode}” ở Đơn hàng
                </Link>
              </>
            ) : null}
          </AlertDescription>
        </Alert>
      )}

      {ticketInfo && branchesLoading && <InlineLoading text="Đang tải chi nhánh..." />}

      {ticketInfo && !branchesLoading && (() => {
        const discountAmount = Number(ticketInfo.voucher_discount_amount || 0);
        // The lines of the order as bought; the discount label reads which lines took the voucher, not its scope today
        const orderLines = orderItemsOf(ticketInfo);
        const movieLines = movieLinesOf(orderLines);
        const vrLines = vrLinesOf(orderLines);
        const movieQty = orderItemsQuantity(movieLines);
        const vrQty = orderItemsQuantity(vrLines);
        const discountKind = discountKindOfItems(orderLines);
        // An order kept without lines falls back to its stored booking type
        const showVr =
          vrLines.length > 0 || (orderLines.length === 0 && ['vr', 'combo_vr'].includes(String(ticketInfo.booking_type)));
        const isVrOnly = movieLines.length === 0 && (vrLines.length > 0 || ticketInfo.booking_type === 'vr');
        const showMovie = !isVrOnly;
        const typeBadge = isVrOnly ? 'VR' : showVr ? 'Combo' : 'Phim';
        const headerTone = showVr && !showMovie ? 'purple' : showVr ? 'combo' : 'blue';
        const countLabel =
          showVr && isVrOnly
            ? `${vrQty || ticketInfo.ticket_count} LƯỢT CHƠI`
            : showVr
              ? `${movieQty} VÉ + ${vrQty} VR`
              : `${movieQty || ticketInfo.ticket_count} VÉ`;

        const verdict = verdictOf(ticketInfo);
        const look = VERDICT_LOOK[verdict];
        const isPaid = String(ticketInfo.payment_status || '').toLowerCase() === 'paid';
        const waitingRows = ticketInfo.waiting_payments || [];
        const canValidate = hasPermission('ticket_check', 'validate');
        const openConfirm = (type: typeof confirmType) => {
          // A fresh note for each payment confirmation, set before opening (not in an effect after it)
          if (type === 'payment') setPaymentNote('');
          setConfirmType(type);
          setConfirmOpen(true);
        };

        return (
        <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
          {/* Cảnh báo nếu vé khác Chi Nhánh */}
          {isBranchMismatch && (
            <Alert className="bg-amber-500/10 border-2 border-amber-500/40 text-amber-900 rounded-2xl p-5 shadow-md flex items-start gap-4">
              <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5 shadow-sm">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-base text-amber-900 flex items-center gap-2">
                  Cảnh báo: vé mua khác chi nhánh!
                </h4>
                <p className="text-xs sm:text-sm text-amber-800 leading-relaxed">
                  Vé này thuộc <span className="font-black underline bg-amber-200/70 px-1 rounded">{ticketInfo.branch_name || 'một chi nhánh khác'}</span>, nhưng bạn đang tra cứu tại <span className="font-black underline bg-amber-200/70 px-1 rounded">{currentBranchName}</span>. Bạn vẫn xác nhận được nếu khách đúng là chủ vé.
                </p>
                {/* Where to change it: the "Chi nhánh soát vé" box at the top (ringed in amber), or one click when the
                    staff member really is at the ticket's branch */}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {branches.some((branch) => Number(branch.id) === Number(ticketInfo.branch_id)) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg border-amber-400 bg-white text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      onClick={() => chooseBranch(Number(ticketInfo.branch_id))}
                    >
                      Tôi đang soát vé tại {ticketInfo.branch_name || 'chi nhánh của vé'}
                    </Button>
                  )}
                  <span className="text-xs text-amber-800">
                    hoặc đổi ở ô <span className="font-semibold">Chi nhánh soát vé</span> phía trên (viền vàng).
                  </span>
                </div>
              </div>
            </Alert>
          )}

          {/* From 1280px: details on the left, the verdict on the right (stays in view while scrolling). Narrower (a
              1024 laptop, a phone): the verdict comes first, full width, so "Cho khách vào" is on the first screen. */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* VERDICT: what to do, who the customer is, what they bought */}
            <Card
              id="div_ticket_check_verdict"
              className={`xl:col-span-5 xl:order-2 xl:sticky xl:top-4 overflow-hidden border-2 shadow-sm ${look.border}`}
            >
              <CardContent className="p-0">
                <div className={`flex items-start justify-between gap-3 px-5 py-3 ${look.headBg}`}>
                  <div className="min-w-0">
                    <h2 className={`flex items-center gap-2 text-2xl font-bold tracking-tight ${look.text}`}>
                      <look.Icon className="h-6 w-6 shrink-0" />
                      {look.title}
                    </h2>
                    <VerdictNote ticket={ticketInfo} verdict={verdict} formatDate={formatDate} />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[11px] font-medium text-slate-500">
                      {ticketInfo.booking_code ? 'Mã đặt vé' : 'Nội dung chuyển khoản'}
                    </p>
                    {ticketInfo.booking_code || ticketInfo.pay_txt_code ? (
                      <span
                        className={`text-xl ${
                          verdict === 'used' || verdict === 'ticket_expired'
                            ? 'text-slate-400 line-through decoration-slate-400/60'
                            : 'text-blue-700'
                        }`}
                      >
                        <CodeText>{ticketInfo.booking_code || ticketInfo.pay_txt_code}</CodeText>
                      </span>
                    ) : (
                      <span className="text-sm text-slate-400">Chưa có</span>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 p-5 sm:grid-cols-2 sm:items-end xl:grid-cols-1">
                  <div className="min-w-0 space-y-3">
                    <CustomerBlock ticket={ticketInfo} />
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                      <ul className="space-y-0.5">
                        {orderLines.length > 0 ? (
                          [...movieLines, ...vrLines].map((line, lineIndex) => (
                            <li key={line.id ?? `line-${lineIndex}`} className="font-semibold text-slate-800">
                              {Number(line.quantity || 0)} × {orderItemName(line)}
                            </li>
                          ))
                        ) : (
                          <li className="font-semibold text-slate-800">{countLabel.toLowerCase()}</li>
                        )}
                      </ul>
                      {isPaid && <ValidityLine expiryDate={ticketInfo.expiry_date} formatDate={formatDate} />}
                    </div>
                  </div>

                  <div className="min-w-0 space-y-3">
                    {/* Money still waiting for staff (late, short, too much), so the decision is made with the amounts */}
                    {!isPaid && waitingRows.length > 0 && (
                      <WaitingMoneySummary rows={waitingRows} orderPrice={Number(ticketInfo.total_price || 0)} />
                    )}
                    {!isPaid &&
                      waitingRows.length === 0 &&
                      ticketInfo.transaction_id &&
                      ['failed', 'expired'].includes(String(ticketInfo.payment_status || '').toLowerCase()) && (
                        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                          <span>
                            Ngân hàng đã ghi nhận khoản chuyển cho đơn này, mã{' '}
                            <CodeText className="break-all">{ticketInfo.transaction_id}</CodeText>. Hãy đối chiếu với sao
                            kê rồi xác nhận thanh toán.
                          </span>
                        </p>
                      )}

                    {verdict === 'valid' && (
                      <Button
                        onClick={() => openConfirm('checkin')}
                        disabled={useLoading || !canValidate}
                        className="w-full h-14 bg-green-600 hover:bg-green-700 text-lg font-bold shadow-lg shadow-green-200 rounded-xl"
                      >
                        Cho khách vào
                      </Button>
                    )}
                    {verdict === 'ticket_expired' && (
                      <Button
                        onClick={() => openConfirm('force_checkin')}
                        disabled={useLoading || !canValidate}
                        className="w-full h-14 bg-amber-600 hover:bg-amber-700 text-white font-bold text-base shadow-lg shadow-amber-200 rounded-xl"
                      >
                        <CheckCircle2 className="w-5 h-5 mr-2" /> Vẫn cho vào (vé hết hạn)
                      </Button>
                    )}
                    {verdict === 'cancelled' && (
                      <div className="space-y-3">
                        <label htmlFor="allow-cancel" className="flex cursor-pointer select-none items-center gap-2 text-sm font-medium text-red-700">
                          <Checkbox
                            id="allow-cancel"
                            checked={allowConfirmCancelled}
                            onCheckedChange={(c) => setAllowConfirmCancelled(!!c)}
                            className="data-[state=checked]:bg-red-600 border-red-300"
                          />
                          Cho phép xác nhận lại
                        </label>
                        {allowConfirmCancelled && (
                          <Button
                            onClick={() => openConfirm('payment')}
                            disabled={useLoading || !canValidate}
                            className="w-full h-12 bg-red-600 hover:bg-red-700 text-base font-bold shadow-lg shadow-red-200 rounded-xl"
                          >
                            Khôi phục & xác nhận thanh toán
                          </Button>
                        )}
                      </div>
                    )}
                    {(verdict === 'payment_expired' || verdict === 'unpaid') && (
                      <Button
                        onClick={() => openConfirm('payment')}
                        disabled={useLoading || !canValidate}
                        className="w-full h-12 bg-amber-500 hover:bg-amber-600 text-base font-bold shadow-lg shadow-amber-200 rounded-xl"
                      >
                        Xác nhận thanh toán
                      </Button>
                    )}
                    {/* Late, short or extra money is also listed in "Việc cần xử lý" (tab "Đơn chưa xác nhận") */}
                    {!isPaid && waitingRows.length > 0 && (
                      <Link
                        to="/action-items?tab=orders"
                        className="block text-center text-sm font-semibold text-blue-700 hover:underline"
                      >
                        Xem ở Việc cần xử lý →
                      </Link>
                    )}

                    {/* Email xác nhận của đơn đã thanh toán: trạng thái và nút gửi lại */}
                    {isPaid && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <p>
                          Email vé:{' '}
                          <span className={'font-bold ' + EMAIL_STATE_COLOR[ticketInfo.email_status?.state || 'none']}>
                            {EMAIL_STATE_LABEL[ticketInfo.email_status?.state || 'none']}
                          </span>
                          {ticketInfo.email_status?.at ? ' (' + formatDate(ticketInfo.email_status.at) + ')' : ''}
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleResendEmail}
                          disabled={resendLoading || !canValidate}
                          className="h-8 rounded-lg text-xs font-semibold"
                        >
                          {resendLoading ? ADMIN_TEXT.busy : 'Gửi lại email vé'}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* DETAILS: the packages, the dates and the one place the amount is shown */}
            <Card
              className={`xl:col-span-7 xl:order-1 ${ADMIN_CARD} overflow-hidden transition-all ${ticketInfo.is_used ? 'opacity-70' : ''}`}
            >
              <CardContent className="p-0">
                <div
                  className={`px-5 py-4 border-b flex justify-between items-center gap-3 ${
                    headerTone === 'purple'
                      ? 'bg-purple-50/60 border-purple-100'
                      : headerTone === 'combo'
                        ? 'bg-indigo-50/60 border-indigo-100'
                        : 'bg-slate-50/50'
                  }`}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div
                      className={`font-bold flex items-center gap-2 ${
                        headerTone === 'purple' ? 'text-purple-700' : headerTone === 'combo' ? 'text-indigo-700' : 'text-blue-600'
                      }`}
                    >
                      {showVr ? <Gamepad2 className="w-5 h-5" /> : <Ticket className="w-5 h-5" />}
                      <span className="text-base uppercase">
                        {typeBadge === 'VR' ? 'TRẢI NGHIỆM VR' : typeBadge === 'Combo' ? 'COMBO PHIM + VR' : 'GÓI VÉ PHIM'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 ml-7 flex-wrap">
                      {ticketInfo.branch_name && (
                        <span className="text-[11px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded flex items-center gap-1 border border-amber-200">
                          <MapPin className="w-3 h-3" />
                          {ticketInfo.branch_name}
                        </span>
                      )}
                      {ticketInfo.voucher_code_snapshot ? (
                        <Badge className="bg-orange-500/10 text-orange-700 border border-orange-200 text-[11px] font-bold gap-1 px-2 py-0.5">
                          <Tag className="w-3 h-3" />
                          Mã <CodeText>{ticketInfo.voucher_code_snapshot}</CodeText>
                          {discountAmount > 0 ? <span className="ml-0.5 text-orange-800">(-{formatMoney(discountAmount)})</span> : null}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <Badge
                    className={`shrink-0 px-3 py-1 flex gap-2 items-center border font-semibold text-sm shadow-none ${
                      headerTone === 'purple'
                        ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-50'
                        : headerTone === 'combo'
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-50'
                          : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-50'
                    }`}
                  >
                    {showVr ? <Gamepad2 size={16} /> : <User size={16} />}
                    {countLabel}
                  </Badge>
                </div>

                <div className="p-5 space-y-5">
                  {/* Movie package lines; the movies of a package open on demand ("6 phim · 33 phút ▸") */}
                  {!isVrOnly && (
                    <div>
                      <h3 className="text-xs font-semibold text-blue-600 mb-3 flex items-center gap-2">
                        <Ticket size={14} /> Chi tiết gói vé phim:
                      </h3>
                      <OrderItemsTable items={movieLines} kind="movie" size="regular" />
                    </div>
                  )}

                  {/* VR package lines */}
                  {showVr && (
                    <div>
                      <h3 className="text-xs font-semibold text-purple-600 mb-3 flex items-center gap-2">
                        <Gamepad2 size={14} /> Danh sách gói trải nghiệm VR:
                      </h3>
                      <OrderItemsTable items={vrLines} kind="vr" size="regular" />
                    </div>
                  )}

                  {/* Dates: the expiry only once the order is paid (an unpaid order has no ticket to expire) */}
                  <div
                    className={`grid grid-cols-2 md:grid-cols-3 gap-4 pt-4 border-t ${showVr ? 'border-purple-100' : 'border-slate-100'}`}
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-gray-500">Ngày đặt</p>
                      <p className="text-sm font-semibold text-slate-700">{formatDate(ticketInfo.created_at)}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-gray-500">Thanh toán</p>
                      {isPaid ? (
                        <p className="text-sm font-semibold text-slate-700">
                          {formatDate(ticketInfo.paid_at)}
                          <span className="font-normal text-slate-500">
                            {' '}
                            · {paymentMethodLabel(ticketInfo.payment_method || 'vietqr')}
                          </span>
                        </p>
                      ) : (
                        <p className="text-sm font-semibold text-amber-700">
                          {verdict === 'cancelled' ? 'Đơn đã hủy' : waitingRows.length > 0 ? 'Chưa (tiền chưa khớp)' : 'Chưa thanh toán'}
                        </p>
                      )}
                    </div>
                    {isPaid && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-gray-500">{isVrOnly ? 'Hạn sử dụng (VR)' : 'Hết hạn'}</p>
                        <p className="text-sm font-semibold text-slate-700">
                          {ticketInfo.expiry_date ? formatDate(ticketInfo.expiry_date) : 'Không thời hạn'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Price: one "Thành tiền" line; with a discount, the original price struck through and the discount above it */}
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
                    {discountAmount > 0 && (
                      <>
                        {Number(ticketInfo.original_total_price) > 0 && (
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="text-slate-500">Giá gốc</span>
                            <span className="text-slate-500 line-through">{formatMoney(ticketInfo.original_total_price)}</span>
                          </div>
                        )}
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="flex items-center gap-1 text-slate-500">
                            <Percent className="h-3 w-3" /> {voucherScopeLabel(discountKind)}
                            {ticketInfo.voucher_code_snapshot && (
                              <CodeText size="sm" className="text-slate-600">
                                {ticketInfo.voucher_code_snapshot}
                              </CodeText>
                            )}
                          </span>
                          <span className="text-slate-700">− {formatMoney(discountAmount)}</span>
                        </div>
                      </>
                    )}
                    <div
                      className={`flex items-baseline justify-between gap-3 ${discountAmount > 0 ? 'border-t border-slate-200 pt-2' : ''}`}
                    >
                      <span className="text-sm font-semibold text-slate-600">Thành tiền</span>
                      <span className="text-lg font-bold text-slate-900">{formatMoney(ticketInfo.total_price)}</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
        );
      })()}

      {/* Xác nhận hành động: vào cổng, duyệt vé quá hạn, xác nhận thanh toán */}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          // Ngăn không cho người dùng tự đóng modal bằng phím Esc hoặc click ra ngoài khi đang loading
          if (!useLoading) setConfirmOpen(open);
        }}
        variant={
          (confirmType as string) === 'force_payment'
            ? 'danger'
            : (confirmType as string) === 'force_checkin'
              ? 'warning'
              : confirmType === 'checkin'
                ? 'restore'
                : 'info'
        }
        title={
          confirmType === 'checkin'
            ? 'Cho khách vào?'
            : (confirmType as string) === 'force_checkin'
              ? 'Cho vé đã hết hạn vào?'
              : (confirmType as string) === 'force_payment'
                ? 'Chưa kiểm tra được tiền qua SePay'
                : 'Xác nhận thanh toán?'
        }
        description={
          <>
            <span className="block">
              {confirmType === 'checkin'
                ? `Bạn đang cho ${ticketInfo?.ticket_count} khách vào. Việc này không hoàn tác được.`
                : (confirmType as string) === 'force_checkin'
                  ? `Vé của mã đặt vé ${ticketInfo?.booking_code} đã hết hạn. Vẫn cho khách vào? Việc này được ghi lại trong Nhật ký hoạt động.`
                  : (confirmType as string) === 'force_payment'
                    ? `SePay chưa xác nhận được tiền của đơn này: ${sepayCheckError.replace(/[.\s]+$/, '')}. Chỉ bấm xác nhận khi bạn đã tự xem sao kê và chắc chắn ĐÃ NHẬN ĐỦ TIỀN. Vẫn xác nhận thanh toán?`
                    : `Bạn đã xem sao kê và nhận đủ ${Number(ticketInfo?.total_price).toLocaleString('vi-VN')} đ cho đơn ${ticketInfo?.booking_code || ticketInfo?.pay_txt_code || ''}?`}
            </span>
            {confirmType === 'payment' && (ticketInfo?.waiting_payments?.length || 0) > 0 && (
              <WaitingPaymentChoice
                rows={ticketInfo?.waiting_payments || []}
                accepted={acceptedPaymentIds}
                onChange={setAcceptedPaymentIds}
                orderPrice={Number(ticketInfo?.total_price || 0)}
              />
            )}
            {isBranchMismatch && (
              <span className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs font-semibold text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <span className="font-bold">Chú ý lệch chi nhánh:</span> Vé này mua tại{' '}
                  <span className="font-extrabold underline">{ticketInfo?.branch_name || 'một chi nhánh khác'}</span>, khác với chi
                  nhánh làm việc hiện tại của bạn (<span className="font-extrabold underline">{currentBranchName}</span>).
                </span>
              </span>
            )}
          </>
        }
        confirmText={confirmType === 'checkin' ? 'Cho khách vào' : 'Xác nhận ngay'}
        onConfirm={executeAction}
        busy={useLoading}
        confirmDisabled={isPaymentConfirm && paymentNote.trim().length < 3}
      >
        {isPaymentConfirm && (
          <div className="space-y-1.5 text-sm">
            <label htmlFor="fmi_payment_note" className="block font-semibold text-slate-700">
              Ghi chú lý do xác nhận tay
            </label>
            <Textarea
              id="fmi_payment_note"
              value={paymentNote}
              onChange={(event) => setPaymentNote(event.target.value)}
              placeholder="Ví dụ: Tiền về sau hạn, đã đối chiếu sao kê"
              rows={3}
              maxLength={300}
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
