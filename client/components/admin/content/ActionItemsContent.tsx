import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, MailWarning, Send, Ticket } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { Skeleton } from '@/components/ui/skeleton';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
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
import UnmatchedTransfersContent, {
  IssueFilterBar,
  OrderCodeLink,
  SearchEmptyState,
  UNMATCHED_TRANSFERS_CHANGED_EVENT,
  clear_filters,
  useActionItemFilters
} from './UnmatchedTransfersContent';

/*
  "Việc cần xử lý": everything staff must handle by hand, on one page with one red alert in the sidebar.
  In this file, in order: constants and helpers, the page (tabs), the shared list parts (filter bar, list state), the
  orders panel, the emails panel, the note dialog.
  Tabs: unmatched transfers (UnmatchedTransfersContent), orders the system did not confirm, emails that failed.
  The open tab, its status, search and page are in the address (?tab=orders&status=done&q=CS…&page=2), so Back,
  reload and a link from another screen open the same list. Changing the tab starts that tab from its defaults.
*/

// ============================================================
// CONSTANTS AND HELPERS
// ============================================================

const ISSUE_STATUS_OPTIONS = [
  { value: 'open', label: 'Chưa xử lý' },
  { value: 'done', label: 'Đã xử lý' }
];

type TabKey = 'transfers' | 'orders' | 'emails';

const TAB_KEYS: TabKey[] = ['transfers', 'orders', 'emails'];

/** The tab named in the address, or the first one */
const tab_of = (value: string | null): TabKey => (TAB_KEYS.includes(value as TabKey) ? (value as TabKey) : 'transfers');

const format_money = (amount: number | null) => formatVnd(amount);

const notify_changed = () => window.dispatchEvent(new Event(UNMATCHED_TRANSFERS_CHANGED_EVENT));

/** The money of a row against the order's price: "Thiếu 150.000 đ" (red), "Dư 50.000 đ" (orange), "Đủ tiền" (green) */
function money_gap(issue: OrderIssue): { text: string; className: string } | null {
  if (issue.reason === 'sepay_duplicate') return { text: 'Tiền về thêm', className: 'text-sky-700' };
  if (issue.amount_received === null || issue.amount_needed === null) return null;
  const difference = Math.round(issue.amount_received) - Math.round(issue.amount_needed);
  if (difference < 0) return { text: `Thiếu ${format_money(-difference)}`, className: 'text-red-600' };
  if (difference > 0) return { text: `Dư ${format_money(difference)}`, className: 'text-orange-600' };
  return { text: 'Đủ tiền', className: 'text-emerald-700' };
}

/**
 * The refund filled in when "Đã hoàn tiền cho khách" is ticked: the extra part of too much money, else all the money
 * received (late, short or duplicate money goes back whole).
 */
function suggested_refund(issue: OrderIssue): number | null {
  if (issue.amount_received === null) return null;
  return issue.reason === 'sepay_overpaid' ? extra_of(issue.amount_received, issue.amount_needed) : issue.amount_received;
}

/**
 * A sending error in plain Vietnamese; the provider's own text stays behind "Xem chi tiết". Brevo answers with its
 * HTTP status (mail-service.ts: "Gửi email qua Brevo thất bại: 401 {...}").
 */
function email_error_text(raw: string): string {
  const text = raw.toLowerCase();
  const status = Number((raw.match(/brevo thất bại:\s*(\d{3})/i) || [])[1] || 0);
  if (text.includes('brevo_api_key')) return 'Chưa cấu hình khóa API của dịch vụ gửi email (Brevo).';
  if (status === 401 || text.includes('api key') || text.includes('unauthorized')) {
    return 'Dịch vụ gửi email từ chối khóa API (cần kiểm tra cấu hình Brevo).';
  }
  if (status === 402 || text.includes('credits')) return 'Tài khoản Brevo đã hết lượt gửi email.';
  if (status === 400 && text.includes('email')) return 'Địa chỉ email người nhận không hợp lệ.';
  if (status === 429) return 'Gửi quá nhiều email cùng lúc, dịch vụ tạm chặn.';
  if (status >= 500) return 'Dịch vụ gửi email đang gặp lỗi.';
  if (text.includes('timeout') || text.includes('fetch failed') || text.includes('network')) {
    return 'Không kết nối được dịch vụ gửi email.';
  }
  return 'Gửi email không thành công.';
}

// ============================================================
// PAGE
// ============================================================

export default function ActionItemsContent() {
  const [search_params, set_search_params] = useSearchParams();
  const tab = tab_of(search_params.get('tab'));
  const set_tab = (key: TabKey) => set_search_params({ tab: key }, { replace: true });
  const tab_bar = useRef<HTMLDivElement>(null);
  const [counts, set_counts] = useState({ unmatched: 0, orders: 0, emails: 0 });
  // Until the first count reply the tabs show placeholder badges, not nothing and then a number
  const [counts_loading, set_counts_loading] = useState(true);
  const [reload_key, set_reload_key] = useState(0);

  const load_counts = useCallback(async () => {
    try {
      const oData = await getActionItemsCountApi();
      set_counts({ unmatched: oData.unmatched, orders: oData.orders, emails: oData.emails });
    } catch {
      // The tab numbers are a help; the lists still load
    } finally {
      set_counts_loading(false);
    }
  }, []);

  useEffect(() => {
    void load_counts();
    window.addEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, load_counts);
    return () => window.removeEventListener(UNMATCHED_TRANSFERS_CHANGED_EVENT, load_counts);
  }, [load_counts]);

  // On a narrow screen the open tab (also one opened from a link) is scrolled into the tab bar (again once the
  // numbers have widened the tabs)
  useEffect(() => {
    const bar = tab_bar.current;
    const active = bar?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!bar || !active) return;
    if (active.offsetLeft + active.offsetWidth > bar.scrollLeft + bar.clientWidth || active.offsetLeft < bar.scrollLeft) {
      bar.scrollLeft = active.offsetLeft;
    }
  }, [tab, counts]);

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
          <RefreshButton
            onClick={() => {
              set_reload_key((key) => key + 1);
              void load_counts();
            }}
          />
        }
      />

      {/* One row on a phone too: the tabs scroll sideways; the grey line is a shadow so the blue underline covers it */}
      <div ref={tab_bar} className="relative mb-5 flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_0_#e2e8f0] sm:gap-2" role="tablist">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => set_tab(item.key)}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors sm:px-4 ${
              tab === item.key ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {item.label}
            {counts_loading && <Skeleton className="h-5 w-6 rounded-full" />}
            {!counts_loading && item.count > 0 && (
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
// SHARED: the list loader (the filter bar and the empty list are in UnmatchedTransfersContent)
// ============================================================

function useIssueList<T>(kind: 'orders' | 'emails', reload_key: number) {
  const list = useActionItemFilters();
  // A status of the other tabs (matched / ignored) typed in the address reads as "waiting"
  const status: 'open' | 'done' = list.filters.status === 'done' ? 'done' : 'open';
  const { page, pageSize } = list;
  const query = list.filters.q;
  const [items, set_items] = useState<T[]>([]);
  const [total, set_total] = useState(0);
  const [loading, set_loading] = useState(true);
  // Only the answer of the last request is shown (the search sends one per pause in typing)
  const last_request = useRef(0);

  const load = useCallback(async () => {
    const request_no = ++last_request.current;
    set_loading(true);
    try {
      const oData = await getActionItemsApi<T>(kind, status, page, pageSize, query);
      if (request_no !== last_request.current) return;
      set_items(oData.items || []);
      set_total(oData.total || 0);
    } catch (error) {
      if (request_no === last_request.current) notify.error(error, 'Không tải được danh sách');
    } finally {
      if (request_no === last_request.current) set_loading(false);
    }
  }, [kind, status, page, pageSize, query]);

  useEffect(() => {
    void load();
  }, [load, reload_key]);

  return { list, status, query, items, total, loading, load };
}

function ResolvedCell({ resolved }: { resolved: OrderIssue['resolved'] }) {
  if (!resolved) return null;
  return (
    <div className="space-y-1 text-xs text-slate-600">
      <StatusBadge tone="success">{resolved.how === 'confirmed' ? 'Đã xác nhận vé' : 'Đã xử lý'}</StatusBadge>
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
        Tiền đã về nhưng hệ thống không tự xác nhận vé (trễ hạn, thiếu / dư, chuyển trùng, sai tài khoản). Hợp lệ thì bấm
        "Xác nhận vé", không thì "Đã xử lý"; cả hai đều ghi lý do.
      </p>
      <IssueFilterBar
        list={list.list}
        statusOptions={ISSUE_STATUS_OPTIONS}
        status={list.status}
        placeholder="Mã CS…, mã vé, tên, SĐT, email, số tiền (120.000 / 120k)"
        summary={loading_count_text(list.loading, list.total, `${list.total} đơn`)}
      />

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {list.loading ? (
          <TableSkeleton rows={4} />
        ) : list.items.length === 0 ? (
          list.query ? (
            <SearchEmptyState onClear={clear_filters(list.list)} />
          ) : (
            <EmptyState
              title={list.status === 'open' ? 'Không có đơn nào cần xử lý' : 'Chưa có đơn đã xử lý'}
              description={list.status === 'open' ? 'Mọi khoản tiền về đều đã được xác nhận tự động.' : undefined}
            />
          )
        ) : (
          <table className="w-full min-w-[860px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} w-[150px] px-4 py-3 ${ADMIN_COL_TEXT}`}>Thời gian</th>
                <th className={`${ADMIN_TH} w-[220px] px-4 py-3 ${ADMIN_COL_TEXT}`}>Lý do</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Đơn / khách</th>
                <th className={`${ADMIN_TH} w-[160px] px-4 py-3 ${ADMIN_COL_NUM}`}>Nhận / cần</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${list.status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>{list.status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.items.map((issue) => (
                <tr key={issue.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatVnDateTime(issue.created_at)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={issue.reason === 'sepay_duplicate' || issue.reason === 'sepay_wrong_account' ? 'info' : 'warning'}>
                      {issue.reason_label}
                    </StatusBadge>
                    {issue.details && <p className="mt-1 text-xs text-slate-500">{issue.details}</p>}
                  </td>
                  <OrderCell issue={issue} />
                  <MoneyCell issue={issue} />
                  <td className={`px-4 py-3 ${list.status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>
                    {issue.resolved ? (
                      <ResolvedCell resolved={issue.resolved} />
                    ) : can_act ? (
                      <div className="flex flex-wrap justify-end gap-2">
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
        page={list.list.page}
        totalPages={Math.max(1, Math.ceil(list.total / list.list.pageSize))}
        onPageChange={list.list.setPage}
        totalLabel={loading_count_text(list.loading, list.total, `${list.total} đơn`)}
        pageSize={list.list.pageSize}
        onPageSizeChange={list.list.setPageSize}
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
        refundSuggested={confirm_target ? extra_of(confirm_target.amount_received, confirm_target.amount_needed) : null}
        refundCap="extra"
        onSubmit={async (note, refund) => {
          if (confirm_target) await confirm_ticket(confirm_target, note, refund);
        }}
      />

      <NoteDialog
        open={!!note_target}
        title="Đánh dấu đã xử lý"
        subtitle={note_target ? `${note_target.pay_txt_code} · ${note_target.reason_label}` : ''}
        summary={note_target ? <MoneySummary issue={note_target} /> : null}
        placeholder={
          note_target?.reason === 'sepay_wrong_account'
            ? 'Ví dụ: Đã chuyển nội bộ về tài khoản chi nhánh ngày ...'
            : 'Ví dụ: Đã hoàn tiền 200.000 đ cho khách ngày ... / Đã gọi khách, khách chuyển bù'
        }
        onClose={() => set_note_target(null)}
        refundMaxAmount={note_target ? note_target.amount_received : null}
        refundSuggested={note_target ? suggested_refund(note_target) : null}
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

/** The order's code, the customer, the bank reference; the receiving account only when it is the problem */
function OrderCell({ issue }: { issue: OrderIssue }) {
  return (
    <td className="px-4 py-3 text-xs text-slate-700">
      <OrderCodeLink code={issue.pay_txt_code} size="base" />
      <p title={issue.customer_email || undefined}>
        {issue.customer_name}
        {issue.customer_phone ? ` · ${issue.customer_phone}` : ''}
      </p>
      {issue.reason === 'sepay_wrong_account' && issue.receiving_account ? (
        <p className="text-slate-400">
          TK nhận <CodeText>{issue.receiving_account}</CodeText>
        </p>
      ) : (
        issue.bank_ref && (
          <p className="text-slate-400">
            Mã GD <CodeText>{issue.bank_ref}</CodeText>
          </p>
        )
      )}
    </td>
  );
}

/** Received, needed and the gap between them */
function MoneyCell({ issue }: { issue: OrderIssue }) {
  const gap = money_gap(issue);
  return (
    <td className={`whitespace-nowrap px-4 py-3 text-xs ${ADMIN_COL_NUM}`}>
      <p className="text-sm font-bold text-slate-800">{format_money(issue.amount_received)}</p>
      <p className="text-slate-500">cần {format_money(issue.amount_needed)}</p>
      {gap && <p className={`font-semibold ${gap.className}`}>{gap.text}</p>}
    </td>
  );
}

/** The money line on top of "Đánh dấu đã xử lý": received against the price, or the second payment of a paid order */
function MoneySummary({ issue }: { issue: OrderIssue }) {
  if (issue.reason !== 'sepay_duplicate') return <AmountCheck received={issue.amount_received} needed={issue.amount_needed} />;
  return (
    <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
      Nhận thêm <b className="whitespace-nowrap">{format_money(issue.amount_received)}</b> cho đơn đã thanh toán (giá đơn{' '}
      <span className="whitespace-nowrap">{format_money(issue.amount_needed)}</span>)
    </p>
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
        Email gửi không thành công. Email vé: bấm "Gửi lại email vé". Email OTP / đặt lại mật khẩu: người nhận tự yêu cầu lại được,
        chỉ cần bấm "Đã xử lý".
      </p>
      <IssueFilterBar
        list={list.list}
        statusOptions={ISSUE_STATUS_OPTIONS}
        status={list.status}
        placeholder="Email người nhận"
        summary={loading_count_text(list.loading, list.total, `${list.total} email`)}
      />

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {list.loading ? (
          <TableSkeleton rows={4} />
        ) : list.items.length === 0 ? (
          list.query ? (
            <SearchEmptyState onClear={clear_filters(list.list)} />
          ) : (
            <EmptyState
              icon={<MailWarning className="h-6 w-6" />}
              title={list.status === 'open' ? 'Không có email gửi lỗi' : 'Chưa có email đã xử lý'}
              description={list.status === 'open' ? 'Mọi email gần đây đều đã gửi thành công.' : undefined}
            />
          )
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Thời gian</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Loại email</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Người nhận</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Lỗi</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${list.status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>{list.status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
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
                  <td className="max-w-[300px] px-4 py-3 text-xs">
                    <EmailError raw={issue.error_message} />
                  </td>
                  <td className={`px-4 py-3 ${list.status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>
                    {issue.resolved ? (
                      <ResolvedCell resolved={issue.resolved} />
                    ) : can_act ? (
                      <div className="flex flex-wrap justify-end gap-2">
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
        page={list.list.page}
        totalPages={Math.max(1, Math.ceil(list.total / list.list.pageSize))}
        onPageChange={list.list.setPage}
        totalLabel={loading_count_text(list.loading, list.total, `${list.total} email`)}
        pageSize={list.list.pageSize}
        onPageSizeChange={list.list.setPageSize}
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

/** The error in plain words, with the provider's own text behind "Xem chi tiết" */
function EmailError({ raw }: { raw: string }) {
  if (!raw) return <span className="text-slate-400">—</span>;
  return (
    <div>
      <p className="font-medium text-red-600">{email_error_text(raw)}</p>
      <details className="mt-1 text-slate-500">
        <summary className="cursor-pointer select-none font-medium text-blue-700 hover:underline">Xem chi tiết</summary>
        <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
          {raw.trim()}
        </p>
      </details>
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
  /** Filled in as the refund when "Đã hoàn tiền cho khách" is ticked */
  refundSuggested?: number | null;
  /** Shown above the fields (for example the amount received against the price) */
  summary?: React.ReactNode;
  noteLabel?: string;
  submitText?: string;
}) {
  const { open, title, subtitle, placeholder, onClose, onSubmit, withRefund = false, refundMaxAmount = null, refundCap = 'received' } = props;
  const { summary = null, noteLabel = 'Ghi chú cách đã xử lý', submitText = 'Lưu', refundSuggested = null } = props;
  const [note, set_note] = useState('');
  const [refund, set_refund] = useState<RefundInput>(empty_refund);
  const [busy, set_busy] = useState(false);
  // The refund's problem shows once save was pressed (or the amount was changed), never as soon as the box is ticked
  const [tried, set_tried] = useState(false);
  const refund_error = withRefund ? refund_problem(refund, refundMaxAmount, refundCap) : '';

  // Reset while rendering the opening frame (not in an effect after it), so the last note never shows for a frame
  const [was_open, set_was_open] = useState(open);
  if (open !== was_open) {
    set_was_open(open);
    if (open) {
      set_note('');
      set_refund(empty_refund());
      set_tried(false);
    }
  }

  const submit = async () => {
    if (refund_error) {
      set_tried(true);
      return;
    }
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
          submitDisabled={note.trim().length < 3}
        />
      }
    >
      <div className="space-y-2 text-sm">
        {summary}
        {withRefund && (
          <RefundFields
            value={refund}
            onChange={set_refund}
            maxAmount={refundMaxAmount}
            cap={refundCap}
            suggestedAmount={refundSuggested}
            showError={tried}
            idPrefix="fmi_action_item_refund"
          />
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
