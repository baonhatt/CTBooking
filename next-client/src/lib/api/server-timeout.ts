/*
 * A short wait for API calls made while a page is drawn on the server (C18). A page waits for its data before it is
 * sent, so an API that hangs would hang the page; after SERVER_FETCH_TIMEOUT_MS the call is aborted and the page draws
 * its sections empty, as it does for any API error. In the browser nothing changes (the customer sees loading states).
 *
 * The home page and the news pages are drawn for each request (they read cookies / ask "no-store"), so there is no
 * saved copy of a page that an error could replace: nothing empty is kept once the API answers again.
 */

/** How long a server-side API call may take */
export const SERVER_FETCH_TIMEOUT_MS = 3000;

/** The signal for a fetch: on the server the caller's signal plus the short wait, in the browser the caller's signal */
export function serverFetchSignal(signal?: AbortSignal | null): AbortSignal | undefined {
  if (typeof window !== 'undefined') return signal ?? undefined;
  const timeout = AbortSignal.timeout(SERVER_FETCH_TIMEOUT_MS);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}
