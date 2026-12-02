import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// The middleware (C11b): while the API says the site is closed, a page address is rewritten to /maintenance with a
// 503; files and an open site pass untouched.

vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://api.example.com');

let siteClosed = false;
vi.stubGlobal(
  'fetch',
  vi.fn(async () => new Response(JSON.stringify({ site: siteClosed, admin: false }), { status: 200 }))
);

const { middleware } = await import('./middleware');
const { forgetMaintenanceAnswer } = await import('./lib/maintenance-check');

const open = (path: string) => middleware(new NextRequest(`https://cinesphere.com.vn${path}`));

beforeEach(() => forgetMaintenanceAnswer());

describe('maintenance middleware', () => {
  it('site closed: a page is rewritten to /maintenance with 503, Retry-After and noindex', async () => {
    siteClosed = true;
    const response = await open('/qr-payment?x=1');

    expect(response.status).toBe(503);
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://cinesphere.com.vn/maintenance');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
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
