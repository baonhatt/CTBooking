import { Film } from 'lucide-react';
import type { OrderItem } from '@/lib/order-items';

/*
 * The movies one movie line of an order gave the customer, one movie per row with its length ("Hành Tinh Lưu Lạc (8p)").
 * Used wherever the admin shows the lines of an order (transaction detail, ticket check, a customer's recent orders), so
 * a package with many movies never turns into one long comma-separated paragraph. A migrated old line may have no
 * movies; nothing is shown then.
 */

export function OrderItemMovieList({ item, className = '' }: { item: OrderItem; className?: string }) {
  const titledMovies = (item.movies || []).filter((movie) => movie.title);
  if (titledMovies.length === 0) return null;
  return (
    <ul className={`mt-1 space-y-0.5 text-[11px] font-normal text-slate-500 leading-snug ${className}`}>
      {titledMovies.map((movie, movieIndex) => (
        <li key={movie.movie_id ?? `title-${movieIndex}`} className="flex items-start gap-1">
          <Film className="w-3 h-3 mt-[1px] shrink-0 text-slate-400" />
          <span className="min-w-0 break-words">
            {movie.title}
            {movie.duration_min ? <span className="ml-1 text-slate-400">({movie.duration_min}p)</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
