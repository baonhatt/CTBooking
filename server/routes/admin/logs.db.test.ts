import { describe, it, expect } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { insertOrderLines } from '../../test-utils/order-rows';
import { getEmailLogsImpl } from './email-logs';
import { getUserByIdImpl, getUsersImpl } from './users';

// Email logs and the customer detail on a real in-memory SQLite database.

describe('email logs', () => {
  it('caps the limit at 100', async () => {
    const { db, raw } = makeSqliteDb(['email_logs', 'users', 'bookings']);
    const rows = Array.from({ length: 120 }, (_, index) => ({
      id: index + 1,
      recipient: 'k' + index + '@example.com',
      subject: 'Vé',
      email_type: 'booking_confirmation',
      status: 'sent',
      created_at: '2026-11-01',
      updated_at: '2026-11-01'
    }));
    insertRows(raw, 'email_logs', rows);

    const result: any = await getEmailLogsImpl(db, { email_logs: schema.email_logs, users: schema.users, bookings: schema.bookings }, { limit: 100000 });

    expect(result.data).toHaveLength(100);
    expect(result.pagination).toMatchObject({ limit: 100, total: 120, totalPages: 2 });
  });
});

describe('customer detail', () => {
  it('reads named columns and keeps the same answer', async () => {
    const { db, raw } = makeSqliteDb(['users', 'accounts', 'bookings', 'booking_items', 'booking_item_movies', 'movies', 'ticket_packages', 'auditLogs']);
    insertRows(raw, 'users', [{ id: 3, fullname: 'An', phone: '0900', created_at: '2026-01-01', updated_at: '2026-01-02' }]);
    insertRows(raw, 'accounts', [{ id: 1, user_id: 3, email: 'an@example.com', password: 'secret-hash', login_type: 'email', is_active: 1, created_at: '2026-01-01' }]);
    insertRows(raw, 'movies', [{ id: 8, title: 'Phim A' }]);
    insertRows(raw, 'bookings', [
      { id: 50, user_id: 3, booking_code: 'ABCD2345', pay_txt_code: 'CS501', ticket_count: 3, total_price: 200000, payment_method: 'vietqr', payment_status: 'paid', created_at: '2026-02-01' }
    ]);
    // The movies and packages of the order are its lines, as bought
    insertOrderLines(raw, [
      {
        booking_id: 50,
        package_id: 4,
        package_name: 'Vé đôi',
        unit_price: 80000,
        quantity: 2,
        movies: [
          { movie_id: 8, title: 'Phim A' },
          { movie_id: 9, title: 'Phim B' }
        ]
      },
      { booking_id: 50, package_id: 5, package_type: 'vr', package_name: 'VR 1', unit_price: 40000, quantity: 1 }
    ]);
    insertRows(raw, 'auditLogs', [{ id: 1, staff_fullname: 'Staff A', action: 'update', entity_type: 'user', entity_id: 3, created_at: '2026-02-02' }]);

    const detail: any = await getUserByIdImpl(
      db,
      { users: schema.users, bookings: schema.bookings, movies: schema.movies, ticket_packages: schema.ticket_packages, auditLogs: schema.auditLogs },
      3
    );

    expect(detail).toMatchObject({
      id: 3,
      fullname: 'An',
      email: 'an@example.com',
      is_active: true,
      login_type: 'email',
      total_bookings: 1,
      paid_bookings: 1,
      total_spent: 200000,
      updated_by_staff_name: 'Staff A'
    });
    // The packages and movies of each recent order are its lines
    expect(detail.recent_bookings[0].items.map((line: any) => line.package_name)).toEqual(['Vé đôi', 'VR 1']);
    expect(detail.recent_bookings).toEqual([
      {
        id: 50,
        booking_code: 'ABCD2345',
        pay_txt_code: 'CS501',
        items: expect.any(Array),
        ticket_count: 3,
        total_price: 200000,
        payment_method: 'vietqr',
        payment_status: 'paid',
        created_at: '2026-02-01'
      }
    ]);
    expect(JSON.stringify(detail)).not.toContain('secret-hash');
  });
});

describe('customer list', () => {
  it('gives each customer the money of their paid orders only (total_spent)', async () => {
    const { db, raw } = makeSqliteDb(['users', 'accounts', 'bookings']);
    insertRows(raw, 'users', [
      { id: 3, fullname: 'An', created_at: '2026-01-02', updated_at: '2026-01-02' },
      { id: 4, fullname: 'Bình', created_at: '2026-01-01', updated_at: '2026-01-01' }
    ]);
    insertRows(raw, 'accounts', [
      { id: 1, user_id: 3, email: 'an@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-02' },
      { id: 2, user_id: 4, email: 'binh@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-01' }
    ]);
    insertRows(raw, 'bookings', [
      { id: 50, user_id: 3, total_price: 200000, payment_status: 'paid', created_at: '2026-02-01' },
      { id: 51, user_id: 3, total_price: 80000, payment_status: 'paid', created_at: '2026-02-02' },
      // not paid: counted as an order, not as money spent
      { id: 52, user_id: 3, total_price: 500000, payment_status: 'pending', created_at: '2026-02-03' },
      { id: 53, user_id: 3, total_price: 90000, payment_status: 'cancelled', created_at: '2026-02-04' }
    ]);

    const result: any = await getUsersImpl(
      db,
      { users: schema.users, accounts: schema.accounts, bookings: schema.bookings },
      { page: 1, pageSize: 20, q: '' }
    );
    const byId = Object.fromEntries(result.items.map((row: any) => [row.id, row]));

    expect(byId[3]).toMatchObject({ total_bookings: 4, total_spent: 280000 });
    // a customer with no order reads 0, not null
    expect(byId[4]).toMatchObject({ total_bookings: 0, total_spent: 0 });
  });

  it('sorts by money spent and keeps only customers who ordered (or never did)', async () => {
    const { db, raw } = makeSqliteDb(['users', 'accounts', 'bookings']);
    insertRows(raw, 'users', [
      { id: 3, fullname: 'An', phone: '0901', created_at: '2026-01-02', updated_at: '2026-01-02' },
      { id: 4, fullname: 'Binh', phone: '0902', created_at: '2026-01-01', updated_at: '2026-01-01' },
      { id: 5, fullname: 'Chi', phone: '0903', created_at: '2026-01-03', updated_at: '2026-01-03' },
      { id: 6, fullname: 'Dung', phone: '0904', created_at: '2026-01-04', updated_at: '2026-01-04' }
    ]);
    insertRows(raw, 'accounts', [
      { id: 1, user_id: 3, email: 'an@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-02' },
      { id: 2, user_id: 4, email: 'binh@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-01' },
      { id: 3, user_id: 5, email: 'chi@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-03' },
      { id: 4, user_id: 6, email: 'dung@example.com', login_type: 'email', is_active: 1, created_at: '2026-01-04' }
    ]);
    insertRows(raw, 'bookings', [
      { id: 60, user_id: 3, total_price: 100000, payment_status: 'paid', created_at: '2026-02-01' },
      { id: 61, user_id: 4, total_price: 300000, payment_status: 'paid', created_at: '2026-02-02' },
      // never paid: still an order, as in the "Lượt đặt" column (the filter reads "Có đơn (kể cả chưa thanh toán)")
      { id: 62, user_id: 6, total_price: 90000, payment_status: 'cancelled', created_at: '2026-02-03' }
    ]);
    const tablesArg = { users: schema.users, accounts: schema.accounts, bookings: schema.bookings };

    const bySpent: any = await getUsersImpl(db, tablesArg, { page: 1, pageSize: 20, q: '', sort: 'total_spent', dir: 'desc' });
    expect(bySpent.items.map((row: any) => row.id).slice(0, 2)).toEqual([4, 3]);

    const ordered: any = await getUsersImpl(db, tablesArg, { page: 1, pageSize: 20, q: '', has_bookings: 'yes' });
    expect(ordered.items.map((row: any) => row.id).sort()).toEqual([3, 4, 6]);
    expect(ordered.total).toBe(3);

    const never: any = await getUsersImpl(db, tablesArg, { page: 1, pageSize: 20, q: '', has_bookings: 'no' });
    expect(never.items.map((row: any) => row.id)).toEqual([5]);
    expect(never.total).toBe(1);
  });
});
