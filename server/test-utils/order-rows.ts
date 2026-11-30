import type { DatabaseSync } from 'node:sqlite';
import { insertRows } from './sqlite-db';

// Order lines for tests on the SQLite helper: one booking_items row (and its booking_item_movies rows) with sensible
// defaults, so a test only names what it checks. Needs the tables booking_items and booking_item_movies.

const NOW = '2026-01-01T00:00:00.000Z';

let nextItemId = 100000;

export type TestOrderLine = {
  booking_id: number;
  position?: number;
  package_id?: number | null;
  package_type?: 'movie' | 'vr';
  package_name?: string;
  package_code?: string | null;
  unit_price: number;
  quantity?: number;
  voucher_discount_amount?: number;
  /** Defaults to unit_price * quantity - voucher_discount_amount */
  line_total?: number;
  branch_id?: number | null;
  /** Movies of a movie line, in order */
  movies?: Array<{ movie_id?: number | null; title: string; cover_image?: string | null; duration_min?: number | null }>;
  [column: string]: unknown;
};

/** Inserts one order line (and its movies); returns the line id. */
export function insertOrderLine(raw: DatabaseSync, line: TestOrderLine): number {
  const { movies = [], ...rest } = line;
  const quantity = rest.quantity ?? 1;
  const discount = rest.voucher_discount_amount ?? 0;
  const id = (rest.id as number | undefined) ?? nextItemId++;
  insertRows(raw, 'booking_items', [
    {
      position: 0,
      package_type: 'movie',
      package_name: 'Gói ' + (rest.package_id ?? ''),
      quantity,
      voucher_discount_amount: discount,
      line_total: rest.unit_price * quantity - discount,
      source: 'order',
      created_at: NOW,
      updated_at: NOW,
      ...rest,
      id
    }
  ]);
  insertRows(
    raw,
    'booking_item_movies',
    movies.map((movie, position) => ({ item_id: id, position, genres: '[]', created_at: NOW, updated_at: NOW, ...movie }))
  );
  return id;
}

/** Inserts several order lines; a line without a position gets its index within its order. */
export function insertOrderLines(raw: DatabaseSync, lines: TestOrderLine[]) {
  const positions = new Map<number, number>();
  for (const line of lines) {
    const position = line.position ?? positions.get(line.booking_id) ?? 0;
    positions.set(line.booking_id, position + 1);
    insertOrderLine(raw, { ...line, position });
  }
}
