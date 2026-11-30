import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import {
  priceOrderLines,
  lineGross,
  orderLinesStatements,
  loadOrderItems,
  orderLineFields,
  withOrderLines,
  type OrderLineInput
} from './order-lines';

// The order lines: how the voucher discount is spread over them, and how they are written and read back.

const NOW = '2026-11-01T00:00:00.000Z';

function line(packageId: number, type: 'movie' | 'vr', unitPrice: number, quantity = 1, movies: OrderLineInput['movies'] = []): OrderLineInput {
  return { package_type: type, package: { id: packageId, name: 'Gói ' + packageId }, unit_price: unitPrice, quantity, movies };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The rules every split must keep. */
function expectBalanced(lines: OrderLineInput[], priced: ReturnType<typeof priceOrderLines>, discount: number) {
  const gross = sum(lines.map(lineGross));
  const applied = Math.max(0, Math.min(discount, gross));
  expect(sum(priced.map((entry) => entry.line_total))).toBe(gross - applied);
  expect(sum(priced.map((entry) => entry.voucher_discount_amount))).toBe(applied);
  priced.forEach((entry, index) => {
    expect(entry.line_total).toBeGreaterThanOrEqual(0);
    expect(entry.voucher_discount_amount).toBeGreaterThanOrEqual(0);
    expect(entry.line_total + entry.voucher_discount_amount).toBe(lineGross(lines[index]));
  });
}

// ==================== DISCOUNT ====================

describe('priceOrderLines', () => {
  it('without a voucher every line costs its price', () => {
    const lines = [line(1, 'movie', 100000, 2), line(5, 'vr', 50000, 3)];

    for (const priced of [priceOrderLines(lines, null, 0), priceOrderLines(lines, undefined, 0)]) {
      expect(priced.map((entry) => [entry.voucher_discount_amount, entry.line_total, entry.discounted_unit_price])).toEqual([
        [0, 200000, 100000],
        [0, 150000, 50000]
      ]);
    }
  });

  it('a movie voucher discounts only the movie lines, a VR voucher only the VR lines', () => {
    const lines = [line(1, 'movie', 100000), line(5, 'vr', 50000, 2)];

    const movie = priceOrderLines(lines, { scope: 'movie', applicable_ids: [] }, 10000);
    expect(movie.map((entry) => entry.voucher_discount_amount)).toEqual([10000, 0]);

    const vr = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 10000);
    expect(vr.map((entry) => entry.voucher_discount_amount)).toEqual([0, 10000]);
    expect(vr[1].discounted_unit_price).toBe(45000);
  });

  it('a voucher for every type shares the discount in proportion to the line prices', () => {
    const lines = [line(1, 'movie', 100000), line(5, 'vr', 50000, 2), line(6, 'vr', 100000)];

    const priced = priceOrderLines(lines, { scope: 'all', applicable_ids: [] }, 30000);

    expect(priced.map((entry) => entry.voucher_discount_amount)).toEqual([10000, 10000, 10000]);
    expectBalanced(lines, priced, 30000);
  });

  it('applicable_ids limit the discount to those packages (as a list or JSON text)', () => {
    const lines = [line(1, 'movie', 100000), line(5, 'vr', 50000), line(6, 'vr', 50000)];

    for (const ids of [[6], '[6]']) {
      const priced = priceOrderLines(lines, { scope: 'all', applicable_ids: ids }, 20000);
      expect(priced.map((entry) => entry.voucher_discount_amount)).toEqual([0, 0, 20000]);
    }
    // Broken JSON text is "every package"
    const broken = priceOrderLines(lines, { scope: 'vr', applicable_ids: '[6' }, 20000);
    expect(broken.map((entry) => entry.voucher_discount_amount)).toEqual([0, 10000, 10000]);
  });

  it('the rounding rest goes to the last covered line', () => {
    const lines = [line(1, 'vr', 100), line(2, 'vr', 100), line(3, 'vr', 100), line(4, 'movie', 100)];

    const priced = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 100);

    expect(priced.map((entry) => entry.voucher_discount_amount)).toEqual([33, 33, 34, 0]);
    expectBalanced(lines, priced, 100);
  });

  it('a discount bigger than the covered lines spills to the other lines, never below 0', () => {
    const lines = [line(1, 'movie', 100000), line(5, 'vr', 30000)];

    const priced = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 50000);

    expect(priced.map((entry) => [entry.voucher_discount_amount, entry.line_total])).toEqual([
      [20000, 80000],
      [30000, 0]
    ]);
    expectBalanced(lines, priced, 50000);
  });

  it('a discount with no covered line at all still lands on the order', () => {
    const lines = [line(1, 'movie', 100000), line(2, 'movie', 50000)];

    const priced = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 120000);

    expect(priced.map((entry) => entry.line_total)).toEqual([0, 30000]);
    expectBalanced(lines, priced, 120000);
  });

  it('never takes more than the order is worth, and a negative discount is none', () => {
    const lines = [line(1, 'movie', 100000), line(5, 'vr', 50000)];

    const tooMuch = priceOrderLines(lines, { scope: 'all', applicable_ids: [] }, 999999);
    expect(tooMuch.map((entry) => entry.line_total)).toEqual([0, 0]);
    expectBalanced(lines, tooMuch, 999999);

    const negative = priceOrderLines(lines, { scope: 'all', applicable_ids: [] }, -5000);
    expect(negative.map((entry) => entry.line_total)).toEqual([100000, 50000]);
  });

  it('a line priced 0 takes no discount', () => {
    const lines = [line(1, 'vr', 0, 2), line(2, 'vr', 50000)];

    const priced = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 10000);

    expect(priced.map((entry) => entry.voucher_discount_amount)).toEqual([0, 10000]);
    expect(priced[0].discounted_unit_price).toBe(0);
  });

  it('always: the lines add up to gross - discount, and the shares to the discount (many random orders)', () => {
    // A small seeded generator, so a failure can be replayed
    let seed = 20261130;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T,>(values: T[]) => values[Math.floor(random() * values.length)];
    // Prices above 0 (a 0đ line as the last covered line is the known bug below)
    const prices = [1, 7, 999, 10000, 33333, 45000, 50000, 99999, 120000, 150000.5];

    for (let run = 0; run < 2000; run++) {
      const count = 1 + Math.floor(random() * 6);
      const lines = Array.from({ length: count }, (_, index) =>
        line(1 + Math.floor(random() * 5), random() < 0.5 ? 'movie' : 'vr', pick(prices), 1 + Math.floor(random() * 5))
      );
      const gross = sum(lines.map(lineGross));
      const scope = pick(['movie', 'vr', 'all', null]);
      const applicableIds = random() < 0.5 ? [] : [1 + Math.floor(random() * 5), 1 + Math.floor(random() * 5)];
      const discount = random() < 0.1 ? gross + 1000 : Math.round(random() * gross);

      const priced = priceOrderLines(lines, { scope, applicable_ids: applicableIds }, discount);

      expect(priced).toHaveLength(lines.length);
      expectBalanced(lines, priced, discount);
    }
  });

  // KNOWN BUG (reported, not fixed here): the earlier covered lines round up (2 + 2 + 2 = 6 for a discount of 5), the
  // last covered line would get -1, is kept at 0, and the extra 1 is never taken back: the shares add up to 6.
  // The same happens when the last covered line is priced 0. Remove .fails once priceOrderLines corrects it.
  it('rounding up on the earlier lines is taken back when the last covered line cannot absorb it', () => {
    const lines = [line(1, 'vr', 3), line(2, 'vr', 3), line(3, 'vr', 3), line(4, 'vr', 1)];

    const priced = priceOrderLines(lines, { scope: 'vr', applicable_ids: [] }, 5);

    expectBalanced(lines, priced, 5);
  });
});

// ==================== WRITING AND READING ====================

const ORDER_TABLES = ['bookings', 'booking_items', 'booking_item_movies', 'movies', 'genres', 'movie_genres'];

function orderDb(tableNames = ORDER_TABLES) {
  const { db, raw } = makeSqliteDb(tableNames);
  insertRows(raw, 'movies', [
    { id: 8, title: 'Phim A', release_date: '2026-10-01', all_branches: 1, created_at: NOW, updated_at: NOW },
    { id: 9, title: 'Phim B', release_date: '2026-10-02', all_branches: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'genres', [
    { id: 1, name: 'Hài', slug: 'hai', created_at: NOW, updated_at: NOW },
    { id: 2, name: 'Hành động', slug: 'hanh-dong', created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'movie_genres', [
    { movie_id: 8, genre_id: 2, position: 0, created_at: NOW, updated_at: NOW },
    { movie_id: 8, genre_id: 1, position: 1, created_at: NOW, updated_at: NOW }
  ]);
  return { db, raw };
}

/** The order insert plus its lines, as one batch (as createPaymentImpl does). */
async function storeOrder(db: any, payTxtCode: string, lines: OrderLineInput[], discount: number) {
  const priced = priceOrderLines(lines, { scope: 'all', applicable_ids: [] }, discount);
  const total = sum(priced.map((entry) => entry.line_total));
  const statements = [
    db
      .insert(schema.bookings)
      .values({ pay_txt_code: payTxtCode, total_price: total, ticket_count: 3, name: 'A', phone: '1', email: 'a@b.co', created_at: NOW, updated_at: NOW })
      .returning(),
    ...(await orderLinesStatements(db, payTxtCode, priced, 2, NOW))
  ];
  return db.batch(statements);
}

const COMBO = () => [
  line(1, 'movie', 100000, 1, [
    { id: 8, title: 'Phim A', cover_image: 'a.jpg', duration_min: 90 },
    { id: 9, title: 'Phim B', cover_image: 'b.jpg', duration_min: 100 }
  ]),
  line(2, 'movie', 60000, 1, [{ id: 9, title: 'Phim B', cover_image: 'b.jpg', duration_min: 100 }]),
  line(5, 'vr', 50000, 1)
];

describe('orderLinesStatements and loadOrderItems', () => {
  it('stores an order and its lines in one batch and reads them back in order, with their movies', async () => {
    const { db } = orderDb();
    // Another order first, so the lines must find their own order by its code
    await storeOrder(db, 'CS000000000001', [line(7, 'vr', 1000)], 0);

    const [[order]] = await storeOrder(db, 'CS000000000002', COMBO(), 21000);
    const items = (await loadOrderItems(db, [order.id])).get(order.id)!;

    expect(items.map((item) => [item.booking_id, item.position, item.package_id, item.package_type, item.package_name])).toEqual([
      [order.id, 0, 1, 'movie', 'Gói 1'],
      [order.id, 1, 2, 'movie', 'Gói 2'],
      [order.id, 2, 5, 'vr', 'Gói 5']
    ]);
    expect(sum(items.map((item) => item.line_total))).toBe(order.total_price);
    expect(sum(items.map((item) => item.voucher_discount_amount))).toBe(21000);
    expect(items.every((item) => item.branch_id === 2 && item.source === 'order')).toBe(true);
    expect(items[0].movies).toEqual([
      { movie_id: 8, title: 'Phim A', cover_image: 'a.jpg', duration_min: 90, genres: ['Hành động', 'Hài'], release_date: '2026-10-01' },
      { movie_id: 9, title: 'Phim B', cover_image: 'b.jpg', duration_min: 100, genres: [], release_date: '2026-10-02' }
    ]);
    expect(items[1].movies.map((movie) => movie.title)).toEqual(['Phim B']);
    expect(items[2].movies).toEqual([]);
  });

  it('a failing statement stores neither the order nor any line', async () => {
    // Without booking_item_movies the statements of the line movies fail, after the order and its lines
    const { db, raw } = orderDb(ORDER_TABLES.filter((name) => name !== 'booking_item_movies'));

    await expect(storeOrder(db, 'CS000000000003', COMBO(), 0)).rejects.toThrow(/booking_item_movies/);

    expect(raw.prepare('SELECT count(*) AS n FROM bookings').get()).toEqual({ n: 0 });
    expect(raw.prepare('SELECT count(*) AS n FROM booking_items').get()).toEqual({ n: 0 });
  });

  it('reads the lines of many orders in slices, and leaves out orders without lines', async () => {
    const { db, raw } = orderDb();
    for (let index = 0; index < 120; index++) {
      await storeOrder(db, 'CS1' + String(index).padStart(11, '0'), [line(5, 'vr', 1000)], 0);
    }
    insertRows(raw, 'bookings', [{ id: 999, total_price: 1, ticket_count: 1, created_at: NOW, updated_at: NOW }]);

    const ids = (raw.prepare('SELECT id FROM bookings').all() as any[]).map((row) => Number(row.id));
    const lines = await loadOrderItems(db, ids);

    expect(lines.size).toBe(120);
    expect(lines.has(999)).toBe(false);
    expect(await loadOrderItems(db, [])).toEqual(new Map());
  });
});

describe('orderLineFields and withOrderLines', () => {
  it('gives the lines and each movie once', async () => {
    const { db } = orderDb();
    const [[order]] = await storeOrder(db, 'CS000000000004', COMBO(), 0);

    const [row] = await withOrderLines(db, [{ id: order.id, total_price: order.total_price }]);

    expect(row.items.map((line: any) => [line.package_type, line.package_id, line.package_name])).toEqual([
      ['movie', 1, 'Gói 1'],
      ['movie', 2, 'Gói 2'],
      ['vr', 5, 'Gói 5']
    ]);
    // Phim B is on two lines but is listed once
    expect(row.movie_titles).toEqual(['Phim A', 'Phim B']);
    expect(row.movie_durations).toEqual([90, 100]);
    expect(row.items).toHaveLength(3);
  });

  it('an order without lines has empty fields', () => {
    expect(orderLineFields([])).toEqual({
      items: [],
      movie_titles: [],
      movie_durations: []
    });
  });
});
