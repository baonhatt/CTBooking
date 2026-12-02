import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import worker from './index';
import { MAINTENANCE_MESSAGE, closedByMaintenance, maintenanceGate, maintenanceState, maintenanceStatus } from './maintenance';

// Maintenance mode (C11): MAINTENANCE_SITE closes the customer API, MAINTENANCE_ADMIN the admin API, with a 503
// "maintenance" reply; the bank webhooks and GET /api/maintenance always answer.

/** The gate in front of three stand-in routes, as in worker/src/index.ts */
function makeApp() {
  const app = new Hono<any>();
  app.get('/api/maintenance', maintenanceStatus);
  app.use('*', maintenanceGate);
  app.get('/api/posts', (c) => c.json({ ok: 'site' }));
  app.get('/api/admin/movies', (c) => c.json({ ok: 'admin' }));
  app.post('/api/webhooks/sepay', (c) => c.json({ ok: 'webhook' }));
  app.get('/uploads/a.jpg', (c) => c.text('file'));
  return app;
}
const env = (site: string, admin: string) => ({ MAINTENANCE_SITE: site, MAINTENANCE_ADMIN: admin });
const call = (path: string, environment: any, method = 'GET') => makeApp().request(path, { method }, environment);

describe('maintenance state', () => {
  it('"1" or "true" switches a part on; "0", empty or missing is off', () => {
    expect(maintenanceState(env('1', '0'))).toEqual({ site: true, admin: false });
    expect(maintenanceState(env(' TRUE ', '1'))).toEqual({ site: true, admin: true });
    expect(maintenanceState({})).toEqual({ site: false, admin: false });
    expect(maintenanceState(undefined)).toEqual({ site: false, admin: false });
  });

  it('closes only the API part that is on; the status route, webhooks and files never', () => {
    const siteOnly = { site: true, admin: false };
    expect(closedByMaintenance('/api/posts', siteOnly)).toBe(true);
    expect(closedByMaintenance('/api/admin/movies', siteOnly)).toBe(false);
    expect(closedByMaintenance('/api/maintenance', { site: true, admin: true })).toBe(false);
    expect(closedByMaintenance('/api/webhooks/sepay', { site: true, admin: true })).toBe(false);
    expect(closedByMaintenance('/uploads/a.jpg', { site: true, admin: true })).toBe(false);
  });
});

describe('maintenance gate', () => {
  it('customer site on: customer API 503 with the message, admin API and webhooks work', async () => {
    const closed = await call('/api/posts', env('1', '0'));
    expect(closed.status).toBe(503);
    expect(await closed.json()).toEqual({ status: 'maintenance', message: MAINTENANCE_MESSAGE });
    expect(closed.headers.get('Retry-After')).toBe('60');

    expect((await call('/api/admin/movies', env('1', '0'))).status).toBe(200);
    expect(await (await call('/api/webhooks/sepay', env('1', '1'), 'POST')).json()).toEqual({ ok: 'webhook' });
    expect((await call('/uploads/a.jpg', env('1', '1'))).status).toBe(200);
  });

  it('a percent-encoded path is closed too (the router decodes it to the same route)', async () => {
    expect((await call('/api/%61dmin/movies', env('0', '1'))).status).toBe(503);
    expect((await call('/%61pi/posts', env('1', '0'))).status).toBe(503);
    expect((await call('/api/%70osts', env('1', '0'))).status).toBe(503);
  });

  it('admin on: admin API 503, customer API works', async () => {
    expect((await call('/api/admin/movies', env('0', '1'))).status).toBe(503);
    expect((await call('/api/posts', env('0', '1'))).status).toBe(200);
  });

  it('both off: everything answers as usual', async () => {
    expect((await call('/api/posts', env('0', '0'))).status).toBe(200);
    expect((await call('/api/admin/movies', {})).status).toBe(200);
  });

  it('GET /api/maintenance tells the state and nothing else, never cached', async () => {
    const response = await call('/api/maintenance', env('1', '0'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ site: true, admin: false });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('the Worker entry (index.ts) uses the gate', () => {
  const executionContext: any = { waitUntil: () => undefined, passThroughOnException: () => undefined };
  const request = (path: string, environment: any) =>
    worker.fetch(new Request(`https://api.example.com${path}`, { headers: { Origin: 'https://cinesphere.com.vn' } }), environment, executionContext);

  it('answers the customer API with 503 before any database access, and the status route stays open', async () => {
    const closed = await request('/api/posts', env('1', '0'));
    expect(closed.status).toBe(503);
    expect(((await closed.json()) as any).status).toBe('maintenance');

    const status = await request('/api/maintenance', env('1', '1'));
    expect(await status.json()).toEqual({ site: true, admin: true });
  });

  it('closes the admin API (also its sign-in) when MAINTENANCE_ADMIN is on', async () => {
    expect((await request('/api/admin/auth/me', env('0', '1'))).status).toBe(503);
  });

  it('a percent-encoded path cannot pass the gate of the real Worker', async () => {
    expect((await request('/api/%61dmin/users', env('0', '1'))).status).toBe(503);
    expect((await request('/%61pi/bookings/1', env('1', '0'))).status).toBe(503);
  });
});
