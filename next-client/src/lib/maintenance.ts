import { buildUrl } from '@/lib/api/http';

/*
 * Maintenance mode of the customer site (C11). The API (Worker) decides: GET /api/maintenance says whether the
 * customer part is closed, and while it is, every customer API call answers 503 { status: 'maintenance' }. The site
 * never needs a new build to switch: MaintenanceGate (components) asks on load and listens for that 503.
 */

/** Fired on window when any API reply says the site is under maintenance */
export const MAINTENANCE_EVENT = 'site-maintenance';

/** How often the maintenance screen asks whether the site is open again */
export const MAINTENANCE_RECHECK_MS = 60 * 1000;

/** Whether the customer site is under maintenance; null when the API could not be asked */
export async function fetchSiteMaintenance(): Promise<boolean | null> {
  try {
    const response = await fetch(buildUrl('/api/maintenance'), { cache: 'no-store' });
    if (!response.ok) return null;
    const state = await response.json();
    return Boolean(state?.site);
  } catch {
    return null;
  }
}

/** True for the API's maintenance reply (503 with status "maintenance"); the body is read from a copy */
export async function isMaintenanceReply(response: Response): Promise<boolean> {
  if (response.status !== 503) return false;
  try {
    const body = await response.clone().json();
    return body?.status === 'maintenance';
  } catch {
    return false;
  }
}

/** Tells the gate the site is under maintenance (no-op outside the browser) */
export function announceMaintenance() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MAINTENANCE_EVENT));
}
