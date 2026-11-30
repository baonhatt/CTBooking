/*
 * The lines of an order (`items`), as the admin transaction, ticket check, customer and export APIs send them.
 *
 * In this file, in order:
 *   TYPES    - a line and the movies of a movie line
 *   READING  - the lines of an order, split by kind, with names and quantities
 *   AMOUNTS  - what a line costs, before and after its share of the voucher
 *   TEXT     - one-line summaries for lists and exports
 *
 * The invoice reads the discount stored on each line (voucher_discount_amount, line_total), never the voucher's
 * current scope: a voucher changed later must not change an old invoice. Old orders were migrated into lines
 * (source = 'migrated'), so some fields may be empty (no code, no movies); every reader here copes with that.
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
  description?: string | null;
  features?: string[];
  unit_price: number;
  quantity: number;
  discounted_unit_price: number | null;
  voucher_discount_amount: number;
  line_total: number;
  vr_genre?: string | null;
  duration_min?: number | null;
  cover_image?: string | null;
  min_players?: number | null;
  max_players?: number | null;
  source?: string;
  movies?: OrderItemMovie[];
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

/** The movie titles of one movie line (a migrated line may have none). */
export function orderItemMovieTitles(item: OrderItem): string[] {
  return (item.movies || []).map((movie) => movie.title || '').filter(Boolean);
}

/** Tickets / plays of an order: the quantities of its lines. */
export function orderItemsQuantity(items: OrderItem[]): number {
  return items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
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

// ==================== TEXT ====================

/** "Gói A (x2)" for one line. */
export function orderItemLabel(item: OrderItem): string {
  return `${orderItemName(item)} (x${Number(item.quantity || 0)})`;
}

/** "• Gói A (x2)" per line, movie lines first, for exports and compact cells. */
export function orderItemsListing(items: OrderItem[], separator = '\n'): string {
  return [...movieLinesOf(items), ...vrLinesOf(items)].map((item) => `• ${orderItemLabel(item)}`).join(separator);
}
