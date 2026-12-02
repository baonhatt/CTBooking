import { describe, it, expect, vi, afterEach } from 'vitest';
import { SERVER_FETCH_TIMEOUT_MS, serverFetchSignal } from './server-timeout';

// C18: an API call made while a page is drawn on the server gives up after a short wait; in the browser nothing changes.

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('serverFetchSignal', () => {
  it('on the server: a signal that aborts after SERVER_FETCH_TIMEOUT_MS', () => {
    const timer = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);

    const signal = serverFetchSignal();

    expect(timeout).toHaveBeenCalledWith(SERVER_FETCH_TIMEOUT_MS);
    expect(signal?.aborted).toBe(false);
    timer.abort(new DOMException('timed out', 'TimeoutError'));
    expect(signal?.aborted).toBe(true);
    expect(SERVER_FETCH_TIMEOUT_MS).toBe(3000);
  });

  it("on the server with the caller's signal: either one aborts the call", () => {
    const timer = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    const caller = new AbortController();

    const signal = serverFetchSignal(caller.signal);
    expect(signal?.aborted).toBe(false);
    caller.abort();
    expect(signal?.aborted).toBe(true);
  });

  it("in the browser: only the caller's signal (no wait added)", () => {
    vi.stubGlobal('window', {});
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const caller = new AbortController();

    expect(serverFetchSignal(caller.signal)).toBe(caller.signal);
    expect(serverFetchSignal()).toBeUndefined();
    expect(timeout).not.toHaveBeenCalled();
  });
});
