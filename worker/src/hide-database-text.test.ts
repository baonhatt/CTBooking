import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { hideDatabaseText, withoutDatabaseText } from './hide-database-text';

// Routes answer errors with err.message; when that message is drizzle's SQL, the reply must not carry it.

const SQL_MESSAGE =
  'Failed query: insert into "vouchers" ("id", "code", "name") values (null, ?, ?) returning "id"\nparams: GIAM10,Giam 10';

function makeApp() {
  const app = new Hono();
  app.use('*', hideDatabaseText);
  app.post('/sql-500', (c) => c.json({ status: 'error', message: SQL_MESSAGE }, 500));
  app.post('/sql-400', (c) =>
    c.json({ status: 'error', message: 'D1_ERROR: NOT NULL constraint failed: vouchers.name' }, 400)
  );
  app.post('/plain-400', (c) =>
    c.json({ status: 'error', message: 'Mã voucher "GIAM10" đã tồn tại, vui lòng chọn mã khác' }, 400)
  );
  app.get('/ok', (c) => c.json({ items: [{ note: 'insert into "x" is just text in a 200' }] }));
  app.get('/thrown', () => {
    throw Object.assign(new Error(SQL_MESSAGE), { cause: new Error('UNIQUE constraint failed: vouchers.code') });
  });
  app.onError((err, c) => c.json({ status: 'error', message: err.message }, 500));
  return app;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('hideDatabaseText', () => {
  it('replaces SQL in a 500 reply by the generic message, keeping the status', async () => {
    const res = await makeApp().request('/sql-500', { method: 'POST' });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ status: 'error', message: 'Hệ thống đang bận, vui lòng thử lại sau ít phút.' });
  });

  it('does the same for a 4xx reply that carries a driver message', async () => {
    const res = await makeApp().request('/sql-400', { method: 'POST' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Hệ thống đang bận, vui lòng thử lại sau ít phút.');
  });

  it('on /api/admin/* the generic message is the staff one', async () => {
    const app = new Hono();
    app.use('*', hideDatabaseText);
    app.post('/api/admin/vouchers', (c) => c.json({ status: 'error', message: SQL_MESSAGE }, 500));
    const res = await app.request('/api/admin/vouchers', { method: 'POST' });
    expect(await res.json()).toEqual({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' });
  });

  it('covers an error thrown to onError as well', async () => {
    const res = await makeApp().request('/thrown');
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/insert into|Failed query/);
  });

  it('leaves a plain error message and successful replies untouched', async () => {
    const plain = await makeApp().request('/plain-400', { method: 'POST' });
    expect((await plain.json()).message).toBe('Mã voucher "GIAM10" đã tồn tại, vui lòng chọn mã khác');
    const ok = await makeApp().request('/ok');
    expect((await ok.json()).items[0].note).toContain('insert into');
  });

  it('writes the original reply to the log', async () => {
    await makeApp().request('/sql-500', { method: 'POST' });
    expect((console.error as any).mock.calls.some((call: any[]) => String(call[0]).includes('Failed query'))).toBe(
      true
    );
  });
});

describe('withoutDatabaseText: only the database text goes', () => {
  it('keeps the other keys of the body (success, code, ids)', () => {
    const body = JSON.stringify({ success: false, code: 'save_failed', id: 7, message: SQL_MESSAGE });
    expect(withoutDatabaseText(body)).toEqual({ success: false, code: 'save_failed', id: 7, message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' });
  });

  it('catches bare D1 errors and "no such column / table"', () => {
    for (const message of [
      'D1_TYPE_ERROR: Type undefined not supported for value undefined',
      'D1_EXEC_ERROR: Error in line 1',
      'no such column: all_branches',
      'no such table: booking_items'
    ]) {
      expect(withoutDatabaseText(JSON.stringify({ status: 'error', message }))).toEqual({
        status: 'error',
        message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.'
      });
    }
  });

  it('finds SQL whose quotes are escaped in the raw JSON text', () => {
    const body = JSON.stringify({ status: 'error', message: 'select "id", "code" from "vouchers" where "id" = ?' });
    expect(withoutDatabaseText(body)?.message).toBe('Máy chủ đang gặp lỗi, vui lòng thử lại sau.');
  });

  it('drops a nested value carrying database text (a stack on localhost), keeps clean nested values', () => {
    const body = JSON.stringify({ status: 'error', message: 'x', stack: { lines: ['at D1_ERROR'] }, plan: { version: 'v1' } });
    expect(withoutDatabaseText(body)).toEqual({ status: 'error', message: 'x', plan: { version: 'v1' } });
  });

  it('a body without database text is left as it is (null), and a non-JSON body with it becomes the generic body', () => {
    expect(withoutDatabaseText(JSON.stringify({ status: 'error', message: 'Không tìm thấy vé' }))).toBeNull();
    expect(withoutDatabaseText('D1_ERROR: broken')).toEqual({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' });
    expect(withoutDatabaseText('"Failed query: x"')).toEqual({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' });
  });
});
