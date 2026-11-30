import { asc, inArray, sql } from 'drizzle-orm';
import * as schema from '../../shared/schema';
import { loadMovieGenres } from './catalog-lists';

/*
 * The lines of an order (booking_items) and the movies of each movie line (booking_item_movies), QĐ 20.
 *
 * In this file, in order:
 *   TYPES             - a line as the order logic builds it, and as the screens read it
 *   DISCOUNT          - spreading the order's voucher discount over its lines (the lines always add up to the order)
 *   WRITING           - the statements that store the lines in the same batch as the order
 *   READING           - the lines of orders, with their movies, and the old fields the screens still read
 *
 * A line keeps the package as it was when bought (name, code, price, features, VR details) and the movies as they
 * were (title, poster, duration, genres), so a later change of the package or movie never changes an old order.
 */

// ==================== TYPES ====================

/** A movie of a movie line, as it is when the order is made. */
export type OrderLineMovie = {
  id: number;
  title?: string | null;
  cover_image?: string | null;
  duration_min?: number | null;
};

/** A line as the order logic builds it: the package as sold at the order's branch, its quantity and its movies. */
export type OrderLineInput = {
  package_type: 'movie' | 'vr';
  /** The package row as sold at the branch (packageAtBranch): id, code, name, price, features, VR fields... */
  package: any;
  unit_price: number;
  quantity: number;
  /** Movie lines: the movies of the package the customer gets; VR lines: empty */
  movies: OrderLineMovie[];
};

/** A line with its share of the voucher discount. */
export type PricedOrderLine = OrderLineInput & {
  voucher_discount_amount: number;
  line_total: number;
  discounted_unit_price: number;
};

/** A stored line as the screens read it. */
export type OrderItem = {
  id: number;
  booking_id: number;
  position: number;
  package_id: number | null;
  package_type: 'movie' | 'vr';
  package_code: string | null;
  package_name: string | null;
  description: string | null;
  features: string[];
  movie_scope: string | null;
  min_group_size: number | null;
  max_group_size: number | null;
  min_players: number | null;
  max_players: number | null;
  vr_genre: string | null;
  duration_min: number | null;
  cover_image: string | null;
  unit_price: number;
  quantity: number;
  discounted_unit_price: number | null;
  voucher_discount_amount: number;
  line_total: number;
  branch_id: number | null;
  source: string;
  movies: Array<{
    movie_id: number | null;
    title: string | null;
    cover_image: string | null;
    duration_min: number | null;
    genres: string[];
    release_date: string | null;
  }>;
};

// ==================== DISCOUNT ====================

/** The voucher facts the split needs: its type ('movie' | 'vr' | 'all') and its packages ([] = every package). */
export type VoucherSplitRule = { scope?: string | null; applicable_ids?: unknown } | null | undefined;

/** Package ids of a voucher (JSON text or list); [] means every package of the voucher's type. */
function applicableIdsOf(raw: unknown): number[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? list.map(Number).filter((id) => Number.isFinite(id)) : [];
}

/** Price of a line before the discount, in whole đồng. */
export function lineGross(line: { unit_price: number; quantity: number }): number {
  return Math.round(Number(line.unit_price || 0) * Number(line.quantity || 0));
}

/** Whether the voucher discounts this line: its type matches and the package is one of the voucher's packages. */
function lineTakesVoucher(line: OrderLineInput, scope: string, applicableIds: number[]): boolean {
  if (scope !== 'all' && scope !== line.package_type) return false;
  return applicableIds.length === 0 || applicableIds.includes(Number(line.package?.id));
}

/**
 * Spreads the order's voucher discount over its lines. The lines the voucher covers share it in proportion to their
 * price, the last one takes the rounding rest, and no line goes below 0. Whatever cannot be placed on those lines
 * (rounding, a line already at 0) goes to the other lines, so the lines always add up to the order's total:
 *   sum(line_total) = sum(gross) - discount   and   sum(voucher_discount_amount) = discount.
 * The discount itself was checked by the voucher logic and is never above the order's gross total.
 */
export function priceOrderLines(lines: OrderLineInput[], voucher: VoucherSplitRule, discount: number): PricedOrderLine[] {
  const gross = lines.map(lineGross);
  const shares = new Array(lines.length).fill(0);
  let rest = Math.max(0, Math.min(Number(discount || 0), gross.reduce((sum, value) => sum + value, 0)));

  if (rest > 0) {
    const scope = String(voucher?.scope || 'all');
    const applicableIds = applicableIdsOf(voucher?.applicable_ids);
    const covered = lines.map((line, index) => index).filter((index) => lineTakesVoucher(lines[index], scope, applicableIds));
    const others = lines.map((_line, index) => index).filter((index) => !covered.includes(index));

    // 1. The covered lines, in proportion to their price
    const coveredGross = covered.reduce((sum, index) => sum + gross[index], 0);
    if (coveredGross > 0) {
      const toShare = Math.min(rest, coveredGross);
      let placed = 0;
      covered.forEach((index, position) => {
        const isLast = position === covered.length - 1;
        const share = isLast ? toShare - placed : Math.round((gross[index] / coveredGross) * toShare);
        // Never more than what is left to place (rounding up on earlier lines must not push the total over)
        shares[index] = Math.max(0, Math.min(share, gross[index], toShare - placed));
        placed += shares[index];
      });
      rest -= placed;
    }

    // 2. What is left (rounding, or no covered line): the covered lines first, then the others, up to their price
    for (const index of [...covered, ...others]) {
      if (rest <= 0) break;
      const room = gross[index] - shares[index];
      const extra = Math.min(room, rest);
      shares[index] += extra;
      rest -= extra;
    }
  }

  return lines.map((line, index) => {
    const lineTotal = gross[index] - shares[index];
    const quantity = Math.max(1, Number(line.quantity || 1));
    return {
      ...line,
      voucher_discount_amount: shares[index],
      line_total: lineTotal,
      discounted_unit_price: Math.round((lineTotal / quantity) * 100) / 100
    };
  });
}

// ==================== WRITING ====================

/** The details of the movies of the lines that the line keeps (release date and genres), keyed by movie id. */
async function movieSnapshots(db: any, lines: OrderLineInput[]) {
  const movieIds = [...new Set(lines.flatMap((line) => line.movies.map((movie) => Number(movie.id))))].filter(
    (id) => Number.isInteger(id) && id > 0
  );
  const result = new Map<number, { release_date: string | null; genres: string[] }>();
  if (!movieIds.length) return result;
  const rows = await db
    .select({ id: schema.movies.id, release_date: schema.movies.release_date })
    .from(schema.movies)
    .where(inArray(schema.movies.id, movieIds));
  const genres = await loadMovieGenres(db, movieIds);
  for (const row of rows) {
    result.set(Number(row.id), { release_date: row.release_date ?? null, genres: genres.get(Number(row.id)) || [] });
  }
  return result;
}

/** A value for raw SQL: null stays NULL. */
function sqlValue(value: unknown) {
  return value === undefined || value === null ? sql`NULL` : sql`${value}`;
}

/**
 * The statements that store the lines of a new order, for the same batch as the order's insert. The order is found
 * by its pay_txt_code (unique) and each movie line by (order, position), so nothing needs the new ids first and a
 * failure stores neither the order nor its lines.
 */
export async function orderLinesStatements(
  db: any,
  payTxtCode: string,
  lines: PricedOrderLine[],
  branchId: number,
  now: string
): Promise<any[]> {
  const snapshots = await movieSnapshots(db, lines);
  const bookings = schema.bookings;
  const items = schema.booking_items;
  const statements: any[] = [];

  lines.forEach((line, position) => {
    const pkg = line.package || {};
    const features = Array.isArray(pkg.features) ? JSON.stringify(pkg.features) : null;
    // Columns in the table's order (id first, filled by the database)
    statements.push(
      db.insert(items).select(
        sql`SELECT NULL, ${bookings.id}, ${position}, ${sqlValue(pkg.id)}, ${line.package_type},
          ${sqlValue(pkg.code)}, ${sqlValue(pkg.name)}, ${sqlValue(pkg.description)}, ${sqlValue(features)},
          ${sqlValue(line.package_type === 'movie' ? pkg.movie_scope : null)},
          ${sqlValue(pkg.min_group_size)}, ${sqlValue(pkg.max_group_size)}, ${sqlValue(pkg.min_players)},
          ${sqlValue(pkg.max_players)}, ${sqlValue(pkg.vr_genre)}, ${sqlValue(pkg.duration_min)}, ${sqlValue(pkg.cover_image)},
          ${Number(line.unit_price)}, ${Number(line.quantity)}, ${line.discounted_unit_price},
          ${line.voucher_discount_amount}, ${line.line_total}, ${branchId}, 'order', ${now}, ${now}
        FROM ${bookings} WHERE ${bookings.pay_txt_code} = ${payTxtCode}`
      )
    );
    line.movies.forEach((movie, moviePosition) => {
      const snapshot = snapshots.get(Number(movie.id));
      statements.push(
        db.insert(schema.booking_item_movies).select(
          sql`SELECT NULL, ${items.id}, ${moviePosition}, ${sqlValue(movie.id)}, ${sqlValue(movie.title)},
            ${sqlValue(movie.cover_image)}, ${sqlValue(movie.duration_min)},
            ${JSON.stringify(snapshot?.genres || [])}, ${sqlValue(snapshot?.release_date)}, ${now}, ${now}
          FROM ${items} INNER JOIN ${bookings} ON ${bookings.id} = ${items.booking_id}
          WHERE ${bookings.pay_txt_code} = ${payTxtCode} AND ${items.position} = ${position}`
        )
      );
    });
  });
  return statements;
}

// ==================== READING ====================

/** A JSON list stored as text, as a list of texts. */
function storedList(value: unknown): string[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((entry) => String(entry)) : [];
  } catch {
    return [];
  }
}

/** The lines of each order (with their movies), in order, keyed by order id. Orders without lines are absent. */
export async function loadOrderItems(db: any, bookingIds: number[]): Promise<Map<number, OrderItem[]>> {
  const result = new Map<number, OrderItem[]>();
  const ids = [...new Set(bookingIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) return result;

  const items = schema.booking_items;
  const lineRows: any[] = [];
  // D1 limits the number of bound values of one query: read in slices
  for (let start = 0; start < ids.length; start += 90) {
    const slice = ids.slice(start, start + 90);
    lineRows.push(
      ...(await db.select().from(items).where(inArray(items.booking_id, slice)).orderBy(asc(items.booking_id), asc(items.position)))
    );
  }

  const movieRows: any[] = [];
  const itemIds = lineRows.map((row) => Number(row.id));
  for (let start = 0; start < itemIds.length; start += 90) {
    const slice = itemIds.slice(start, start + 90);
    movieRows.push(
      ...(await db
        .select()
        .from(schema.booking_item_movies)
        .where(inArray(schema.booking_item_movies.item_id, slice))
        .orderBy(asc(schema.booking_item_movies.item_id), asc(schema.booking_item_movies.position)))
    );
  }
  const moviesByItem = new Map<number, OrderItem['movies']>();
  for (const row of movieRows) {
    const itemId = Number(row.item_id);
    moviesByItem.set(itemId, [
      ...(moviesByItem.get(itemId) || []),
      {
        movie_id: row.movie_id ?? null,
        title: row.title ?? null,
        cover_image: row.cover_image ?? null,
        duration_min: row.duration_min ?? null,
        genres: storedList(row.genres),
        release_date: row.release_date ?? null
      }
    ]);
  }

  for (const row of lineRows) {
    const bookingId = Number(row.booking_id);
    const item: OrderItem = {
      ...row,
      package_type: row.package_type === 'vr' ? 'vr' : 'movie',
      features: storedList(row.features),
      unit_price: Number(row.unit_price || 0),
      quantity: Number(row.quantity || 0),
      discounted_unit_price: row.discounted_unit_price === null ? null : Number(row.discounted_unit_price),
      voucher_discount_amount: Number(row.voucher_discount_amount || 0),
      line_total: Number(row.line_total || 0),
      movies: moviesByItem.get(Number(row.id)) || []
    };
    result.set(bookingId, [...(result.get(bookingId) || []), item]);
  }
  return result;
}

/**
 * The fields read from an order's lines (never stored on the order):
 *   items                          - the lines, with their movies
 *   movie_titles / movie_durations - the movies of every movie line, each once, in order (the email header)
 */
export function orderLineFields(items: OrderItem[]) {
  const seen = new Set<string>();
  const movies: OrderItem['movies'] = [];
  for (const line of items.filter((item) => item.package_type === 'movie')) {
    for (const movie of line.movies) {
      const key = movie.movie_id ? `id:${movie.movie_id}` : `title:${movie.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      movies.push(movie);
    }
  }
  return {
    items,
    movie_titles: movies.map((movie) => movie.title || ''),
    movie_durations: movies.map((movie) => Number(movie.duration_min || 0))
  };
}

/** Adds the line fields (orderLineFields) to order rows that carry id. */
export async function withOrderLines<T extends { id: number }>(db: any, rows: T[]) {
  const lines = await loadOrderItems(
    db,
    rows.map((row) => Number(row.id))
  );
  return rows.map((row) => ({ ...row, ...orderLineFields(lines.get(Number(row.id)) || []) }));
}
