/** What staff read when SePay refuses the connection key (wrong or expired token) */
const SEPAY_KEY_REFUSED = 'SePay từ chối kiểm tra (khóa kết nối sai hoặc hết hạn), báo bộ phận kỹ thuật.';
/** What staff read when SePay answered but did not check this transfer (another 4xx, an error status in its body) */
const SEPAY_NOT_CHECKED = 'SePay chưa kiểm tra được khoản chuyển này, vui lòng thử lại sau.';
/** What staff read when SePay could not be reached (network error, 5xx, timeout) */
const SEPAY_UNREACHABLE = 'Không kết nối được SePay.';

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

export async function checkSepayTransactionImpl(
  code: string,
  expectedAmount: number,
  sepayToken: string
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

  const url = `https://my.sepay.vn/userapi/transactions/list?keyword=${encodeURIComponent(code)}`;
  // Staff wait at most this long; past it the check stops and reads "Không kết nối được SePay."
  const SEPAY_TIMEOUT_MS = 10_000;
  
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(SEPAY_TIMEOUT_MS),
      headers: {
        'Authorization': `Bearer ${sepayToken}`,
        'Content-Type': 'application/json'
      }
    });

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
