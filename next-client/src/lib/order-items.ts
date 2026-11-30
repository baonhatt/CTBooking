/*
 * The lines of an order (`items`), as the server sends them on the history, ticket and order responses.
 *
 * In this file, in order:
 *   TYPES    - a line and the movies of a movie line
 *   READING  - the lines of an order, split by kind, with their movies and labels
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
  cover_image: string | null;
  duration_min: number | null;
  genres: string[];
  release_date: string | null;
};

/** One line of an order: one package (movie or VR) with its quantity and its share of the voucher discount. */
export type OrderItem = {
  id?: number;
  package_type: 'movie' | 'vr';
  package_id: number | null;
  package_code: string | null;
  package_name: string | null;
  description: string | null;
  features: string[];
  unit_price: number;
  quantity: number;
  discounted_unit_price: number | null;
  voucher_discount_amount: number;
  line_total: number;
  vr_genre: string | null;
  duration_min: number | null;
  cover_image: string | null;
  min_players: number | null;
  max_players: number | null;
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

/** The movies of every movie line, each once, in order (an order with two packages may share a movie). */
export function moviesOfItems(items: OrderItem[]): OrderItemMovie[] {
  const seenKeys = new Set<string>();
  const movies: OrderItemMovie[] = [];
  for (const line of movieLinesOf(items)) {
    for (const movie of line.movies || []) {
      const movieKey = movie.movie_id ? `id:${movie.movie_id}` : `title:${movie.title || ''}`;
      if (!movie.title || seenKeys.has(movieKey)) continue;
      seenKeys.add(movieKey);
      movies.push(movie);
    }
  }
  return movies;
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
