import { useState } from 'react';
import { ChevronDown, ChevronRight, Film } from 'lucide-react';
import type { OrderItem, OrderItemMovie } from '@/lib/order-items';
import { formatDurationMinutes } from '@shared/duration';

/*
 * The movies one movie line of an order gave the customer, one movie per row with its length ("Hành Tinh Lưu Lạc (8 phút 20 giây)").
 * Used wherever the admin shows the lines of an order (transaction detail, ticket check, a customer's recent orders), so
 * a package with many movies never turns into one long comma-separated paragraph. A migrated old line may have no
 * movies; nothing is shown then.
 *
 * A package with more than SHOW_WITHOUT_TOGGLE movies gets a toggle ("5 phim · 37 phút 20 giây"): closed by default so the
 * packages, quantities and amounts stay easy to scan; the ticket check opens it by default (staff need the movies there).
 */

/** Up to this many movies are always listed, without a toggle. */
const SHOW_WITHOUT_TOGGLE = 2;

function MovieRows({ movies }: { movies: OrderItemMovie[] }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {movies.map((movie, movieIndex) => (
        <li key={movie.movie_id ?? `title-${movieIndex}`} className="flex items-start gap-1">
          <Film className="w-3 h-3 mt-[1px] shrink-0 text-slate-400" />
          <span className="min-w-0 break-words">
            {movie.title}
            {formatDurationMinutes(movie.duration_min) ? (
              <span className="ml-1 text-slate-400">({formatDurationMinutes(movie.duration_min)})</span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * "5 phim · 37 phút 20 giây": the lengths added up and read like a film length (a fractional sum such as 33.12 minutes
 * reads "33 phút 7 giây", never "33.120000000000005p"); no length when no movie has one.
 */
export function moviesSummary(movies: OrderItemMovie[]): string {
  const totalMinutes = movies.reduce((sum, movie) => sum + Number(movie.duration_min || 0), 0);
  const totalLength = formatDurationMinutes(totalMinutes);
  return totalLength ? `${movies.length} phim · ${totalLength}` : `${movies.length} phim`;
}

export function OrderItemMovieList({
  item,
  defaultOpen = false,
  className = ''
}: {
  item: OrderItem;
  /** Whether a long list starts opened (ticket check) or closed (transaction detail, customer orders). */
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const titledMovies = (item.movies || []).filter((movie) => movie.title);
  if (titledMovies.length === 0) return null;

  const listClass = `text-[11px] font-normal text-slate-500 leading-snug ${className}`;
  if (titledMovies.length <= SHOW_WITHOUT_TOGGLE) {
    return (
      <div className={listClass}>
        <MovieRows movies={titledMovies} />
      </div>
    );
  }

  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className={listClass}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={open ? 'Ẩn danh sách phim' : 'Xem danh sách phim'}
        className="mt-1 inline-flex items-center gap-1 rounded px-1 -mx-1 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
      >
        <Film className="w-3 h-3 shrink-0 text-slate-400" />
        <span className="whitespace-nowrap">{moviesSummary(titledMovies)}</span>
        <Chevron className="w-3 h-3 shrink-0" />
      </button>
      {open ? <MovieRows movies={titledMovies} /> : null}
    </div>
  );
}
