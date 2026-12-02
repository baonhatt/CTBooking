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
  
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${sepayToken}`,
        'Content-Type': 'application/json'
      }
    });

    if (!res.ok) {
      throw new Error(`SePay answered ${res.status} ${res.statusText}`);
    }

    const data: any = await res.json();
    
    if (data.status !== 200) {
      throw new Error(data.message || 'SePay refused the query');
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
    // The technical reason (status, SePay's own English text) goes to the log; staff read one plain sentence
    console.error('[sepay] check error:', err?.message || err);
    throw new Error('Không kết nối được SePay.');
  }
}
