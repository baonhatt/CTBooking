'use client';

import { Calendar, CheckCircle2, Clock, Copy, MapPin, Ticket, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatMoney, getBookingCode } from '@/lib/account-format';
import { orderItemName, orderItemsOf, orderKindBadge } from '@/lib/order-items';

/*
 * One order of "Đơn hàng của tôi" (/account), compact: on a wide screen one band of about 120px (what was bought on
 * the left, the code in the middle, the amount and the action on the right); on a phone the same parts stacked.
 * Also the state of an order and the filter it belongs to, so the list and its filter read one rule.
 *
 * In this file, in order:
 *   STATE   - the state of an order and its filter
 *   PARTS   - the status chip, the package chips, the code
 *   CARD    - the whole card
 */

// ==================== STATE ====================

/** What the customer sees an order as. "payment_expired" and "lapsed" are both "Hết hạn thanh toán". */
export type OrderState = 'used' | 'expired' | 'valid' | 'payment_expired' | 'late' | 'cancelled' | 'lapsed' | 'waiting';

/** The filters above the list, in their order; each state belongs to one of them */
export const ORDER_FILTERS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'valid', label: 'Còn hiệu lực' },
  { key: 'waiting', label: 'Đang chờ' },
  { key: 'used', label: 'Đã dùng' },
  { key: 'expired', label: 'Vé hết hạn' },
  { key: 'closed', label: 'Đã hủy' }
] as const;

export type OrderFilterKey = (typeof ORDER_FILTERS)[number]['key'];

const FILTER_OF_STATE: Record<OrderState, Exclude<OrderFilterKey, 'all'>> = {
  valid: 'valid',
  waiting: 'waiting',
  late: 'waiting',
  used: 'used',
  expired: 'expired',
  payment_expired: 'closed',
  lapsed: 'closed',
  cancelled: 'closed'
};

/**
 * The state of an order. `secondsLeft` is the time left to pay on the server's clock (null when the order is not
 * waiting for payment or carries no deadline).
 */
export function orderStateOf(order: any, secondsLeft: number | null): OrderState {
  if (order.is_used) return 'used';
  if (order.isExpired) return 'expired';
  if (order.payment_status === 'paid') return 'valid';
  // Money that came after the order closed (most often after it expired) is shown before the closed state
  if (order.payment_received_late) return 'late';
  if (order.payment_status === 'expired') return 'payment_expired';
  if (order.payment_status === 'failed' || order.payment_status === 'cancelled') return 'cancelled';
  if (secondsLeft !== null && secondsLeft <= 0) return 'lapsed';
  return 'waiting';
}

export function orderFilterOf(state: OrderState): Exclude<OrderFilterKey, 'all'> {
  return FILTER_OF_STATE[state];
}

// ==================== PARTS ====================

const CHIP = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-0.5 text-xs font-medium';

const formatCountdown = (totalSeconds: number) =>
  `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;

function StatusChip({ order, state, secondsLeft }: { order: any; state: OrderState; secondsLeft: number | null }) {
  if (state === 'used') {
    return (
      <span className={`${CHIP} border-gray-500/20 bg-gray-500/5 text-gray-400`}>
        <CheckCircle2 size={13} /> Đã dùng
      </span>
    );
  }
  if (state === 'expired') {
    return <span className={`${CHIP} border-rose-400/20 bg-rose-400/5 text-rose-400`}>Vé đã hết hạn</span>;
  }
  if (state === 'valid') {
    return (
      <span
        className={`${CHIP} border-emerald-400/20 bg-emerald-400/5 text-emerald-400`}
        title={order.expiry_date ? `Dùng được tới ${formatDateTime(order.expiry_date)}` : ''}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Còn hiệu lực {order.remainingTimeLabel}
      </span>
    );
  }
  if (state === 'payment_expired' || state === 'lapsed') {
    return (
      <span className={`${CHIP} border-slate-400/20 bg-slate-400/5 text-slate-400`}>
        <Clock size={13} /> Hết hạn thanh toán
      </span>
    );
  }
  if (state === 'late') {
    return (
      <span className={`${CHIP} border-amber-400/20 bg-amber-400/5 text-amber-400`}>
        <Clock size={13} /> Đã nhận tiền – chờ xác nhận
      </span>
    );
  }
  if (state === 'cancelled') {
    return (
      <span className={`${CHIP} border-rose-400/20 bg-rose-400/5 text-rose-400`}>
        <XCircle size={13} /> Đơn đã hủy
      </span>
    );
  }
  return (
    <span className={`${CHIP} border-blue-400/20 bg-blue-400/5 text-blue-300`}>
      <Clock size={13} />
      {secondsLeft !== null ? `Chờ thanh toán · còn ${formatCountdown(secondsLeft)}` : 'Chờ thanh toán'}
    </span>
  );
}

/** One chip per line of the order (package and quantity), VR lines in purple */
function PackageChips({ order }: { order: any }) {
  const lines = orderItemsOf(order);
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {lines.map((line, lineIndex) => (
        <span
          key={line.id ?? lineIndex}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-0.5 text-xs font-medium ${
            line.package_type === 'vr'
              ? 'border-purple-500/20 bg-purple-500/10 text-purple-300'
              : 'border-blue-500/20 bg-blue-500/10 text-blue-300'
          }`}
        >
          <Ticket size={12} className="shrink-0 opacity-70" />
          <span className="min-w-0 break-words">{orderItemName(line)}</span>
          <span className="shrink-0 font-bold text-white/90">× {line.quantity}</span>
        </span>
      ))}
    </div>
  );
}

/** The ticket code of a paid order, or the transfer content of an order waiting for a VietQR payment; tap to copy */
function OrderCode({ order, state, onCopy }: { order: any; state: OrderState; onCopy: (text: string) => void }) {
  const isPaid = order.payment_status === 'paid';
  const bookingCode = getBookingCode(order);
  if (isPaid && bookingCode !== '--') {
    return (
      <button
        type="button"
        onClick={() => onCopy(bookingCode)}
        aria-label={`Sao chép mã đặt vé ${bookingCode}`}
        className={`inline-flex min-h-[44px] items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3.5 text-left transition-all hover:border-blue-500/30 hover:bg-black/40 ${
          state === 'used' || state === 'expired' ? 'opacity-60' : ''
        }`}
      >
        <span className="text-xs font-medium text-gray-400">Mã đặt vé</span>
        <span className="code-text text-base text-white">{bookingCode}</span>
        <Copy size={15} className="text-gray-500" />
      </button>
    );
  }
  if (state === 'waiting' && order.method?.toLowerCase() === 'vietqr' && order.pay_txt_code) {
    return (
      <button
        type="button"
        onClick={() => onCopy(order.pay_txt_code)}
        aria-label={`Sao chép nội dung chuyển khoản ${order.pay_txt_code}`}
        className="inline-flex min-h-[44px] items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3.5 text-left transition-all hover:border-blue-500/30 hover:bg-black/40"
      >
        <span className="text-xs font-medium text-gray-400">Nội dung CK</span>
        <span className="code-text text-sm text-blue-300">{order.pay_txt_code}</span>
        <Copy size={15} className="text-gray-500" />
      </button>
    );
  }
  return null;
}

// ==================== CARD ====================

/** The title of an order, from its lines (same words as the ticket dialog) */
const KIND_TITLES: Record<ReturnType<typeof orderKindBadge>, string> = {
  Phim: 'Gói vé phim',
  VR: 'Trải nghiệm VR',
  Combo: 'Combo phim + VR'
};

interface OrderCardProps {
  order: any;
  state: OrderState;
  secondsLeft: number | null;
  onCopy: (text: string) => void;
  onPay: () => void;
  onCancel: () => void;
  onOpen: () => void;
}

export default function OrderCard({ order, state, secondsLeft, onCopy, onPay, onCancel, onOpen }: OrderCardProps) {
  const isPaid = order.payment_status === 'paid';
  const canPay = state === 'waiting' && order.method?.toLowerCase() === 'vietqr';
  const canCancel = state === 'waiting' && Boolean(order.order_token);
  const hasDiscount = Number(order.discount_amount) > 0;

  return (
    <article className="min-w-0 rounded-2xl border border-white/10 bg-[#1e2536] p-3.5 transition-colors hover:border-blue-500/30 sm:p-4">
      <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:gap-5">
        {/* What was bought, when and where, and its state */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-white">
              {KIND_TITLES[orderKindBadge(orderItemsOf(order), order.booking_type)]}
            </h3>
            <StatusChip order={order} state={state} secondsLeft={secondsLeft} />
            {hasDiscount ? (
              <span className={`${CHIP} border-emerald-500/20 bg-emerald-500/10 text-emerald-300`}>
                {order.voucher_code ? `${order.voucher_code} ` : ''}−{formatMoney(order.discount_amount)} ₫
              </span>
            ) : null}
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Calendar size={12} />
              {formatDateTime(order.created_at)}
            </span>
            {order.branch_name ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={12} />
                {order.branch_name}
              </span>
            ) : null}
          </p>
          <PackageChips order={order} />
          {state === 'late' ? (
            // Visible text, not only a tooltip: phones never show a title
            <p className="text-xs text-gray-400">Đã nhận chuyển khoản sau khi đơn hết hạn. Nhân viên sẽ đối chiếu và xác nhận.</p>
          ) : null}
          {canPay ? (
            // The rule of the automatic confirmation, where it matters (it used to sit above the whole list)
            <p className="text-xs text-gray-400">
              Chuyển khoản một lần, đúng số tiền và nội dung CK, trong 10 phút để vé tự xác nhận. Chuyển trễ hoặc sai số tiền thì
              chờ nhân viên kiểm tra.
            </p>
          ) : null}
        </div>

        <div className="shrink-0">
          <OrderCode order={order} state={state} onCopy={onCopy} />
        </div>

        {/* The amount and what the customer can do */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3 md:w-[168px] md:flex-col md:items-end md:justify-center md:gap-2 md:border-l md:border-t-0 md:pl-5 md:pt-0">
          <div className="whitespace-nowrap text-right tabular-nums">
            {hasDiscount ? (
              <div className="text-xs text-gray-500 line-through">{formatMoney(order.original_amount)} ₫</div>
            ) : null}
            <div className="text-xl font-black text-white">
              {formatMoney(order.amount)}
              <span className="ml-1 text-sm font-normal text-gray-400">₫</span>
            </div>
          </div>
          <div className="flex gap-2 md:w-full md:flex-col">
            {canPay ? (
              <Button size="sm" className="h-11 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-500" onClick={onPay}>
                Thanh toán ngay
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                size="sm"
                variant="outline"
                className="h-11 rounded-xl border-white/20 bg-transparent px-5 font-bold text-gray-200 hover:bg-white/10 hover:text-white"
                onClick={onCancel}
              >
                Hủy đơn
              </Button>
            ) : null}
            {!canPay && !canCancel ? (
              <Button size="sm" className="h-11 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-500" onClick={onOpen}>
                {isPaid ? 'Xem vé' : 'Xem chi tiết'}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}
