import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Link2, Search, XCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_CARD,
  ADMIN_INPUT,
  ADMIN_TABLE_HEAD,
  ADMIN_TH
} from '@/components/admin/common/adminTokens';
import { useStaffPermission } from '@/hooks/useStaffPermission';
import {
  AmountCheck,
  RefundFields,
  RefundSummary,
  empty_refund,
  extra_of,
  refund_payload,
  refund_problem,
  type RefundInput
} from '@/components/admin/common/RefundFields';
import { getBookingByCodeApi } from '@/lib/api/booking';
import { formatVnDateTime, formatVnd } from '@/lib/format';
import {
  assignUnmatchedTransferApi,
  getUnmatchedTransfersApi,
  ignoreUnmatchedTransferApi,
  type UnmatchedTransfer
} from '@/lib/api/admin';

/*
  "Chuyển khoản chưa khớp": money SePay reported that matched no order (customer wrote a wrong transfer text,
  or the money is not ticket money). Staff assign it to an order (the order becomes paid) or set it aside; both need
  a note. Assigning shows the order's price against the money (short / too much) and records the refund of the extra.
  In this file, in order: constants, helpers, the page, the assign dialog, the set-aside dialog.
*/

// ============================================================
// CONSTANTS
// ============================================================

const PAGE_SIZE = 20;

// Fired after an assign / set-aside so the red alert in the sidebar refreshes its count at once
export const UNMATCHED_TRANSFERS_CHANGED_EVENT = 'unmatched-transfers-changed';

const STATUS_TABS: Array<{ key: UnmatchedTransfer['status']; label: string }> = [
  { key: 'open', label: 'Chưa xử lý' },
  { key: 'matched', label: 'Đã gán vào đơn' },
  { key: 'ignored', label: 'Đã bỏ qua' }
];

// ============================================================
// HELPERS
// ============================================================

const format_money = (amount: number) => formatVnd(Number(amount || 0));

/** The account the money reached, as SePay reported it (main account / virtual account), or '' when unknown */
function receiving_account(transfer: UnmatchedTransfer) {
  return [transfer.account_number, transfer.sub_account].filter((value) => value && String(value).trim()).join(' / ');
}

// ============================================================
// PAGE
// ============================================================

// One tab of the "Việc cần xử lý" page (ActionItemsContent), which has the page title and the reload button.
// reload_key: raised by that "Làm mới" button; the list reloads with the status, search and page it has.
export default function UnmatchedTransfersContent({ reload_key = 0 }: { reload_key?: number }) {
  const can_resolve = useStaffPermission('ticket_check', 'validate');
  const [status, set_status] = useState<UnmatchedTransfer['status']>('open');
  const [search_text, set_search_text] = useState('');
  const [query, set_query] = useState('');
  const [page, set_page] = useState(1);
  const [items, set_items] = useState<UnmatchedTransfer[]>([]);
  const [total, set_total] = useState(0);
  const [loading, set_loading] = useState(true);
  const [assign_target, set_assign_target] = useState<UnmatchedTransfer | null>(null);
  const [ignore_target, set_ignore_target] = useState<UnmatchedTransfer | null>(null);

  const load = useCallback(async () => {
    set_loading(true);
    try {
      const oData = await getUnmatchedTransfersApi({ status, q: query, page, pageSize: PAGE_SIZE });
      set_items(oData.items || []);
      set_total(oData.total || 0);
    } catch (error) {
      notify.error(error, 'Không tải được danh sách chuyển khoản');
    } finally {
      set_loading(false);
    }
  }, [status, query, page]);

  useEffect(() => {
    void load();
  }, [load, reload_key]);

  const after_change = () => {
    window.dispatchEvent(new Event(UNMATCHED_TRANSFERS_CHANGED_EVENT));
    void load();
  };

  const total_pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Tiền đã vào tài khoản nhưng không khớp đơn nào (khách ghi sai nội dung, hoặc không phải tiền vé). Gán vào đúng đơn để
        xác nhận vé, hoặc bỏ qua kèm lý do.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              set_status(tab.key);
              set_page(1);
            }}
            className={`h-10 rounded-xl px-4 text-sm font-semibold transition-colors ${
              status === tab.key ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
        <form
          className="relative ml-auto w-full sm:w-80"
          onSubmit={(event) => {
            event.preventDefault();
            set_query(search_text.trim());
            set_page(1);
          }}
        >
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            id="fmi_unmatched_search"
            value={search_text}
            onChange={(event) => set_search_text(event.target.value)}
            placeholder="Tìm nội dung CK, SĐT, mã GD hoặc số tiền"
            className={`${ADMIN_INPUT} pl-9`}
          />
        </form>
      </div>

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {loading ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          <EmptyState
            title={status === 'open' ? 'Không có chuyển khoản nào cần xử lý' : 'Chưa có dữ liệu'}
            description={status === 'open' ? 'Mọi khoản tiền vào đều đã khớp với đơn.' : undefined}
          />
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Thời gian</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-right`}>Số tiền</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Nội dung chuyển khoản</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Mã giao dịch</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>{status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatVnDateTime(item.transfer_at || item.created_at)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="font-bold text-slate-800">{format_money(item.amount)}</div>
                    {receiving_account(item) && (
                      <div className="mt-0.5 text-[11px] text-slate-400" title="Tài khoản nhận tiền">
                        TK nhận: <CodeText>{receiving_account(item)}</CodeText>
                      </div>
                    )}
                  </td>
                  <td className="max-w-[320px] break-words px-4 py-3 text-xs text-slate-700">
                    {item.content ? <CodeText>{item.content}</CodeText> : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {item.bank_ref || item.sepay_id ? <CodeText>{item.bank_ref || item.sepay_id}</CodeText> : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {item.status === 'open' ? (
                      can_resolve ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                            onClick={() => set_assign_target(item)}
                          >
                            <Link2 className="h-4 w-4" /> Gán vào đơn
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            onClick={() => set_ignore_target(item)}
                          >
                            <XCircle className="h-4 w-4" /> Bỏ qua
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Cần quyền "Soát vé – Xác nhận vé"</span>
                      )
                    ) : (
                      <div className="space-y-1 text-xs text-slate-600">
                        {item.status === 'matched' ? (
                          <StatusBadge tone="success">
                            Đã gán đơn {item.pay_txt_code ? <CodeText>{item.pay_txt_code}</CodeText> : ''}
                          </StatusBadge>
                        ) : (
                          <>
                            <StatusBadge tone="neutral">Đã bỏ qua</StatusBadge>
                            <p className="text-slate-500">{item.note}</p>
                            <RefundSummary
                              refund={item.refund_amount ? { amount: item.refund_amount, at: item.refunded_at, bank_ref: item.refund_bank_ref } : null}
                            />
                          </>
                        )}
                        <p className="text-slate-400">
                          {item.resolved_by_name || '—'} · {formatVnDateTime(item.resolved_at)}
                        </p>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <AdminPagination
        className="mt-4"
        page={page}
        totalPages={total_pages}
        onPageChange={set_page}
        totalLabel={`${total} khoản chuyển`}
      />

      <AssignDialog transfer={assign_target} onClose={() => set_assign_target(null)} onDone={after_change} />
      <IgnoreDialog transfer={ignore_target} onClose={() => set_ignore_target(null)} onDone={after_change} />
    </div>
  );
}

// ============================================================
// ASSIGN DIALOG
// ============================================================

/** A complete order transfer code: CS + 12 digits */
const PAY_CODE_PATTERN = /^CS\d{12}$/;

type AssignOrder = { pay_code: string; total_price: number; payment_status: string } | null;

/** The order a complete transfer code points to (price and status), looked up while the staff member types */
function useAssignOrder(pay_code: string) {
  const [order, set_order] = useState<AssignOrder>(null);
  const [lookup_error, set_lookup_error] = useState('');

  useEffect(() => {
    set_order(null);
    set_lookup_error('');
    const code = pay_code.trim();
    if (!PAY_CODE_PATTERN.test(code)) return;
    let cancelled = false;
    getBookingByCodeApi(code)
      .then((oData) => {
        if (!cancelled) set_order({ pay_code: code, total_price: Number(oData.total_price || 0), payment_status: String(oData.payment_status || '') });
      })
      .catch((error) => {
        if (!cancelled) set_lookup_error(error?.message || 'Không tìm thấy đơn.');
      });
    return () => {
      cancelled = true;
    };
  }, [pay_code]);

  return { order, lookup_error };
}

function AssignDialog(props: { transfer: UnmatchedTransfer | null; onClose: () => void; onDone: () => void }) {
  const { transfer, onClose, onDone } = props;
  const [pay_code, set_pay_code] = useState('');
  const [note, set_note] = useState('');
  const [refund, set_refund] = useState<RefundInput>(empty_refund);
  const [busy, set_busy] = useState(false);
  const { order, lookup_error } = useAssignOrder(pay_code);
  const extra = order && transfer ? extra_of(transfer.amount, order.total_price) : 0;
  const refund_error = extra > 0 ? refund_problem(refund, extra, 'extra') : '';

  useEffect(() => {
    set_pay_code('');
    set_note('');
    set_refund(empty_refund());
  }, [transfer?.id]);

  const submit = async () => {
    if (!transfer) return;
    set_busy(true);
    try {
      const oData = await assignUnmatchedTransferApi(transfer.id, pay_code.trim(), note.trim(), extra > 0 ? refund_payload(refund) : undefined);
      notify.success('Đã gán và xác nhận thanh toán', oData.message);
      // The money reached another account than the order's branch account: the order is paid, staff check the account
      if (oData.account_warning) {
        notify.warning('Tiền vào tài khoản khác tài khoản chi nhánh của đơn', `${oData.account_warning}. Vui lòng kiểm tra lại.`);
      }
      if (oData.voucher_slot_unavailable) {
        notify.warning('Mã giảm giá của đơn đã hết lượt', 'Đơn vẫn được xác nhận vì tiền đã nhận.');
      }
      onClose();
      onDone();
    } catch (error) {
      notify.error(error);
    } finally {
      set_busy(false);
    }
  };

  return (
    <AdminDialog
      open={!!transfer}
      onClose={onClose}
      title="Gán chuyển khoản vào đơn"
      subtitle={
        transfer
          ? `${format_money(transfer.amount)} · ${transfer.content || 'không có nội dung'}${
              receiving_account(transfer) ? ` · vào TK ${receiving_account(transfer)}` : ''
            }`
          : ''
      }
      size="sm"
      mode="form"
      dirty={pay_code.trim() !== '' || note.trim() !== '' || refund.enabled}
      busy={busy}
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={submit}
          submitText="Gán & xác nhận"
          busy={busy}
          submitDisabled={pay_code.trim() === '' || note.trim().length < 3 || refund_error !== ''}
        />
      }
    >
      <div className="space-y-3 text-sm">
        <label htmlFor="fmi_assign_pay_code" className="block font-semibold text-slate-700">
          Nội dung chuyển khoản của đơn (dạng CS...)
        </label>
        <Input
          id="fmi_assign_pay_code"
          value={pay_code}
          onChange={(event) => set_pay_code(event.target.value.toUpperCase())}
          placeholder="Ví dụ: CS176382012345"
          className={`${ADMIN_INPUT} ${CODE_TEXT}`}
          autoFocus
        />
        {lookup_error && <p className="text-xs text-red-600">{lookup_error}</p>}
        {order && order.payment_status.toLowerCase() === 'paid' && (
          <p className="text-xs font-semibold text-red-600">Đơn {order.pay_code} đã thanh toán rồi.</p>
        )}
        {order && transfer && <AmountCheck received={transfer.amount} needed={order.total_price} />}
        {extra > 0 && <RefundFields value={refund} onChange={set_refund} maxAmount={extra} cap="extra" idPrefix="fmi_assign_refund" />}
        <label htmlFor="fmi_assign_note" className="block font-semibold text-slate-700">
          Ghi chú lý do gán
        </label>
        <Textarea
          id="fmi_assign_note"
          value={note}
          onChange={(event) => set_note(event.target.value)}
          placeholder="Ví dụ: Khách ghi sai nội dung, đã gọi xác nhận SĐT / Thiếu 5.000 đ, khách trả tiền mặt"
          rows={3}
          maxLength={300}
        />
        <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {/* one span: in a flex row every loose text and <b> would become its own column */}
          <span>
            Đơn sẽ được chuyển sang <b>đã thanh toán</b> và gửi email vé cho khách, kể cả khi tiền thiếu hoặc dư: hãy ghi rõ lý
            do. Tìm đơn ở trang Đơn hàng theo SĐT hoặc email khách; nội dung chuyển khoản nằm trong chi tiết đơn.
          </span>
        </p>
      </div>
    </AdminDialog>
  );
}

// ============================================================
// SET-ASIDE DIALOG
// ============================================================

function IgnoreDialog(props: { transfer: UnmatchedTransfer | null; onClose: () => void; onDone: () => void }) {
  const { transfer, onClose, onDone } = props;
  const [note, set_note] = useState('');
  const [refund, set_refund] = useState<RefundInput>(empty_refund);
  const [busy, set_busy] = useState(false);
  const refund_error = transfer ? refund_problem(refund, transfer.amount ?? null) : '';

  useEffect(() => {
    set_note('');
    set_refund(empty_refund());
  }, [transfer?.id]);

  const submit = async () => {
    if (!transfer) return;
    set_busy(true);
    try {
      await ignoreUnmatchedTransferApi(transfer.id, note.trim(), refund_payload(refund));
      notify.success('Đã bỏ qua khoản chuyển');
      onClose();
      onDone();
    } catch (error) {
      notify.error(error);
    } finally {
      set_busy(false);
    }
  };

  return (
    <AdminDialog
      open={!!transfer}
      onClose={onClose}
      title="Bỏ qua chuyển khoản"
      subtitle={
        transfer
          ? `${format_money(transfer.amount)} · ${transfer.content || 'không có nội dung'}${
              receiving_account(transfer) ? ` · vào TK ${receiving_account(transfer)}` : ''
            }`
          : ''
      }
      size="sm"
      mode="form"
      dirty={note.trim() !== '' || refund.enabled}
      busy={busy}
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={submit}
          submitText="Bỏ qua"
          busy={busy}
          submitDisabled={note.trim().length < 3 || refund_error !== ''}
          tone="danger"
        />
      }
    >
      <div className="space-y-2 text-sm">
        <RefundFields value={refund} onChange={set_refund} maxAmount={transfer?.amount ?? null} idPrefix="fmi_ignore_refund" />
        <label htmlFor="fmi_ignore_note" className="block font-semibold text-slate-700">
          Lý do
        </label>
        <Textarea
          id="fmi_ignore_note"
          value={note}
          onChange={(event) => set_note(event.target.value)}
          placeholder="Ví dụ: Không phải tiền vé / Đã hoàn tiền cho khách ngày ..."
          rows={3}
          maxLength={300}
        />
      </div>
    </AdminDialog>
  );
}
