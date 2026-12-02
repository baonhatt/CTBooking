import { buildUrl } from './api/http';

// Admin maintenance mode (C11). The worker answers every /api/admin/* call with 503 { status: 'maintenance', message }
// while MAINTENANCE_ADMIN is on, and GET /api/maintenance tells whether the site and the admin are under maintenance.
// This module keeps one flag for the whole admin app: the maintenance page shows while it is on.

export type AdminMaintenanceState = { on: boolean; message: string };

let state: AdminMaintenanceState = { on: false, message: '' };
const listeners = new Set<() => void>();

export function getAdminMaintenance(): AdminMaintenanceState {
  return state;
}

export function subscribeAdminMaintenance(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAdminMaintenance(on: boolean, message = '') {
  if (state.on === on && state.message === message) return;
  state = { on, message };
  listeners.forEach((listener) => listener());
}

/** true / false from GET /api/maintenance; null when it cannot be read (the admin then works as usual) */
export async function fetchAdminMaintenance(): Promise<boolean | null> {
  try {
    const response = await fetch(buildUrl('/api/maintenance'), { credentials: 'include', cache: 'no-store' });
    if (!response.ok) return null;
    const body: any = await response.json();
    return typeof body?.admin === 'boolean' ? body.admin : null;
  } catch {
    return null;
  }
}

// At start-up the admin waits at most this long for GET /api/maintenance before drawing as usual
const STARTUP_CHECK_TIMEOUT_MS = 1500;

/**
 * Asks GET /api/maintenance and switches the flag on when the admin is under maintenance. Resolves with the answer, or
 * with null after timeoutMs, on an error or a missing route (the admin is never locked because the check failed).
 * A late "true" still switches the flag on.
 */
export function checkAdminMaintenanceWithin(timeoutMs: number): Promise<boolean | null> {
  const answer = fetchAdminMaintenance().then((adminOn) => {
    if (adminOn) setAdminMaintenance(true);
    return adminOn;
  });
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  return Promise.race([answer, timeout]);
}

let startupCheck: Promise<boolean | null> | null = null;

/** The one start-up check, started before the first render (App.tsx) so it runs alongside the session check */
export function startAdminMaintenanceCheck(): Promise<boolean | null> {
  if (!startupCheck) startupCheck = checkAdminMaintenanceWithin(STARTUP_CHECK_TIMEOUT_MS);
  return startupCheck;
}

/** Is this a "503 maintenance" answer of the admin API? (the response is cloned, so the caller can still read it) */
export async function isMaintenanceResponse(url: string, response: Response): Promise<{ message: string } | null> {
  if (response.status !== 503 || !url.includes('/api/admin')) return null;
  try {
    const body: any = await response.clone().json();
    return body?.status === 'maintenance' ? { message: String(body.message || '') } : null;
  } catch {
    return null;
  }
}

let watching = false;

/**
 * Watches every fetch of the admin app, so a 503 maintenance from any admin API (the login page, the session check,
 * the screens that call fetch themselves) switches to the maintenance page.
 */
export function installAdminMaintenanceWatch() {
  if (watching || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  watching = true;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await originalFetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const maintenance = await isMaintenanceResponse(url, response);
    if (maintenance) setAdminMaintenance(true, maintenance.message);
    return response;
  };
}
