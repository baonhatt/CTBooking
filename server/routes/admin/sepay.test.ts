import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkSepayTransactionImpl, sepayTransactionsUrl, sepayVnDateTime } from './sepay';

const KEY_REFUSED = 'SePay từ chối kiểm tra (khóa kết nối sai hoặc hết hạn), báo bộ phận kỹ thuật.';
const NOT_CHECKED = 'SePay chưa kiểm tra được khoản chuyển này, vui lòng thử lại sau.';
const UNREACHABLE = 'Không kết nối được SePay.';
const BUSY = 'SePay đang bận, vui lòng thử lại sau ít giây.';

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

  it.each([400, 404, 422])('another 4xx (%s) means SePay did not check this transfer', async (status) => {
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

  it('a 429 is asked once more after a second; still 429 reads "SePay đang bận"', async () => {
    const fetchMock = stubFetch(429, {});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(check()).rejects.toThrow(BUSY);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a 429 followed by an answer reads that answer', async () => {
    const answers = [
      { ok: false, status: 429, statusText: 'Too Many Requests', json: async () => ({}) },
      {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({ status: 200, transactions: [{ transaction_content: 'CK CS12345', amount_in: 100000 }] })
      }
    ];
    const fetchMock = vi.fn(async () => answers.shift());
    vi.stubGlobal('fetch', fetchMock);
    await expect(check()).resolves.toMatchObject({ success: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

describe('where the check looks (SePay has no text search)', () => {
  it('writes SePay dates in Vietnam time, whatever the server zone', () => {
    expect(sepayVnDateTime(new Date('2026-12-02T01:30:05.000Z'))).toBe('2026-12-02 08:30:05');
    expect(sepayVnDateTime(new Date('2026-12-31T18:00:00.000Z'))).toBe('2027-01-01 01:00:00');
  });

  it('asks from an hour before to a day after the order, the maximum page; no keyword, account or amount filter', () => {
    const url = new URL(sepayTransactionsUrl({ orderCreatedAt: '2026-12-02T03:15:00.000Z' }));
    expect(url.origin + url.pathname).toBe('https://my.sepay.vn/userapi/transactions/list');
    // No account: a transfer into another branch's account (B33) is still found; no amount: "đã nhận X, cần Y" stays
    expect(url.searchParams.has('account_number')).toBe(false);
    expect(url.searchParams.has('amount_in')).toBe(false);
    // 03:15Z = 10:15 Vietnam time; one hour earlier
    expect(url.searchParams.get('transaction_date_min')).toBe('2026-12-02 09:15:00');
    expect(url.searchParams.get('transaction_date_max')).toBe('2026-12-03 10:15:00');
    expect(url.searchParams.get('limit')).toBe('5000');
    expect(url.searchParams.has('keyword')).toBe(false);
  });

  it('an order that cannot be found: no date window, only the page size', () => {
    const url = new URL(sepayTransactionsUrl({}));
    expect([...url.searchParams.keys()]).toEqual(['limit']);
  });

  it('sends the built URL and still matches the content and the amount itself', async () => {
    const fetchMock = stubFetch(200, {
      status: 200,
      transactions: [
        { transaction_content: 'CHUYEN TIEN KHAC', amount_in: '999999' },
        { transaction_content: 'MBVCB.123 CS12345 THANH TOAN', amount_in: '100000.00' }
      ]
    });
    const result = await checkSepayTransactionImpl('CS12345', 100000, 'token-value', {
      orderCreatedAt: '2026-12-02T03:15:00.000Z'
    });
    expect(result).toEqual({ success: true, message: 'Đã nhận đủ tiền.' });
    const calledUrl = new URL(String((fetchMock.mock.calls[0] as any[])[0]));
    expect(calledUrl.searchParams.has('keyword')).toBe(false);
    expect(calledUrl.searchParams.has('account_number')).toBe(false);
    expect(calledUrl.searchParams.get('transaction_date_min')).toBe('2026-12-02 09:15:00');
  });

  it('an order older than the latest 5000 transactions is still found thanks to the date window', async () => {
    // A SePay account with 6000 transactions an hour apart, newest first; the order's transfer is among the oldest
    const all = Array.from({ length: 6000 }, (_, index) => ({
      transaction_content: index === 5800 ? 'CS777 THANH TOAN' : `KHAC ${index}`,
      amount_in: '100000',
      transaction_date: sepayVnDateTime(new Date(Date.UTC(2026, 11, 2, 12, 0, 0) - index * 3_600_000))
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const params = new URL(input).searchParams;
        const min = params.get('transaction_date_min');
        const max = params.get('transaction_date_max');
        const inWindow = all.filter((tx) => (!min || tx.transaction_date >= min) && (!max || tx.transaction_date <= max));
        return { ok: true, status: 200, statusText: 'OK', json: async () => ({ status: 200, transactions: inWindow.slice(0, 5000) }) };
      })
    );
    const orderCreatedAt = new Date(Date.UTC(2026, 11, 2, 12, 0, 0) - 5800 * 3_600_000 - 5 * 60_000).toISOString();

    // Without the window (the old keyword query, which SePay ignores) only the latest 5000 come back: not found
    expect((await checkSepayTransactionImpl('CS777', 100000, 'token-value')).success).toBe(false);
    // With the window the order's transfer is in the list
    expect((await checkSepayTransactionImpl('CS777', 100000, 'token-value', { orderCreatedAt })).success).toBe(true);
  });
});
