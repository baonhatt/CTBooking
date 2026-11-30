import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../../test-utils/sqlite-db';
import { createPaymentImpl } from './create';
import { createVRBookingImpl } from '../vr-bookings';

// Order creation end to end on a real in-memory SQLite database: the real validation (branch, packages as sold at the
// branch, movies of the package, voucher), the price split over the lines, and the order + lines in one batch.

const NOW = '2026-11-01T00:00:00.000Z';
const S = schema as any;
const tables: any = {
  bookings: S.bookings,
  users: S.users,
  accounts: S.accounts,
  movies: S.movies,
  ticket_packages: S.ticket_packages,
  branches: S.branches,
  vouchers: S.vouchers,
  voucher_redemption_logs: S.voucher_redemption_logs,
  staffs: S.staffs
};

const TABLES = [
  'users',
  'accounts',
  'staffs',
  'branches',
  'movies',
  'movie_branches',
  'genres',
  'movie_genres',
  'ticket_packages',
  'package_branches',
  'package_movies',
  'package_features',
  'vouchers',
  'voucher_branches',
  'voucher_packages',
  'voucher_redemption_logs',
  'bookings',
  'booking_items',
  'booking_item_movies'
];

let db: any;
let raw: any;

function voucher(id: number, code: string, overrides: Record<string, unknown>) {
  return {
    id,
    code,
    name: code,
    description: '{}',
    discount_type: 'fixed',
    discount_value: 10000,
    min_order_value: 0,
    usage_limit: 100,
    per_user_limit: 100,
    used_count: 0,
    is_active: 1,
    all_branches: 1,
    all_packages: 1,
    created_at: NOW,
    updated_at: NOW,
    ...overrides
  };
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(TABLES));
  insertRows(raw, 'branches', [
    { id: 1, name: 'CN 1', code: 'CN1', is_default: 1, is_active: 1, is_open: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'movies', [
    { id: 8, title: 'Phim A', cover_image: 'a.jpg', duration_min: 90, release_date: '2026-10-01', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW },
    { id: 9, title: 'Phim B', cover_image: 'b.jpg', duration_min: 100, release_date: '2026-10-02', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'genres', [{ id: 1, name: 'Hài', slug: 'hai', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'movie_genres', [{ movie_id: 8, genre_id: 1, position: 0, created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'ticket_packages', [
    {
      id: 1,
      code: 'DOI',
      name: 'Vé đôi',
      price: 100000,
      type: 'movie',
      movie_scope: 'selected',
      is_active: 1,
      all_branches: 1,
      display_order: 1,
      created_at: NOW,
      updated_at: NOW
    },
    { id: 5, code: 'VR30', name: 'VR 30', price: 50000, type: 'vr', vr_genre: 'Hành động', duration_min: 30, is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'package_movies', [
    { package_id: 1, movie_id: 8 },
    { package_id: 1, movie_id: 9 }
  ]);
  insertRows(raw, 'package_features', [{ package_id: 1, position: 0, content: 'Bắp nước', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'vouchers', [
    voucher(11, 'VR10', { scope: 'vr' }),
    voucher(12, 'ALL10', { scope: 'all', discount_type: 'percent', discount_value: 10 })
  ]);
});

const payload = (overrides: Record<string, unknown> = {}): any => ({
  email: 'guest@example.com',
  emailBook: 'guest@example.com',
  phone: '0900000000',
  name: 'Khách',
  ticketCount: 5,
  paymentMethod: 'vietqr',
  branch_id: 1,
  movie_items: [{ package_id: 1, quantity: 2 }],
  vr_items: [{ vr_package_id: 5, quantity: 3 }],
  combo: [8],
  ...overrides
});

const orders = () => raw.prepare('SELECT * FROM bookings ORDER BY id').all() as any[];
const lines = () => raw.prepare('SELECT * FROM booking_items ORDER BY booking_id, position').all() as any[];
const lineMovies = () => raw.prepare('SELECT * FROM booking_item_movies ORDER BY item_id, position').all() as any[];
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

describe('creating a movie + VR order', () => {
  it('stores the order and its lines; the lines add up to the total and the quantities to the ticket count', async () => {
    const result: any = await createPaymentImpl(db, payload({ voucher_code: 'VR10' }), tables);

    expect(result.status).toBe(201);
    const [order] = orders();
    expect(order).toMatchObject({
      branch_id: 1,
      booking_type: 'combo_vr',
      original_total_price: 350000,
      voucher_discount_amount: 10000,
      total_price: 340000,
      voucher_id: 11,
      voucher_code_snapshot: 'VR10',
      ticket_count: 5
    });
    const stored = lines();
    expect(stored.map((line) => [line.position, line.package_type, line.package_id, line.unit_price, line.quantity, line.voucher_discount_amount, line.line_total])).toEqual([
      [0, 'movie', 1, 100000, 2, 0, 200000],
      [1, 'vr', 5, 50000, 3, 10000, 140000]
    ]);
    expect(sum(stored.map((line) => line.line_total))).toBe(order.total_price);
    expect(sum(stored.map((line) => line.voucher_discount_amount))).toBe(order.voucher_discount_amount);
    expect(sum(stored.map((line) => line.quantity))).toBe(order.ticket_count);
    // The voucher slot is taken
    expect((raw.prepare('SELECT used_count FROM vouchers WHERE id = 11').get() as any).used_count).toBe(1);
  });

  it('keeps the package as sold at the branch and only the movie the customer picked', async () => {
    await createPaymentImpl(db, payload(), tables);

    const [movieLine, vrLine] = lines();
    expect(movieLine).toMatchObject({ package_code: 'DOI', package_name: 'Vé đôi', movie_scope: 'selected', branch_id: 1 });
    expect(JSON.parse(movieLine.features)).toEqual(['Bắp nước']);
    expect(vrLine).toMatchObject({ package_code: 'VR30', vr_genre: 'Hành động', duration_min: 30 });
    expect(lineMovies().map((movie) => [movie.item_id, movie.movie_id, movie.title, movie.release_date])).toEqual([
      [movieLine.id, 8, 'Phim A', '2026-10-01']
    ]);
    expect(JSON.parse(lineMovies()[0].genres)).toEqual(['Hài']);
  });

  it('a voucher for every type spreads its discount over both lines in proportion', async () => {
    const result: any = await createPaymentImpl(db, payload({ voucher_code: 'ALL10' }), tables);

    expect(result.status).toBe(201);
    const [order] = orders();
    expect(order.voucher_discount_amount).toBe(35000);
    expect(lines().map((line) => [line.voucher_discount_amount, line.line_total])).toEqual([
      [20000, 180000],
      [15000, 135000]
    ]);
    expect(sum(lines().map((line) => line.line_total))).toBe(order.total_price);
  });

  it('answers with the lines it stored', async () => {
    const result: any = await createPaymentImpl(db, payload({ voucher_code: 'VR10' }), tables);

    expect(result.booking.items.map((item: any) => [item.package_name, item.quantity, item.line_total])).toEqual([
      ['Vé đôi', 2, 200000],
      ['VR 30', 3, 140000]
    ]);
    expect(result.booking.items[0].movies.map((movie: any) => movie.title)).toEqual(['Phim A']);
    expect(result.booking.items[1]).toMatchObject({ package_type: 'vr', package_id: 5, quantity: 3, line_total: 140000 });
    expect(result.booking.total_price).toBe(340000);
  });

  it('an order that names no package is refused and nothing is stored (no "first package" guess)', async () => {
    const result: any = await createPaymentImpl(db, payload({ movie_items: [], vr_items: [], ticketPackageId: undefined, combo: [] }), tables);

    expect(result).toEqual({ status: 400, message: 'Vui lòng chọn gói vé.' });
    expect(orders()).toHaveLength(0);
    expect(lines()).toHaveLength(0);
  });

  it('a movie not in the package is refused and nothing is stored', async () => {
    insertRows(raw, 'movies', [{ id: 30, title: 'Khác', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW }]);

    const result: any = await createPaymentImpl(db, payload({ combo: [30] }), tables);

    expect(result.status).toBe(400);
    expect(orders()).toHaveLength(0);
  });
});

describe('creating a VR order', () => {
  it('stores the order and its VR lines in one go; the lines add up to the total and the quantities to the ticket count', async () => {
    insertRows(raw, 'ticket_packages', [
      { id: 6, code: 'VR60', name: 'VR 60', price: 80000, type: 'vr', is_active: 1, all_branches: 1, created_at: NOW, updated_at: NOW }
    ]);

    const result: any = await createVRBookingImpl(
      db,
      {
        name: 'Khách',
        phone: '0900000000',
        emailBook: 'guest@example.com',
        paymentMethod: 'vietqr',
        branch_id: 1,
        voucher_code: 'VR10',
        vr_items: [
          { vr_package_id: 5, quantity: 2 },
          { vr_package_id: 6, quantity: 1 }
        ]
      } as any,
      tables
    );

    expect(result.success).toBe(true);
    const [order] = orders();
    expect(order).toMatchObject({ booking_type: 'vr', branch_id: 1, ticket_count: 3, voucher_id: 11 });
    expect(Number(order.original_total_price)).toBe(180000);
    expect(Number(order.voucher_discount_amount)).toBe(10000);
    expect(Number(order.total_price)).toBe(170000);
    const stored = lines();
    expect(stored.map((line) => [line.position, line.package_type, line.package_id, line.quantity])).toEqual([
      [0, 'vr', 5, 2],
      [1, 'vr', 6, 1]
    ]);
    expect(sum(stored.map((line) => line.line_total))).toBe(Number(order.total_price));
    expect(sum(stored.map((line) => line.voucher_discount_amount))).toBe(Number(order.voucher_discount_amount));
    expect(sum(stored.map((line) => line.quantity))).toBe(order.ticket_count);
    expect(lineMovies()).toEqual([]);
  });
});
