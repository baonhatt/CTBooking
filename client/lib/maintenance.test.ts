import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getAdminMaintenance,
  isMaintenanceResponse,
  setAdminMaintenance,
  subscribeAdminMaintenance,
  fetchAdminMaintenance
} from './maintenance';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  setAdminMaintenance(false);
  vi.unstubAllGlobals();
});

describe('isMaintenanceResponse', () => {
  it('a 503 maintenance from the admin API counts, and the body can still be read', async () => {
    const response = json(503, { status: 'maintenance', message: 'Đang bảo trì' });
    expect(await isMaintenanceResponse('/api/admin/movies', response)).toEqual({ message: 'Đang bảo trì' });
    expect(((await response.json()) as any).status).toBe('maintenance');
  });

  it('other answers do not count', async () => {
    expect(await isMaintenanceResponse('/api/admin/movies', json(503, { status: 'error' }))).toBeNull();
    expect(await isMaintenanceResponse('/api/admin/movies', json(500, { status: 'maintenance' }))).toBeNull();
    expect(await isMaintenanceResponse('/api/movies', json(503, { status: 'maintenance' }))).toBeNull();
    expect(await isMaintenanceResponse('/api/admin/movies', new Response('Service Unavailable', { status: 503 }))).toBeNull();
  });
});

describe('maintenance flag', () => {
  it('tells its listeners when it changes, not when it is set to the same value', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAdminMaintenance(listener);
    setAdminMaintenance(true, 'x');
    setAdminMaintenance(true, 'x');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getAdminMaintenance()).toEqual({ on: true, message: 'x' });
    unsubscribe();
  });
});

describe('fetchAdminMaintenance', () => {
  it('reads admin from GET /api/maintenance; a failed or missing route gives null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { site: false, admin: true })));
    expect(await fetchAdminMaintenance()).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => json(404, { status: 'error' })));
    expect(await fetchAdminMaintenance()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await fetchAdminMaintenance()).toBeNull();
  });
});
