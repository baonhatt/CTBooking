import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { hideDatabaseText } from './hide-database-text';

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
    expect(await res.json()).toEqual({ status: 'error', message: 'Lỗi máy chủ nội bộ' });
  });

  it('does the same for a 4xx reply that carries a driver message', async () => {
    const res = await makeApp().request('/sql-400', { method: 'POST' });
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Lỗi máy chủ nội bộ');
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
