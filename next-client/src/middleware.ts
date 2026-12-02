import { NextResponse, type NextRequest } from 'next/server';
import { MAINTENANCE_PAGE, isPagePath, siteClosedForMaintenance } from './lib/maintenance-check';

/*
 * Maintenance mode before the page is sent (C11b): while the API says the customer site is closed, any page address is
 * answered with the maintenance page (rewritten: the address bar keeps the address the customer opened, so the
 * payment page still gets its note and a reload returns to it once the site is open). It runs before the pages and
 * their cached copies. The client gate (components/MaintenanceGate.tsx) still handles a site that closes while a page
 * is already open.
 */

// The API this build talks to (next.config.mjs sets it for local, preview and live builds)
const API_BASE = process.env.NEXT_PUBLIC_API_URL || '';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!API_BASE || !isPagePath(pathname)) return NextResponse.next();
  if (!(await siteClosedForMaintenance(API_BASE))) return NextResponse.next();

  const maintenanceUrl = request.nextUrl.clone();
  maintenanceUrl.pathname = MAINTENANCE_PAGE;
  maintenanceUrl.search = '';
  return NextResponse.rewrite(maintenanceUrl, {
    status: 503,
    headers: {
      'Retry-After': '60',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex'
    }
  });
}

export const config = {
  // Pages only: not Next's files, not the local API proxy, not files with an extension, not the maintenance page
  matcher: ['/((?!_next/|api/|maintenance|.*\\..*).*)']
};
