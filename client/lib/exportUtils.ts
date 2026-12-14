/**
 * Tiện ích xuất dữ liệu Excel (.xls) có màu sắc định dạng & CSV (UTF-8 BOM)
 */

import { formatVnd } from './format';
import { orderItemsListing, orderItemsOf, orderItemsQuantity } from './order-items';

export interface ExportColumn<T = any> {
  header: string;
  key?: keyof T | string;
  align?: 'left' | 'center' | 'right';
  isCurrency?: boolean;
  isDateTime?: boolean;
  formatter?: (row: T) => string | number | null | undefined;
}

/**
 * Định dạng ngày giờ chuẩn đồng bộ: dd/MM/yyyy HH:mm:ss (Ví dụ: 23/08/2026 09:37:49)
 */
export function formatExportDateTime(val: any): string {
  if (!val) return '---';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '---';
  
  const formatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  
  const parts = formatter.formatToParts(d);
  const getPart = (type: string) => parts.find(p => p.type === type)?.value || '';
  
  const hour = getPart('hour') === '24' ? '00' : getPart('hour');
  return `${getPart('day')}/${getPart('month')}/${getPart('year')} ${hour}:${getPart('minute')}:${getPart('second')}`;
}

/**
 * Tiền trong Excel như mọi chỗ khác của admin: "500.000 đ" (giá trị trống / không đọc được = 0 đ)
 */
export function formatExportCurrency(val: any): string {
  const num = Number(val);
  return formatVnd(Number.isFinite(num) ? num : 0);
}

/**
 * A cell that starts with = + - @ (or a tab or line break) can run as a formula when the file is opened in Excel.
 * A leading ' makes it plain text. Numbers are never changed.
 */
export function neutralizeFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

function escapeExcelHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Xuất file Excel (.xls) với template giao diện HTML:
 * Header màu xanh nhạt (#D9EAFD / #E0F2FE), chữ đậm, viền ô sắc nét, định dạng tiền tệ & ngày giờ đồng bộ.
 */
export function exportToStyledExcel<T = any>(
  filename: string,
  columns: ExportColumn<T>[],
  data: T[],
  sheetTitle: string = 'Danh sách đơn'
) {
  if (!data || data.length === 0) {
    throw new Error('Không có dữ liệu để xuất');
  }

  const headerCells = columns
    .map(
      (col) => `
            <th style="
                background-color: #D9EAFD; 
                color: #0F2F57; 
                font-weight: bold; 
                font-size: 13px; 
                padding: 10px 14px; 
                border: 1px solid #ADCBE8; 
                text-align: ${col.align || 'left'};
                white-space: nowrap;
            ">
                ${col.header}
            </th>
        `
    )
    .join('');

  const rowsHtml = data
    .map((row, idx) => {
      const bgColor = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      const cellHtml = columns
        .map((col) => {
          let val: any;
          if (col.formatter) {
            val = col.formatter(row);
          } else if (col.key && (row as any)[col.key] !== undefined) {
            val = (row as any)[col.key];
          } else {
            val = '';
          }

          if (val === null || val === undefined) {
            val = '';
          }

          const align = col.align || (col.isCurrency ? 'right' : col.isDateTime ? 'center' : 'left');
          const isNumber = typeof val === 'number' && Number.isFinite(val);
          const rawStr = isNumber ? String(val) : neutralizeFormula(String(val));
          const hasNewline = rawStr.includes('\n');
          const escapedStr = escapeExcelHtml(rawStr);
          const formattedContent = hasNewline
            ? escapedStr.replace(/\r\n|\n|\r/g, '<br style="mso-data-placement:same-cell;" />')
            : escapedStr;

          return `
                    <td style="
                        background-color: ${bgColor}; 
                        color: #1E293B; 
                        font-size: 12px; 
                        padding: 8px 12px; 
                        border: 1px solid #E2E8F0; 
                        text-align: ${align};
                        vertical-align: top;
                        white-space: ${hasNewline ? 'normal' : 'nowrap'};
                        mso-number-format:${isNumber ? "'#\\,##0'" : "'\\@'"};
                    ">
                        ${formattedContent}
                    </td>
                `;
        })
        .join('');

      return `<tr>${cellHtml}</tr>`;
    })
    .join('');

  const template = `
        <html xmlns:o="urn:schemas-microsoft-com:office:office" 
              xmlns:x="urn:schemas-microsoft-com:office:excel" 
              xmlns="http://www.w3.org/TR/REC-html40">
        <head>
            <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
            <!--[if gte mso 9]>
            <xml>
                <x:ExcelWorkbook>
                    <x:ExcelWorksheets>
                        <x:ExcelWorksheet>
                            <x:Name>${sheetTitle}</x:Name>
                            <x:WorksheetOptions>
                                <x:DisplayGridlines/>
                            </x:WorksheetOptions>
                        </x:ExcelWorksheet>
                    </x:ExcelWorksheets>
                </x:ExcelWorkbook>
            </xml>
            <![endif]-->
            <style>
                body { font-family: 'Segoe UI', Arial, sans-serif; }
                table { border-collapse: collapse; width: 100%; }
            </style>
        </head>
        <body>
            <div style="margin-bottom: 14px; font-size: 16px; font-weight: bold; color: #0F2F57;">
                ${sheetTitle} (Xuất lúc: ${formatExportDateTime(new Date())})
            </div>
            <table>
                <thead>
                    <tr>
                        ${headerCells}
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        </body>
        </html>
    `;

  const blob = new Blob(['\uFEFF' + template], {
    type: 'application/vnd.ms-excel;charset=utf-8;'
  });

  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.xls') ? filename : `${filename}.xls`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Xuất file CSV tiêu chuẩn UTF-8
 */
export function exportToCSV<T = any>(filename: string, columns: ExportColumn<T>[], data: T[]) {
  if (!data || data.length === 0) {
    throw new Error('Không có dữ liệu để xuất');
  }

  const headers = columns.map((col) => `"${(col.header || '').replace(/"/g, '""')}"`).join(',');

  const rows = data.map((row) => {
    return columns
      .map((col) => {
        let val: any;
        if (col.formatter) {
          val = col.formatter(row);
        } else if (col.key && (row as any)[col.key] !== undefined) {
          val = (row as any)[col.key];
        } else {
          val = '';
        }

        if (val === null || val === undefined) {
          val = '';
        }

        if (typeof val === 'number' && Number.isFinite(val)) return String(val);
        const strVal = neutralizeFormula(String(val)).replace(/"/g, '""');
        return `"${strVal}"`;
      })
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers, ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * The packages of an order for Excel / CSV: one row per line, "• Gói A (x2)", movie lines first.
 * Read from the order's lines (`items`); an order without lines shows its kind only.
 */
export function formatTicketPackageListing(transaction: any): string {
  if (!transaction) return '';
  const listing = orderItemsListing(orderItemsOf(transaction));
  if (listing) return listing;
  if (transaction.booking_type === 'vr') return 'Trải nghiệm VR';
  if (transaction.booking_type === 'combo_vr') return 'Combo phim + VR';
  return 'Vé xem phim';
}

/**
 * Định dạng xuất dữ liệu danh sách đơn
 */
export function exportTransactionsData(
  transactions: any[],
  branches: any[] = [],
  filenamePrefix: string = 'danh_sach_don_hang',
  format: 'excel' | 'csv' = 'excel'
) {
  const columns: ExportColumn<any>[] = [
    {
      // The code the customer gives at the counter: only a real one (an unpaid order has none, the cell stays empty)
      header: 'Mã đặt vé',
      formatter: (t) => t.real_booking_code || '',
      align: 'center'
    },
    {
      header: 'Số đơn (nội bộ)',
      key: 'id',
      align: 'center'
    },
    {
      header: 'Thời gian tạo',
      formatter: (t) => formatExportDateTime(t.createdAt),
      align: 'center',
      isDateTime: true
    },
    {
      header: 'Thời gian thanh toán',
      formatter: (t) => (t.paidAt ? formatExportDateTime(t.paidAt) : '---'),
      align: 'center',
      isDateTime: true
    },
    {
      header: 'Khách hàng',
      // A guest order (no account) says so after the name, as the badge does on the screen
      formatter: (t) =>
        t.has_account === false && t.userName && t.userName !== 'Khách vãng lai'
          ? `${t.userName} (khách vãng lai)`
          : t.userName || 'Khách vãng lai',
      align: 'left'
    },
    {
      header: 'Email',
      formatter: (t) => t.email || '',
      align: 'left'
    },
    {
      header: 'Chi nhánh',
      formatter: (t) => {
        if (!t.branch_id) return 'Chưa có chi nhánh';
        const found = branches.find((b) => b.id === t.branch_id);
        // The list of branches leaves out deleted ones (same words as the screen)
        return found?.name || 'Chi nhánh đã xóa';
      },
      align: 'left'
    },
    {
      header: 'Dịch vụ',
      formatter: (t) => {
        if (t.booking_type === 'combo_vr') return 'Combo phim + VR';
        if (t.booking_type === 'vr') return 'Trải nghiệm VR';
        return 'Vé xem phim';
      },
      align: 'center'
    },
    {
      header: 'Tên gói / Vé',
      formatter: (t) => formatTicketPackageListing(t),
      align: 'left'
    },
    {
      header: 'Số lượng vé/lượt',
      // Tickets / plays of the lines; ticketCount only for an order without lines
      formatter: (t) => orderItemsQuantity(orderItemsOf(t)) || t.ticketCount || 1,
      align: 'center'
    },
    {
      header: 'Giá gốc (đ)',
      formatter: (t) => Number(t.originalTotalPrice ?? t.original_price ?? t.totalPrice ?? 0),
      align: 'right',
      isCurrency: true
    },
    {
      header: 'Mã voucher',
      formatter: (t) => t.voucher_code || '---',
      align: 'center'
    },
    {
      header: 'Tiền giảm voucher (đ)',
      formatter: (t) => Number(t.voucher_discount_amount || 0),
      align: 'right',
      isCurrency: true
    },
    {
      header: 'Tổng thực thu (đ)',
      formatter: (t) => (t.paymentStatus === 'paid' ? Number(t.totalPrice || 0) : 0),
      align: 'right',
      isCurrency: true
    },
    {
      header: 'Phương thức thanh toán',
      formatter: (t) => (t.paymentMethod || '').toUpperCase(),
      align: 'center'
    },
    {
      header: 'Trạng thái thanh toán',
      formatter: (t) => {
        if (t.paymentStatus === 'paid') return 'Đã thanh toán';
        if (t.paymentStatus === 'pending') return 'Chờ thanh toán';
        if (t.paymentStatus === 'failed') return 'Đã hủy';
        if (t.paymentStatus === 'cancelled') return 'Đã hủy';
        if (t.paymentStatus === 'expired') return 'Hết hạn thanh toán';
        return t.paymentStatus || '';
      },
      align: 'center'
    },
    {
      header: 'Trạng thái vé/dịch vụ',
      formatter: (t) => {
        if (t.paymentStatus === 'failed' || t.paymentStatus === 'cancelled') return 'Đã hủy';
        if (t.paymentStatus === 'expired') return 'Hết hạn thanh toán';
        if (t.paymentStatus === 'pending') return 'Chờ thanh toán';
        if (t.is_used) return 'Đã dùng';
        if (t.expired) return 'Vé hết hạn';
        return 'Chưa dùng';
      },
      align: 'center'
    },
    {
      header: 'Nhân viên bán hàng phụ trách',
      formatter: (t) => t.sale_name || 'Voucher chung',
      align: 'left'
    },
    {
      header: 'Email nhân viên bán hàng',
      formatter: (t) => t.sale_email || '---',
      align: 'left'
    }
  ];

  const timestamp = new Date().toISOString().slice(0, 10);
  const filename = `${filenamePrefix}_${timestamp}`;

  if (format === 'csv') {
    exportToCSV(`${filename}.csv`, columns, transactions);
  } else {
    exportToStyledExcel(`${filename}.xls`, columns, transactions, 'Báo cáo đơn hàng');
  }
}
