import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkSepayTransactionImpl } from './sepay';

const KEY_REFUSED = 'SePay từ chối kiểm tra (khóa kết nối sai hoặc hết hạn), báo bộ phận kỹ thuật.';
const NOT_CHECKED = 'SePay chưa kiểm tra được khoản chuyển này, vui lòng thử lại sau.';
const UNREACHABLE = 'Không kết nối được SePay.';

/** fetch answers with this HTTP status and JSON body */
function stubFetch(status: number, body: any) {
  const fetchMock = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'stub',
    json: async () => body
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function check() {
  return checkSepayTransactionImpl('CS12345', 100000, 'token-value');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('checkSepayTransactionImpl: what staff read when SePay fails', () => {
  it.each([401, 403])('a %s answer means the connection key is wrong or expired', async (status) => {
    stubFetch(status, { status, error: status, messages: { error: 'Unauthorized' } });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(KEY_REFUSED);
    // the original reason still goes to the log
    expect(String(errorLog.mock.calls[0][1])).toContain(String(status));
  });

  it('SePay saying in its body that the token is wrong is the same', async () => {
    stubFetch(200, { status: 401, message: 'Invalid API token' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(KEY_REFUSED);
  });

  it.each([400, 404, 422, 429])('another 4xx (%s) means SePay did not check this transfer', async (status) => {
    stubFetch(status, {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(NOT_CHECKED);
  });

  it('an error status in the body (not about the key) means SePay did not check this transfer', async () => {
    stubFetch(200, { status: 400, message: 'Bad keyword' });
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(NOT_CHECKED);
    expect(String(errorLog.mock.calls[0][1])).toContain('Bad keyword');
  });

  it.each([500, 502, 503])('a %s answer means SePay could not be reached', async (status) => {
    stubFetch(status, {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(UNREACHABLE);
  });

  it('a network error means SePay could not be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(UNREACHABLE);
    expect(String(errorLog.mock.calls[0][1])).toContain('fetch failed');
  });

  it('a timeout means SePay could not be reached', async () => {
    const timeout = new Error('The operation timed out');
    timeout.name = 'TimeoutError';
    vi.stubGlobal('fetch', vi.fn(async () => { throw timeout; }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(UNREACHABLE);
  });
});

describe('checkSepayTransactionImpl: a SePay that never answers', () => {
  it('gives up after 10 seconds and reads "Không kết nối được SePay."', async () => {
    const controller = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    // fetch never answers; it only stops when its signal is aborted
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          })
      )
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const pending = check();
    expect(timeoutSpy).toHaveBeenCalledWith(10_000);
    controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    await expect(pending).rejects.toThrow(UNREACHABLE);
  });
});

describe('checkSepayTransactionImpl: a successful check', () => {
  it('reads a transfer of enough money', async () => {
    stubFetch(200, { status: 200, transactions: [{ transaction_content: 'TT CS12345', amount_in: '100000' }] });
    await expect(check()).resolves.toEqual({ success: true, message: 'Đã nhận đủ tiền.' });
  });
});
