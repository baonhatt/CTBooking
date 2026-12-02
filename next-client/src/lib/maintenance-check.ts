/*
 * The server-side maintenance check of the customer site (C11b), used by src/middleware.ts before any page is sent:
 * while the API says the site is closed, every page address shows the maintenance page from the first paint (no
 * normal layout first). Kept apart from the middleware so it can be tested without Next.
 *
 * An API that does not answer in time, fails, or says something unexpected never closes the site: the customer goes on
 * as usual (the pages show their own errors, and the client gate still catches a "maintenance" reply).
 *
 * In this file, in order: constants, which paths are checked, asking the API (with a short memory).
 */

// ==================== CONSTANTS ====================

/** How long one answer of the API is reused by this isolate (each page view does not ask again) */
export const MAINTENANCE_CACHE_MS = 15 * 1000;

/** How long the check may wait for the API before the page is served as usual */
export const MAINTENANCE_CHECK_TIMEOUT_MS = 1500;

/** The page shown instead (its address stays in the address bar) */
export const MAINTENANCE_PAGE = '/maintenance';

// ==================== WHICH PATHS ====================

/**
 * True for a page address the check looks at: not the maintenance page itself, not Next's own files, not the local API
 * proxy, not a file (an address with a dot in its last part: images, favicon, robots.txt, sitemap.xml).
 */
export function isPagePath(pathname: string): boolean {
  if (pathname === MAINTENANCE_PAGE || pathname.startsWith(`${MAINTENANCE_PAGE}/`)) return false;
  if (pathname.startsWith('/_next/') || pathname.startsWith('/api/')) return false;
  const lastPart = pathname.split('/').pop() || '';
  return !lastPart.includes('.');
}

// ==================== ASKING THE API ====================

type Remembered = { closed: boolean; at: number };
let remembered: Remembered | null = null;

/** Forgets the remembered answer (tests) */
export function forgetMaintenanceAnswer() {
  remembered = null;
}

/**
 * Whether the customer site is under maintenance, from GET <api>/api/maintenance. The answer (also "open" after a
 * failure) is reused for MAINTENANCE_CACHE_MS, so a broken API costs at most one short wait per 15 seconds.
 */
export async function siteClosedForMaintenance(
  apiBase: string,
  options: { fetchImpl?: typeof fetch; now?: number } = {}
): Promise<boolean> {
  const now = options.now ?? Date.now();
  if (remembered && now - remembered.at < MAINTENANCE_CACHE_MS) return remembered.closed;

  let closed = false;
  try {
    const response = await (options.fetchImpl ?? fetch)(`${apiBase}/api/maintenance`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(MAINTENANCE_CHECK_TIMEOUT_MS)
    });
    if (response.ok) {
      const state = await response.json();
      closed = state?.site === true;
    }
  } catch {
    // No answer in time, network error, bad JSON: the site stays open
  }
  remembered = { closed, at: now };
  return closed;
}
