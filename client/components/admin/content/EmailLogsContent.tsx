import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { resendBookingEmailApi } from '@/lib/api';
import { getEmailLogListApi } from '@/lib/api/email-logs';
import { vnDayBoundIso } from '@/lib/audit-diff';
import { useHasStaffPermission, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { formatVnDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CodeText } from '@/components/admin/common/CodeText';
import { notify } from '@/components/admin/common/notify';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import {
  AdminFilterBar,
  DateRangeFilter,
  FilterGroup,
  FilterSearch,
  FilterSegment,
  FilterSelect
} from '@/components/admin/common/AdminFilterBar';
import {
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import {
  Mail,
  Key,
  Ticket,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Send,
  User as UserIcon
} from 'lucide-react';
import { EMAIL_TYPE_OPTIONS, email_type_label } from '@/lib/emailTypeLabels';
import { email_log_later_time } from '@/lib/emailLogTimes';

// "Nhật ký email". In this file, in order:
//   filters (in the address bar: ?q=&status=&type=&recipient_type=&from=&to=), the list, the detail, "Gửi lại".
// Staff who are not Super Admin see the mails of their branches' orders and staff, and the customer account mails
// (the server limits the lines).

// ==== CONSTANTS ====
// The filters with their "show everything" value. Other screens link here with these keys.
export const EMAIL_LOG_FILTER_DEFAULTS = {
  q: '',
  // '' / 'sent' / 'failed' / 'pending'
  status: '',
  // an email_type of EMAIL_TYPE_OPTIONS
  type: '',
  // '' / 'user' / 'staff'
  recipient_type: '',
  // yyyy-mm-dd, Vietnam days, both included
  from: '',
  to: ''
};

const PAGE_SIZE = 20; // rows per page when the address has none
const PAGE_SIZE_OPTIONS = [20, 50, 100];

// Same words as the status badge of each row (render_email_status)
const STATUS_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'sent', label: 'Đã gửi' },
  { value: 'failed', label: 'Gửi lỗi' },
  { value: 'pending', label: 'Đang chờ' }
];

const TYPE_OPTIONS = [{ value: '', label: 'Mọi loại email' }, ...EMAIL_TYPE_OPTIONS];

const RECIPIENT_OPTIONS = [
  { value: '', label: 'Mọi người nhận' },
  { value: 'user', label: 'Khách hàng' },
  { value: 'staff', label: 'Nhân viên' }
];

const RESEND_NO_RIGHT_HINT = 'Cần quyền soát vé (xác nhận vé) để gửi lại email vé';

const recipient_type_label = (recipientType?: string | null) =>
  recipientType === 'staff' ? 'Nhân viên' : 'Khách hàng';

// Email status as a standard badge: sent / failed / anything else is still waiting in the queue
const email_status_key = (emailStatus: string) => (emailStatus === 'sent' || emailStatus === 'failed' ? emailStatus : 'queued');

// The badge says "Gửi lỗi" for a failed mail (the shared badge says "Thất bại"), like the status filter and the
// "Email gửi lỗi" tab of "Việc cần xử lý"
const render_email_status = (emailStatus: string) =>
  email_status_key(emailStatus) === 'failed' ? (
    <StatusBadge tone="danger">Gửi lỗi</StatusBadge>
  ) : (
    <StatusBadge status={email_status_key(emailStatus)} />
  );

// Only a failed ticket email of an order can be sent again (the server checks that the order is paid)
const is_resendable = (log: any) => log?.email_type === 'booking_confirmation' && log?.status === 'failed' && Boolean(log?.booking_id);

// The clipboard can be blocked (no permission, not https), so a failure is reported instead of ignored
const copy_text = async (text: string, what: string) => {
  try {
    await navigator.clipboard.writeText(text);
    notify.copied(what);
  } catch {
    notify.error('Không sao chép được, hãy chọn và sao chép thủ công');
  }
};

const getTypeIcon = (type: string) => {
  switch (type) {
    case 'welcome':
      return <UserIcon size={14} className="text-blue-500" />;
    case 'reset_password':
    case 'otp':
    case 'staff_otp':
    case 'staff_credentials':
      return <Key size={14} className="text-amber-500" />;
    case 'booking_confirmation':
      return <Ticket size={14} className="text-emerald-500" />;
    default:
      return <Mail size={14} className="text-slate-500" />;
  }
};

// A small boxed fact of the detail modal
function InfoBox({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={`${ADMIN_CARD} flex flex-col gap-1 p-4`}>
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <span className="break-words text-sm font-semibold text-slate-900">{children}</span>
    </div>
  );
}

// "Gửi lại" on the row of a failed ticket email; greyed out with the reason when the right is missing.
// The span carries the tooltip because a disabled button gets no mouse events.
function ResendRowButton({ allowed, onClick }: { allowed: boolean; onClick: () => void }) {
  const text = allowed ? 'Gửi lại email vé' : RESEND_NO_RIGHT_HINT;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <button
            type="button"
            aria-label={text}
            disabled={!allowed}
            onClick={onClick}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-blue-600 transition-colors',
              'hover:border-blue-200 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent'
            )}
          >
            <Send className="h-4 w-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export default function EmailLogsContent() {
  const hasPermission = useHasStaffPermission();
  const isSuperAdmin = useIsSuperAdmin();
  const list = useListFilters({
    key: 'email_logs',
    defaults: EMAIL_LOG_FILTER_DEFAULTS,
    remember: ['status', 'type', 'recipient_type'],
    pageSize: PAGE_SIZE
  });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const [data, setData] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedLog, setSelectedLog] = useState<any>(null);
  const [isResendConfirmOpen, setIsResendConfirmOpen] = useState(false);
  const [isResending, setIsResending] = useState(false);
  // Only the answer of the latest request is shown (a slow older one never overwrites it)
  const pending = useRef<AbortController | null>(null);

  // The server uses the ticket_check.validate right for "Gửi lại", so the button needs it too
  const canResendRight = hasPermission('ticket_check', 'validate');

  // ==== LOAD ====
  const fetchData = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      setIsLoading(true);
      const res = await getEmailLogListApi({
        page,
        limit: pageSize,
        status: filters.status,
        email_type: filters.type,
        search: filters.q,
        recipient_type: filters.recipient_type,
        // whole Vietnam days: "Đến 30/11" includes the mails of the 30th
        from: filters.from ? vnDayBoundIso(filters.from, 'start') : '',
        to: filters.to ? vnDayBoundIso(filters.to, 'end') : '',
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      setLoadError('');
      setData(res.data);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Failed to fetch email logs:', err);
      setLoadError('Không tải được nhật ký email. Dữ liệu bên dưới có thể đã cũ.');
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchData();
    return () => pending.current?.abort();
  }, [fetchData]);

  const clear_filters = list.clear;
  // A date range is one filter, whether one or both ends are set
  const filterCount = [filters.q, filters.status, filters.type, filters.recipient_type, filters.from || filters.to].filter(Boolean).length;

  const formatDateTime = (value: string | null) => formatVnDateTime(value);

  const handleResend = async () => {
    if (!selectedLog?.booking_id) return;
    try {
      setIsResending(true);
      const res = await resendBookingEmailApi(Number(selectedLog.booking_id));
      notify.success(res?.message || 'Email vé đang được gửi lại.');
      setIsResendConfirmOpen(false);
      setIsDetailsOpen(false);
      fetchData();
    } catch (err: any) {
      notify.error(err, 'Không gửi lại được email');
    } finally {
      setIsResending(false);
    }
  };

  const handleViewDetails = (log: any) => {
    setSelectedLog(log);
    setIsDetailsOpen(true);
  };

  const openResendConfirm = (log: any) => {
    setSelectedLog(log);
    setIsResendConfirmOpen(true);
  };

  // ==== FILTER BAR ====
  // Row 1: search | status (one click shows the failed mails) | type + recipient. Row 2: the dates.
  const renderToolbar = () => (
    <AdminFilterBar
      summary={loading_count_text(isLoading, total, `${total} email`)}
      activeCount={filterCount}
      onClear={clear_filters}
      secondRow={
        <DateRangeFilter
          label="Ngày tạo"
          from={filters.from}
          to={filters.to}
          onChange={(from, to) => setFilters({ from, to })}
        />
      }
    >
      <FilterSearch
        value={filters.q}
        onSearch={(text) => setFilter('q', text)}
        placeholder="Email người nhận, mã đặt vé, tiêu đề"
      />
      <FilterSegment label="Trạng thái gửi" value={filters.status} onChange={(value) => setFilter('status', value)} options={STATUS_OPTIONS} />
      <FilterGroup>
        <FilterSelect label="Loại email" value={filters.type} onChange={(value) => setFilter('type', value)} options={TYPE_OPTIONS} />
        <FilterSelect
          label="Người nhận"
          value={filters.recipient_type}
          onChange={(value) => setFilter('recipient_type', value)}
          options={RECIPIENT_OPTIONS}
          widthClass="w-40"
        />
      </FilterGroup>
    </AdminFilterBar>
  );

  // ==== TABLE ====
  // "Gửi lúc …" / "Gửi lỗi lúc …" under the creation time, only when it is a different minute
  const renderLaterTime = (log: any) => {
    const later = email_log_later_time(log);
    if (!later) return null;
    const isFailed = later.kind === 'failed';
    return (
      <div className={`flex items-center gap-1.5 text-[11px] font-medium ${isFailed ? 'text-red-600' : 'text-emerald-600'}`}>
        {isFailed ? <AlertCircle size={10} /> : <CheckCircle2 size={10} />}
        {later.label} {later.time}
      </div>
    );
  };

  // The recipient may be a long address: it wraps instead of widening the table
  const renderRecipientCell = (log: any) => (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
        <span className="break-all">{log.recipient}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
            log.recipient_type === 'staff' ? 'bg-violet-100 text-violet-700' : 'bg-sky-100 text-sky-700'
          }`}
        >
          {recipient_type_label(log.recipient_type)}
        </span>
      </span>
      <span className="line-clamp-1 text-[11px] italic text-slate-500">{log.subject}</span>
      {log.booking_code && (
        <span className="text-[11px] text-blue-600">
          Mã đặt vé: <CodeText>{log.booking_code}</CodeText>
        </span>
      )}
      {log.status === 'failed' && log.error_message && (
        <span className="line-clamp-1 text-[11px] text-red-600" title={log.error_message}>
          Lỗi: {log.error_message}
        </span>
      )}
    </div>
  );

  const renderLogRow = (log: any) => (
    <TableRow key={log.id} className="border-b border-slate-200 transition-colors hover:bg-slate-50">
      <TableCell className={`whitespace-normal ${ADMIN_COL_TEXT}`}>{renderRecipientCell(log)}</TableCell>
      <TableCell className={ADMIN_COL_TEXT}>
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-slate-100 p-2">{getTypeIcon(log.email_type)}</div>
          <span className="text-xs font-semibold text-slate-700">{email_type_label(log.email_type)}</span>
        </div>
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        {render_email_status(log.status)}
      </TableCell>
      <TableCell className={ADMIN_COL_TEXT}>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-slate-600">
            <Clock size={10} className="text-slate-400" />
            {formatDateTime(log.created_at)}
          </div>
          {renderLaterTime(log)}
        </div>
      </TableCell>
      <TableCell className={`pr-4 ${ADMIN_COL_ACTIONS}`}>
        <RowActions>
          {is_resendable(log) && <ResendRowButton allowed={canResendRight} onClick={() => openResendConfirm(log)} />}
          <RowActionButton action="view" label="Xem chi tiết email" onClick={() => handleViewDetails(log)} />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading && data.length === 0) return <TableSkeleton rows={6} />;
    if (data.length === 0) {
      return list.isFiltered ? (
        <EmptyState title="Không có email khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có email nào" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Người nhận &amp; tiêu đề</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Loại email</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Thời gian</TableHead>
            <TableHead className={`${ADMIN_TH} pr-4 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={cn(isLoading && 'opacity-60 transition-opacity')}>{data.map(renderLogRow)}</TableBody>
      </Table>
    );
  };

  // ==== DETAIL MODAL ====
  // The sending or failure time beside "Tạo lúc", only when it is a different minute
  const renderDetailLaterTime = () => {
    const later = email_log_later_time(selectedLog);
    if (!later) return null;
    return (
      <div className="flex flex-col gap-1 text-right">
        <span className="text-xs font-medium text-slate-500">{later.label}</span>
        <span className="text-sm font-semibold text-slate-700">{later.time}</span>
      </div>
    );
  };

  const renderDetailBody = () => {
    if (!selectedLog) return null;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <InfoBox label="Người nhận">
            <span className="flex items-start gap-2 break-all">
              {selectedLog.recipient}
              <button
                type="button"
                onClick={() => copy_text(selectedLog.recipient, 'email người nhận')}
                className="shrink-0 text-slate-400 hover:text-blue-600"
                aria-label="Sao chép email người nhận"
                title="Sao chép email người nhận"
              >
                <Copy size={14} />
              </button>
            </span>
          </InfoBox>
          <InfoBox label="Loại email">{email_type_label(selectedLog.email_type)}</InfoBox>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <InfoBox label="Tài khoản">
            {selectedLog.recipient_type === 'staff' ? (
              'Nhân viên'
            ) : selectedLog.user_id ? (
              'Khách có tài khoản'
            ) : (
              <span className="font-medium italic text-slate-400">Khách vãng lai</span>
            )}
          </InfoBox>
          <InfoBox label="Mã đặt vé">{selectedLog.booking_code ? <CodeText>{selectedLog.booking_code}</CodeText> : '-'}</InfoBox>
        </div>

        <InfoBox label="Tiêu đề">{selectedLog.subject}</InfoBox>

        {selectedLog.error_message && (
          <div className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <div className="flex items-center gap-2 text-red-600">
              <AlertCircle size={18} />
              <span className="text-sm font-semibold">Thông báo lỗi chi tiết</span>
              <button
                type="button"
                onClick={() => copy_text(selectedLog.error_message, 'thông báo lỗi')}
                className="ml-auto text-red-400 hover:text-red-700"
                aria-label="Sao chép thông báo lỗi"
                title="Sao chép thông báo lỗi"
              >
                <Copy size={14} />
              </button>
            </div>
            <div className="overflow-x-auto rounded-lg border border-red-200 bg-white p-3 text-sm font-medium text-red-900">
              <p className="whitespace-pre-wrap">{selectedLog.error_message}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-slate-500">Tạo lúc</span>
            <span className="text-sm font-semibold text-slate-700">{formatDateTime(selectedLog.created_at)}</span>
          </div>
          {renderDetailLaterTime()}
        </div>
      </div>
    );
  };

  // Shown on a failed ticket email; greyed out with the reason when the right is missing
  const renderResendButton = () => {
    if (!is_resendable(selectedLog)) return undefined;
    return (
      <button
        type="button"
        onClick={() => setIsResendConfirmOpen(true)}
        disabled={!canResendRight}
        title={canResendRight ? undefined : RESEND_NO_RIGHT_HINT}
        className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <Send size={14} /> Gửi lại
      </button>
    );
  };

  const scopeNote = isSuperAdmin ? '' : ' · email của chi nhánh bạn phụ trách và email tài khoản khách';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Nhật ký email"
        description={loading_count_text(
          isLoading,
          total,
          list.isFiltered ? `${total} email khớp bộ lọc${scopeNote}` : `Tổng cộng ${total} email${scopeNote}`
        )}
        actions={<RefreshButton onClick={fetchData} loading={isLoading} />}
      />

      {renderToolbar()}

      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{loadError}</span>
          <button onClick={fetchData} className="font-semibold underline">
            Thử lại
          </button>
        </div>
      )}

      <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

      <AdminPagination
        page={page}
        totalPages={totalPages}
        onPageChange={list.setPage}
        totalLabel={loading_count_text(isLoading, total, `${total} email`)}
        pageSize={pageSize}
        onPageSizeChange={list.setPageSize}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
      />

      <AdminDialog
        open={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        mode="view"
        size="md"
        icon={selectedLog ? getTypeIcon(selectedLog.email_type) : <Mail className="h-5 w-5" />}
        title="Chi tiết nhật ký email"
        subtitle={selectedLog?.recipient}
        titleExtra={selectedLog ? render_email_status(selectedLog.status) : undefined}
        footer={<AdminDialogFooter onCancel={() => setIsDetailsOpen(false)} cancelText={ADMIN_TEXT.close} leading={renderResendButton()} />}
      >
        {renderDetailBody()}
      </AdminDialog>

      <ConfirmDialog
        open={isResendConfirmOpen}
        onOpenChange={setIsResendConfirmOpen}
        variant="info"
        title="Gửi lại email vé?"
        confirmText="Gửi lại"
        busy={isResending}
        onConfirm={handleResend}
        description={`Email vé${selectedLog?.booking_code ? ` (mã đặt vé ${selectedLog.booking_code})` : ''} sẽ được gửi lại tới địa chỉ email ghi trên đơn.`}
      />
    </div>
  );
}
