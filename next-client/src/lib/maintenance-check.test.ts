import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  MAINTENANCE_CACHE_MS,
  forgetMaintenanceAnswer,
  isPagePath,
  siteClosedForMaintenance
} from './maintenance-check';

// The server-side maintenance check (C11b): which addresses it looks at, and how it asks the API.

const API = 'https://api.example.com';
const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => forgetMaintenanceAnswer());

describe('which addresses are pages', () => {
  it('pages yes; the maintenance page, Next files, the API proxy and files no', () => {
    for (const path of ['/', '/booking', '/qr-payment', '/bai-viet/tin-moi', '/account']) expect(isPagePath(path)).toBe(true);
    for (const path of ['/maintenance', '/_next/static/chunks/main.js', '/api/posts', '/favicon.ico', '/robots.txt', '/sitemap.xml', '/logo.svg', '/uploads/a.webp']) {
      expect(isPagePath(path)).toBe(false);
    }
  });
});

describe('asking the API', () => {
  it('closed only when the API says site: true', async () => {
    expect(await siteClosedForMaintenance(API, { fetchImpl: reply({ site: true, admin: false }) as any, now: 0 })).toBe(true);
    forgetMaintenanceAnswer();
    expect(await siteClosedForMaintenance(API, { fetchImpl: reply({ site: false, admin: true }) as any, now: 0 })).toBe(false);
  });

  it('an API that fails, answers an error or cannot be reached keeps the site open', async () => {
    expect(await siteClosedForMaintenance(API, { fetchImpl: reply({ site: true }, 500) as any, now: 0 })).toBe(false);
    forgetMaintenanceAnswer();
    const unreachable = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await siteClosedForMaintenance(API, { fetchImpl: unreachable as any, now: 0 })).toBe(false);
  });

  it('asks once per 15 seconds: the answer is reused, then asked again', async () => {
    const fetchImpl = reply({ site: true });
    await siteClosedForMaintenance(API, { fetchImpl: fetchImpl as any, now: 1000 });
    await siteClosedForMaintenance(API, { fetchImpl: fetchImpl as any, now: 1000 + MAINTENANCE_CACHE_MS - 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(`${API}/api/maintenance`, expect.objectContaining({ cache: 'no-store' }));

    await siteClosedForMaintenance(API, { fetchImpl: fetchImpl as any, now: 1000 + MAINTENANCE_CACHE_MS });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
