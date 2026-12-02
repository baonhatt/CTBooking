import type { Context, Next } from 'hono';

/*
 * Maintenance mode (C11, user decision of 02/12/2026). Two Worker variables, "1" = on:
 *   MAINTENANCE_SITE   the customer API (every /api/* outside /api/admin/*)
 *   MAINTENANCE_ADMIN  the admin API (/api/admin/*)
 * They live on the Worker so a change applies at once, with no new build of the sites. While a part is on, its API
 * answers 503 { status: 'maintenance', message }; the sites read GET /api/maintenance and that 503 to show their
 * maintenance page.
 * Always served: GET /api/maintenance itself, the bank webhooks (/api/webhooks/*: SePay keeps recording money) and the
 * scheduled job (it is not a request, so it never passes this gate). Files under /uploads are not API calls either.
 *
 * In this file, in order: the state, the gate, the status route.
 */

export const MAINTENANCE_MESSAGE = 'Hệ thống đang bảo trì, vui lòng quay lại sau ít phút.';

/** How long a browser should wait before asking again (seconds, the Retry-After header) */
const RETRY_AFTER_SECONDS = 60;

const STATUS_PATH = '/api/maintenance';
const ALWAYS_SERVED_PREFIXES = ['/api/webhooks/'];

// ==================== STATE ====================

/** "1" (or "true") switches a part on; anything else, or no variable, is off */
const isOn = (value: unknown) => ['1', 'true'].includes(String(value ?? '').trim().toLowerCase());

/** Which parts are under maintenance, from the Worker variables */
export function maintenanceState(env: any): { site: boolean; admin: boolean } {
  return { site: isOn(env?.MAINTENANCE_SITE), admin: isOn(env?.MAINTENANCE_ADMIN) };
}

// ==================== GATE ====================

/** Whether a request path is closed by the current state (null = not an API path the gate looks at) */
export function closedByMaintenance(path: string, state: { site: boolean; admin: boolean }): boolean {
  if (!path.startsWith('/api/')) return false;
  if (path === STATUS_PATH || ALWAYS_SERVED_PREFIXES.some((prefix) => path.startsWith(prefix))) return false;
  return path.startsWith('/api/admin/') || path === '/api/admin' ? state.admin : state.site;
}

/**
 * Answers 503 for the API part under maintenance; every other request goes on. The path is the decoded one the router
 * matches (c.req.path): the raw URL would let "/api/%61dmin/..." or "/%61pi/..." pass the gate and still reach a route.
 */
export async function maintenanceGate(c: Context, next: Next) {
  const path = c.req.path;
  if (!closedByMaintenance(path, maintenanceState(c.env))) return next();
  c.header('Retry-After', String(RETRY_AFTER_SECONDS));
  c.header('Cache-Control', 'no-store');
  return c.json({ status: 'maintenance', message: MAINTENANCE_MESSAGE }, 503);
}

// ==================== STATUS ROUTE ====================

/** GET /api/maintenance: { site, admin } and nothing else, never cached (public: the sites call it before signing in) */
export function maintenanceStatus(c: Context) {
  c.header('Cache-Control', 'no-store');
  return c.json(maintenanceState(c.env));
}
