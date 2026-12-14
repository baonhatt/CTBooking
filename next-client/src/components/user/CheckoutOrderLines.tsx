'use client';

import { formatDurationMinutes } from '@shared/duration';
import {
  type OrderItem,
  type OrderItemMovie,
  isOrderItemDiscounted,
  movieLinesOf,
  orderItemGross,
  orderItemName,
  orderItemTotal,
  sharedMoviesOfItems,
  titledMoviesOf,
  vrLinesOf
} from '@/lib/order-items';

/*
 * The packages of a paid order as the result page (/checkout) lists them: "<NAME> × qty" with the line price, and
 * under a movie package its movies (two columns from the sm width, one on a phone). When every movie package has the
 * same movies, they are listed once after the movie packages instead of under each. Read from the stored lines of
 * the order (`items`), never from the voucher's current scope.
 *
 * In this file, in order:
 *   LINE PARTS - the price of one line and a list of movies
 *   LINES      - one line, the movies shared by the movie packages, then the whole list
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

function MovieList({ movies, className = '' }: { movies: OrderItemMovie[]; className?: string }) {
  const titledMovies = movies.filter((movie) => movie.title);
  if (titledMovies.length === 0) return null;
  return (
    <div className={`grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] text-slate-300 sm:grid-cols-2 ${className}`}>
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

/** showMovies: false when the movies are listed once for all the movie packages (they all have the same ones). */
function OrderLine({ line, showMovies }: { line: OrderItem; showMovies: boolean }) {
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
      {!isVrLine && showMovies && <MovieList movies={titledMoviesOf(line)} className="col-span-2 mt-1" />}
    </div>
  );
}

/** The movies every movie package of the order has, listed once after those packages. */
function SharedMovies({ movies }: { movies: OrderItemMovie[] }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
        Phim trong các gói <span className="text-cyan-300">· {movies.length} phim</span>
      </p>
      <MovieList movies={movies} />
    </div>
  );
}

/** Movie packages first, then VR packages; a thin line between two packages so each reads as one block. */
export function CheckoutOrderLines({ items }: { items: OrderItem[] }) {
  const movieLines = movieLinesOf(items);
  const vrLines = vrLinesOf(items);
  const sharedMovies = sharedMoviesOfItems(items);
  if (movieLines.length + vrLines.length === 0) {
    return <p className="text-sm italic text-slate-400">Không có chi tiết gói</p>;
  }
  return (
    <div className="space-y-3 divide-y divide-white/[0.06] [&>*+*]:pt-3">
      {movieLines.map((line, lineIndex) => (
        <OrderLine key={line.id ?? `movie-${lineIndex}`} line={line} showMovies={!sharedMovies} />
      ))}
      {sharedMovies && <SharedMovies movies={sharedMovies} />}
      {vrLines.map((line, lineIndex) => (
        <OrderLine key={line.id ?? `vr-${lineIndex}`} line={line} showMovies={false} />
      ))}
    </div>
  );
}
