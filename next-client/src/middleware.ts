import { NextResponse, type NextRequest } from 'next/server';
import { MAINTENANCE_PAGE, isPagePath, siteClosedForMaintenance } from './lib/maintenance-check';

/*
 * Maintenance mode before the page is sent (C11b): while the API says the customer site is closed, any page address is
 * answered with the maintenance page (rewritten: the address bar keeps the address the customer opened, so the
 * payment page still gets its note and a reload returns to it once the site is open). It runs before the pages and
 * their cached copies. The client gate (components/MaintenanceGate.tsx) still handles a site that closes while a page
 * is already open.
 *
 * Cloudflare Pages answers a rewrite with 200 whatever status it was given (seen on preview 03/12/2026): a search
 * engine would read "200 + noindex" and drop the page. So a full page load gets the maintenance page's HTML fetched
 * here and sent with a real 503 ("come back later", the page stays indexed). Next's in-app navigation (RSC requests)
 * still gets the rewrite, which it needs to render the page; a failed fetch also falls back to the rewrite.
 */

// The API this build talks to (next.config.mjs sets it for local, preview and live builds)
const API_BASE = process.env.NEXT_PUBLIC_API_URL || '';

/** Headers of every maintenance answer: try again in a minute, never cache, never index this copy */
const MAINTENANCE_HEADERS = {
  'Retry-After': '60',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex'
};

/** Next's in-app navigation asks for the page as RSC data, not HTML */
function isRscRequest(request: NextRequest): boolean {
  return request.headers.get('rsc') === '1' || request.nextUrl.searchParams.has('_rsc');
}

/** The maintenance page's HTML with a real 503, or null when it cannot be fetched */
async function maintenanceHtml(maintenanceUrl: URL): Promise<NextResponse | null> {
  try {
    const page = await fetch(maintenanceUrl.toString(), { headers: { Accept: 'text/html' } });
    if (!page.ok) return null;
    return new NextResponse(page.body, {
      status: 503,
      headers: { ...MAINTENANCE_HEADERS, 'Content-Type': page.headers.get('Content-Type') || 'text/html; charset=utf-8' }
    });
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!API_BASE || !isPagePath(pathname)) return NextResponse.next();
  if (!(await siteClosedForMaintenance(API_BASE))) return NextResponse.next();

  const maintenanceUrl = request.nextUrl.clone();
  maintenanceUrl.pathname = MAINTENANCE_PAGE;
  maintenanceUrl.search = '';
  if (!isRscRequest(request)) {
    const html = await maintenanceHtml(maintenanceUrl);
    if (html) return html;
  }
  return NextResponse.rewrite(maintenanceUrl, { status: 503, headers: MAINTENANCE_HEADERS });
}

export const config = {
  // Pages only: not Next's files, not the local API proxy, not files with an extension, not the maintenance page
  matcher: ['/((?!_next/|api/|maintenance|.*\\..*).*)']
};
