import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// The middleware (C11b): while the API says the site is closed, a page address answers the maintenance page with a
// 503 (its HTML fetched, since Cloudflare Pages turns a rewrite into 200); files and an open site pass untouched.

vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.example.com');

let siteClosed = false;
let maintenancePageStatus = 200;
const MAINTENANCE_HTML = '<html><body>Cinesphere đang bảo trì</body></html>';
vi.stubGlobal(
  'fetch',
  vi.fn(async (input: string) => {
    // the maintenance page itself (the API's /api/maintenance answers the JSON below)
    if (String(input) === 'https://cinesphere.com.vn/maintenance') {
      return new Response(MAINTENANCE_HTML, {
        status: maintenancePageStatus,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    return new Response(JSON.stringify({ site: siteClosed, admin: false }), { status: 200 });
  })
);

const { middleware } = await import('./middleware');
const { forgetMaintenanceAnswer } = await import('./lib/maintenance-check');

const open = (path: string, headers: Record<string, string> = {}) =>
  middleware(new NextRequest(`https://cinesphere.com.vn${path}`, { headers }));

beforeEach(() => {
  forgetMaintenanceAnswer();
  maintenancePageStatus = 200;
});

describe('maintenance middleware', () => {
  it('site closed: a page load gets the maintenance HTML with a real 503, Retry-After and noindex', async () => {
    siteClosed = true;
    const response = await open('/qr-payment?x=1');

    expect(response.status).toBe(503);
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(await response.text()).toBe(MAINTENANCE_HTML);
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('site closed: in-app navigation (RSC) is rewritten to /maintenance with 503', async () => {
    siteClosed = true;
    const response = await open('/booking', { RSC: '1' });
    expect(response.status).toBe(503);
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://cinesphere.com.vn/maintenance');
  });

  it('site closed: the maintenance page cannot be fetched, so the rewrite is used', async () => {
    siteClosed = true;
    maintenancePageStatus = 500;
    const response = await open('/booking');
    expect(response.status).toBe(503);
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://cinesphere.com.vn/maintenance');
  });

  it('site closed: a file is served as usual', async () => {
    siteClosed = true;
    const response = await open('/logo.svg');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('site open: pages pass untouched', async () => {
    siteClosed = false;
    const response = await open('/booking');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });
});
