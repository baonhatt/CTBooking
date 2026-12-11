import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Link2, Search, XCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import { AdminFilterBar, DateRangeFilter, FilterSearch, FilterSegment } from '@/components/admin/common/AdminFilterBar';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { useListFilters, type ListFilters } from '@/components/admin/common/useListFilters';
import {
  ADMIN_CARD,
  ADMIN_INPUT,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { Skeleton } from '@/components/ui/skeleton';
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
  getTransferSuggestionsApi,
  getUnmatchedTransfersApi,
  ignoreUnmatchedTransferApi,
  type TransferSuggestion,
  type UnmatchedTransfer
} from '@/lib/api/admin';

/*
  "Chuyển khoản chưa khớp": money SePay reported that matched no order (customer wrote a wrong transfer text,
  or the money is not ticket money). Staff assign it to an order (the order becomes paid) or set it aside; both need
  a note. Assigning suggests the unpaid orders the money may belong to (same amount, a code close to the one written,
  the customer's phone, the branch of the receiving account, ordered shortly before), with a search for any other; it
  shows the order's price against the money (short / too much) and records the refund of the extra.
  The list filters: status, search, and "Từ – Đến" on the day the money arrived (?from=&to=, yyyy-mm-dd, Vietnam days).
  In this file, in order: constants, the list parts shared with the other tabs of "Việc cần xử lý" (filters in the
  address, filter bar, "Không tìm thấy", order code link), helpers, the page, the assign dialog, the set-aside dialog.
*/

// ============================================================
// CONSTANTS
// ============================================================

// Fired after an assign / set-aside so the red alert in the sidebar refreshes its count at once
export const UNMATCHED_TRANSFERS_CHANGED_EVENT = 'unmatched-transfers-changed';

const STATUS_OPTIONS: Array<{ value: UnmatchedTransfer['status']; label: string }> = [
  { value: 'open', label: 'Chưa xử lý' },
  { value: 'matched', label: 'Đã gán vào đơn' },
  { value: 'ignored', label: 'Đã bỏ qua' }
];

// The empty list of each status pill, no search or date on
const EMPTY_TITLES: Record<UnmatchedTransfer['status'], string> = {
  open: 'Không có chuyển khoản nào cần xử lý',
  matched: 'Chưa có khoản nào đã gán vào đơn',
  ignored: 'Chưa có khoản nào bị bỏ qua'
};

// ============================================================
// SHARED WITH THE OTHER TABS OF "VIỆC CẦN XỬ LÝ" (ActionItemsContent imports them from here)
// ============================================================

/** Rows per page when the address has none (the server allows up to 50) */
export const ACTION_ITEMS_PAGE_SIZE = 20;

/** The list filters of every tab: status ('open' = waiting) and the search text */
export const ACTION_ITEM_FILTER_DEFAULTS = { status: 'open', q: '' };
export type ActionItemFilters = typeof ACTION_ITEM_FILTER_DEFAULTS;

/** The filters of the open tab, in the address. Status and search are never remembered between visits. */
export function useActionItemFilters(): ListFilters<ActionItemFilters> {
  return useListFilters({ key: 'action_items', defaults: ACTION_ITEM_FILTER_DEFAULTS, pageSize: ACTION_ITEMS_PAGE_SIZE });
}

/** The transfers tab also filters on the day the money arrived (the other tabs read only status and search) */
const TRANSFER_FILTER_DEFAULTS = { ...ACTION_ITEM_FILTER_DEFAULTS, from: '', to: '' };

/** The filters that hide rows: every one but the status pill (it chooses the list, it does not hide rows) */
const hiding_filters = (list: ListFilters<any>) => Object.keys(list.filters).filter((name) => name !== 'status');

/** How many filters hide rows (the "Bỏ lọc (n)" number) */
export const hiding_filter_count = (list: ListFilters<any>) => hiding_filters(list).filter((name) => list.filters[name]).length;

/** The search text (and the dates) back to empty; the status pill stays */
export const clear_filters = (list: ListFilters<any>) => () =>
  list.setFilters(Object.fromEntries(hiding_filters(list).map((name) => [name, ''])));

/** The filter bar of a tab: status pills, the search, then any other filter of the tab; "N kết quả · Bỏ lọc" at the end */
export function IssueFilterBar(props: {
  list: ListFilters<any>;
  statusOptions: Array<{ value: string; label: string }>;
  status: string;
  placeholder: string;
  summary: string;
  children?: React.ReactNode;
}) {
  const { list, statusOptions, status, placeholder, summary, children } = props;
  return (
    <AdminFilterBar
      className="mb-4"
      summary={summary}
      activeCount={hiding_filter_count(list)}
      onClear={clear_filters(list)}
    >
      <FilterSegment label="Trạng thái" value={status} onChange={(value) => list.setFilter('status', value)} options={statusOptions} />
      <FilterSearch value={list.filters.q} onSearch={(text) => list.setFilter('q', text)} placeholder={placeholder} className="sm:w-80" />
      {children}
    </AdminFilterBar>
  );
}

/** Nothing found by the filters: never "all handled", so staff do not think the work is done (P1) */
export function SearchEmptyState({ onClear, description = 'Không có mục nào khớp từ khóa.' }: { onClear: () => void; description?: string }) {
  return <EmptyState title="Không tìm thấy" description={description} action={<ClearFiltersButton onClick={onClear} />} />;
}

/** A transfer code (CS…) that opens the order in "Đơn hàng", searched by that code */
export function OrderCodeLink({ code, size }: { code: string; size?: 'sm' | 'base' | 'lg' }) {
  if (!code) return <span className="text-slate-400">—</span>;
  return (
    <Link to={`/transactions?q=${encodeURIComponent(code)}`} title="Mở đơn này ở Đơn hàng" className="rounded hover:bg-blue-50 hover:underline">
      <CodeText size={size} className="text-blue-700">
        {code}
      </CodeText>
    </Link>
  );
}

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
  const list = useListFilters({ key: 'action_items', defaults: TRANSFER_FILTER_DEFAULTS, pageSize: ACTION_ITEMS_PAGE_SIZE });
  // A status of the other tabs ("done") typed in the address reads as "waiting"
  const status: UnmatchedTransfer['status'] = STATUS_OPTIONS.some((option) => option.value === list.filters.status)
    ? (list.filters.status as UnmatchedTransfer['status'])
    : 'open';
  const { q: query, from, to } = list.filters;
  const { page, pageSize } = list;
  const [items, set_items] = useState<UnmatchedTransfer[]>([]);
  const [total, set_total] = useState(0);
  const [loading, set_loading] = useState(true);
  const [assign_target, set_assign_target] = useState<UnmatchedTransfer | null>(null);
  const [ignore_target, set_ignore_target] = useState<UnmatchedTransfer | null>(null);
  // Only the answer of the last request is shown (the search sends one per pause in typing)
  const last_request = useRef(0);

  const load = useCallback(async () => {
    const request_no = ++last_request.current;
    set_loading(true);
    try {
      const oData = await getUnmatchedTransfersApi({ status, q: query, from, to, page, pageSize });
      if (request_no !== last_request.current) return;
      set_items(oData.items || []);
      set_total(oData.total || 0);
    } catch (error) {
      if (request_no === last_request.current) notify.error(error, 'Không tải được danh sách chuyển khoản');
    } finally {
      if (request_no === last_request.current) set_loading(false);
    }
  }, [status, query, from, to, page, pageSize]);

  useEffect(() => {
    void load();
  }, [load, reload_key]);

  const after_change = () => {
    window.dispatchEvent(new Event(UNMATCHED_TRANSFERS_CHANGED_EVENT));
    void load();
  };

  const total_pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div>
      <p className="mb-4 text-sm text-slate-500">
        Tiền đã vào tài khoản nhưng không khớp đơn nào (ghi sai nội dung, hoặc không phải tiền vé). Gán vào đúng đơn để xác
        nhận vé, hoặc bỏ qua kèm lý do.
      </p>

      <IssueFilterBar
        list={list}
        statusOptions={STATUS_OPTIONS}
        status={status}
        placeholder="Nội dung CK, SĐT, mã GD, số tiền (120.000 / 120k)"
        summary={loading_count_text(loading, total, `${total} khoản chuyển`)}
      >
        <DateRangeFilter label="Tiền về" from={from} to={to} onChange={(next_from, next_to) => list.setFilters({ from: next_from, to: next_to })} />
      </IssueFilterBar>

      <div className={`${ADMIN_CARD} overflow-x-auto`}>
        {loading ? (
          <TableSkeleton rows={5} />
        ) : items.length === 0 ? (
          hiding_filter_count(list) > 0 ? (
            <SearchEmptyState
              onClear={clear_filters(list)}
              description={from || to ? 'Không có khoản chuyển nào khớp từ khóa và khoảng ngày đã chọn.' : undefined}
            />
          ) : (
            <EmptyState
              title={EMPTY_TITLES[status]}
              description={status === 'open' ? 'Mọi khoản tiền vào đều đã khớp với đơn.' : undefined}
            />
          )
        ) : (
          <table className="w-full min-w-[760px] text-sm">
            <thead className={ADMIN_TABLE_HEAD}>
              <tr>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Thời gian</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_NUM}`}>Số tiền</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Nội dung chuyển khoản</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${ADMIN_COL_TEXT}`}>Mã giao dịch</th>
                <th className={`${ADMIN_TH} px-4 py-3 ${status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>{status === 'open' ? 'Xử lý' : 'Kết quả'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatVnDateTime(item.transfer_at || item.created_at)}</td>
                  <td className={`whitespace-nowrap px-4 py-3 ${ADMIN_COL_NUM}`}>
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
                  <td className={`px-4 py-3 ${status === 'open' ? ADMIN_COL_ACTIONS : ADMIN_COL_TEXT}`}>
                    {item.status === 'open' ? (
                      can_resolve ? (
                        <div className="flex flex-wrap justify-end gap-2">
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
                          <>
                            <StatusBadge tone="success">Đã gán vào đơn</StatusBadge>
                            {item.pay_txt_code ? (
                              <p>
                                <OrderCodeLink code={item.pay_txt_code} />
                              </p>
                            ) : null}
                          </>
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
        onPageChange={list.setPage}
        totalLabel={loading_count_text(loading, total, `${total} khoản chuyển`)}
        pageSize={pageSize}
        onPageSizeChange={list.setPageSize}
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

/** What a suggested order's state means for the staff member */
const ORDER_STATE_LABELS: Record<string, { text: string; className: string }> = {
  pending: { text: 'Chờ thanh toán', className: 'text-slate-500' },
  expired: { text: 'Hết hạn thanh toán', className: 'font-semibold text-amber-700' },
  failed: { text: 'Thanh toán lỗi', className: 'font-semibold text-red-600' }
};

/** Wait this long after the last key before searching */
const SEARCH_DELAY_MS = 350;
const SEARCH_MIN_LENGTH = 2;

type SuggestionState = {
  items: TransferSuggestion[];
  receiving_branches: string[];
  searched: boolean;
  loading: boolean;
  error: string;
  // The transfer the last reply was for: until the first reply of the opened transfer, everything shows as loading
  answered_for: number | null;
};

const EMPTY_SUGGESTIONS: SuggestionState = {
  items: [],
  receiving_branches: [],
  searched: false,
  loading: false,
  error: '',
  answered_for: null
};

/**
 * The orders the transfer may belong to: the suggestions when the dialog opens, then the results of the search box
 * (after a short pause in typing). The branches of the receiving account come with the first answer.
 */
function useTransferSuggestions(transfer_id: number | null, search_text: string) {
  const [state, set_state] = useState<SuggestionState>(EMPTY_SUGGESTIONS);
  const query = search_text.trim().length >= SEARCH_MIN_LENGTH ? search_text.trim() : '';

  useEffect(() => {
    set_state(EMPTY_SUGGESTIONS);
  }, [transfer_id]);

  useEffect(() => {
    if (!transfer_id) return;
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        set_state((previous) => ({ ...previous, loading: true, error: '' }));
        getTransferSuggestionsApi(transfer_id, query || undefined)
          .then((oData) => {
            if (cancelled) return;
            set_state((previous) => ({
              items: oData.items || [],
              receiving_branches: previous.receiving_branches.length ? previous.receiving_branches : oData.receiving_branches || [],
              searched: !!oData.searched,
              loading: false,
              error: '',
              answered_for: transfer_id
            }));
          })
          .catch((error) => {
            if (cancelled) return;
            set_state((previous) => ({
              ...previous,
              items: [],
              loading: false,
              error: error?.message || 'Không tải được đơn gợi ý.',
              answered_for: transfer_id
            }));
          });
      },
      query ? SEARCH_DELAY_MS : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [transfer_id, query]);

  // From the frame the dialog opens: no "Không thuộc chi nhánh nào" / "Không có đơn nào khớp" before the first reply
  const is_first_reply_pending = transfer_id !== null && state.answered_for !== transfer_id;
  return is_first_reply_pending ? { ...EMPTY_SUGGESTIONS, loading: true } : state;
}

/** The money: amount, bank time, receiving account (with its branches) and the text the customer wrote */
function TransferSummary(props: { transfer: UnmatchedTransfer; branches: string[]; branchesLoading: boolean }) {
  const { transfer, branches, branchesLoading } = props;
  const account = receiving_account(transfer);
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-3">
      <div>
        <p className="text-slate-500">Số tiền</p>
        <p className="whitespace-nowrap text-base font-bold text-slate-800">{format_money(transfer.amount)}</p>
      </div>
      <div>
        <p className="text-slate-500">Thời gian</p>
        <p className="font-semibold text-slate-800">{formatVnDateTime(transfer.transfer_at || transfer.created_at)}</p>
      </div>
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <p className="text-slate-500">TK nhận</p>
        {branchesLoading ? (
          <Skeleton className="my-0.5 h-4 w-28" />
        ) : (
          <p className="font-semibold text-slate-800">{branches.length ? branches.join(', ') : account ? 'Không thuộc chi nhánh nào' : '—'}</p>
        )}
        {account && <CodeText className="text-slate-500">{account}</CodeText>}
      </div>
      <div className="col-span-2 min-w-0 sm:col-span-3">
        <p className="text-slate-500">Nội dung chuyển khoản</p>
        <p className="break-words text-slate-800">{transfer.content ? <CodeText>{transfer.content}</CodeText> : 'Không có nội dung'}</p>
      </div>
    </div>
  );
}

/** One order to pick: code and price, customer and state, then the chips saying why it may be the one */
function SuggestionOption(props: { suggestion: TransferSuggestion; selected: boolean; onSelect: () => void }) {
  const { suggestion, selected, onSelect } = props;
  const state = ORDER_STATE_LABELS[suggestion.payment_status];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full gap-3 rounded-xl border p-3 text-left transition-colors ${
        selected ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-500' : 'border-slate-200 hover:bg-slate-50'
      }`}
    >
      <span
        className={`mt-1 h-4 w-4 shrink-0 rounded-full bg-white ${selected ? 'border-[5px] border-blue-600' : 'border-2 border-slate-300'}`}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <CodeText size="base" className="text-slate-800">
            {suggestion.pay_txt_code}
          </CodeText>
          <span className="whitespace-nowrap font-bold text-slate-800">{format_money(suggestion.total_price)}</span>
        </span>
        <span className="block text-xs text-slate-600">
          {[suggestion.customer_name, suggestion.customer_phone, `đặt ${formatVnDateTime(suggestion.created_at)}`].filter(Boolean).join(' · ')}
          {state && <span className={state.className}> · {state.text}</span>}
        </span>
        {suggestion.reasons.length > 0 && (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {suggestion.reasons.map((reason) => (
              <span
                key={reason.kind}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  reason.tone === 'match' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-600'
                }`}
              >
                {reason.label}
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

/** The suggested (or found) orders and the search box for another one */
function SuggestionPicker(props: {
  state: SuggestionState;
  pay_code: string;
  onSelect: (pay_code: string) => void;
  search_text: string;
  onSearch: (text: string) => void;
}) {
  const { state, pay_code, onSelect, search_text, onSearch } = props;
  const hint = state.searched ? 'Đơn chưa thanh toán / hết hạn, 30 ngày gần đây' : 'Đơn chưa thanh toán / hết hạn, 3 ngày gần đây';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="font-semibold text-slate-700">{state.searched ? 'Kết quả tìm' : 'Đơn có thể khớp'}</p>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      <div className="space-y-2" role="radiogroup" aria-label="Đơn có thể khớp">
        {state.items.map((suggestion) => (
          <SuggestionOption
            key={suggestion.pay_txt_code}
            suggestion={suggestion}
            selected={suggestion.pay_txt_code === pay_code}
            onSelect={() => onSelect(suggestion.pay_txt_code)}
          />
        ))}
      </div>
      {state.loading && state.items.length === 0 && <p className="text-xs text-slate-500">Đang tìm đơn…</p>}
      {state.error && <p className="text-xs text-red-600">{state.error}</p>}
      {!state.loading && !state.error && state.items.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500">
          {state.searched ? 'Không tìm thấy đơn chưa thanh toán nào.' : 'Không có đơn nào khớp số tiền, mã hoặc SĐT trong nội dung.'}
        </p>
      )}
      <label htmlFor="fmi_assign_search" className="block pt-1 text-xs font-medium text-slate-600">
        Không thấy? Tìm đơn khác
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          id="fmi_assign_search"
          value={search_text}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Mã CS…, mã vé, SĐT, tên khách"
          className={`${ADMIN_INPUT} pl-9`}
        />
      </div>
    </div>
  );
}

function AssignDialog(props: { transfer: UnmatchedTransfer | null; onClose: () => void; onDone: () => void }) {
  const { transfer, onClose, onDone } = props;
  const [pay_code, set_pay_code] = useState('');
  const [search_text, set_search_text] = useState('');
  const [note, set_note] = useState('');
  const [refund, set_refund] = useState<RefundInput>(empty_refund);
  const [busy, set_busy] = useState(false);
  // The refund's problem shows once save was pressed (or the amount was changed)
  const [tried, set_tried] = useState(false);
  const suggestions = useTransferSuggestions(transfer?.id ?? null, search_text);
  const { order, lookup_error } = useAssignOrder(pay_code);
  const extra = order && transfer ? extra_of(transfer.amount, order.total_price) : 0;
  const refund_error = extra > 0 ? refund_problem(refund, extra, 'extra') : '';
  const picked_from_list = suggestions.items.some((item) => item.pay_txt_code === pay_code);
  const is_order_paid = !!order && order.payment_status.toLowerCase() === 'paid';
  // Assign only to an order that was found and is not paid yet: until the lookup answers, the extra to refund is unknown
  const can_assign = pay_code.trim() !== '' && note.trim().length >= 3 && !!order && !lookup_error && !is_order_paid;

  useEffect(() => {
    set_pay_code('');
    set_search_text('');
    set_note('');
    set_refund(empty_refund());
    set_tried(false);
  }, [transfer?.id]);

  // A complete code typed in the search box is chosen at once (also an order the list does not show)
  const search = (text: string) => {
    set_search_text(text);
    const code = text.toUpperCase().replace(/\s/g, '');
    if (PAY_CODE_PATTERN.test(code)) set_pay_code(code);
  };

  const submit = async () => {
    if (!transfer) return;
    if (refund_error) {
      set_tried(true);
      return;
    }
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
      size="md"
      mode="form"
      dirty={pay_code.trim() !== '' || search_text.trim() !== '' || note.trim() !== '' || refund.enabled}
      busy={busy}
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={submit}
          submitText={pay_code ? `Gán vào ${pay_code}` : 'Gán & xác nhận'}
          busy={busy}
          submitDisabled={!can_assign}
        />
      }
    >
      {transfer && (
        <div className="space-y-3 text-sm">
          <TransferSummary
            transfer={transfer}
            branches={suggestions.receiving_branches}
            branchesLoading={suggestions.answered_for !== transfer.id}
          />
          <SuggestionPicker
            state={suggestions}
            pay_code={pay_code}
            onSelect={set_pay_code}
            search_text={search_text}
            onSearch={search}
          />
          {pay_code && !picked_from_list && (
            <p className="text-xs text-slate-600">
              Đơn đã chọn: <CodeText>{pay_code}</CodeText>
            </p>
          )}
          {lookup_error && <p className="text-xs text-red-600">{lookup_error}</p>}
          {is_order_paid && order && (
            <p className="text-xs font-semibold text-red-600">Đơn {order.pay_code} đã thanh toán rồi.</p>
          )}
          {order && <AmountCheck received={transfer.amount} needed={order.total_price} />}
          {extra > 0 && (
            <RefundFields
              value={refund}
              onChange={set_refund}
              maxAmount={extra}
              cap="extra"
              suggestedAmount={extra}
              showError={tried}
              idPrefix="fmi_assign_refund"
            />
          )}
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
              do.
            </span>
          </p>
        </div>
      )}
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
  // The refund's problem shows once save was pressed (or the amount was changed)
  const [tried, set_tried] = useState(false);
  const refund_error = transfer ? refund_problem(refund, transfer.amount ?? null) : '';

  useEffect(() => {
    set_note('');
    set_refund(empty_refund());
    set_tried(false);
  }, [transfer?.id]);

  const submit = async () => {
    if (!transfer) return;
    if (refund_error) {
      set_tried(true);
      return;
    }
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
          submitDisabled={note.trim().length < 3}
          tone="danger"
        />
      }
    >
      <div className="space-y-2 text-sm">
        <RefundFields
          value={refund}
          onChange={set_refund}
          maxAmount={transfer?.amount ?? null}
          suggestedAmount={transfer?.amount ?? null}
          showError={tried}
          idPrefix="fmi_ignore_refund"
        />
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
