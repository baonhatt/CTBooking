'use client';

import { formatDurationMinutes } from '@shared/duration';
import {
  type OrderItem,
  isOrderItemDiscounted,
  movieLinesOf,
  orderItemGross,
  orderItemName,
  orderItemTotal,
  vrLinesOf
} from '@/lib/order-items';

/*
 * The packages of a paid order as the result page (/checkout) lists them: "<NAME> × qty" with the line price, and
 * under a movie package its movies (two columns from the sm width, one on a phone). Read from the stored lines of
 * the order (`items`), never from the voucher's current scope.
 *
 * In this file, in order:
 *   LINE PARTS - the price of one line and the movies of a movie line
 *   LINES      - one line, then the whole list
 */

const formatMoney = (amount: number) => Number(amount || 0).toLocaleString('vi-VN');

// ==================== LINE PARTS ====================

/** After the line's share of the voucher; the price before it is struck through when the line was discounted. */
function LinePrice({ line }: { line: OrderItem }) {
  return (
    <span className="flex items-baseline justify-end gap-1.5 whitespace-nowrap tabular-nums">
      {isOrderItemDiscounted(line) && (
        <span className="text-xs text-slate-400 line-through">{formatMoney(orderItemGross(line))} ₫</span>
      )}
      <span className="font-display font-bold text-white">{formatMoney(orderItemTotal(line))} ₫</span>
    </span>
  );
}

/** A title with its length in muted text; the length never wraps on its own. */
function TitleWithDuration({ title, durationMin }: { title: string; durationMin: number | null }) {
  const duration = formatDurationMinutes(durationMin);
  return (
    <span className="min-w-0 break-words">
      {title}
      {duration ? <span className="ml-1.5 text-slate-400 whitespace-nowrap">{duration}</span> : null}
    </span>
  );
}

function LineMovies({ line }: { line: OrderItem }) {
  const titledMovies = (line.movies || []).filter((movie) => movie.title);
  if (titledMovies.length === 0) return null;
  return (
    <div className="col-span-2 mt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[13px] text-slate-300">
      {titledMovies.map((movie, movieIndex) => (
        <TitleWithDuration
          key={movie.movie_id ?? `title-${movieIndex}`}
          title={String(movie.title)}
          durationMin={movie.duration_min}
        />
      ))}
    </div>
  );
}

// ==================== LINES ====================

function OrderLine({ line }: { line: OrderItem }) {
  const isVrLine = line.package_type === 'vr';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1">
      <span className="min-w-0 font-bold text-white break-words">
        {orderItemName(line)} × {line.quantity}
        {isVrLine && formatDurationMinutes(line.duration_min) ? (
          <span className="ml-1.5 text-[13px] font-normal text-slate-400 whitespace-nowrap">
            {formatDurationMinutes(line.duration_min)}
          </span>
        ) : null}
      </span>
      <LinePrice line={line} />
      {!isVrLine && <LineMovies line={line} />}
    </div>
  );
}

/** Movie packages first, then VR packages; a thin line between two packages so each reads as one block. */
export function CheckoutOrderLines({ items }: { items: OrderItem[] }) {
  const lines = [...movieLinesOf(items), ...vrLinesOf(items)];
  if (lines.length === 0) {
    return <p className="text-sm italic text-slate-400">Không có chi tiết gói</p>;
  }
  return (
    <div className="space-y-3 divide-y divide-white/[0.06] [&>*+*]:pt-3">
      {lines.map((line, lineIndex) => (
        <OrderLine key={line.id ?? lineIndex} line={line} />
      ))}
    </div>
  );
}
