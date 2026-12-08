'use client';

import { Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { formatDateTime, getBookingCode, formatMoney } from '@/lib/account-format';
import {
  type OrderItem,
  discountKindOfItems,
  isOrderItemDiscounted,
  moviesOfItems,
  movieLinesOf,
  orderItemGross,
  orderItemName,
  orderItemTotal,
  orderItemsOf,
  orderKindBadge,
  vrLinesOf
} from '@/lib/order-items';

interface TicketDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The order shown; null while it loads
  tx: any | null;
  onCopy: (text: string) => void;
}

/** The one label style of the dialog (sentence case, like the result page and the ticket email) */
const DETAIL_LABEL = 'text-xs font-medium text-slate-400';

/** The ticket of one order (code, items, branch, totals), opened from the history list of the account page. */
export default function TicketDetailDialog({ open, onOpenChange, tx, onCopy }: TicketDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bg-[#0b1426] border border-white/10 text-white w-[95vw] sm:max-w-md lg:max-w-[860px] rounded-[2.5rem] p-[1px] overflow-hidden max-h-[92dvh] shadow-[0_25px_50px_-12px_rgba(0,0,0,0.8)] focus:outline-none duration-500 animate-in fade-in zoom-in-95 slide-in-from-bottom-10">
            <DialogHeader className="sr-only">
                <DialogTitle>Chi tiết vé</DialogTitle>
                <DialogDescription>Chi tiết thông tin vé và mã đặt vé của bạn.</DialogDescription>
            </DialogHeader>
            <div className="overflow-y-auto max-h-[92dvh] custom-scrollbar rounded-[2.5rem]">
                <style
                    dangerouslySetInnerHTML={{
                        __html: `
    .custom-scrollbar::-webkit-scrollbar {
      width: 6px;
    }
    .custom-scrollbar::-webkit-scrollbar-track {
      background: transparent;
    }
    .custom-scrollbar::-webkit-scrollbar-thumb {
      background: rgba(59, 130, 246, 0.3);
      border-radius: 10px;
    }
    .custom-scrollbar::-webkit-scrollbar-thumb:hover {
      background: rgba(59, 130, 246, 0.5);
    }
  `
                    }}
                />

                {tx ? (
                    <div className="relative">
                        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-64 h-64 bg-blue-600/10 blur-[100px] pointer-events-none" />

                        <div className="p-6 sm:p-8 pb-4 lg:pb-5 pr-16 sm:pr-20 relative">
                            {/* Title on its own line, the status badge under it: side by side they do not fit next to the close button */}
                            <div className="flex flex-col items-start gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="w-2 h-8 shrink-0 bg-blue-500 rounded-full shadow-[0_0_15px_rgba(59,130,246,0.5)]" />
                                    <h2 className="text-xl sm:text-2xl font-black text-white tracking-tighter italic uppercase whitespace-nowrap pr-1">
                                        Cinesphere{' '}
                                        <span className="text-blue-500 font-light underline underline-offset-4 decoration-1 opacity-80">
                                            Ticket
                                        </span>
                                    </h2>
                                </div>

                                {tx.payment_status === 'paid' ? (
                                    <span
                                        className={`ml-5 whitespace-nowrap text-xs px-2.5 py-1 rounded-full border font-bold tracking-tight ${tx.is_used
                                                ? 'border-gray-500/30 text-gray-500 bg-gray-500/5'
                                                : tx.isExpired
                                                    ? 'border-rose-500/30 text-rose-500 bg-rose-500/5'
                                                    : 'border-green-500/50 text-green-400 bg-green-500/10 animate-pulse'
                                            }`}
                                    >
                                        {tx.is_used ? 'Đã dùng' : tx.isExpired ? 'Đã hết hạn' : 'Còn hiệu lực'}
                                    </span>
                                ) : tx.payment_received_late ? (
                                    <span className="ml-5 whitespace-nowrap text-xs px-2.5 py-1 rounded-full border font-bold tracking-tight border-amber-500/30 text-amber-400 bg-amber-500/5">
                                        Đã nhận tiền – chờ xác nhận
                                    </span>
                                ) : tx.payment_status === 'expired' ? (
                                    <span className="ml-5 whitespace-nowrap text-xs px-2.5 py-1 rounded-full border font-bold tracking-tight border-slate-500/30 text-slate-400 bg-slate-500/5">
                                        Hết hạn thanh toán
                                    </span>
                                ) : tx.payment_status === 'failed' || tx.payment_status === 'cancelled' ? (
                                    <span className="ml-5 whitespace-nowrap text-xs px-2.5 py-1 rounded-full border font-bold tracking-tight border-rose-500/30 text-rose-400 bg-rose-500/5">
                                        Đơn đã hủy
                                    </span>
                                ) : (
                                    <span className="ml-5 whitespace-nowrap text-xs px-2.5 py-1 rounded-full border font-bold tracking-tight border-amber-500/30 text-amber-400 bg-amber-500/5">
                                        Chờ thanh toán
                                    </span>
                                )}
                            </div>
                        </div>
                        {/* Phone: one column (code, order lines, branch and dates, totals). From lg: the ticket on the left
                            (code, branch, dates), the order on the right (lines, totals), so it fits a 768px screen. */}
                        <div className="px-5 sm:px-8 pb-10 lg:pb-8 flex flex-col gap-5 sm:gap-6 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
                          <div className="contents lg:flex lg:flex-col lg:gap-5">
                            <div className="order-1 lg:order-none">
                                <div
                                    className={`rounded-[1.5rem] p-[1px] bg-gradient-to-b ${tx.is_used ? 'from-white/20 to-white/5' : 'from-blue-500/50 to-blue-500/20'}`}
                                >
                                    <div className="bg-[#0b1426] rounded-[1.4rem] p-6 lg:p-5 text-center">
                                        <p className={`${DETAIL_LABEL} mb-4`}>
                                            {tx.payment_status === 'paid'
                                                ? 'Mã đặt vé'
                                                : 'Đơn này chưa thanh toán xong nên chưa có mã đặt vé.'}
                                        </p>

                                        <div className="flex items-center justify-center gap-4 relative">
                                            {tx.is_used && (
                                                <div className="absolute rotate-[-12deg] border-4 border-red-500/40 text-red-500/40 px-4 py-1 font-black text-2xl uppercase z-20 pointer-events-none rounded-xl">
                                                    Đã dùng
                                                </div>
                                            )}

                                            <span
                                                onClick={() => {
                                                    if (tx.payment_status === 'paid' && !tx.is_used) {
                                                        onCopy(getBookingCode(tx));
                                                    }
                                                }}
                                                className={`text-2xl sm:text-4xl code-text transition-all ${tx.is_used ? 'text-gray-800 line-through blur-[1px]' : 'text-white text-glow-blue cursor-pointer hover:opacity-80'}`}
                                                title={tx.payment_status === 'paid' && !tx.is_used ? 'Bấm để sao chép' : ''}
                                            >
                                                {tx.payment_status === 'paid' ? getBookingCode(tx) : '••••••'}
                                            </span>

                                            {tx.payment_status === 'paid' && !tx.is_used && (
                                                <button
                                                    onClick={() => onCopy(getBookingCode(tx))}
                                                    aria-label="Sao chép mã đặt vé"
                                                    className="h-11 w-11 shrink-0 flex items-center justify-center bg-blue-500 hover:bg-blue-400 text-white rounded-xl shadow-lg shadow-blue-500/20 active:scale-90 transition-all"
                                                >
                                                    <Copy size={20} />
                                                </button>
                                            )}
                                        </div>

                                        {(tx.is_used || tx.payment_status === 'paid') && (
                                            <p className="mt-6 lg:mt-4 text-xs text-gray-500 font-medium italic">
                                                {tx.is_used
                                                    ? 'Cảm ơn bạn đã sử dụng dịch vụ!'
                                                    : 'Đưa mã này cho nhân viên tại quầy để nhận vé và vào xem. Không gửi mã cho người khác.'}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="order-3 lg:order-none grid grid-cols-2 gap-y-5 px-2 text-sm">
                                {tx.branch_name && (
                                    <div className="col-span-2 space-y-1">
                                        <p className={DETAIL_LABEL}>Chi nhánh</p>
                                        <p className="text-white font-medium">{tx.branch_name}</p>
                                        {tx.branch_address && (
                                            <p className="text-xs text-gray-400 leading-snug">{tx.branch_address}</p>
                                        )}
                                    </div>
                                )}

                                <div className="space-y-1">
                                    <p className={DETAIL_LABEL}>
                                        {tx.payment_status === 'paid' ? 'Ngày thanh toán' : 'Ngày đặt vé'}
                                    </p>
                                    <p className="text-white font-medium">
                                        {formatDateTime(
                                            tx.payment_status === 'paid' ? tx.paid_at : tx.created_at
                                        )}
                                    </p>
                                </div>

                                {tx.is_used ? (
                                    <div className="space-y-1 text-right">
                                        <p className={DETAIL_LABEL}>Đã dùng lúc</p>
                                        <p className="text-blue-300 font-medium">{formatDateTime(tx.checked_in_at || tx.updated_at)}</p>
                                    </div>
                                ) : tx.expiry_date ? (
                                    <div className="space-y-1 text-right">
                                        {/* Same words as the result page and the ticket email */}
                                        <p className={DETAIL_LABEL}>Dùng được tới</p>
                                        <p className={tx.isExpired ? 'text-red-400 font-bold' : 'text-white font-medium'}>{formatDateTime(tx.expiry_date)}</p>
                                    </div>
                                ) : null}
                            </div>
                          </div>

                          <div className="contents lg:flex lg:flex-col lg:gap-5">
                            <div className="order-2 lg:order-none relative">
                                {/* The ticket notches only where the card spans the dialog (one column) */}
                                <div className="lg:hidden absolute top-1/2 -left-3 w-6 h-6 bg-[#0b1426] rounded-full -translate-y-1/2 z-10 border-r border-white/10" />
                                <div className="lg:hidden absolute top-1/2 -right-3 w-6 h-6 bg-[#0b1426] rounded-full -translate-y-1/2 z-10 border-l border-white/10" />

                                <div
                                    className={`bg-gradient-to-br from-white/10 to-white/[0.02] rounded-2xl p-4 sm:p-6 lg:p-5 border border-white/10 shadow-inner transition-all duration-500 ${tx.is_used ? 'grayscale opacity-50' : ''}`}
                                >
                                    <OrderLinesSummary tx={tx} />
                                </div>
                            </div>

                                <div className="order-4 lg:order-none flex flex-col gap-2 px-2 pt-4 lg:pt-0 border-t lg:border-t-0 border-white/5">
                                    {tx.discount_amount > 0 && (
                                        <>
                                            <div className="flex justify-between items-center gap-3 text-xs">
                                                <span className={DETAIL_LABEL}>Tạm tính</span>
                                                <span className="shrink-0 whitespace-nowrap text-gray-300 font-medium">{formatMoney(tx.original_amount)} ₫</span>
                                            </div>
                                            <div className="flex justify-between items-center gap-3 text-xs">
                                                <span className="text-xs font-medium text-emerald-400">
                                                    {voucherScopeLabel(discountKindOfItems(orderItemsOf(tx)))}
                                                    {tx.voucher_code ? ` (${tx.voucher_code})` : ''}
                                                </span>
                                                <span className="shrink-0 whitespace-nowrap text-emerald-400 font-medium">-{formatMoney(tx.discount_amount)} ₫</span>
                                            </div>
                                        </>
                                    )}
                                    <div className="flex justify-between items-center gap-3 mt-2">
                                        <span className={`min-w-0 ${DETAIL_LABEL}`}>Tổng thanh toán</span>
                                        <span className="shrink-0 whitespace-nowrap text-2xl sm:text-3xl font-black text-blue-400 drop-shadow-[0_0_10px_rgba(59,130,246,0.3)]">
                                            {formatMoney(tx.amount)}
                                            <span className="text-lg ml-0.5 text-blue-400/80">₫</span>
                                        </span>
                                    </div>
                                </div>
                          </div>
                        </div>
                    </div>
                ) : (
                    <div className="p-32 flex flex-col items-center gap-4">
                        <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
                        <span className="text-sm font-bold text-blue-400 animate-pulse uppercase tracking-widest">
                            Đang tải...
                        </span>
                    </div>
                )}
            </div>
        </DialogContent>
    </Dialog>
  );
}

// ==================== ORDER LINES ====================

/** The heading of "Chi tiết đơn" for each kind of order. */
const ORDER_KIND_TITLES: Record<ReturnType<typeof orderKindBadge>, string> = {
  Phim: 'Gói vé phim',
  VR: 'Trải nghiệm VR',
  Combo: 'Combo phim + VR'
};

/** "ĐƯỢC GIẢM" next to a line the voucher took something off (stored on the line when the order was made). */
function DiscountedBadge() {
  return (
    <span className="inline-block ml-2 px-1.5 py-[2px] align-middle text-xs font-black text-rose-400 bg-rose-400/10 border border-rose-400/20 rounded">
      ĐƯỢC GIẢM
    </span>
  );
}

/** The amount of a line: after its share of the voucher, with the price before it struck through when discounted. */
function LineAmount({ line, className }: { line: OrderItem; className: string }) {
  return (
    <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
      {isOrderItemDiscounted(line) && (
        <span className="text-gray-500 line-through">{formatMoney(orderItemGross(line))} ₫</span>
      )}
      <span className={className}>{formatMoney(orderItemTotal(line))} ₫</span>
    </span>
  );
}

/** One movie package of the order, with the movies it gave the customer. */
function MovieLineRow({ line }: { line: OrderItem }) {
  return (
    <div className="flex justify-between items-center gap-3 text-xs bg-white/5 border border-white/10 px-3 py-2 rounded-lg">
      <span className="text-gray-200 font-medium">
        {orderItemName(line)}
        {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
      </span>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-gray-500">x{line.quantity}</span>
        <LineAmount line={line} className="text-white font-bold" />
      </div>
    </div>
  );
}

/** One VR package of the order. */
function VrLineRow({ line }: { line: OrderItem }) {
  return (
    <div className="flex justify-between items-center gap-3 text-xs bg-purple-500/10 border border-purple-500/20 px-3 py-2 rounded-lg">
      <span className="text-purple-200 font-medium">
        {orderItemName(line)} (x{line.quantity})
        {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
      </span>
      <LineAmount line={line} className="text-purple-300 font-bold" />
    </div>
  );
}

/** The packages of the order (movie, then VR) and the movies of its movie packages, all read from the order's lines. */
function OrderLinesSummary({ tx }: { tx: any }) {
  const lines = orderItemsOf(tx);
  const movieLines = movieLinesOf(lines);
  const vrLines = vrLinesOf(lines);
  const movies = moviesOfItems(lines);

  return (
    <>
      <div className="flex justify-between items-end mb-4">
        <div>
          <p className={`${DETAIL_LABEL} mb-1`}>Chi tiết đơn</p>
          <h3 className="text-lg sm:text-xl font-black text-white">{ORDER_KIND_TITLES[orderKindBadge(lines, tx.booking_type)]}</h3>
        </div>
        <div className="text-right">
          <p className={`${DETAIL_LABEL} mb-1`}>Số lượng</p>
          <p className="text-lg sm:text-xl font-black text-white leading-none">× {tx.quantity}</p>
        </div>
      </div>

      {movieLines.length > 0 && (
        <div className="space-y-2 mt-2">
          {/* The heading above already says "Gói vé phim" for an order of movie packages only */}
          {vrLines.length > 0 && <p className={DETAIL_LABEL}>Gói vé phim</p>}
          <div className="space-y-1.5">
            {movieLines.map((line, lineIndex) => (
              <MovieLineRow key={line.id ?? lineIndex} line={line} />
            ))}
          </div>
        </div>
      )}

      {movies.length > 0 && (
        <div className="space-y-2 mt-4 pt-4 border-t border-white/5">
          <p className={DETAIL_LABEL}>Phim trong gói</p>
          <div className="flex flex-wrap gap-1.5">
            {movies.map((movie, movieIndex) => (
              <span
                key={movie.movie_id ?? `title-${movieIndex}`}
                className="px-2 py-1 bg-white/5 border border-white/5 rounded-md text-xs text-gray-400"
              >
                {movie.title}
              </span>
            ))}
          </div>
        </div>
      )}

      {vrLines.length > 0 && (
        <div className="space-y-2 mt-4 pt-4 border-t border-white/5">
          <p className={DETAIL_LABEL}>Trải nghiệm VR</p>
          <div className="space-y-1.5">
            {vrLines.map((line, lineIndex) => (
              <VrLineRow key={line.id ?? lineIndex} line={line} />
            ))}
          </div>
        </div>
      )}

      {lines.length === 0 && (
        <div className="p-3 bg-white/5 border border-white/5 rounded-lg text-center text-xs text-gray-400 italic">
          Không có chi tiết gói vé
        </div>
      )}
    </>
  );
}
