'use client';

import { Film, Gamepad2 } from 'lucide-react';
import { voucherScopeLabel } from '@shared/booking-invoice';
import {
  type OrderItem,
  discountKindOfItems,
  isOrderItemDiscounted,
  movieLinesOf,
  orderItemGross,
  orderItemName,
  orderItemTotal,
  vrLinesOf
} from '@/lib/order-items';

/*
 * The lines of an order (packages, their movies, each line's share of the voucher) and the totals under them, as the
 * payment page and the result page show them. Everything is read from the stored lines of the order (`items`), never
 * from the voucher's current scope.
 *
 * In this file, in order:
 *   LINE PARTS   - the discount badge and the amount of one line
 *   LINE GROUPS  - the movie packages (with their movies) and the VR packages
 *   TOTALS       - subtotals per kind, the voucher and the amount to pay
 */

const formatMoney = (amount: number) => Number(amount || 0).toLocaleString('vi-VN');

// ==================== LINE PARTS ====================

function DiscountedBadge() {
  return (
    <span className="inline-block ml-2 px-1.5 py-[2px] align-middle text-xs font-black text-rose-400 bg-rose-400/10 border border-rose-400/20 rounded">
      ĐƯỢC GIẢM
    </span>
  );
}

/** After the line's share of the voucher; the price before it is struck through when the line was discounted. */
function LineAmount({ line, className }: { line: OrderItem; className: string }) {
  return (
    <span className="flex items-baseline gap-1.5 whitespace-nowrap tabular-nums">
      {isOrderItemDiscounted(line) && (
        <span className="text-xs text-gray-500 line-through">{formatMoney(orderItemGross(line))} ₫</span>
      )}
      <span className={className}>{formatMoney(orderItemTotal(line))} ₫</span>
    </span>
  );
}

/** The movies one movie package gave the customer (a migrated old line may have none). */
function LineMovies({ line }: { line: OrderItem }) {
  const titledMovies = (line.movies || []).filter((movie) => movie.title);
  if (titledMovies.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-4 text-xs text-slate-400">
      {titledMovies.map((movie, movieIndex) => (
        <span key={movie.movie_id ?? `title-${movieIndex}`} className="flex items-center gap-1.5">
          <Film className="w-3 h-3 text-slate-500" />
          <span>{movie.title}</span>
          {movie.duration_min ? <span className="text-slate-500">({movie.duration_min}p)</span> : null}
        </span>
      ))}
    </div>
  );
}

// ==================== LINE GROUPS ====================

function MovieLines({ lines }: { lines: OrderItem[] }) {
  const ticketCount = lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  return (
    <div className="space-y-3 rounded-xl bg-white/[0.03] border border-white/5 p-3">
      <div className="flex justify-between items-center text-xs text-gray-400 font-bold uppercase tracking-wider">
        <span>Gói vé phim</span>
        <span>{ticketCount} vé</span>
      </div>
      {lines.map((line, lineIndex) => (
        <div key={line.id ?? lineIndex} className="space-y-1">
          <div className="flex justify-between items-center gap-3 text-sm">
            <span className="text-gray-200 font-medium max-w-[60%]">
              {orderItemName(line)}
              {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
            </span>
            <div className="flex items-center gap-3 text-right">
              <span className="text-xs text-gray-500">x{line.quantity}</span>
              <LineAmount line={line} className="font-bold text-white" />
            </div>
          </div>
          <LineMovies line={line} />
        </div>
      ))}
    </div>
  );
}

function VrLines({ lines }: { lines: OrderItem[] }) {
  return (
    <div className="space-y-2 rounded-xl bg-purple-500/10 border border-purple-500/20 p-3">
      <div className="flex justify-between items-center text-xs text-purple-300 font-bold uppercase tracking-wider">
        <span className="flex items-center gap-1">
          <Gamepad2 className="w-3 h-3" /> Gói VR
        </span>
        <span>{lines.length} gói</span>
      </div>
      {lines.map((line, lineIndex) => (
        <div key={line.id ?? lineIndex} className="flex justify-between items-center gap-3 text-sm">
          <span className="text-purple-100 font-medium max-w-[60%]">
            {orderItemName(line)}
            {line.duration_min ? <span className="ml-1 text-xs text-gray-400">({line.duration_min}&apos;)</span> : null}
            {isOrderItemDiscounted(line) ? <DiscountedBadge /> : null}
          </span>
          <div className="flex items-center gap-3">
            <span className="text-xs text-gray-500">x{line.quantity}</span>
            <LineAmount line={line} className="text-purple-300 font-bold" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The packages of the order: movie packages (each with its movies), then VR packages. */
export function OrderLinesList({ items }: { items: OrderItem[] }) {
  const movieLines = movieLinesOf(items);
  const vrLines = vrLinesOf(items);
  if (items.length === 0) {
    return <div className="text-slate-400 italic text-xs">Không có chi tiết gói vé</div>;
  }
  return (
    <div className="space-y-3">
      {movieLines.length > 0 && <MovieLines lines={movieLines} />}
      {vrLines.length > 0 && <VrLines lines={vrLines} />}
    </div>
  );
}

// ==================== TOTALS ====================

function SubtotalRow({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex justify-between items-center text-[13px]">
      <span className="text-gray-400 font-medium">{label}</span>
      <span className="text-gray-200 font-bold tabular-nums">{formatMoney(amount)} ₫</span>
    </div>
  );
}

/**
 * Subtotal of the movie and VR packages (before the voucher), the voucher, and the amount to pay. The subtotals come
 * from the lines; the discount and the total are the order's own, which the lines always add up to.
 */
export function OrderTotals({
  items,
  discountAmount,
  total,
  voucherCode,
  voucherDescription
}: {
  items: OrderItem[];
  discountAmount: number;
  total: number;
  voucherCode?: string | null;
  voucherDescription?: string | null;
}) {
  const movieSubtotal = movieLinesOf(items).reduce((sum, line) => sum + orderItemGross(line), 0);
  const vrSubtotal = vrLinesOf(items).reduce((sum, line) => sum + orderItemGross(line), 0);
  const discountLabel = voucherScopeLabel(discountKindOfItems(items));

  return (
    <div className="px-3 pt-6 pb-2 border-t border-white/10 space-y-4">
      <div className="space-y-3">
        {movieSubtotal > 0 && <SubtotalRow label="Tiền gói vé phim:" amount={movieSubtotal} />}
        {vrSubtotal > 0 && <SubtotalRow label="Tiền gói VR:" amount={vrSubtotal} />}
        {discountAmount > 0 && (
          <div className="flex justify-between items-start text-[13px] pt-1">
            <div className="flex flex-col">
              <span className="text-gray-400 font-medium">
                {discountLabel}
                {voucherCode ? ` (${voucherCode})` : ''}
              </span>
              {voucherDescription && (
                <span className="text-xs text-emerald-400/90 whitespace-pre-line leading-relaxed max-w-[200px] mt-1">
                  {voucherDescription}
                </span>
              )}
            </div>
            <span className="text-rose-400 font-bold tabular-nums whitespace-nowrap mt-0.5">
              - {formatMoney(discountAmount)} ₫
            </span>
          </div>
        )}
      </div>

      <div className="flex justify-between items-center pt-3 border-t border-white/5 border-dashed">
        <span className="text-gray-300 font-black uppercase tracking-widest text-sm">Tổng cộng:</span>
        <span className="text-emerald-400 font-black text-2xl tracking-tighter tabular-nums drop-shadow-sm">
          {formatMoney(total)} <span className="text-lg">₫</span>
        </span>
      </div>
    </div>
  );
}
