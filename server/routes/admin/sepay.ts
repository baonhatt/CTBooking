import { eq, or } from 'drizzle-orm';
import * as schema from '../../../shared/schema';

/** What staff read when SePay refuses the connection key (wrong or expired token) */
const SEPAY_KEY_REFUSED = 'SePay từ chối kiểm tra (khóa kết nối sai hoặc hết hạn), báo bộ phận kỹ thuật.';
/** What staff read when SePay answered but did not check this transfer (another 4xx, an error status in its body) */
const SEPAY_NOT_CHECKED = 'SePay chưa kiểm tra được khoản chuyển này, vui lòng thử lại sau.';
/** What staff read when SePay could not be reached (network error, 5xx, timeout) */
const SEPAY_UNREACHABLE = 'Không kết nối được SePay.';
/** What staff read when SePay still answers 429 (too many requests, about 2 a second per IP) after one retry */
const SEPAY_BUSY = 'SePay đang bận, vui lòng thử lại sau ít giây.';
/** How long to wait before the one retry after a 429 */
const SEPAY_RETRY_AFTER_429_MS = 1_000;

/** SePay's own words for a wrong or expired token */
const TOKEN_REFUSED_PATTERN = /token|unauthori[sz]ed|forbidden|api key/i;

/** A SePay failure: the technical reason (for the log) and the sentence staff read */
class SepayCheckError extends Error {
  constructor(reason: string, readonly staffMessage: string) {
    super(reason);
  }
}

/** The sentence for an HTTP status SePay answered with (only called when the status is not 2xx) */
function staffMessageForHttpStatus(status: number): string {
  if (status === 401 || status === 403) return SEPAY_KEY_REFUSED;
  if (status === 429) return SEPAY_BUSY;
  if (status >= 400 && status < 500) return SEPAY_NOT_CHECKED;
  return SEPAY_UNREACHABLE;
}

/** The sentence for an error status SePay put in its body (the HTTP answer itself was 2xx) */
function staffMessageForBodyError(data: any): string {
  const bodyStatus = Number(data?.status);
  const bodyText = typeof data?.message === 'string' ? data.message : JSON.stringify(data?.messages ?? data?.error ?? '');
  if (bodyStatus === 401 || bodyStatus === 403 || TOKEN_REFUSED_PATTERN.test(bodyText)) return SEPAY_KEY_REFUSED;
  return SEPAY_NOT_CHECKED;
}

// ==================== WHERE TO LOOK ====================
// SePay's transaction list (GET /userapi/transactions/list) has no text search: its filters are account_number,
// transaction_date_min / _max, since_id, limit, reference_number, amount_in / _out, and without them it returns only
// the latest 5000 transactions of the whole SePay account. So the check asks for a window around the order (an hour
// before it, a day after it) and the transfer content and amount are still matched here.
// The window has an end too: checked weeks later, "everything since the order" could again pass 5000 transactions.
// No account_number: a customer who paid into another branch's account (case B33) must still be found, and the
// staff then see it as paid; no amount_in either: SePay matches it to the đồng, which would lose "đã nhận X, cần Y".

/** How far before the order the window starts (a transfer is never older than its order; margin for clock drift) */
const WINDOW_BEFORE_ORDER_MS = 60 * 60 * 1000;
/** How far after the order it ends (payment is due within 10 minutes; a late transfer still counts for a day) */
const WINDOW_AFTER_ORDER_MS = 24 * 60 * 60 * 1000;
/** SePay's maximum page; the window keeps the list short, so nothing inside it is cut off */
const SEPAY_LIST_LIMIT = 5000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** An instant as SePay writes dates, in Vietnam time: "YYYY-MM-DD HH:mm:ss" (no Date time-zone lookup involved) */
export function sepayVnDateTime(instant: Date): string {
  const vn = new Date(instant.getTime() + VN_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())} ` +
    `${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}:${pad(vn.getUTCSeconds())}`
  );
}

export type SepayCheckWindow = { orderCreatedAt?: string | null };

/** The list URL for one order: transactions from an hour before to a day after the order (all accounts) */
export function sepayTransactionsUrl(window: SepayCheckWindow = {}): string {
  const params = new URLSearchParams();
  const created = window.orderCreatedAt ? new Date(window.orderCreatedAt) : null;
  if (created && !Number.isNaN(created.getTime())) {
    params.set('transaction_date_min', sepayVnDateTime(new Date(created.getTime() - WINDOW_BEFORE_ORDER_MS)));
    params.set('transaction_date_max', sepayVnDateTime(new Date(created.getTime() + WINDOW_AFTER_ORDER_MS)));
  }
  params.set('limit', String(SEPAY_LIST_LIMIT));
  return `https://my.sepay.vn/userapi/transactions/list?${params.toString()}`;
}

/** The window of the order whose transfer content (or booking code) is this code: its creation time, read here */
export async function sepayCheckWindowImpl(db: any, code: string): Promise<SepayCheckWindow> {
  const trimmed = String(code || '').trim();
  if (!trimmed) return {};
  const [order] = await db
    .select({ created_at: schema.bookings.created_at })
    .from(schema.bookings)
    .where(or(eq(schema.bookings.pay_txt_code, trimmed), eq(schema.bookings.booking_code, trimmed)))
    .limit(1);
  if (!order) return {};
  return { orderCreatedAt: order.created_at };
}

// ==================== THE CHECK ====================

export async function checkSepayTransactionImpl(
  code: string,
  expectedAmount: number,
  sepayToken: string,
  window: SepayCheckWindow = {}
) {
  if (!code || String(code).trim() === '' || String(code).toLowerCase() === 'null' || String(code).toLowerCase() === 'undefined') {
    return {
      success: false,
      message: 'Đơn chưa có nội dung chuyển khoản hợp lệ nên không kiểm tra được.'
    };
  }

  if (!sepayToken) {
    throw new Error('SePay chưa được cài đặt, báo bộ phận kỹ thuật.');
  }

  const url = sepayTransactionsUrl(window);
  // Staff wait at most this long; past it the check stops and reads "Không kết nối được SePay."
  const SEPAY_TIMEOUT_MS = 10_000;
  
  // One deadline for the whole check, the retry included
  const signal = AbortSignal.timeout(SEPAY_TIMEOUT_MS);
  const askSepay = () =>
    fetch(url, {
      method: 'GET',
      signal,
      headers: {
        'Authorization': `Bearer ${sepayToken}`,
        'Content-Type': 'application/json'
      }
    });

  try {
    let res = await askSepay();
    // SePay limits calls per IP and the Worker shares IPs with others: a 429 is often gone a second later
    if (res.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, SEPAY_RETRY_AFTER_429_MS));
      res = await askSepay();
    }

    if (!res.ok) {
      throw new SepayCheckError(`SePay answered ${res.status} ${res.statusText}`, staffMessageForHttpStatus(res.status));
    }

    const data: any = await res.json();
    
    if (data.status !== 200) {
      throw new SepayCheckError(data.message || `SePay refused the query (status ${data.status})`, staffMessageForBodyError(data));
    }

    const transactions = data.transactions || [];
    
    if (transactions.length === 0) {
      return {
        success: false,
        message: 'SePay chưa ghi nhận khoản chuyển nào có nội dung này.'
      };
    }

    // Check if any transaction matches or exceeds the expected amount
    let foundMismatch = false;
    let highestAmount = 0;

    for (const tx of transactions) {
      // ĐẢM BẢO CHẮC CHẮN NỘI DUNG GIAO DỊCH PHẢI CHỨA CÚ PHÁP
      const contentStr = String(tx.transaction_content || '').toUpperCase();
      const checkStr = String(code).toUpperCase().trim();
      
      if (!contentStr.includes(checkStr)) {
        continue;
      }

      const amountIn = Number(tx.amount_in || 0);
      if (amountIn >= expectedAmount) {
        return {
          success: true,
          message: 'Đã nhận đủ tiền.'
        };
      } else {
        foundMismatch = true;
        if (amountIn > highestAmount) {
          highestAmount = amountIn;
        }
      }
    }

    if (foundMismatch) {
      return {
        success: false,
        message: `Có khoản chuyển chứa nội dung này nhưng chưa đủ tiền: đã nhận ${highestAmount.toLocaleString('vi-VN')} đ, cần ${expectedAmount.toLocaleString('vi-VN')} đ.`
      };
    }

    return {
      success: false,
      message: 'Không tìm thấy khoản chuyển nào chứa nội dung này.'
    };

  } catch (err: any) {
    // The technical reason (status, SePay's own English text) goes to the log; staff read one plain sentence.
    // A refused key, a check SePay did not make, or no connection at all (network error, 5xx, timeout).
    console.error('[sepay] check error:', err?.message || err);
    throw new Error(err instanceof SepayCheckError ? err.staffMessage : SEPAY_UNREACHABLE);
  }
}
