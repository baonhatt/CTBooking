import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as schema from '../../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../../test-utils/sqlite-db';
import { createPaymentImpl } from './create';
import { validateBookingInput } from './validate';
import { releaseVoucherForCancelledBooking } from '../../scheduled/booking-expiry';
import { PAY_CODE_PATTERN, generatePayTxtCode } from '../../../lib/pay-code';

// Order creation on a real in-memory SQLite database (db.batch is one transaction, as in D1). The validation is
// mocked: each test says what the validation decided (branch, lines, voucher).

vi.mock('./validate', () => ({ validateBookingInput: vi.fn() }));
vi.mock('../../scheduled/booking-expiry', () => ({
  releaseVoucherForCancelledBooking: vi.fn(async () => undefined)
}));
vi.mock('../../../lib/pay-code', async (importOriginal) => {
  const original: any = await importOriginal();
  return { ...original, generatePayTxtCode: vi.fn(original.generatePayTxtCode) };
});

const S = schema as any;
const tables: any = {
  bookings: S.bookings,
  users: S.users,
  accounts: S.accounts,
  movies: S.movies,
  ticket_packages: S.ticket_packages,
  branches: S.branches,
  vouchers: S.vouchers,
  voucher_redemption_logs: S.voucher_redemption_logs
};

const NOW = '2026-11-01T00:00:00.000Z';
const TAKEN_CODE = 'CS111111111111';

const MOVIE_PACKAGE = { id: 1, code: 'STD', name: 'Vé thường', price: 100000, features: ['Bắp nước'], movie_scope: 'selected' };
const VR_PACKAGE = { id: 5, code: 'VR30', name: 'VR 30', price: 50000, vr_genre: 'Hành động', duration_min: 30, min_players: 1, max_players: 4 };

const movieLine = (quantity = 1) => ({
  package_type: 'movie' as const,
  package: MOVIE_PACKAGE,
  unit_price: 100000,
  quantity,
  movies: [
    { id: 8, title: 'Phim A', cover_image: 'a.jpg', duration_min: 90 },
    { id: 9, title: 'Phim B', cover_image: 'b.jpg', duration_min: 100 }
  ]
});
const vrLine = (quantity = 2) => ({ package_type: 'vr' as const, package: VR_PACKAGE, unit_price: 50000, quantity, movies: [] });

function validation(overrides: Record<string, any> = {}) {
  return {
    branchId: 2,
    user: { id: null, email: 'guest@example.com' },
    lines: [movieLine()],
    totalPrice: 100000,
    originalTotalPrice: 100000,
    voucherDiscountAmount: 0,
    voucherDetails: null,
    ...overrides
  };
}

const payload: any = {
  email: 'guest@example.com',
  emailBook: 'guest@example.com',
  phone: '0900000000',
  name: 'Guest',
  ticketCount: 1,
  paymentMethod: 'vietqr',
  // A browser that tries to choose its own payment reference
  pay_txt_code: 'CS999999999999'
};

/** A database with the order tables, the movies of the lines, one voucher (id 11) and an order holding TAKEN_CODE. */
function makeDb(options: { voucher?: Record<string, unknown>; withoutTables?: string[] } = {}) {
  const tableNames = ['bookings', 'booking_items', 'booking_item_movies', 'movies', 'genres', 'movie_genres', 'vouchers'].filter(
    (name) => !(options.withoutTables || []).includes(name)
  );
  const { db, raw } = makeSqliteDb(tableNames);
  insertRows(raw, 'movies', [
    { id: 8, title: 'Phim A', release_date: '2026-10-01', all_branches: 1, created_at: NOW, updated_at: NOW },
    { id: 9, title: 'Phim B', release_date: '2026-10-02', all_branches: 1, created_at: NOW, updated_at: NOW }
  ]);
  insertRows(raw, 'genres', [{ id: 1, name: 'Hài', slug: 'hai', created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'movie_genres', [{ movie_id: 8, genre_id: 1, position: 0, created_at: NOW, updated_at: NOW }]);
  insertRows(raw, 'vouchers', [
    {
      id: 11,
      code: 'SALE10',
      name: 'Giảm 10k',
      scope: 'all',
      discount_type: 'fixed',
      discount_value: 10000,
      used_count: 0,
      usage_limit: 10,
      is_active: 1,
      all_branches: 1,
      all_packages: 1,
      created_at: NOW,
      updated_at: NOW,
      ...options.voucher
    }
  ]);
  insertRows(raw, 'bookings', [
    { id: 1, pay_txt_code: TAKEN_CODE, total_price: 1, ticket_count: 1, name: 'x', phone: 'x', email: 'x', created_at: NOW, updated_at: NOW }
  ]);
  const newOrders = () => raw.prepare('SELECT * FROM bookings WHERE id <> 1 ORDER BY id').all() as any[];
  const lines = () => raw.prepare('SELECT * FROM booking_items ORDER BY booking_id, position').all() as any[];
  const lineMovies = () => raw.prepare('SELECT * FROM booking_item_movies ORDER BY item_id, position').all() as any[];
  const usedCount = () => (raw.prepare('SELECT used_count FROM vouchers WHERE id = 11').get() as any).used_count;
  return { db, raw, newOrders, lines, lineMovies, usedCount };
}

beforeEach(async () => {
  vi.clearAllMocks();
  const real: any = await vi.importActual('../../../lib/pay-code');
  (generatePayTxtCode as any).mockReset();
  (generatePayTxtCode as any).mockImplementation(real.generatePayTxtCode);
  (validateBookingInput as any).mockResolvedValue(validation());
});

describe('createPaymentImpl: the payment reference', () => {
  it('generates the reference on the server and ignores the one the browser sent', async () => {
    const { db, newOrders } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(result.status).toBe(201);
    const [saved] = newOrders();
    expect(saved.pay_txt_code).toMatch(PAY_CODE_PATTERN);
    expect(saved.pay_txt_code).not.toBe('CS999999999999');
    expect(result.booking.pay_txt_code).toBe(saved.pay_txt_code);
  });

  it('returns the payment deadline set by the server', async () => {
    const { db, newOrders } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    const [saved] = newOrders();
    expect(result.booking.payment_expires_at).toBe(saved.payment_expires_at);
    const minutesAhead = (Date.parse(saved.payment_expires_at) - Date.parse(saved.created_at)) / 60000;
    expect(minutesAhead).toBeCloseTo(10, 1);
  });

  it('tries a new reference when the first one collides, and does not touch the voucher', async () => {
    (generatePayTxtCode as any).mockReturnValueOnce(TAKEN_CODE);
    const { db, newOrders, lines } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(result.status).toBe(201);
    expect(generatePayTxtCode).toHaveBeenCalledTimes(2);
    const orders = newOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0].pay_txt_code).not.toBe(TAKEN_CODE);
    // The lines belong to the new order, never to the order that already had the code
    expect(lines().map((line) => line.booking_id)).toEqual([orders[0].id]);
    expect(releaseVoucherForCancelledBooking).not.toHaveBeenCalled();
  });

  it('gives up after five collisions with a plain error, not the database text, and stores nothing', async () => {
    (generatePayTxtCode as any).mockReturnValue(TAKEN_CODE);
    const { db, newOrders, lines } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(generatePayTxtCode).toHaveBeenCalledTimes(5);
    expect(result.status).toBe(500);
    expect(result.message).not.toMatch(/UNIQUE|pay_txt_code|D1_ERROR/);
    expect(newOrders()).toHaveLength(0);
    expect(lines()).toHaveLength(0);
  });
});

describe('createPaymentImpl: branch', () => {
  it('saves the branch the validation decided on, never an empty one, on the order and its lines', async () => {
    (validateBookingInput as any).mockResolvedValue(validation({ branchId: 7 }));
    const { db, newOrders, lines } = makeDb();

    await createPaymentImpl(db, { ...payload, branch_id: undefined }, tables);

    expect(newOrders()[0].branch_id).toBe(7);
    expect(lines().map((line) => line.branch_id)).toEqual([7]);
  });
});

describe('createPaymentImpl: the order lines', () => {
  const comboValidation = () =>
    validation({
      lines: [movieLine(1), vrLine(2)],
      voucherDetails: { id: 11, code: 'SALE10', scope: 'vr', applicable_ids: [] },
      totalPrice: 190000,
      originalTotalPrice: 200000,
      voucherDiscountAmount: 10000
    });

  it('stores the order and its lines together; the lines add up to the total and the quantities to the ticket count', async () => {
    (validateBookingInput as any).mockResolvedValue(comboValidation());
    const { db, newOrders, lines } = makeDb();

    const result: any = await createPaymentImpl(db, { ...payload, voucher_code: 'SALE10' }, tables);

    expect(result.status).toBe(201);
    const [order] = newOrders();
    expect(order).toMatchObject({
      total_price: 190000,
      original_total_price: 200000,
      voucher_discount_amount: 10000,
      voucher_id: 11,
      voucher_code_snapshot: 'SALE10',
      booking_type: 'combo_vr',
      ticket_count: 3
    });
    const stored = lines();
    expect(
      stored.map((line) => [line.position, line.package_type, line.package_id, line.quantity, line.voucher_discount_amount, line.line_total])
    ).toEqual([
      [0, 'movie', 1, 1, 0, 100000],
      [1, 'vr', 5, 2, 10000, 90000]
    ]);
    expect(stored.every((line) => line.booking_id === order.id)).toBe(true);
    expect(stored.reduce((sum, line) => sum + line.line_total, 0)).toBe(order.total_price);
    expect(stored.reduce((sum, line) => sum + line.voucher_discount_amount, 0)).toBe(order.voucher_discount_amount);
    expect(stored.reduce((sum, line) => sum + line.quantity, 0)).toBe(order.ticket_count);
  });

  it('keeps the package as sold: name, code, price, features and the VR details', async () => {
    (validateBookingInput as any).mockResolvedValue(comboValidation());
    const { db, lines } = makeDb();

    await createPaymentImpl(db, payload, tables);

    const [movie, vr] = lines();
    expect(movie).toMatchObject({ package_code: 'STD', package_name: 'Vé thường', unit_price: 100000, movie_scope: 'selected', source: 'order' });
    expect(JSON.parse(movie.features)).toEqual(['Bắp nước']);
    expect(vr).toMatchObject({
      package_code: 'VR30',
      package_name: 'VR 30',
      vr_genre: 'Hành động',
      duration_min: 30,
      max_players: 4,
      movie_scope: null
    });
    expect(vr.discounted_unit_price).toBe(45000);
  });

  it('keeps the movies of a movie line in order, with their genres and release date', async () => {
    const { db, lines, lineMovies } = makeDb();

    await createPaymentImpl(db, payload, tables);

    const [line] = lines();
    const movies = lineMovies();
    expect(movies.map((movie) => [movie.item_id, movie.position, movie.movie_id, movie.title])).toEqual([
      [line.id, 0, 8, 'Phim A'],
      [line.id, 1, 9, 'Phim B']
    ]);
    expect(JSON.parse(movies[0].genres)).toEqual(['Hài']);
    expect(movies[0].release_date).toBe('2026-10-01');
  });

  it('answers with the stored lines', async () => {
    (validateBookingInput as any).mockResolvedValue(comboValidation());
    const { db } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(result.booking.items.map((item: any) => [item.package_type, item.package_name, item.line_total])).toEqual([
      ['movie', 'Vé thường', 100000],
      ['vr', 'VR 30', 90000]
    ]);
    expect(result.booking.items[0].movies.map((movie: any) => movie.title)).toEqual(['Phim A', 'Phim B']);
    expect(result.booking.items[1]).toMatchObject({ package_id: 5, quantity: 2, unit_price: 50000, line_total: 90000 });
  });

  it('stores neither the order nor any line when a line cannot be saved, and gives the voucher slot back', async () => {
    (validateBookingInput as any).mockResolvedValue(comboValidation());
    // booking_item_movies is missing: the statement of the movie line's movies fails inside the batch
    const { db, newOrders, lines, usedCount } = makeDb({ withoutTables: ['booking_item_movies'] });

    const result: any = await createPaymentImpl(db, { ...payload, voucher_code: 'SALE10' }, tables);

    expect(result.status).toBe(500);
    expect(result.message).not.toMatch(/no such table|D1_ERROR/);
    expect(result).not.toHaveProperty('booking');
    expect(newOrders()).toHaveLength(0);
    expect(lines()).toHaveLength(0);
    expect(usedCount()).toBe(1); // taken; the release (mocked here) gives it back
    expect(releaseVoucherForCancelledBooking).toHaveBeenCalledTimes(1);
    expect((releaseVoucherForCancelledBooking as any).mock.calls[0][2]).toEqual({ voucher_id: 11, previous_payment_status: 'pending' });
  });
});

describe('createPaymentImpl: voucher slot', () => {
  const voucherValidation = () =>
    validation({
      voucherDetails: { id: 11, code: 'SALE10', scope: 'all', applicable_ids: [] },
      voucherDiscountAmount: 10000,
      totalPrice: 90000
    });

  it('takes one slot of the voucher when the order is saved', async () => {
    (validateBookingInput as any).mockResolvedValue(voucherValidation());
    const { db, usedCount, lines } = makeDb();

    const result: any = await createPaymentImpl(db, { ...payload, voucher_code: 'SALE10' }, tables);

    expect(result.status).toBe(201);
    expect(usedCount()).toBe(1);
    expect(releaseVoucherForCancelledBooking).not.toHaveBeenCalled();
    expect(lines().map((line) => [line.voucher_discount_amount, line.line_total])).toEqual([[10000, 90000]]);
  });

  it('rejects the order when the last voucher slot was just taken, and saves nothing', async () => {
    (validateBookingInput as any).mockResolvedValue(voucherValidation());
    const { db, newOrders, lines, usedCount } = makeDb({ voucher: { usage_limit: 3, used_count: 3 } });

    const result: any = await createPaymentImpl(db, { ...payload, voucher_code: 'SALE10' }, tables);

    expect(result.status).toBe(409);
    expect(newOrders()).toHaveLength(0);
    expect(lines()).toHaveLength(0);
    expect(usedCount()).toBe(3);
    expect(releaseVoucherForCancelledBooking).not.toHaveBeenCalled();
  });

  it('gives the slot back once, not once per failed attempt', async () => {
    (validateBookingInput as any).mockResolvedValue(voucherValidation());
    (generatePayTxtCode as any).mockReturnValue(TAKEN_CODE);
    const { db } = makeDb();

    const result: any = await createPaymentImpl(db, { ...payload, voucher_code: 'SALE10' }, tables);

    expect(result.status).toBe(500);
    expect(releaseVoucherForCancelledBooking).toHaveBeenCalledTimes(1);
  });
});

describe('createPaymentImpl: errors', () => {
  it('passes on a deliberate validation error with its own status and message', async () => {
    (validateBookingInput as any).mockRejectedValue(Object.assign(new Error('Chi nhánh hiện đang đóng cửa.'), { status: 403 }));
    const { db, newOrders } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(result).toEqual({ status: 403, message: 'Chi nhánh hiện đang đóng cửa.' });
    expect(newOrders()).toHaveLength(0);
  });

  it('hides the text of an unexpected failure', async () => {
    (validateBookingInput as any).mockRejectedValue(new Error('TypeError: cannot read properties of undefined'));
    const { db } = makeDb();

    const result: any = await createPaymentImpl(db, payload, tables);

    expect(result.status).toBe(500);
    expect(result.message).toBe('Lỗi máy chủ nội bộ');
  });
});
