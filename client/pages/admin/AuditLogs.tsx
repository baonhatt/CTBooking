import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fold_search_text } from '@/lib/search-text';
import { useQuery } from '@tanstack/react-query';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { request } from '@/lib/api/http';
import { getAuditLogDetailApi } from '@/lib/api/admin-ops';
import { exportAuditLogsApi, getAuditLogsApi, type AuditLogExportRow } from '@/lib/api/audit-logs';
import { formatVnDateTime, EMPTY_VALUE } from '@/lib/format';
import { exportToCSV, formatExportDateTime, type ExportColumn } from '@/lib/exportUtils';
import { describeUserAgent } from '@/lib/user-agent';
import { cn } from '@/lib/utils';
import {
  auditChanges,
  auditNote,
  auditRecordName,
  describeListChange,
  formatAuditValue,
  isAuditRecord,
  readableAuditJson,
  EMPTY_AUDIT_VALUE
} from '@/lib/audit-diff';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, Download, History, Loader2, Search, X } from 'lucide-react';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge, type StatusTone } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import {
  AdminFilterBar,
  DateRangeFilter,
  FilterGroup,
  FilterSearch,
  FilterSelect,
  vn_today_iso,
  type FilterOption
} from '@/components/admin/common/AdminFilterBar';
import { branch_option_label, useBranchOptions, type BranchOption } from '@/components/admin/common/BranchFilterSelect';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  loading_count_text
} from '@/components/admin/common/adminTokens';

// "Nhật ký hoạt động". In this file, in order:
//   constants (filters, action and record names), StaffPicker (a select you can type in, the shared bar has none) and
//   StaffBranchSelect (the branch filter, worded for the staff's branches), the CSV columns, then the page: filters
//   in the address bar, the list, the export, the detail of one line.
// Other screens link here with ?staff=<id>&module=&action=&branch=&from=&to=&q= (the staff detail opens ?staff=<id>).
//
// Audit lines have no branch of their own: "Chi nhánh" means the branches of the staff member who acted, and a staff
// member who is not a Super Admin sees the lines of the staff of their branches plus their own (server side).

/** One line of the list. The saved values are loaded when the detail opens (AuditLogDetail). */
interface AuditLog {
  id: number;
  staffId: number;
  staffEmail: string;
  staffFullname: string;
  action: string;
  entityType: string;
  /** Readable name of the record (booking code, name ...), worked out by the server; empty when there is none */
  entity_name: string;
  /** Code of the order a line about an order or its money is about (booking code, else transfer code); '' otherwise */
  booking_code?: string;
  ipAddress?: string;
  /** Raw User-Agent of the browser; shown in words (lib/user-agent.ts), the raw text only in the detail */
  userAgent?: string | null;
  createdAt: string;
}

interface AuditLogDetail {
  /** The sentence of the line (since migration 0014); null on older lines, which keep it in oldValues */
  description?: string | null;
  oldValues?: string | null;
  newValues?: string | null;
}

interface StaffChoice {
  id: number;
  email: string;
  fullname: string;
  isActive?: boolean;
}

// ==== CONSTANTS ====
// The filters with their "show everything" value; they live in the address bar
export const AUDIT_LOG_FILTER_DEFAULTS = {
  q: '',
  // staff id
  staff: '',
  // entity type (ENTITY_LABELS key)
  module: '',
  // ACTION_LABELS key
  action: '',
  // branch id: lines by the staff of that branch ('' = every branch, of mine for branch staff)
  branch: '',
  // yyyy-mm-dd, Vietnam days, both included
  from: '',
  to: ''
};

const PAGE_SIZE = 20; // rows per page when the address has none
const PAGE_SIZE_OPTIONS = [20, 50, 100];
// The staff picker reads at most this many staff (the server's page cap)
const STAFF_PICKER_LIMIT = 100;

const ACTION_LABELS: Record<string, string> = {
  login: 'Đăng nhập',
  create: 'Thêm',
  update: 'Cập nhật',
  delete: 'Xóa',
  force_logout: 'Buộc đăng xuất',
  check_in: 'Soát vé',
  force_checkin: 'Cho vé hết hạn vào',
  reset_password: 'Đặt lại mật khẩu',
  copy: 'Sao chép',
  import: 'Nhập Excel',
  lock: 'Khóa tài khoản',
  unlock: 'Mở khóa tài khoản',
  restore: 'Khôi phục',
  archive: 'Lưu trữ',
  change_password: 'Đổi mật khẩu',
  force_change_password: 'Đổi mật khẩu lần đầu',
  update_profile: 'Tự cập nhật thông tin',
  seed: 'Khởi tạo vai trò mặc định',
  confirm_payment: 'Xác nhận thanh toán',
  cancel_payment: 'Hủy thanh toán',
  resend_booking_email: 'Gửi lại email vé',
  free_order_paid: 'Đơn 0 đ được xác nhận',
  sepay_duplicate: 'Chuyển trùng',
  sepay_insufficient: 'Chuyển thiếu',
  sepay_overpaid: 'Chuyển dư',
  sepay_late_payment: 'Tiền về sau hạn',
  unmatched_transfer_matched: 'Gán chuyển khoản',
  unmatched_transfer_ignored: 'Bỏ qua chuyển khoản',
  action_item_resolved: 'Đã xử lý'
};

// The "Hành động" filter, grouped so the 29 actions are easy to find. Every ACTION_LABELS key is in one group.
const ACTION_GROUPS: Array<{ label: string; actions: string[] }> = [
  { label: 'Thêm, sửa, xóa', actions: ['create', 'update', 'delete', 'restore', 'archive', 'copy', 'import', 'seed'] },
  {
    label: 'Tài khoản & đăng nhập',
    actions: ['login', 'force_logout', 'change_password', 'force_change_password', 'update_profile', 'reset_password', 'lock', 'unlock']
  },
  { label: 'Vé & đơn hàng', actions: ['check_in', 'force_checkin', 'confirm_payment', 'cancel_payment', 'resend_booking_email', 'free_order_paid'] },
  {
    label: 'Chuyển khoản',
    actions: [
      'sepay_duplicate',
      'sepay_insufficient',
      'sepay_overpaid',
      'sepay_late_payment',
      'unmatched_transfer_matched',
      'unmatched_transfer_ignored',
      'action_item_resolved'
    ]
  }
];

const ACTION_OPTIONS: FilterOption[] = [
  { value: '', label: 'Mọi hành động' },
  ...ACTION_GROUPS.flatMap((group) => group.actions.map((action) => ({ value: action, label: ACTION_LABELS[action], group: group.label })))
];

// Badge colour of each action (same five tones as every other status in the admin)
const ACTION_TONES: Record<string, StatusTone> = {
  login: 'neutral',
  create: 'success',
  update: 'info',
  delete: 'danger',
  force_logout: 'warning',
  check_in: 'success',
  force_checkin: 'warning',
  reset_password: 'warning',
  copy: 'info',
  import: 'info',
  lock: 'danger',
  unlock: 'success',
  restore: 'success',
  archive: 'warning',
  change_password: 'info',
  force_change_password: 'info',
  confirm_payment: 'success',
  cancel_payment: 'danger',
  resend_booking_email: 'info',
  free_order_paid: 'success',
  sepay_duplicate: 'info',
  sepay_insufficient: 'warning',
  sepay_overpaid: 'warning',
  sepay_late_payment: 'warning',
  unmatched_transfer_matched: 'success',
  unmatched_transfer_ignored: 'neutral',
  action_item_resolved: 'success'
};

const ENTITY_LABELS: Record<string, string> = {
  staff: 'Nhân viên',
  movie: 'Phim',
  booking: 'Đơn hàng',
  payment: 'Khoản tiền',
  role: 'Vai trò',
  ticket_package: 'Gói vé',
  showtimes: 'Lịch chiếu',
  user: 'Khách hàng',
  branch: 'Chi nhánh',
  voucher: 'Voucher',
  post: 'Bài viết',
  site_media: 'Tệp media',
  settings: 'Cấu hình hệ thống',
  toy: 'Đồ chơi',
  unmatched_transfer: 'Chuyển khoản chưa khớp',
  audit_log: 'Việc cần xử lý',
  email_log: 'Email gửi lỗi'
};

const ENTITY_OPTIONS = [
  { value: '', label: 'Mọi đối tượng' },
  ...Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }))
];

// The look of FilterSelect (AdminFilterBar.tsx), for the staff picker built here
const PICKER_BASE =
  'h-10 truncate rounded-xl border px-3 text-sm shadow-sm outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:opacity-60';
const PICKER_IDLE = 'border-slate-200 bg-white text-slate-700';
const PICKER_ACTIVE = 'border-blue-300 bg-blue-50 font-medium text-blue-800';

// ==== STAFF PICKER ====
// A select you can type in: the list of staff narrows to the names or emails that match. Locked staff are listed
// too (marked), their past actions stay in the log. FilterSelect cannot search, hence this control.
interface StaffPickerProps {
  value: string;
  onChange: (value: string) => void;
  staff: StaffChoice[];
  loading?: boolean;
  failed?: boolean;
  // Name to show when the chosen staff member is not in the list (more than STAFF_PICKER_LIMIT staff)
  fallbackName?: string;
}

function StaffPicker({ value, onChange, staff, loading, failed, fallbackName }: StaffPickerProps) {
  const [open, set_open] = useState(false);
  const [text, set_text] = useState('');
  const box = useRef<HTMLDivElement>(null);

  // Close on a click outside
  useEffect(() => {
    if (!open) return;
    const close_outside = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) set_open(false);
    };
    document.addEventListener('mousedown', close_outside);
    return () => document.removeEventListener('mousedown', close_outside);
  }, [open]);

  const chosen = staff.find((person) => String(person.id) === value);
  const chosen_name = value ? chosen?.fullname || fallbackName : '';
  // A staff member chosen from a link keeps their name on the button even when the list could not load
  const button_label = chosen_name
    ? chosen_name
    : loading
      ? 'Đang tải nhân viên…'
      : failed
        ? 'Không tải được nhân viên'
        : value
          ? 'Nhân viên đã chọn'
          : 'Mọi nhân viên';

  const needle = fold_search_text(text.trim());
  const matches = needle
    ? staff.filter((person) => fold_search_text(`${person.fullname} ${person.email}`).includes(needle))
    : staff;

  const pick = (next: string) => {
    onChange(next);
    set_open(false);
    set_text('');
  };

  const renderOption = (person: StaffChoice) => (
    <li key={person.id}>
      <button
        type="button"
        onClick={() => pick(String(person.id))}
        className={cn(
          'flex w-full flex-col items-start rounded-lg px-3 py-1.5 text-left hover:bg-slate-100',
          String(person.id) === value && 'bg-blue-50'
        )}
      >
        <span className="text-sm font-medium text-slate-800">
          {person.fullname}
          {person.isActive === false && <span className="ml-1.5 text-xs font-normal text-red-600">(đã khóa)</span>}
        </span>
        <span className="text-xs text-slate-500">{person.email}</span>
      </button>
    </li>
  );

  return (
    <div ref={box} className="relative inline-grid max-w-full" onKeyDown={(event) => event.key === 'Escape' && set_open(false)}>
      {/* Invisible sizers in the button's grid cell: the w-52 floor and every name the button can show, with its
          padding, gap and chevron (pr-9), so the longest name shows in full; overflow-hidden lets a phone shrink it */}
      <span aria-hidden className="invisible col-start-1 row-start-1 h-0 w-52" />
      <span aria-hidden className="invisible col-start-1 row-start-1 h-0 overflow-hidden border pl-3 pr-9 text-sm font-medium">
        {['Mọi nhân viên', fallbackName || '', ...staff.map((person) => person.fullname)].map((name, index) => (
          <span key={index} className="block whitespace-nowrap">
            {name}
          </span>
        ))}
      </span>
      <button
        type="button"
        aria-label="Nhân viên"
        aria-expanded={open}
        title={value ? `Nhân viên: ${button_label}` : 'Nhân viên'}
        disabled={loading || failed}
        onClick={() => set_open((shown) => !shown)}
        className={cn(PICKER_BASE, 'col-start-1 row-start-1 inline-flex w-full min-w-0 items-center justify-between gap-2 text-left', value ? PICKER_ACTIVE : PICKER_IDLE)}
      >
        <span className="truncate">{button_label}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open && (
        <div className={cn(ADMIN_CARD, 'absolute left-0 top-11 z-30 w-72 max-w-[calc(100vw-2rem)] p-2 shadow-lg')}>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={text}
              onChange={(event) => set_text(event.target.value)}
              placeholder="Tên hoặc email nhân viên"
              aria-label="Tìm nhân viên"
              className="h-9 w-full rounded-lg border border-slate-200 pl-8 pr-2 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <ul className="max-h-72 overflow-y-auto">
            <li>
              <button
                type="button"
                onClick={() => pick('')}
                className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100', !value && 'bg-blue-50 font-medium')}
              >
                Mọi nhân viên
              </button>
            </li>
            {matches.map(renderOption)}
            {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Không có nhân viên khớp</li>}
          </ul>
          {value && (
            <button
              type="button"
              onClick={() => pick('')}
              className="mt-1 inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-blue-700 hover:underline"
            >
              <X className="h-3 w-3" /> Bỏ chọn nhân viên
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ==== STAFF BRANCH SELECT ====
// The branch filter: lines by the staff of a branch (audit lines have no branch of their own). The same rules as
// BranchFilterSelect (hidden for staff with one branch), with the choices worded for the staff, which
// BranchFilterSelect cannot do.
interface StaffBranchSelectProps {
  value: string;
  onChange: (value: string) => void;
  branches: BranchOption[];
  loading?: boolean;
  failed?: boolean;
}

const STAFF_BRANCH_LABEL = 'Chi nhánh của nhân viên';
const STAFF_BRANCH_WIDTH = 'w-64';

function StaffBranchSelect({ value, onChange, branches, loading, failed }: StaffBranchSelectProps) {
  const is_super_admin = useStaffStore((state) => Boolean(state.staff?.isSuperAdmin));
  if (loading || failed) {
    const text = loading ? 'Đang tải chi nhánh…' : 'Không tải được chi nhánh';
    return <FilterSelect value="" onChange={() => {}} label={STAFF_BRANCH_LABEL} options={[{ value: '', label: text }]} widthClass={STAFF_BRANCH_WIDTH} disabled />;
  }
  // One branch and not a Super Admin: the list is already that branch's staff
  if (!is_super_admin && branches.length <= 1) return null;
  // Branch names stay short (fixed width); the group heading says whose branch it is
  const options: FilterOption[] = [
    { value: '', label: is_super_admin ? 'Nhân viên mọi chi nhánh' : 'Nhân viên chi nhánh của tôi' },
    ...branches.map((branch) => ({
      value: String(branch.id),
      label: branch_option_label(branch.name) + (branch.is_active === false ? ' (ngừng)' : ''),
      group: 'Nhân viên thuộc chi nhánh'
    }))
  ];
  return <FilterSelect value={value} onChange={onChange} label={STAFF_BRANCH_LABEL} options={options} widthClass={STAFF_BRANCH_WIDTH} />;
}

// ==== NAMES OF A LINE ====
// "Đơn hàng: YSV2WESC"; the internal id is never shown: without a name the label alone is shown.
// A login line is about the person who logged in, so it reads "Nhân viên: <their name>".
function formatEntityLabel(log: { action: string; entityType: string; entity_name?: string; booking_code?: string; staffFullname?: string | null }) {
  const entityLabel = ENTITY_LABELS[log.entityType] || log.entityType;
  const loginName = log.action === 'login' ? log.staffFullname || '' : '';
  const entityName = auditRecordName(log) || loginName;
  return entityName ? `${entityLabel}: ${entityName}` : entityLabel;
}

// ==== CSV ====
// The columns of "Xuất CSV": what the list and the detail show, in words; never an internal id
function auditCsvColumns(branchNames: Record<number, string>): ExportColumn<AuditLogExportRow>[] {
  return [
    { header: 'Thời gian', formatter: (row) => formatExportDateTime(row.createdAt) },
    { header: 'Nhân viên', formatter: (row) => row.staffFullname || '' },
    { header: 'Email', formatter: (row) => row.staffEmail || '' },
    { header: 'Hành động', formatter: (row) => ACTION_LABELS[row.action] || row.action },
    { header: 'Đối tượng', formatter: (row) => formatEntityLabel(row) },
    { header: 'Nội dung', formatter: (row) => auditNote(row.note, branchNames) },
    { header: 'Thiết bị', formatter: (row) => describeUserAgent(row.userAgent)?.full || '' },
    { header: 'Địa chỉ IP', formatter: (row) => row.ipAddress || '' }
  ];
}

export default function AuditLogsPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const [activeTab, setActiveTab] = useState('audit-logs');
  const list = useListFilters({
    key: 'audit_logs',
    defaults: AUDIT_LOG_FILTER_DEFAULTS,
    remember: ['module', 'action', 'branch'],
    pageSize: PAGE_SIZE
  });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false);

  // The saved values of the open line: the list does not carry them
  const {
    data: selectedDetail,
    isFetching: detailLoading,
    isError: detailFailed
  } = useQuery({
    queryKey: ['audit-log-detail', selectedLog?.id],
    queryFn: async () => (await getAuditLogDetailApi(selectedLog!.id)).log as AuditLogDetail,
    enabled: isDetailDialogOpen && !!selectedLog
  });

  // Fetch audit logs (the old rows stay on screen while the next page loads)
  const {
    data: logsData,
    isFetching: logsLoading,
    isPending: logsFirstLoad,
    isError: logsFailed,
    refetch: refetchLogs
  } = useQuery({
    queryKey: ['audit-logs', page, pageSize, filters],
    placeholderData: (previous) => previous,
    queryFn: () => getAuditLogsApi(filters, page, pageSize)
  });

  // The branches of the "Chi nhánh" filter; their names also turn branch ids in a change into names
  // (inactive branches included: old logs name them too)
  const branchOptions = useBranchOptions();
  const branchNames: Record<number, string> = useMemo(
    () => Object.fromEntries(branchOptions.branches.map((branch) => [branch.id, branch.name])),
    [branchOptions.branches]
  );
  const [showRawValues, setShowRawValues] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Staff for the "Nhân viên" filter, locked ones included (their past actions are in the log)
  const {
    data: staffData,
    isPending: staffLoading,
    isError: staffFailed
  } = useQuery({
    queryKey: ['audit-staff-filter'],
    queryFn: async () => request(`/api/admin/staff?pageSize=${STAFF_PICKER_LIMIT}&includeInactive=true`),
    staleTime: 5 * 60 * 1000
  });

  // Vietnam time, same format as the other admin screens
  const formatDate = (dateString: string) => formatVnDateTime(dateString);

  const openDetailDialog = (log: AuditLog) => {
    setShowRawValues(false);
    setSelectedLog(log);
    setIsDetailDialogOpen(true);
  };

  const logs: AuditLog[] = (logsData as any)?.items || [];
  const total = (logsData as any)?.total || 0;
  const totalPages = Math.ceil(total / pageSize);
  const staffList: StaffChoice[] = (staffData as any)?.items || [];
  // The chosen staff member's name from the lines, when the picker list does not hold them
  const chosenStaffName = useMemo(
    () => logs.find((log) => String(log.staffId) === filters.staff)?.staffFullname || '',
    [logs, filters.staff]
  );

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  // A date range is one filter, whether one or both ends are set
  const activeFilters = [filters.q, filters.staff, filters.module, filters.action, filters.branch, filters.from || filters.to];
  const filterCount = activeFilters.filter(Boolean).length;
  const hasFilter = filterCount > 0;

  const renderActionBadge = (action: string) => (
    <StatusBadge tone={ACTION_TONES[action] || 'neutral'}>{ACTION_LABELS[action] || action}</StatusBadge>
  );

  // ==== EXPORT ====
  // Every line matching the filters (all pages, up to the server's cap) as a CSV, UTF-8 with BOM for Excel
  const handleExport = async () => {
    try {
      setIsExporting(true);
      notify.info('Đang chuẩn bị dữ liệu xuất...');
      const res = await exportAuditLogsApi(filters);
      const items = res?.items || [];
      if (items.length === 0) {
        notify.error('Không có bản ghi nào khớp bộ lọc');
        return;
      }
      exportToCSV(`nhat_ky_hoat_dong_${vn_today_iso()}`, auditCsvColumns(branchNames), items);
      if (res.truncated) {
        notify.warning(`Chỉ xuất ${items.length} trong ${res.total} bản ghi`, 'Hãy thu hẹp bộ lọc (khoảng ngày, nhân viên) rồi xuất lại phần còn lại.');
      } else {
        notify.success(`Đã xuất ${items.length} bản ghi ra file CSV`);
      }
    } catch (err) {
      notify.error(err, 'Không xuất được dữ liệu');
    } finally {
      setIsExporting(false);
    }
  };

  const renderExportButton = () => (
    <button
      type="button"
      onClick={handleExport}
      disabled={isExporting || total === 0}
      title={total === 0 ? 'Không có bản ghi để xuất' : 'Xuất mọi bản ghi khớp bộ lọc'}
      className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:opacity-50`}
    >
      {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      <span>Xuất CSV</span>
    </button>
  );

  // TOOLBAR: search | staff | record | action, then the staff's branch and the dates on a second line
  const renderToolbar = () => (
    <AdminFilterBar
      summary={loading_count_text(logsFirstLoad, total, `${total} bản ghi`)}
      activeCount={filterCount}
      onClear={list.clear}
      secondRow={
        <>
          <StaffBranchSelect
            value={filters.branch}
            onChange={(value) => setFilter('branch', value)}
            branches={branchOptions.branches}
            loading={branchOptions.loading}
            failed={branchOptions.failed}
          />
          <DateRangeFilter label="Thời gian" from={filters.from} to={filters.to} onChange={(from, to) => setFilters({ from, to })} />
        </>
      }
    >
      <FilterSearch
        value={filters.q}
        onSearch={(text) => setFilter('q', text)}
        placeholder="Tên, email nhân viên hoặc nội dung ghi lại"
      />
      <StaffPicker
        value={filters.staff}
        onChange={(value) => setFilter('staff', value)}
        staff={staffList}
        loading={staffLoading}
        failed={staffFailed}
        fallbackName={chosenStaffName}
      />
      <FilterGroup>
        <FilterSelect label="Đối tượng" value={filters.module} onChange={(value) => setFilter('module', value)} options={ENTITY_OPTIONS} />
        <FilterSelect label="Hành động" value={filters.action} onChange={(value) => setFilter('action', value)} options={ACTION_OPTIONS} />
      </FilterGroup>
    </AdminFilterBar>
  );

  // TABLE: the IP and the raw browser text stay in the detail; the list names the device in words.
  // The "Xem" column (its only action) sticks to the right edge, so it stays in view when a narrow screen scrolls the table.
  const renderLogRow = (log: AuditLog) => (
    <TableRow key={log.id} className="group h-[52px] border-b border-slate-200 transition-colors hover:bg-slate-50">
      <TableCell className="whitespace-nowrap text-sm text-slate-600">{formatDate(log.createdAt)}</TableCell>
      <TableCell>
        <div className="flex flex-col">
          <span className="font-medium text-slate-900">{log.staffFullname || 'Nhân viên'}</span>
          <span className="text-xs text-slate-500">{log.staffEmail || '-'}</span>
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap">{renderActionBadge(log.action)}</TableCell>
      <TableCell className="text-sm text-slate-600">{formatEntityLabel(log)}</TableCell>
      <TableCell className="whitespace-nowrap text-sm text-slate-500">
        {describeUserAgent(log.userAgent)?.short || EMPTY_VALUE}
      </TableCell>
      <TableCell className="sticky right-0 bg-white pr-4 text-right group-hover:bg-slate-50">
        <RowActions>
          <RowActionButton action="view" onClick={() => openDetailDialog(log)} />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (logsFirstLoad) return <TableSkeleton rows={6} />;
    if (logs.length === 0) {
      return hasFilter ? (
        <EmptyState title="Không có bản ghi khớp bộ lọc" action={<ClearFiltersButton onClick={list.clear} />} />
      ) : (
        <EmptyState title="Chưa có bản ghi nào" />
      );
    }
    return (
      <Table className="[&_td]:px-3 [&_th]:px-3" /* tighter cells: every column fits the card at 1366 */>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <TableHead className={`${ADMIN_TH} py-3`}>Thời gian</TableHead>
            <TableHead className={`${ADMIN_TH} py-3`}>Nhân viên</TableHead>
            <TableHead className={`${ADMIN_TH} py-3`}>Hành động</TableHead>
            <TableHead className={`${ADMIN_TH} py-3`}>Đối tượng</TableHead>
            <TableHead className={`${ADMIN_TH} py-3`}>Thiết bị</TableHead>
            <TableHead className={`${ADMIN_TH} sticky right-0 bg-slate-50 py-3 pr-4 text-right`}>Xem</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={cn(logsLoading && 'opacity-60 transition-opacity')}>{logs.map(renderLogRow)}</TableBody>
      </Table>
    );
  };

  // DETAIL MODAL
  // "Chrome 148 trên Windows 10"; the raw User-Agent stays folded under "Chi tiết kỹ thuật" for a technical check
  const renderDevice = (log: AuditLog) => {
    const device = describeUserAgent(log.userAgent);
    if (!device) return EMPTY_VALUE;
    return (
      <>
        <span>{device.full}</span>
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold text-blue-600 hover:text-blue-700">Chi tiết kỹ thuật</summary>
          <p className="mt-1 break-all text-xs text-slate-500">{log.userAgent}</p>
        </details>
      </>
    );
  };

  const renderInfoItem = (label: string, value: ReactNode) => (
    <div className="min-w-0">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-0.5 break-words text-sm text-slate-900">{value}</div>
    </div>
  );

  // CHANGE TABLE: one row per changed field, nested JSON opened up and labelled (lib/audit-diff.ts)
  const renderAuditValue = (field: string, value: unknown) => {
    const text = formatAuditValue(field, value, branchNames);
    return text === EMPTY_AUDIT_VALUE ? <span className="italic text-slate-400">{text}</span> : text;
  };

  const renderDiffTable = (detail: AuditLogDetail) => {
    const changes = auditChanges(detail.oldValues, detail.newValues);
    // A side that holds a sentence instead of a record (a new record has no "before") gets no column
    const hasBefore = isAuditRecord(detail.oldValues);
    const hasAfter = isAuditRecord(detail.newValues);
    return (
      <div className={`${ADMIN_CARD} overflow-hidden`}>
        <table className="w-full table-fixed">
          <thead className={ADMIN_TABLE_HEAD}>
            <tr>
              <th className={`${ADMIN_TH} w-[34%] p-3 text-left`}>Thông tin</th>
              {hasBefore && <th className={`${ADMIN_TH} p-3 text-left`}>Trước</th>}
              {hasAfter && <th className={`${ADMIN_TH} p-3 text-left`}>Sau</th>}
            </tr>
          </thead>
          <tbody>
            {changes.length === 0 ? (
              <tr>
                <td colSpan={3} className="p-3 text-center text-sm text-slate-500">
                  Không có thay đổi
                </td>
              </tr>
            ) : (
              changes.map((change) => (
                <tr key={change.path} className="border-b border-slate-100 align-top last:border-b-0">
                  <td className="p-3 text-sm font-medium text-slate-700">{change.label}</td>
                  {hasBefore && (
                    <td className="whitespace-pre-wrap break-words bg-red-50 p-3 text-sm text-slate-800">
                      {renderAuditValue(change.field, change.oldValue)}
                    </td>
                  )}
                  {hasAfter && (
                    <td className="whitespace-pre-wrap break-words bg-emerald-50 p-3 text-sm text-slate-900">
                      {renderAuditValue(change.field, change.newValue)}
                      {/* A list that changed also says what was added and removed */}
                      {describeListChange(change.field, change.oldValue, change.newValue, branchNames) && (
                        <div className="mt-1 text-xs text-slate-500">
                          {describeListChange(change.field, change.oldValue, change.newValue, branchNames)}
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  };

  // NOTES: the sentence of the line (description, since migration 0014), then the sentence some older lines keep
  // instead of a record ("Tạo phim: Núi tuyết", "Xóa phim"); the same sentence is shown once
  const renderNotes = (detail: AuditLogDetail) => {
    const sentences = [detail.description, detail.oldValues, detail.newValues].map((text) => auditNote(text, branchNames));
    const notes = sentences.filter((note, index) => note && sentences.indexOf(note) === index);
    if (notes.length === 0) return null;
    return (
      <div className={`${ADMIN_CARD} space-y-1 p-4`}>
        <div className="text-xs font-medium text-slate-500">Ghi chú</div>
        {notes.map((note) => (
          <p key={note} className="text-sm text-slate-800">
            {note}
          </p>
        ))}
      </div>
    );
  };

  // RAW VIEW: the saved before/after as formatted JSON, for a technical check
  const renderRawValues = (detail: AuditLogDetail) => (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setShowRawValues((shown) => !shown)}
        className="text-xs font-semibold text-blue-600 hover:text-blue-700"
      >
        {showRawValues ? 'Ẩn dữ liệu gốc' : 'Xem dữ liệu gốc'}
      </button>
      {showRawValues && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {[
            { title: 'Trước', text: detail.oldValues },
            { title: 'Sau', text: detail.newValues }
          ]
            .filter((side) => side.text)
            .map((side) => (
              <div key={side.title} className={`${ADMIN_CARD} overflow-hidden`}>
                <div className="border-b border-slate-100 px-3 py-2 text-xs font-bold uppercase text-slate-500">{side.title}</div>
                <div className="max-h-80 overflow-auto whitespace-pre-wrap break-words p-3 text-xs text-slate-700">
                  {readableAuditJson(side.text)}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  );

  const renderDetailBody = () => {
    if (!selectedLog) return null;
    return (
      <div className="space-y-4">
        <div className={`${ADMIN_CARD} grid grid-cols-2 gap-4 p-5`}>
          {renderInfoItem('Thời gian', formatDate(selectedLog.createdAt))}
          {renderInfoItem('Nhân viên', `${selectedLog.staffFullname || 'Nhân viên'} (${selectedLog.staffEmail || '-'})`)}
          {renderInfoItem('Thiết bị', renderDevice(selectedLog))}
          {renderInfoItem('Địa chỉ IP', selectedLog.ipAddress || EMPTY_VALUE)}
          {renderInfoItem('Hành động', ACTION_LABELS[selectedLog.action] || selectedLog.action)}
          {renderInfoItem('Đối tượng', formatEntityLabel(selectedLog))}
        </div>
        {detailLoading && <TableSkeleton rows={3} />}
        {detailFailed && <p className="text-sm text-red-600">Không tải được chi tiết thay đổi.</p>}
        {!detailLoading && selectedDetail && renderNotes(selectedDetail)}
        {!detailLoading &&
          selectedDetail &&
          (isAuditRecord(selectedDetail.oldValues) || isAuditRecord(selectedDetail.newValues)) && (
            <>
              {renderDiffTable(selectedDetail)}
              {renderRawValues(selectedDetail)}
            </>
          )}
      </div>
    );
  };

  return (
    <AdminLayout
      active={activeTab as any}
      setActive={setActiveTab as any}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
    >
      <div className="space-y-4">
        <PageHeader
          title="Nhật ký hoạt động"
          description={loading_count_text(logsFirstLoad, total, hasFilter ? `${total} bản ghi khớp bộ lọc` : `Tổng cộng ${total} bản ghi`)}
          actions={
            <>
              <RefreshButton onClick={() => refetchLogs()} loading={logsLoading} />
              {renderExportButton()}
            </>
          }
        />

        {renderToolbar()}

        {logsFailed && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <span>Không tải được nhật ký hoạt động. Dữ liệu bên dưới có thể đã cũ hoặc trống.</span>
            <button onClick={() => refetchLogs()} className="font-semibold underline">
              Tải lại
            </button>
          </div>
        )}

        <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

        <AdminPagination
          page={page}
          totalPages={totalPages || 1}
          onPageChange={list.setPage}
          totalLabel={loading_count_text(logsFirstLoad, total, `${total} bản ghi`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
        />

        <AdminDialog
          open={isDetailDialogOpen}
          onClose={() => setIsDetailDialogOpen(false)}
          mode="view"
          size="lg"
          icon={<History className="h-5 w-5" />}
          title="Chi tiết hoạt động"
          titleExtra={selectedLog ? renderActionBadge(selectedLog.action) : undefined}
          footer={<AdminDialogFooter onCancel={() => setIsDetailDialogOpen(false)} cancelText={ADMIN_TEXT.close} />}
        >
          {renderDetailBody()}
        </AdminDialog>
      </div>
    </AdminLayout>
  );
}
