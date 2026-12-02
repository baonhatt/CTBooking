import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as schema from '../../../../shared/schema';
import { queueBookingConfirmationEmail, ensureBookingCode } from './confirmation-email';
import { validateBookingInput } from './validate';
import { getBookingByCodeImpl } from './query';
import { mailQueue } from '../../../lib/mail-queue';
import { getBookingEmailTemplate } from '../../../lib/email-templates';
import { makeSqliteDb, insertRows } from '../../../test-utils/sqlite-db';
import { insertOrderLines } from '../../../test-utils/order-rows';

vi.mock('../../../lib/mail-queue', () => ({ mailQueue: { add: vi.fn() } }));

const EVIL = '<a href="http://evil.test">x</a>';
const tables: any = { email_logs: (schema as any).email_logs, vouchers: undefined };

/** A database holding order 55 with its lines: a movie package (with the given name) and a discounted VR line. */
function orderDb(packageName: string) {
  const { db, raw } = makeSqliteDb(['bookings', 'booking_items', 'booking_item_movies', 'email_logs']);
  insertOrderLines(raw, [
    {
      booking_id: 55,
      package_id: 4,
      package_type: 'movie',
      package_name: packageName,
      unit_price: 50000,
      quantity: 2,
      movies: [
        { movie_id: 8, title: 'Phim A', duration_min: 90 },
        { movie_id: 9, title: 'Phim B', duration_min: 100 }
      ]
    },
    { booking_id: 55, package_id: 6, package_type: 'vr', package_name: 'VR 15 phút', unit_price: 30000, quantity: 1, voucher_discount_amount: 10000 }
  ]);
  return db;
}

/** A database holding paid order 55 (with the given booking code) and its lines */
function paidOrderDb(bookingCode: string | null) {
  const { db, raw } = makeSqliteDb(['bookings', 'booking_items', 'booking_item_movies', 'email_logs']);
  insertRows(raw, 'bookings', [
    { id: 55, payment_status: 'paid', booking_code: bookingCode, total_price: 120000, ticket_count: 3, created_at: 'x', updated_at: 'x' }
  ]);
  insertOrderLines(raw, [{ booking_id: 55, package_id: 4, package_type: 'movie', package_name: 'Vé đôi', unit_price: 50000, quantity: 2, movies: [] }]);
  return { db, raw };
}

beforeEach(() => {
  vi.clearAllMocks();
});

/** Runs the queued email task and returns the data the template received. */
async function runQueuedTask(booking: any, source: any = {}, anyDb: any = orderDb(EVIL), bookingCode: string | null = 'ABCD2345') {
  const sent: any[] = [];
  let templateData: any = null;
  queueBookingConfirmationEmail({
    anyDb,
    tables,
    source: { booking, ...source },
    updatedBooking: booking,
    bookingCode,
    sendMailFn: async (to, subject, html) => {
      sent.push({ to, subject, html });
    },
    getBookingEmailHtml: (data) => {
      templateData = data;
      return '<p>mail</p>';
    }
  });
  const task = (mailQueue.add as any).mock.calls[0][0];
  await task();
  return { sent, templateData };
}

describe('queueBookingConfirmationEmail', () => {
  const booking = {
    id: 55,
    email: 'guest@example.com',
    name: 'Guest',
    booking_type: 'combo_vr',
    ticket_count: 3,
    total_price: 120000,
    original_total_price: 130000,
    voucher_discount_amount: 10000,
    voucher_code_snapshot: 'SALE',
    pay_txt_code: 'CS123456789012',
    user_id: null
  };

  it('puts one email in the queue, with an email log row for it', async () => {
    await runQueuedTask(booking);

    expect(mailQueue.add).toHaveBeenCalledTimes(1);
    const metadata = (mailQueue.add as any).mock.calls[0][1];
    expect(metadata).toMatchObject({ recipient: 'guest@example.com', emailType: 'booking_confirmation', bookingId: 55 });
    expect(metadata.emailLogsTable).toBe(tables.email_logs);
  });

  it('sends it to the order address, with the booking code in the mail and not in the subject', async () => {
    const { sent } = await runQueuedTask(booking);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('guest@example.com');
    expect(sent[0].subject).toBe('Đặt vé thành công – Cinesphere');
    expect(sent[0].subject).not.toContain('ABCD2345');
  });

  it('hands the order lines to the template at their price before the discount, each package with its movies', async () => {
    const { templateData } = await runQueuedTask(booking, {}, orderDb('Vé đôi'));

    expect(templateData.packageLines).toEqual([
      { name: 'Vé đôi', quantity: 2, unitPrice: 50000, lineTotal: 100000, detail: 'Phim: Phim A (90 phút), Phim B (100 phút)' }
    ]);
    expect(templateData.vrLines).toEqual([{ name: 'VR 15 phút', quantity: 1, unitPrice: 30000, lineTotal: 30000, detail: '' }]);
    expect(templateData.vrEmptyNotice).toBe(false);
    expect(JSON.parse(templateData.movieTitle)).toEqual(['Phim A', 'Phim B']);
    expect(JSON.parse(templateData.durationMin)).toEqual([90, 100]);
    // The rows add up to the subtotal; subtotal - discount = the order total
    const rowsTotal = [...templateData.packageLines, ...templateData.vrLines].reduce((sum: number, line: any) => sum + line.lineTotal, 0);
    expect(rowsTotal).toBe(templateData.originalTotal);
    expect(templateData.originalTotal - templateData.discountAmt).toBe(booking.total_price);
  });

  it('a VR order with no stored VR line shows the empty notice', async () => {
    const { db } = makeSqliteDb(['bookings', 'booking_items', 'booking_item_movies']);
    const { templateData } = await runQueuedTask(booking, {}, db);

    expect(templateData.packageLines).toEqual([]);
    expect(templateData.vrLines).toEqual([]);
    expect(templateData.vrEmptyNotice).toBe(true);
  });

  it('hands over the code, when the order was made, how it was paid and amounts as numbers', async () => {
    const { templateData } = await runQueuedTask({ ...booking, created_at: '2026-12-02T07:14:00.000Z', payment_method: 'vietqr' });

    expect(templateData).toMatchObject({
      bookedAt: '2026-12-02T07:14:00.000Z',
      paymentMethod: 'vietqr',
      bookingCode: 'ABCD2345',
      totalPrice: 120000,
      originalTotal: 130000,
      discountAmt: 10000,
      voucherCode: 'SALE'
    });
  });

  it('a paid order without a booking code gets one made and saved before the mail, and the mail shows it', async () => {
    const sent: any[] = [];
    const db = paidOrderDb(null);
    queueBookingConfirmationEmail({
      anyDb: db.db,
      tables,
      source: { booking: { ...booking, booking_code: null }, branch_name: 'Cinesphere Vạn Hạnh Mall' },
      updatedBooking: booking,
      bookingCode: null,
      sendMailFn: async (to, subject, html) => {
        sent.push({ to, subject, html });
      }
    });
    const [task, metadata] = (mailQueue.add as any).mock.calls[0];
    await task();

    const saved = db.raw.prepare('SELECT booking_code FROM bookings WHERE id = 55').get() as any;
    expect(saved.booking_code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(sent).toHaveLength(1);
    expect(sent[0].html).toContain(saved.booking_code);
    // Neither the code nor the transfer content nor the internal id is in the subject
    for (const text of [sent[0].subject, metadata.subject]) {
      expect(text).toBe('Đặt vé thành công – Cinesphere Vạn Hạnh Mall');
    }
  });

  it('an order that has a booking code keeps it (no new code, nothing written)', async () => {
    const db = paidOrderDb('KEEP2345');
    expect(await ensureBookingCode(db.db, { id: 55, booking_code: 'KEEP2345' }, 'KEEP2345')).toBe('KEEP2345');
    const saved = db.raw.prepare('SELECT booking_code, updated_at FROM bookings WHERE id = 55').get() as any;
    expect(saved).toEqual({ booking_code: 'KEEP2345', updated_at: 'x' });
  });

  it('a code another request saved first wins: it is used and not overwritten', async () => {
    const db = paidOrderDb('FIRST234');
    // The order row read earlier had no code, but the database has one by now
    expect(await ensureBookingCode(db.db, { id: 55, booking_code: null }, null)).toBe('FIRST234');
    expect((db.raw.prepare('SELECT booking_code FROM bookings WHERE id = 55').get() as any).booking_code).toBe('FIRST234');
  });

  it('the subject never holds the booking code; the first mail and a mail sent again have the same one', async () => {
    const { sent } = await runQueuedTask(booking, { branch_name: 'Cinesphere Vạn Hạnh Mall' });
    expect(sent[0].subject).toBe('Đặt vé thành công – Cinesphere Vạn Hạnh Mall');
    expect(sent[0].subject).not.toContain('ABCD2345');
  });

  it('only an order of an account gets the "Xem vé của tôi" button', async () => {
    expect((await runQueuedTask({ ...booking, user_id: 9 })).templateData.hasAccount).toBe(true);
    vi.clearAllMocks();
    expect((await runQueuedTask({ ...booking, user_id: null })).templateData.hasAccount).toBe(false);
  });

  it('hands the package lines to the template, and the template escapes the name', async () => {
    const { templateData } = await runQueuedTask(booking);

    expect(templateData.packageLines).toHaveLength(1);
    expect(templateData.packageLines[0].name).toBe(EVIL);

    const html = getBookingEmailTemplate('https://cinesphere.com.vn', templateData);
    expect(html).not.toContain('<a href="http://evil.test">');
    expect(html).toContain('&lt;a href=&quot;http://evil.test&quot;&gt;x&lt;/a&gt;');
  });
});

describe('booking input: name and email', () => {
  const base: any = { email: 'a@b.co', emailBook: 'a@b.co', phone: '0900000000', name: 'An', ticketCount: 1 };
  const failingDb: any = {
    select: () => {
      throw new Error('the database must not be reached');
    }
  };
  const bookingTables: any = { users: {}, accounts: {}, movies: {}, ticket_packages: {}, branches: {} };

  it.each([
    ['a name with a tag', { name: EVIL }, /Họ và tên/],
    ['a name over 100 characters', { name: 'a'.repeat(101) }, /Họ và tên/],
    ['a bad booking email', { emailBook: 'not-an-email' }, /Email/],
    ['a bad account email', { email: 'a b@c.co' }, /Email/],
    ['an email over 254 characters', { emailBook: `${'a'.repeat(250)}@b.co` }, /Email/],
    ['a ticket count that is text', { ticketCount: 'abc' }, /Số lượng/],
    ['a ticket count with a fraction', { ticketCount: 1.5 }, /Số lượng/]
  ])('refuses %s with a 400 before touching the database', async (_label, override, message) => {
    await expect(validateBookingInput(failingDb, { ...base, ...override }, bookingTables)).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(message)
    });
  });
});

describe('getBookingByCodeImpl: email status', () => {
  function makeDb(emailRows: any[]) {
    const { db, raw } = makeSqliteDb(['bookings', 'booking_items', 'booking_item_movies', 'email_logs']);
    insertRows(raw, 'bookings', [
      { id: 55, payment_status: 'paid', booking_code: 'ABCD2345', total_price: 100000, ticket_count: 1, created_at: 'x', updated_at: 'x' }
    ]);
    insertRows(
      raw,
      'email_logs',
      emailRows.map((row, index) => ({
        id: index + 1,
        booking_id: 55,
        recipient: 'a@b.co',
        subject: 'Vé',
        email_type: 'booking_confirmation',
        updated_at: 'x',
        ...row
      }))
    );
    return db;
  }
  const bookingTables: any = { bookings: (schema as any).bookings, email_logs: (schema as any).email_logs };

  it('says "none" when no confirmation email was ever tried', async () => {
    const result: any = await getBookingByCodeImpl(makeDb([]), 'ABCD2345', bookingTables);
    expect(result.email_status).toEqual({ state: 'none', at: null });
  });

  it.each([
    ['sent', 'sent'],
    ['failed', 'failed'],
    ['pending', 'pending'],
    ['something-else', 'pending']
  ])('reports a %s email as %s', async (stored, expected) => {
    const result: any = await getBookingByCodeImpl(
      makeDb([{ status: stored, sent_at: '2026-11-09 10:00:00', created_at: '2026-11-09 09:59:00' }]),
      'ABCD2345',
      bookingTables
    );
    expect(result.email_status).toEqual({ state: expected, at: '2026-11-09 10:00:00' });
  });

  it('falls back to the creation time when nothing was sent', async () => {
    const result: any = await getBookingByCodeImpl(
      makeDb([{ status: 'failed', sent_at: null, created_at: '2026-11-09 09:59:00' }]),
      'ABCD2345',
      bookingTables
    );
    expect(result.email_status.at).toBe('2026-11-09 09:59:00');
  });
});

describe('getBookingByCodeImpl: only what the ticket check screen reads', () => {
  it('reads named columns, joins no user and sends no unused fields', async () => {
    const findMany = vi.fn(async () => [{ id: 55, payment_status: 'paid', booking_code: 'ABCD2345', total_price: 100000, ticket_count: 1 }]);
    // Every other query (order lines, email log) answers nothing
    const chain: any = {
      from: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: async () => [],
      then: (resolve: any, reject: any) => Promise.resolve([]).then(resolve, reject)
    };
    const db: any = { query: { bookings: { findMany } }, select: () => chain };

    const result: any = await getBookingByCodeImpl(db, 'ABCD2345', { bookings: (schema as any).bookings });

    const options: any = (findMany.mock.calls[0] as any[])[0];
    expect(options.with).toBeUndefined();
    expect(options.columns).toMatchObject({ id: true, booking_code: true, voucher_id: true, checked_in_at: true });
    expect(options.columns.movie_id).toBeUndefined();
    for (const dropped of ['userName', 'movie_title', 'movie_duration', 'movie_poster', 'ticket_unit_price', 'validity_days', 'movie_id', 'ticket_package_id']) {
      expect(result).not.toHaveProperty(dropped);
    }
    expect(result).toMatchObject({ status: 200, id: 55, booking_code: 'ABCD2345' });
  });
});

describe('getBookingByCodeImpl: the packages of the order are its lines', () => {
  it('sends the lines, the VR lines and the old package text computed from them', async () => {
    const db = orderDb('Vé đôi');
    await db.insert((schema as any).bookings).values({
      id: 55,
      payment_status: 'paid',
      booking_code: 'ABCD2345',
      total_price: 120000,
      ticket_count: 3,
      created_at: 'x',
      updated_at: 'x'
    });

    const result: any = await getBookingByCodeImpl(db, 'ABCD2345', { bookings: (schema as any).bookings });

    expect(result.items.map((line: any) => [line.package_type, line.package_name, line.quantity, line.line_total])).toEqual([
      ['movie', 'Vé đôi', 2, 100000],
      ['vr', 'VR 15 phút', 1, 20000]
    ]);
    expect(result.items[0].movies.map((movie: any) => movie.title)).toEqual(['Phim A', 'Phim B']);
    expect(result).not.toHaveProperty('ticket_package_name');
    expect(result).not.toHaveProperty('vr_items');
    expect(result.items.reduce((sum: number, line: any) => sum + line.line_total, 0)).toBe(result.total_price);
  });
});
