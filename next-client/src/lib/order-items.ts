/*
 * The lines of an order (`items`), as the server sends them on the history, ticket and order responses.
 *
 * In this file, in order:
 *   TYPES    - a line and the movies of a movie line
 *   READING  - the lines of an order, split by kind, with their movies and labels
 *   MOVIES   - the movies of the movie lines: all of them once, and whether every package has the same ones
 *   AMOUNTS  - what a line costs, before and after its share of the voucher
 *
 * The invoice reads the discount stored on each line (voucher_discount_amount, line_total), never the voucher's
 * current scope: a voucher changed later must not change an old invoice. Old orders were migrated into lines, so
 * some fields may be empty (no code, no movies); every reader here copes with that.
 */

// ==================== TYPES ====================

/** A movie of a movie line, as it was when the order was made. */
export type OrderItemMovie = {
  movie_id: number | null;
  title: string | null;
  duration_min: number | null;
};

/** One line of an order: one package (movie or VR) with its quantity and its share of the voucher discount. */
export type OrderItem = {
  id?: number;
  package_type: 'movie' | 'vr';
  package_id: number | null;
  package_code: string | null;
  package_name: string | null;
  unit_price: number;
  quantity: number;
  voucher_discount_amount: number;
  line_total: number;
  duration_min: number | null;
  movies: OrderItemMovie[];
};

// ==================== READING ====================

/** The lines of an order; an order without lines (or a response without the field) gives an empty list. */
export function orderItemsOf(order: { items?: unknown } | null | undefined): OrderItem[] {
  const items = order?.items;
  return Array.isArray(items) ? (items as OrderItem[]) : [];
}

export function movieLinesOf(items: OrderItem[]): OrderItem[] {
  return items.filter((item) => item.package_type !== 'vr');
}

export function vrLinesOf(items: OrderItem[]): OrderItem[] {
  return items.filter((item) => item.package_type === 'vr');
}

/** The name shown for a line; a migrated line may have lost its package name. */
export function orderItemName(item: OrderItem): string {
  if (item.package_name) return item.package_name;
  return item.package_type === 'vr' ? 'Trải nghiệm VR' : 'Gói vé phim';
}

// ==================== MOVIES ====================

/** What makes two movies the same: the movie id, else the title (a migrated old movie may have lost its id). */
function movieKeyOf(movie: OrderItemMovie): string {
  return movie.movie_id ? `id:${movie.movie_id}` : `title:${movie.title || ''}`;
}

/** The movies of one line that can be shown (a movie without a title has nothing to show). */
export function titledMoviesOf(line: OrderItem): OrderItemMovie[] {
  return (line.movies || []).filter((movie) => movie.title);
}

/** The movies of every movie line, each once, in order (an order with two packages may share a movie). */
export function moviesOfItems(items: OrderItem[]): OrderItemMovie[] {
  const seenKeys = new Set<string>();
  const movies: OrderItemMovie[] = [];
  for (const line of movieLinesOf(items)) {
    for (const movie of titledMoviesOf(line)) {
      const movieKey = movieKeyOf(movie);
      if (seenKeys.has(movieKey)) continue;
      seenKeys.add(movieKey);
      movies.push(movie);
    }
  }
  return movies;
}

/**
 * The movies of the order's movie packages when every package has exactly the same ones (in any order): a page then
 * lists them once under the packages instead of once per package. null when there is only one movie package (its own
 * list says it), when two packages differ (the customer must see which package has which movie), or when a package
 * lists no movie (an old migrated line: nothing to compare with).
 */
export function sharedMoviesOfItems(items: OrderItem[]): OrderItemMovie[] | null {
  const movieLines = movieLinesOf(items);
  if (movieLines.length < 2) return null;
  const keysOf = (line: OrderItem) => titledMoviesOf(line).map(movieKeyOf).sort().join('|');
  const firstKeys = keysOf(movieLines[0]);
  if (!firstKeys || movieLines.some((line) => keysOf(line) !== firstKeys)) return null;
  return moviesOfItems(items);
}

/** Badge of the order from its lines; the stored booking_type is the fallback for an order without lines. */
export function orderKindBadge(items: OrderItem[], bookingType?: string | null): 'Phim' | 'VR' | 'Combo' {
  const hasMovie = movieLinesOf(items).length > 0;
  const hasVr = vrLinesOf(items).length > 0;
  if (hasMovie && hasVr) return 'Combo';
  if (hasVr) return 'VR';
  if (hasMovie) return 'Phim';
  if (bookingType === 'combo_vr') return 'Combo';
  if (bookingType === 'vr') return 'VR';
  return 'Phim';
}

// ==================== AMOUNTS ====================

/** Price of a line before the voucher. */
export function orderItemGross(item: OrderItem): number {
  return Math.round(Number(item.unit_price || 0) * Number(item.quantity || 0));
}

/** Whether the voucher took something off this line (stored on the line when the order was made). */
export function isOrderItemDiscounted(item: OrderItem): boolean {
  return Number(item.voucher_discount_amount || 0) > 0;
}

/** What the line costs after its share of the voucher; the lines of an order add up to its total. */
export function orderItemTotal(item: OrderItem): number {
  return Number(item.line_total ?? orderItemGross(item));
}

/**
 * Which kind of lines the voucher discounted, read from the lines ('movie', 'vr', or 'all' when both or none are
 * marked). The invoice labels the discount with this instead of the voucher's current scope.
 */
export function discountKindOfItems(items: OrderItem[]): 'movie' | 'vr' | 'all' {
  const discountedKinds = new Set(items.filter(isOrderItemDiscounted).map((item) => item.package_type));
  if (discountedKinds.size !== 1) return 'all';
  return discountedKinds.has('vr') ? 'vr' : 'movie';
}
