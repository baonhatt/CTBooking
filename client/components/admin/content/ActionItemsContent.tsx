import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MailWarning, RefreshCw, Send, Ticket } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_BTN_OUTLINE, ADMIN_CARD, ADMIN_TABLE_HEAD, ADMIN_TEXT, ADMIN_TH } from '@/components/admin/common/adminTokens';
import {
  AmountCheck,
  RefundFields,
  RefundSummary,
  empty_refund,
  extra_of,
  refund_payload,
  refund_problem,
  type RefundCap,
  type RefundInput
} from '@/components/admin/common/RefundFields';
import type { RefundPayload } from '@/lib/api/admin';
import { useStaffPermission } from '@/hooks/useStaffPermission';
import {
  actOnActionItemApi,
  getActionItemsApi,
  getActionItemsCountApi,
  type EmailIssue,
  type OrderIssue
} from '@/lib/api/admin';
import { email_type_label } from '@/lib/emailTypeLabels';
import { formatVnDateTime, formatVnd } from '@/lib/format';
import UnmatchedTransfersContent, { UNMATCHED_TRANSFERS_CHANGED_EVENT } from './UnmatchedTransfersContent';

/*
  "Việc cần xử lý": everything staff must handle by hand, on one page with one red alert in the sidebar.
  In this file, in order: constants and helpers, the page (tabs), the orders panel, the emails panel, the note dialog.
  Tabs: unmatched transfers (UnmatchedTransfersContent), orders the system did not confirm, emails that failed.
*/

// ============================================================
// CONSTANTS AND HELPERS
// ============================================================

const PAGE_SIZE = 20;

type TabKey = 'transfers' | 'orders' | 'emails';

const format_money = (amount: number | null) => formatVnd(amount);

const notify_changed = () => window.dispatchEvent(new Event(UNMATCHED_TRANSFERS_CHANGED_EVENT));

// ============================================================
// PAGE
// ============================================================

export default function ActionItemsContent() {
  const [tab, set_tab] = useState<TabKey>('transfers');
  const [counts, set_counts] = useState({ unmatched: 0, orders: 0, emails: 0 });
  const [reload_key, set_reload_key] = useState(0);

  const load_counts = useCallback(async () => {
    try {
      const oData = await getActionItemsCountApi();
      set_counts({ unmatched: oData.unmatched, orders: oData.orders, emails: oData.emails });
    } catch {
      // The tab numbers are a help; the lists still load
    }
  }, []);

  useEffect(() => {
    void load_counts();
    window.addEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, load_counts);
    return () => window.removeEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, load_counts);
  }, [load_counts]);

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: 'transfers', label: 'Chuyển khoản chưa khớp', count: counts.unmatched },
    { key: 'orders', label: 'Đơn chưa xác nhận', count: counts.orders },
    { key: 'emails', label: 'Email gửi lỗi', count: counts.emails }
  ];

  return (
    <div>
      <PageHeader
        title="Việc cần xử lý"
        description="Những việc hệ thống không tự làm được: tiền về không khớp đơn, đơn chưa được xác nhận tự động, email gửi lỗi."
        actions={
          <button
            type="button"
            className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}
            onClick={() => {
              set_reload_key((key) => key + 1);
              void load_counts();
            }}
          >
            <RefreshCw className="h-4 w-4" />
            {ADMIN_TEXT.refresh}
          </button>
        }
      />

      <div className="mb-5 flex flex-wrap gap-2 border-b border-slate-200">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => set_tab(item.key)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              tab === item.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {item.label}
            {item.count > 0 && (
              <span className="rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-bold text-white">{item.count}</span>
            )}
          </button>
        ))}
      </div>

      {/* "Làm mới" raises reload_key: the open tab reloads and keeps its status, search and page */}
      {tab === 'transfers' && <UnmatchedTransfersContent reload_key={reload_key} />}
      {tab === 'orders' && <OrdersPanel reload_key={reload_key} />}
      {tab === 'emails' && <EmailsPanel reload_key={reload_key} />}
    </div>
  );
}

// ============================================================
// SHARED: open / done filter and the list loader
// ============================================================

function StatusFilter({ value, onChange }: { value: 'open' | 'done'; onChange: (value: 'open' | 'done') => void }) {
  return (
    <div className="mb-4 flex gap-2">
      {(['open', 'done'] as const).map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={`h-10 rounded-xl px-4 text-sm font-semibold transition-colors ${
            value === key ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {key === 'open' ? 'Chưa xử lý' : 'Đã xử lý'}
        </button>
      ))}
    </div>
  );
}

function useIssueList<T>(kind: 'orders' | 'emails', reload_key: number) {
  const [status, set_status] = useState<'open' | 'done'>('open');
  const [page, set_page] = useState(1);
  const [items, set_items] = useState<T[]>([]);
  const [total, set_total] = useState(0);
  const [loading, set_loading] = useState(true);

  const load = useCallback(async () => {
    set_loading(true);
    try {
      const oData = await getActionItemsApi<T>(kind, status, page, PAGE_SIZE);
      set_items(oData.items || []);
      set_total(oData.total || 0);
    } catch (error) {
      notify.error(error, 'Không tải được danh sách');
    } finally {
      set_loading(false);
    }
  }, [kind, status, page]);

  useEffect(() => {
    void load();
  }, [load, reload_key]);

  const change_status = (value: 'open' | 'done') => {
    set_status(value);
    set_page(1);
  };

  return { status, change_status, page, set_page, items, total, loading, load };
}

function ResolvedCell({ resolved }: { resolved: OrderIssue['resolved'] }) {
  if (!resolved) return null;
  return (
    <div className="space-y-1 text-xs text-slate-600">
      <StatusBadge tone="success">Đã xử lý</StatusBadge>
      {resolved.note && <p className="text-slate-500">{resolved.note}</p>}
      <RefundSummary refund={resolved.refund} />
      <p className="text-slate-400">
        {resolved.by || 'Hệ thống'} · {formatVnDateTime(resolved.at)}
      </p>
    </div>
  );
}

// ============================================================
// ORDERS THE SYSTEM DID NOT CONFIRM
// ============================================================

function OrdersPanel({ reload_key }: { reload_key: number }) {
  const can_act = useStaffPermission('ticket_check', 'validate');
  const list = useIssueList<OrderIssue>('orders', reload_key);
  const [note_target, set_note_target] = useState<OrderIssue | null>(null);
  const [confirm_target, set_confirm_target] = useState<OrderIssue | null>(null);

  const after_change = () => {
    notify_changed();
    void list.load();
  };

  // "Xác nhận vé": the money of this row becomes the order's payment, with the staff member's note (and the part of
  // too much money sent back, when there is one)
  const confirm_ticket = async (issue: OrderIssue, note: string, refund?: RefundPayload) => {
    const oData = await actOnActionItemApi('orders', issue.id, 'confirm', note, refund);
    notify.success('Đã xác nhận vé', oData.message);
    if (oData.voucher_slot_unavailable) notify.warning('Mã giảm giá của đơn đã hết lượt', 'Đơn vẫn được xác nhận vì tiền đã nhận.');
    set_confirm_target(null);
    after_change();
  };

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Tiền đã về nhưng hệ thống không tự xác nhận vé, vì một trong các lý do: tiền về sau hạn thanh toán 10 phút; đơn đã hủy
        hoặc hết hạn; khách chuyển thiếu hoặc dư; đơn đã thanh toán rồi mà tiền lại về thêm; tiền vào tài khoản khác với tài khoản
        của chi nhánh. Nếu hợp lệ, bấm "Xác nhận vé"; nếu không, bấm "Đã xử lý". Cả hai đều phải ghi lý do.
      </p>
      <StatusFilter value={list.status} onChange={list.change_status} />

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {list.loading ? (
          <TableSkeleton rows={4} />
        ) : list.items.length === 0 ? (
          <EmptyState
            title={list.status === 'open' ? 'Không có đơn nào cần xử lý' : 'Chưa có đơn đã xử lý'}
            description={list.status === 'open' ? 'Mọi khoản tiền về đều đã được xác nhận tự động.' : undefined}
          />
        ) : (
          <table className="w-full min-w-[860px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Thời gian</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Lý do</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Đơn / khách</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-right`}>Nhận / cần</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>{list.status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.items.map((issue) => (
                <tr key={issue.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatVnDateTime(issue.created_at)}</td>
                  <td className="max-w-[260px] px-4 py-3">
                    <StatusBadge tone={issue.reason === 'sepay_duplicate' || issue.reason === 'sepay_wrong_account' ? 'info' : 'warning'}>
                      {issue.reason_label}
                    </StatusBadge>
                    <p className="mt-1 text-xs text-slate-500">{issue.details}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <p>
                      <CodeText>{issue.pay_txt_code}</CodeText>
                    </p>
                    <p>{issue.customer_name}</p>
                    <p className="text-slate-500">
                      {issue.customer_phone} · {issue.customer_email}
                    </p>
                    {issue.bank_ref && (
                      <p className="text-slate-400">
                        Mã GD: <CodeText>{issue.bank_ref}</CodeText>
                      </p>
                    )}
                    {issue.receiving_account && (
                      <p className="text-slate-400">
                        TK nhận: <CodeText>{issue.receiving_account}</CodeText>
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right text-xs">
                    <p className="font-bold text-slate-800">{format_money(issue.amount_received)}</p>
                    <p className="text-slate-500">cần {format_money(issue.amount_needed)}</p>
                  </td>
                  <td className="px-4 py-3">
                    {issue.resolved ? (
                      <ResolvedCell resolved={issue.resolved} />
                    ) : can_act ? (
                      <div className="flex flex-wrap gap-2">
                        {issue.payment_status.toLowerCase() !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => set_confirm_target(issue)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <Ticket className="h-4 w-4" /> Xác nhận vé
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => set_note_target(issue)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Đã xử lý
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Cần quyền "Soát vé – Xác nhận vé"</span>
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
        page={list.page}
        totalPages={Math.max(1, Math.ceil(list.total / PAGE_SIZE))}
        onPageChange={list.set_page}
        totalLabel={`${list.total} đơn`}
      />

      <NoteDialog
        open={!!confirm_target}
        title="Xác nhận vé"
        subtitle={confirm_target ? `${confirm_target.pay_txt_code} · ${confirm_target.reason_label}` : ''}
        summary={confirm_target ? <AmountCheck received={confirm_target.amount_received} needed={confirm_target.amount_needed} /> : null}
        noteLabel="Ghi chú lý do xác nhận"
        placeholder="Ví dụ: Khách chuyển sau hạn, đã gọi xác nhận / Thiếu 5.000 đ, khách đã chuyển bù"
        submitText="Xác nhận vé"
        onClose={() => set_confirm_target(null)}
        withRefund={!!confirm_target && extra_of(confirm_target.amount_received, confirm_target.amount_needed) > 0}
        refundMaxAmount={confirm_target ? extra_of(confirm_target.amount_received, confirm_target.amount_needed) : null}
        refundCap="extra"
        onSubmit={async (note, refund) => {
          if (confirm_target) await confirm_ticket(confirm_target, note, refund);
        }}
      />

      <NoteDialog
        open={!!note_target}
        title="Đánh dấu đã xử lý"
        subtitle={note_target ? `${note_target.pay_txt_code} · ${note_target.reason_label}` : ''}
        placeholder={
          note_target?.reason === 'sepay_wrong_account'
            ? 'Ví dụ: Đã chuyển nội bộ về tài khoản chi nhánh ngày ...'
            : 'Ví dụ: Đã hoàn tiền 200.000 đ cho khách ngày ... / Đã gọi khách, khách chuyển bù'
        }
        onClose={() => set_note_target(null)}
        refundMaxAmount={note_target ? note_target.amount_received : null}
        withRefund={note_target?.reason !== 'sepay_wrong_account'}
        onSubmit={async (note, refund) => {
          if (!note_target) return;
          await actOnActionItemApi('orders', note_target.id, 'resolve', note, refund);
          notify.success('Đã đánh dấu đã xử lý');
          set_note_target(null);
          after_change();
        }}
      />
    </div>
  );
}

// ============================================================
// EMAILS THAT FAILED
// ============================================================

function EmailsPanel({ reload_key }: { reload_key: number }) {
  const can_act = useStaffPermission('ticket_check', 'validate');
  const list = useIssueList<EmailIssue>('emails', reload_key);
  const [note_target, set_note_target] = useState<EmailIssue | null>(null);
  const [busy_id, set_busy_id] = useState<number | null>(null);

  const after_change = () => {
    notify_changed();
    void list.load();
  };

  const resend = async (issue: EmailIssue) => {
    set_busy_id(issue.id);
    try {
      await actOnActionItemApi('emails', issue.id, 'resend');
      notify.success('Đã gửi lại email vé', issue.recipient);
      after_change();
    } catch (error) {
      notify.error(error);
    } finally {
      set_busy_id(null);
    }
  };

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Các email gửi không thành công. Email vé: bấm "Gửi lại email vé". Email mã OTP hoặc đặt lại mật khẩu: người nhận tự yêu cầu
        lại được, bạn chỉ cần bấm "Đã xử lý".
      </p>
      <StatusFilter value={list.status} onChange={list.change_status} />

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {list.loading ? (
          <TableSkeleton rows={4} />
        ) : list.items.length === 0 ? (
          <EmptyState
            icon={<MailWarning className="h-6 w-6" />}
            title={list.status === 'open' ? 'Không có email gửi lỗi' : 'Chưa có email đã xử lý'}
            description={list.status === 'open' ? 'Mọi email gần đây đều đã gửi thành công.' : undefined}
          />
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Thời gian</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Loại email</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Người nhận</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>Lỗi</th>
                <th className={`${ADMIN_TH} px-4 py-3 text-left`}>{list.status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.items.map((issue) => (
                <tr key={issue.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatVnDateTime(issue.created_at)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge tone="neutral">{email_type_label(issue.email_type)}</StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{issue.recipient}</td>
                  <td className="max-w-[280px] break-words px-4 py-3 text-xs text-red-600">{issue.error_message || '—'}</td>
                  <td className="px-4 py-3">
                    {issue.resolved ? (
                      <ResolvedCell resolved={issue.resolved} />
                    ) : can_act ? (
                      <div className="flex flex-wrap gap-2">
                        {issue.can_resend && (
                          <button
                            type="button"
                            disabled={busy_id === issue.id}
                            onClick={() => void resend(issue)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            <Send className="h-4 w-4" /> Gửi lại email vé
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => set_note_target(issue)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          <CheckCircle2 className="h-4 w-4" /> Đã xử lý
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Cần quyền "Soát vé – Xác nhận vé"</span>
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
        page={list.page}
        totalPages={Math.max(1, Math.ceil(list.total / PAGE_SIZE))}
        onPageChange={list.set_page}
        totalLabel={`${list.total} email`}
      />

      <NoteDialog
        open={!!note_target}
        title="Đánh dấu đã xử lý"
        subtitle={note_target ? `${email_type_label(note_target.email_type)} · ${note_target.recipient}` : ''}
        placeholder="Ví dụ: Khách đã nhận mã qua điện thoại / Email khách sai, đã gọi xác nhận"
        onClose={() => set_note_target(null)}
        onSubmit={async (note) => {
          if (!note_target) return;
          await actOnActionItemApi('emails', note_target.id, 'resolve', note);
          notify.success('Đã đánh dấu đã xử lý');
          set_note_target(null);
          after_change();
        }}
      />
    </div>
  );
}

// ============================================================
// NOTE DIALOG
// ============================================================

function NoteDialog(props: {
  open: boolean;
  title: string;
  subtitle: string;
  placeholder: string;
  onClose: () => void;
  onSubmit: (note: string, refund?: RefundPayload) => Promise<void>;
  /** Money rows: the refund fields, the refund never above this amount */
  withRefund?: boolean;
  refundMaxAmount?: number | null;
  /** Whether refundMaxAmount is all the money received or only the extra part */
  refundCap?: RefundCap;
  /** Shown above the fields (for example the amount received against the price) */
  summary?: React.ReactNode;
  noteLabel?: string;
  submitText?: string;
}) {
  const { open, title, subtitle, placeholder, onClose, onSubmit, withRefund = false, refundMaxAmount = null, refundCap = 'received' } = props;
  const { summary = null, noteLabel = 'Ghi chú cách đã xử lý', submitText = 'Lưu' } = props;
  const [note, set_note] = useState('');
  const [refund, set_refund] = useState<RefundInput>(empty_refund);
  const [busy, set_busy] = useState(false);
  const refund_error = withRefund ? refund_problem(refund, refundMaxAmount, refundCap) : '';

  useEffect(() => {
    if (open) {
      set_note('');
      set_refund(empty_refund());
    }
  }, [open]);

  const submit = async () => {
    set_busy(true);
    try {
      await onSubmit(note.trim(), withRefund ? refund_payload(refund) : undefined);
    } catch (error) {
      notify.error(error);
    } finally {
      set_busy(false);
    }
  };

  return (
    <AdminDialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="sm"
      mode="form"
      dirty={note.trim() !== '' || refund.enabled}
      busy={busy}
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={submit}
          submitText={submitText}
          busy={busy}
          submitDisabled={note.trim().length < 3 || refund_error !== ''}
        />
      }
    >
      <div className="space-y-2 text-sm">
        {summary}
        {withRefund && (
          <RefundFields value={refund} onChange={set_refund} maxAmount={refundMaxAmount} cap={refundCap} idPrefix="fmi_action_item_refund" />
        )}
        <label htmlFor="fmi_action_item_note" className="block font-semibold text-slate-700">
          {noteLabel}
        </label>
        <Textarea
          id="fmi_action_item_note"
          value={note}
          onChange={(event) => set_note(event.target.value)}
          placeholder={placeholder}
          rows={3}
          maxLength={300}
        />
      </div>
    </AdminDialog>
  );
}
