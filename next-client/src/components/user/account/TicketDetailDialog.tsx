'use client';

import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { formatDateTime, getBookingCode, formatMoney } from '@/lib/account-format';
import {
  type OrderItem,
  type OrderItemMovie,
  discountKindOfItems,
  isOrderItemDiscounted,
  moviesOfItems,
  movieLinesOf,
  orderItemGross,
  orderItemName,
  orderItemTotal,
  orderItemsOf,
  orderKindBadge,
  sharedMoviesOfItems,
  titledMoviesOf,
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

/** The state chip under the title; same colours as the order list (OrderCard): emerald paid, amber waiting, red closed */
const STATE_CHIP = 'ml-5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold';

/** The ticket of one order (code, items, branch, totals), opened from the history list of the account page. */
export default function TicketDetailDialog({ open, onOpenChange, tx, onCopy }: TicketDetailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The dialog's own navy panel (components/ui/dialog); the padding moves inside so the notches reach the edge */}
      <DialogContent className="w-[95vw] max-h-[92dvh] gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-md lg:max-w-[860px]">
        <DialogHeader className="sr-only">
          <DialogTitle>Chi tiết vé</DialogTitle>
          <DialogDescription>Chi tiết thông tin vé và mã đặt vé của bạn.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[92dvh] overflow-y-auto">
          {tx ? (
            <div className="relative">
              {/* One soft cyan glow at the top, a plain gradient (no blur) */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(60%_100%_at_50%_0%,rgba(34,211,238,0.10),transparent_70%)]" />

              <div className="relative p-6 pb-4 pr-16 sm:p-8 sm:pb-4 sm:pr-20 lg:pb-5">
                {/* Title on its own line, the status badge under it: side by side they do not fit next to the close button */}
                <div className="flex flex-col items-start gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-1.5 shrink-0 rounded-full bg-gradient-to-b from-cyan-300 to-blue-600" />
                    <h2 className="whitespace-nowrap pr-1 font-display text-xl font-bold tracking-[-0.01em] text-white sm:text-2xl">
                      Cinesphere <span className="font-medium text-cyan-300">Ticket</span>
                    </h2>
                  </div>

                  {tx.payment_status === 'paid' ? (
                    <span
                      className={`${STATE_CHIP} ${
                        tx.is_used
                          ? 'border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-300/80'
                          : tx.isExpired
                            ? 'border-red-400/30 bg-red-500/10 text-red-300'
                            : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                      }`}
                    >
                      {tx.is_used ? 'Đã dùng' : tx.isExpired ? 'Đã hết hạn' : 'Còn hiệu lực'}
                    </span>
                  ) : tx.payment_received_late ? (
                    <span className={`${STATE_CHIP} border-amber-400/30 bg-amber-400/10 text-amber-300`}>
                      Đã nhận tiền – chờ xác nhận
                    </span>
                  ) : tx.payment_status === 'expired' ? (
                    <span className={`${STATE_CHIP} border-red-400/30 bg-red-500/10 text-red-300`}>Hết hạn thanh toán</span>
                  ) : tx.payment_status === 'failed' || tx.payment_status === 'cancelled' ? (
                    <span className={`${STATE_CHIP} border-red-400/30 bg-red-500/10 text-red-300`}>Đơn đã hủy</span>
                  ) : (
                    <span className={`${STATE_CHIP} border-amber-400/30 bg-amber-400/10 text-amber-300`}>Chờ thanh toán</span>
                  )}
                </div>
              </div>
              {/* Phone: one column (code, order lines, branch and dates, totals). From lg: the ticket on the left
                  (code, branch, dates), the order on the right (lines, totals), so it fits a 768px screen. */}
              <div className="relative flex flex-col gap-5 px-5 pb-10 sm:gap-6 sm:px-8 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:pb-8">
                <div className="contents lg:flex lg:flex-col lg:gap-5">
                  <div className="order-1 lg:order-none">
                    {/* The code box: the deep navy of the site, a cyan frame while the ticket can be used */}
                    <div
                      className={`rounded-2xl border bg-cs-deep p-6 text-center lg:p-5 ${
                        tx.payment_status === 'paid' && !tx.is_used ? 'border-cyan-300/30' : 'border-white/10'
                      }`}
                    >
                      <p className={`${DETAIL_LABEL} mb-4`}>
                        {tx.payment_status === 'paid' ? 'Mã đặt vé' : 'Đơn này chưa thanh toán xong nên chưa có mã đặt vé.'}
                      </p>

                      <div className="relative flex items-center justify-center gap-4">
                        {tx.is_used && (
                          <div className="pointer-events-none absolute z-20 rotate-[-12deg] rounded-xl border-4 border-red-400/50 px-4 py-1 font-display text-2xl font-bold uppercase text-red-400/60">
                            Đã dùng
                          </div>
                        )}

                        <span
                          onClick={() => {
                            if (tx.payment_status === 'paid' && !tx.is_used) {
                              onCopy(getBookingCode(tx));
                            }
                          }}
                          className={`code-text break-all text-3xl transition-opacity sm:text-4xl ${
                            tx.is_used ? 'text-slate-500 line-through' : 'cursor-pointer text-white hover:opacity-80'
                          }`}
                          title={tx.payment_status === 'paid' && !tx.is_used ? 'Bấm để sao chép' : ''}
                        >
                          {tx.payment_status === 'paid' ? getBookingCode(tx) : '••••••'}
                        </span>

                        {tx.payment_status === 'paid' && !tx.is_used && (
                          <Button size="icon" onClick={() => onCopy(getBookingCode(tx))} aria-label="Sao chép mã đặt vé">
                            <Copy size={20} />
                          </Button>
                        )}
                      </div>

                      {(tx.is_used || tx.payment_status === 'paid') && (
                        <p className="mt-6 text-xs leading-relaxed text-slate-400 lg:mt-4">
                          {tx.is_used
                            ? 'Cảm ơn bạn đã sử dụng dịch vụ!'
                            : 'Đưa mã này cho nhân viên tại quầy để nhận vé và vào xem. Không gửi mã cho người khác.'}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="order-3 grid grid-cols-2 gap-y-5 px-2 text-sm lg:order-none">
                    {tx.branch_name && (
                      <div className="col-span-2 space-y-1">
                        <p className={DETAIL_LABEL}>Chi nhánh</p>
                        <p className="font-medium text-white">{tx.branch_name}</p>
                        {tx.branch_address && <p className="text-xs leading-snug text-slate-400">{tx.branch_address}</p>}
                      </div>
                    )}

                    <div className="space-y-1">
                      <p className={DETAIL_LABEL}>{tx.payment_status === 'paid' ? 'Ngày thanh toán' : 'Ngày đặt vé'}</p>
                      <p className="font-medium text-white">
                        {formatDateTime(tx.payment_status === 'paid' ? tx.paid_at : tx.created_at)}
                      </p>
                    </div>

                    {tx.is_used ? (
                      <div className="space-y-1 text-right">
                        <p className={DETAIL_LABEL}>Đã dùng lúc</p>
                        <p className="font-medium text-cyan-300">{formatDateTime(tx.checked_in_at || tx.updated_at)}</p>
                      </div>
                    ) : tx.expiry_date ? (
                      <div className="space-y-1 text-right">
                        {/* Same words as the result page and the ticket email */}
                        <p className={DETAIL_LABEL}>Dùng được tới</p>
                        <p className={tx.isExpired ? 'font-bold text-red-300' : 'font-medium text-white'}>
                          {formatDateTime(tx.expiry_date)}
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="contents lg:flex lg:flex-col lg:gap-5">
                  <div className="relative order-2 lg:order-none">
                    {/* The ticket notches only where the card spans the dialog (one column); the dialog's colour */}
                    <div className="absolute -left-3 top-1/2 z-10 h-6 w-6 -translate-y-1/2 rounded-full border-r border-white/10 bg-cs-card-end lg:hidden" />
                    <div className="absolute -right-3 top-1/2 z-10 h-6 w-6 -translate-y-1/2 rounded-full border-l border-white/10 bg-cs-card-end lg:hidden" />

                    <div
                      className={`rounded-2xl border border-white/10 bg-cs-flat p-4 transition-opacity sm:p-6 lg:p-5 ${
                        tx.is_used ? 'opacity-50 grayscale' : ''
                      }`}
                    >
                      <OrderLinesSummary tx={tx} />
                    </div>
                  </div>

                  <div className="order-4 flex flex-col gap-2 border-t border-white/10 px-2 pt-4 lg:order-none lg:border-t-0 lg:pt-0">
                    {tx.discount_amount > 0 && (
                      <>
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className={DETAIL_LABEL}>Tạm tính</span>
                          <span className="shrink-0 whitespace-nowrap font-medium text-slate-300">{formatMoney(tx.original_amount)} ₫</span>
                        </div>
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-xs font-medium text-emerald-300">
                            {voucherScopeLabel(discountKindOfItems(orderItemsOf(tx)))}
                            {tx.voucher_code ? ` (${tx.voucher_code})` : ''}
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-medium text-emerald-300">-{formatMoney(tx.discount_amount)} ₫</span>
                        </div>
                      </>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <span className={`min-w-0 ${DETAIL_LABEL}`}>Tổng thanh toán</span>
                      <span className="shrink-0 whitespace-nowrap font-display text-2xl font-bold text-white sm:text-3xl">
                        {formatMoney(tx.amount)}
                        <span className="ml-0.5 text-lg font-medium text-slate-400">₫</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 px-6 py-32">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-cyan-300" />
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Đang tải...</span>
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
    <span className="ml-2 inline-block rounded border border-emerald-400/25 bg-emerald-400/10 px-1.5 py-[2px] align-middle text-xs font-bold text-emerald-300">
      ĐƯỢC GIẢM
    </span>
  );
}

/** The amount of a line: after its share of the voucher, with the price before it struck through when discounted. */
function LineAmount({ line, className }: { line: OrderItem; className: string }) {
  return (
    <span className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
      {isOrderItemDiscounted(line) && (
        <span className="text-slate-400 line-through">{formatMoney(orderItemGross(line))} ₫</span>
      )}
      <span className={className}>{formatMoney(orderItemTotal(line))} ₫</span>
    </span>
  );
}

/** One movie package of the order, with the movies it gave the customer. */
function MovieLineRow({ line }: { line: OrderItem }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs">
      <span className="font-medium text-slate-200">
        {orderItemName(line)}
        {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
      </span>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-slate-400">× {line.quantity}</span>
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
        {orderItemName(line)}
        {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
      </span>
      {/* The quantity beside the amount, as on a movie package row */}
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-purple-200/70">× {line.quantity}</span>
        <LineAmount line={line} className="text-purple-300 font-bold" />
      </div>
    </div>
  );
}

/** Movie titles as small chips. */
function MovieChips({ movies }: { movies: OrderItemMovie[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {movies.map((movie, movieIndex) => (
        <span
          key={movie.movie_id ?? `title-${movieIndex}`}
          className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-slate-300"
        >
          {movie.title}
        </span>
      ))}
    </div>
  );
}

/**
 * The movies of the movie packages: once for the whole order when there is one package or all have the same movies,
 * else per package under its name (the customer must see which package has which movie).
 */
function OrderMovies({ lines }: { lines: OrderItem[] }) {
  const movieLines = movieLinesOf(lines).filter((line) => titledMoviesOf(line).length > 0);
  if (movieLines.length === 0) return null;
  const isOneList = movieLines.length === 1 || sharedMoviesOfItems(lines) !== null;
  return (
    <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
      <p className={DETAIL_LABEL}>{isOneList ? 'Phim trong gói' : 'Phim trong từng gói'}</p>
      {isOneList ? (
        <MovieChips movies={moviesOfItems(lines)} />
      ) : (
        <div className="space-y-3">
          {movieLines.map((line, lineIndex) => (
            <div key={line.id ?? lineIndex} className="space-y-1.5">
              <p className="text-xs font-medium text-slate-200">{orderItemName(line)}</p>
              <MovieChips movies={titledMoviesOf(line)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The packages of the order (movie, then VR) and the movies of its movie packages, all read from the order's lines. */
function OrderLinesSummary({ tx }: { tx: any }) {
  const lines = orderItemsOf(tx);
  const movieLines = movieLinesOf(lines);
  const vrLines = vrLinesOf(lines);

  return (
    <>
      <div className="flex justify-between items-end mb-4">
        <div>
          <p className={`${DETAIL_LABEL} mb-1`}>Chi tiết đơn</p>
          <h3 className="font-display text-lg font-bold text-white sm:text-xl">{ORDER_KIND_TITLES[orderKindBadge(lines, tx.booking_type)]}</h3>
        </div>
        {/* The order's total only when it has several packages: with one, its row below already says it */}
        {lines.length > 1 ? (
          <div className="text-right">
            <p className={`${DETAIL_LABEL} mb-1`}>Số lượng</p>
            <p className="font-display text-lg font-bold leading-none text-white sm:text-xl">× {tx.quantity}</p>
          </div>
        ) : null}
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

      <OrderMovies lines={lines} />

      {vrLines.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-white/10 pt-4">
          <p className={DETAIL_LABEL}>Trải nghiệm VR</p>
          <div className="space-y-1.5">
            {vrLines.map((line, lineIndex) => (
              <VrLineRow key={line.id ?? lineIndex} line={line} />
            ))}
          </div>
        </div>
      )}

      {lines.length === 0 && (
        <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3 text-center text-xs text-slate-400">
          Không có chi tiết gói vé
        </div>
      )}
    </>
  );
}
