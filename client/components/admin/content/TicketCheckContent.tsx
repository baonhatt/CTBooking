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
import { formatVnDateTime } from '@/lib/format';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { OrderItemsTable } from '@/components/admin/common/OrderItemsTable';
import {
  type OrderItem,
  discountKindOfItems,
  movieLinesOf,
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
  RefreshCw,
  Gamepad2,
  Tag,
  Percent,
  MapPin
} from 'lucide-react';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_CARD, ADMIN_TEXT } from '@/components/admin/common/adminTokens';
import { differenceInDays } from 'date-fns';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useSearchParams } from 'react-router-dom';

// How the latest confirmation email of an order is shown to staff
const EMAIL_STATE_LABEL: Record<string, string> = {
  sent: 'đã gửi',
  failed: 'gửi thất bại',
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

const formatMoney = (n: number | string | null | undefined) => {
  if (n === null || n === undefined || n === '') return '0₫';
  const num = Number(n);
  if (isNaN(num)) return '0₫';
  return num.toLocaleString('vi-VN') + '₫';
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
 * order's payment; money left unticked stays in "Đơn cần xử lý" (for example to refund). Nothing ticked: the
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
      <span className="mt-1 block text-slate-500">Chọn khoản được chấp nhận. Khoản không chọn vẫn nằm ở "Đơn cần xử lý".</span>
      {rows.map((row) => (
        <label key={row.id} className="mt-2 flex cursor-pointer items-start gap-2">
          <Checkbox checked={accepted.includes(row.id)} onCheckedChange={(on) => toggle(row.id, !!on)} className="mt-0.5" />
          <span>
            <span className="font-semibold">{formatMoney(row.amount)}</span> · {WAITING_ISSUE_LABEL[row.issue] || row.issue}
            {row.bank_ref ? ` · mã GD ${row.bank_ref}` : ''}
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

export default function TicketCheckContent() {
  const [code, setCode] = useState('');
  const [ticketInfo, setTicketInfo] = useState<TicketInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useLoading, setUseLoading] = useState(false);
  const isActionSubmittingRef = useRef(false);
  const [resendLoading, setResendLoading] = useState(false);

  // Parse URL if being redirected from Transactions page
  const [searchParams] = useSearchParams();
  const initCode = searchParams.get('code');

  // Branch state
  const [branches, setBranches] = useState<any[]>([]);
  const [currentBranchId, setCurrentBranchId] = useState<number | null>(null);

  // Load branch options
  useEffect(() => {
    (async () => {
      try {
        const res = await getAdminBranchOptions();
        const items = res?.items || [];
        setBranches(items);
        if (items.length > 0) {
          setCurrentBranchId(items[0].id);
        }
      } catch (e) {
        console.error('Failed to load branch options:', e);
      }
    })();
  }, []);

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
  useEffect(() => {
    if (confirmOpen && confirmType === 'payment') setPaymentNote('');
  }, [confirmOpen, confirmType]);

  const isSuperAdmin = useIsSuperAdmin();
  const permissions = useStaffPermissions();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };
  
  const [hasAutoSearched, setHasAutoSearched] = useState(false);

  useEffect(() => {
    if (initCode && !hasAutoSearched && (isSuperAdmin || permissions.length > 0)) {
      setCode(initCode);
      setHasAutoSearched(true);
      
      // Đợi component render xong state code rồi mới gọi search
      setTimeout(() => {
        if (hasPermission('ticket_check', 'scan')) {
          handleSearch(initCode);
        }
      }, 50);
    }
  }, [initCode, hasAutoSearched, permissions, isSuperAdmin]);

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
      setError('Bạn không có quyền quét/tìm vé');
      return;
    }
    
    const targetCode = typeof overrideCode === 'string' ? overrideCode : code;
    let searchCode = targetCode.trim().toUpperCase();

    if (!searchCode) {
      setError('Vui lòng nhập mã vé hoặc đơn hàng');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const data = await getBookingByCodeApi(searchCode);
      setTicketInfo(data);
    } catch (err: any) {
      setError(err.message || 'Không tìm thấy thông tin');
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
              ? 'Đã duyệt du di cho vé quá hạn vào cổng thành công!'
              : isVR
                ? 'Đã xác nhận khách vào phòng / trải nghiệm'
                : 'Đã xác nhận cho khách vào cổng'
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
      notify.error(err, 'Không thể thực hiện thao tác');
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

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-20 animate-in fade-in duration-500">
      <PageHeader
        title="Soát vé xem phim"
        description="Nhập mã đơn hàng hoặc mã vé để tra cứu thông tin phim và trạng thái."
        actions={
          <>
            {branches.length > 0 && (
              <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-sm">
                <Building2 className="h-4 w-4 shrink-0 text-blue-600" />
                <span className="shrink-0 text-xs font-semibold text-slate-600">Chi nhánh hiện tại:</span>
                <select
                  value={currentBranchId || ''}
                  onChange={(e) => setCurrentBranchId(Number(e.target.value))}
                  className="cursor-pointer bg-transparent pr-2 text-xs font-bold text-slate-800 focus:outline-none"
                >
                  {branches.map((b) => {
                    const bId = b.id;
                    return (
                      <option key={bId} value={bId}>
                        {b.name}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
            <Button
              variant="outline"
              onClick={() => {
                setCode('');
                setTicketInfo(null);
                setError(null);
                notify.info('Đã xóa kết quả, sẵn sàng quét vé tiếp theo');
              }}
              className={ADMIN_BTN_OUTLINE}
              title="Xóa kết quả"
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              {ADMIN_TEXT.refresh}
            </Button>
          </>
        }
      />

      {/* Search Section */}
      <div className="space-y-4">
        <div className="flex gap-3">
          <div className="relative flex-1 group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
            <Input
              className="pl-12 h-14 text-lg shadow-xl shadow-slate-100/50 border-slate-200 focus:ring-4 focus:ring-blue-100 rounded-2xl transition-all"
              placeholder="Quét hoặc nhập mã đặt chỗ..."
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </div>
          <Button
            onClick={handleSearch}
            disabled={isLoading || !hasPermission('ticket_check', 'scan')}
            className={`${ADMIN_BTN_PRIMARY} h-14 px-8 text-base`}
          >
            {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Kiểm tra'}
          </Button>
        </div>

        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 flex gap-3 shadow-sm">
          <div className="p-2 bg-amber-100 rounded-full h-fit text-amber-600">
            <Info size={16} />
          </div>
          <div className="text-xs text-amber-800 leading-relaxed">
            <p className="font-medium mb-1">Hướng dẫn đối soát nhanh:</p>
            <p>
              Nhập mã đặt vé khách đưa (ví dụ{' '}
              <span className="font-mono font-bold bg-amber-200 px-1 rounded text-orange-700">8XK64QA9</span>), hoặc nội dung chuyển
              khoản bắt đầu bằng <span className="font-mono font-bold bg-amber-200 px-1 rounded text-orange-700">CS</span> (ví dụ
              CS172543883901).
            </p>
          </div>
        </div>
      </div>

      {error && (
        <Alert variant="error" className="max-w-md animate-in fade-in zoom-in duration-300">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {ticketInfo && (() => {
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

        return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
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
                  Vé này thuộc <span className="font-black underline bg-amber-200/70 px-1 rounded">{ticketInfo.branch_name || 'một chi nhánh khác'}</span>, nhưng bạn đang tra cứu tại <span className="font-black underline bg-amber-200/70 px-1 rounded">{currentBranchName}</span>. Bạn vẫn có thể thực hiện xác nhận vé nếu đồng ý.
                </p>
              </div>
            </Alert>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              <Card
                className={`${ADMIN_CARD} overflow-hidden transition-all ${ticketInfo.is_used ? 'opacity-60 grayscale-[0.5]' : ''}`}
              >
                <CardContent className="p-0">
                  <div
                    className={`p-6 border-b flex justify-between items-center ${
                      headerTone === 'purple'
                        ? 'bg-purple-50/60 border-purple-100'
                        : headerTone === 'combo'
                          ? 'bg-indigo-50/60 border-indigo-100'
                          : 'bg-slate-50/50'
                    }`}
                  >
                    <div className="flex flex-col gap-1">
                      <div
                        className={`font-bold flex items-center gap-2 ${
                          headerTone === 'purple'
                            ? 'text-purple-700'
                            : headerTone === 'combo'
                              ? 'text-indigo-700'
                              : 'text-blue-600'
                        }`}
                      >
                        {showVr ? <Gamepad2 className="w-5 h-5" /> : <Ticket className="w-5 h-5" />}
                        <span className="text-lg uppercase">
                          {typeBadge === 'VR'
                            ? 'TRẢI NGHIỆM VR'
                            : typeBadge === 'Combo'
                              ? 'COMBO PHIM + VR'
                              : 'GÓI VÉ PHIM'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 ml-7 flex-wrap">
                        {ticketInfo.branch_name && (
                          <span className="text-[11px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded flex items-center gap-1 border border-amber-200">
                            <MapPin className="w-3 h-3" />
                            {ticketInfo.branch_name}
                          </span>
                        )}

                      {ticketInfo.voucher_code_snapshot ? (
                        <Badge className="bg-orange-500/10 text-orange-700 border border-orange-200 text-[11px] font-bold gap-1 px-2 py-0.5">
                          <Tag className="w-3 h-3" />
                          Mã {ticketInfo.voucher_code_snapshot}
                          {discountAmount > 0 ? (
                            <span className="ml-0.5 text-orange-800">
                              (-{formatMoney(discountAmount)})
                            </span>
                          ) : null}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                  <Badge
                    className={`px-4 py-1.5 flex gap-2 items-center border-none font-black text-sm shadow-sm text-white ${
                      headerTone === 'purple'
                        ? 'bg-purple-600'
                        : headerTone === 'combo'
                          ? 'bg-indigo-600'
                          : 'bg-red-500'
                    }`}
                  >
                    {showVr ? <Gamepad2 size={16} /> : <User size={16} />}
                    {showVr && isVrOnly
                      ? `${vrQty || ticketInfo.ticket_count} LƯỢT CHƠI`
                      : showVr
                        ? `${movieQty} VÉ + ${vrQty} VR`
                        : `${movieQty || ticketInfo.ticket_count} VÉ`}
                  </Badge>
                </div>

                <div className="p-6 space-y-6">
                  {/* Movie package lines, each with the movies the customer got */}
                  {!isVrOnly && (
                    <div>
                      <h3 className="text-xs font-semibold text-blue-600 mb-4 flex items-center gap-2">
                        <Ticket size={14} /> Chi tiết gói vé phim:
                      </h3>
                      <OrderItemsTable items={movieLines} kind="movie" size="regular" moviesDefaultOpen />
                    </div>
                  )}

                  {/* VR package lines */}
                  {showVr && (
                    <div>
                      <h3 className="text-xs font-semibold text-purple-600 mb-4 flex items-center gap-2">
                        <Gamepad2 size={14} /> Danh sách gói trải nghiệm VR:
                      </h3>
                      <OrderItemsTable items={vrLines} kind="vr" size="regular" />
                    </div>
                  )}

                  {/* Timestamps row */}
                  <div
                    className={`grid grid-cols-2 md:grid-cols-3 gap-6 pt-6 border-t ${
                      showVr ? 'border-purple-100' : 'border-slate-100'
                    }`}
                  >
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-gray-500">Ngày đặt</p>
                      <p className="text-sm font-semibold text-slate-600">{formatDate(ticketInfo.created_at)}</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-green-600">Thanh toán</p>
                      <p className="text-sm font-semibold text-green-600">{formatDate(ticketInfo.paid_at)}</p>
                    </div>
                    {showVr && isVrOnly ? (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-purple-500">Hạn sử dụng (VR)</p>
                        <p className="text-sm font-semibold text-purple-700">
                          {ticketInfo.expiry_date ? formatDate(ticketInfo.expiry_date) : 'Vô thời hạn'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-red-500">
                          Hết hạn
                          {(() => {
                            if (!ticketInfo.expiry_date) return '';
                            const days = differenceInDays(new Date(ticketInfo.expiry_date), new Date());
                            if (Number.isNaN(days)) return '';
                            return days < 0 ? ' (Đã hết hạn)' : ` (${days} ngày nữa)`;
                          })()}
                        </p>
                        <p className="text-sm font-semibold text-red-500">
                          {ticketInfo.expiry_date ? formatDate(ticketInfo.expiry_date) : 'Không giới hạn'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Discount breakdown row if voucher applied */}
                  {(Number(ticketInfo.original_total_price) > 0 || discountAmount > 0) && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-dashed border-orange-200">
                      {Number(ticketInfo.original_total_price) > 0 && (
                        <div className="bg-orange-50/60 border border-orange-100 rounded-xl p-3">
                          <p className="text-[11px] font-bold uppercase text-orange-500">Tổng gốc</p>
                          <p className="text-sm font-semibold text-orange-700 line-through opacity-80">
                            {formatMoney(ticketInfo.original_total_price)}
                          </p>
                        </div>
                      )}
                      {discountAmount > 0 && (
                        <div className="bg-red-50/60 border border-red-100 rounded-xl p-3">
                          <p className="text-[11px] font-bold uppercase text-red-500 flex items-center gap-1">
                            <Percent className="w-3 h-3" /> {voucherScopeLabel(discountKind)}
                          </p>
                          <p className="text-sm font-semibold text-red-700">
                            − {formatMoney(discountAmount)}
                          </p>
                          {ticketInfo.voucher_code_snapshot && (
                            <p className="text-[11px] text-red-500 mt-0.5 font-mono">
                              {ticketInfo.voucher_code_snapshot}
                            </p>
                          )}
                        </div>
                      )}
                      <div className="bg-green-50/60 border border-green-100 rounded-xl p-3">
                        <p className="text-[11px] font-bold uppercase text-green-600">Thành tiền</p>
                        <p className="text-sm font-black text-green-700">{formatMoney(ticketInfo.total_price)}</p>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <Card className={`md:col-span-4 flex items-center gap-3 p-4 ${ADMIN_CARD}`}>
                <div className="p-2 bg-blue-50 rounded-xl text-blue-400 shrink-0">
                  <User size={20} />
                </div>
                <div className="w-full">
                  <p className="text-xs font-medium text-slate-500">Khách hàng</p>
                  <p className="font-bold text-slate-700 break-words leading-tight">{ticketInfo.name}</p>
                </div>
              </Card>
              <Card className={`md:col-span-3 flex items-center gap-3 p-4 ${ADMIN_CARD}`}>
                <div className="p-2 bg-emerald-50 rounded-xl text-emerald-400 shrink-0">
                  <Phone size={20} />
                </div>
                <div className="w-full">
                  <p className="text-xs font-medium text-slate-500">SĐT</p>
                  <p className="font-bold text-slate-700 break-all">{ticketInfo.phone}</p>
                </div>
              </Card>
              <Card className={`md:col-span-5 flex items-center gap-3 p-4 ${ADMIN_CARD}`}>
                <div className="p-2 bg-violet-50 rounded-xl text-violet-400 shrink-0">
                  <Mail size={20} />
                </div>
                <div className="w-full">
                  <p className="text-xs font-medium text-slate-500">Email đối soát</p>
                  <p className="font-bold text-slate-700 break-all leading-tight">{ticketInfo.email}</p>
                </div>
              </Card>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <Card
              className={`border-2 shadow-sm transition-all ${
                ticketInfo.expired
                  ? 'border-slate-400 bg-slate-50' // Giao diện khi hết hạn
                  : ticketInfo.valid && !ticketInfo.is_used
                    ? 'border-green-500 bg-green-50/10'
                    : 'border-slate-200 bg-white'
              }`}
            >
              <CardContent className="p-6 text-center space-y-6">
                <div className="space-y-2">
                  <h2
                    className={`text-3xl font-bold tracking-tighter ${
                      ticketInfo.expired
                        ? 'text-slate-500' // Màu chữ khi hết hạn
                        : ticketInfo.valid && !ticketInfo.is_used
                          ? 'text-green-600'
                          : 'text-slate-400'
                    }`}
                  >
                    {/* Ưu tiên hiển thị Hết hạn lên đầu tiên */}
                    {ticketInfo.expired
                      ? 'Vé hết hạn'
                      : ticketInfo.valid && !ticketInfo.is_used
                        ? 'Vé hợp lệ'
                        : ticketInfo.is_used
                          ? 'Vé đã dùng'
                          : 'Chưa thanh toán'}
                  </h2>

                  <div className="flex flex-col items-center gap-1">
                    <span className="text-xs font-medium text-slate-500">Mã vé</span>
                    <span
                      className={`text-5xl font-mono font-black ${
                        ticketInfo.is_used || ticketInfo.expired
                          ? 'text-slate-300 line-through decoration-slate-400/50'
                          : 'text-blue-600'
                      }`}
                    >
                      {ticketInfo.booking_code}
                    </span>
                  </div>
                </div>

                {/* Đơn chưa thanh toán nhưng ngân hàng đã ghi nhận tiền: nhân viên cần đối chiếu */}
                {String(ticketInfo.payment_status || '').toLowerCase() !== 'paid' &&
                  ticketInfo.transaction_id &&
                  (ticketInfo.waiting_payments ? ticketInfo.waiting_payments.length > 0 : ['failed', 'expired'].includes(String(ticketInfo.payment_status || '').toLowerCase())) && (
                    <div className="mt-4 py-3 px-4 rounded-2xl bg-amber-50 text-amber-800 border border-amber-200 flex items-start gap-2 text-left">
                      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                      <p className="text-sm">
                        Đã có giao dịch ngân hàng ghi nhận cho đơn này, mã{' '}
                        <span className="font-bold break-all">{ticketInfo.transaction_id}</span>. Hãy đối chiếu với sao kê
                        rồi xác nhận thanh toán.
                      </p>
                    </div>
                  )}

                <div className="pt-4">
                  {/* Trường hợp 0: Giao dịch đã hủy */}
                  {ticketInfo.payment_status === 'failed' && !allowConfirmCancelled ? (
                    <div className="py-5 px-6 rounded-2xl bg-red-50 text-red-600 font-bold border border-red-100 flex flex-col gap-2 shadow-inner">
                      <div className="flex items-center justify-center gap-2">
                        <AlertCircle size={24} />
                        <span className="text-xl font-bold">Giao dịch đã hủy</span>
                      </div>
                      <p className="text-xs opacity-80">Giao dịch này đã bị hủy và không còn hiệu lực</p>
                      <div className="flex items-center gap-2 mt-2 justify-center">
                        <Checkbox
                          id="allow-cancel"
                          checked={allowConfirmCancelled}
                          onCheckedChange={(c) => setAllowConfirmCancelled(!!c)}
                          className="data-[state=checked]:bg-red-600 border-red-300"
                        />
                        <label htmlFor="allow-cancel" className="text-xs font-medium cursor-pointer select-none">
                          Cho phép xác nhận lại
                        </label>
                      </div>
                    </div>
                  ) : /* Trường hợp 1: Vé đã hết hạn (Cho phép duyệt du di nếu chưa sử dụng) */
                  ticketInfo.expired ? (
                    ticketInfo.is_used ? (
                      <div className="py-5 px-6 rounded-2xl bg-slate-200 text-slate-600 font-bold border border-slate-300 flex flex-col gap-2 shadow-inner">
                        <div className="flex items-center justify-center gap-2">
                          <AlertCircle size={24} />
                          <span className="text-xl font-bold">Không thể sử dụng</span>
                        </div>
                        <p className="text-xs opacity-80">Vé này đã quá hạn dùng và đã từng được sử dụng</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="py-4 px-5 rounded-2xl bg-amber-50 text-amber-800 font-bold border border-amber-200 flex flex-col gap-1 shadow-xs">
                          <div className="flex items-center justify-center gap-2 text-amber-700">
                            <AlertTriangle size={20} />
                            <span className="text-base font-bold">Vé đã hết hạn sử dụng</span>
                          </div>
                          <p className="text-xs text-amber-600 font-normal">Vé này đã quá hạn dùng nhưng chưa được sử dụng trước đây.</p>
                        </div>
                        <Button
                          onClick={() => {
                            setConfirmType('force_checkin' as any);
                            setConfirmOpen(true);
                          }}
                          disabled={useLoading || !hasPermission('ticket_check', 'validate')}
                          className="w-full h-14 bg-amber-600 hover:bg-amber-700 text-white font-bold text-base shadow-lg shadow-amber-200 rounded-xl"
                        >
                          <CheckCircle2 className="w-5 h-5 mr-2" /> Duyệt vào cổng vé hết hạn
                        </Button>
                      </div>
                    )
                  ) : /* Trường hợp 2: Chưa thanh toán HOẶC Đã hủy nhưng cho phép xác nhận */
                  ticketInfo.payment_status !== 'paid' ? (
                    <Button
                      onClick={() => {
                        setConfirmType('payment');
                        setConfirmOpen(true);
                      }}
                      disabled={useLoading || !hasPermission('ticket_check', 'validate')}
                      className={`w-full h-16 text-lg font-bold shadow-lg ${
                        ticketInfo.payment_status === 'failed'
                          ? 'bg-red-600 hover:bg-red-700 shadow-red-200'
                          : 'bg-amber-500 hover:bg-amber-600 shadow-amber-200'
                      }`}
                    >
                      {ticketInfo.payment_status === 'failed'
                        ? 'Khôi phục & xác nhận thanh toán'
                        : 'Xác nhận thanh toán'}
                    </Button>
                  ) : /* Trường hợp 3: Hợp lệ để vào cổng */
                  ticketInfo.can_use && !ticketInfo.is_used ? (
                    <Button
                      onClick={() => {
                        setConfirmType('checkin');
                        setConfirmOpen(true);
                      }}
                      disabled={useLoading || !hasPermission('ticket_check', 'validate')}
                      className="w-full h-16 bg-green-600 hover:bg-green-700 text-lg font-bold shadow-lg shadow-green-200"
                    >
                      Xác nhận cho vào cổng
                    </Button>
                  ) : (
                    /* Trường hợp 4: Đã sử dụng */
                    <div className="space-y-4">
                      <div className="py-5 px-6 rounded-2xl bg-slate-50 text-slate-400 font-bold border border-slate-100 flex flex-col gap-2">
                        <div className="flex items-center justify-center gap-2 text-red-500">
                          <AlertCircle size={24} />
                          <span className="text-xl font-bold">Đã sử dụng</span>
                        </div>
                        {ticketInfo.checked_in_at && (
                          <div className="mt-2 py-3 px-4 bg-red-50 rounded-xl border border-red-100 text-red-600">
                            <p className="text-xs tracking-wider font-medium opacity-70 flex items-center justify-center gap-1">
                              <Clock size={12} /> Thời gian vào:
                            </p>
                            <p className="text-lg font-mono font-bold tracking-tight">
                              {formatDate(ticketInfo.checked_in_at)}
                            </p>
                            {ticketInfo.checked_in_by_staff_name && (
                              <p className="mt-1 text-xs font-medium opacity-80">
                                Nhân viên soát: {ticketInfo.checked_in_by_staff_name}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Email xác nhận của đơn đã thanh toán: trạng thái và nút gửi lại */}
                {String(ticketInfo.payment_status || '').toLowerCase() === 'paid' && (
                  <div className="mt-4 py-3 px-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-left">
                    <p className="text-sm text-slate-600">
                      Email xác nhận:{' '}
                      <span className={'font-bold ' + EMAIL_STATE_COLOR[ticketInfo.email_status?.state || 'none']}>
                        {EMAIL_STATE_LABEL[ticketInfo.email_status?.state || 'none']}
                      </span>
                      {ticketInfo.email_status?.at ? ' (' + formatDate(ticketInfo.email_status.at) + ')' : ''}
                    </p>
                    <Button
                      variant="outline"
                      onClick={handleResendEmail}
                      disabled={resendLoading || !hasPermission('ticket_check', 'validate')}
                      className={ADMIN_BTN_OUTLINE}
                    >
                      {resendLoading ? ADMIN_TEXT.busy : 'Gửi lại email'}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Card thông tin thanh toán - Chuyển màu nếu VR hoặc hết hạn */}
            <Card
              className={`${ticketInfo.expired ? 'bg-gray-500' : headerTone === 'purple' ? 'bg-purple-600' : headerTone === 'combo' ? 'bg-indigo-600' : 'bg-blue-600'} text-white overflow-hidden relative shadow-lg transition-colors`}
            >
              <CheckCircle2 className="absolute -top-4 -right-4 opacity-10 w-32 h-32" />
              <CardContent className="p-6 space-y-5 relative z-10">
                <div className="flex justify-between items-center text-xs opacity-60 font-medium tracking-widest">
                  <span>Phương thức</span>
                  <span className="text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded">
                    {ticketInfo.payment_method || 'VIETQR'}
                  </span>
                </div>
                <div className="pt-5 border-t border-slate-800 flex justify-between items-end">
                  <span className="text-xs font-medium opacity-60">Tổng thanh toán:</span>
                  <span
                    className={`text-4xl font-black leading-none tracking-tighter ${ticketInfo.expired ? 'text-slate-400' : 'text-green-400'}`}
                  >
                    {Number(ticketInfo.total_price).toLocaleString('vi-VN')}
                    <span className="text-base ml-1 font-bold">đ</span>
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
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
            ? 'Xác nhận vào cổng?'
            : (confirmType as string) === 'force_checkin'
              ? 'Duyệt du di vé quá hạn?'
              : (confirmType as string) === 'force_payment'
                ? 'Chưa kiểm tra được tiền qua SePay'
                : 'Xác nhận thanh toán?'
        }
        description={
          <>
            <span className="block">
              {confirmType === 'checkin'
                ? `Bạn đang thực hiện cho ${ticketInfo?.ticket_count} khách vào cổng. Hành động này không thể hoàn tác.`
                : (confirmType as string) === 'force_checkin'
                  ? `Vé mã ${ticketInfo?.booking_code} đã hết hạn. Bạn có chắc chắn muốn duyệt du di cho khách vào cổng không? Thao tác này sẽ được ghi lại trong Nhật ký hoạt động.`
                  : (confirmType as string) === 'force_payment'
                    ? `SePay chưa xác nhận được tiền của đơn này: ${sepayCheckError}. Chỉ bấm xác nhận khi bạn đã tự xem sao kê và chắc chắn ĐÃ NHẬN ĐỦ TIỀN. Vẫn xác nhận thanh toán?`
                    : `Bạn đã đối soát thành công số tiền ${Number(ticketInfo?.total_price).toLocaleString('vi-VN')}đ cho mã đặt chỗ ${ticketInfo?.booking_code || ticketInfo?.pay_txt_code || ''}?`}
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
        confirmText={confirmType === 'checkin' ? 'Xác nhận soát vé' : 'Xác nhận ngay'}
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
              placeholder="VD: Khách trả tiền mặt tại quầy / Tiền về sau hạn, đã đối chiếu sao kê"
              rows={3}
              maxLength={300}
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
