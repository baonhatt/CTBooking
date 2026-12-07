import React, { useState, useEffect } from 'react';
import {
    Ticket as TicketIcon,
    RefreshCw,
    Pencil,
    Trash2,
    Plus,
    Eye,
    X,
    Percent,
    CircleDollarSign,
    CalendarDays,
    Sparkles,
    Gamepad2,
    Film,
    Tag,
    RotateCcw,
    Loader2,
    Search,
    Check,
    Copy,
    ArrowUp,
    ArrowDown,
    ArrowUpDown
} from 'lucide-react';
import { formatToVNDatetimeLocal, vnDatetimeLocalToUTC } from '@/lib/utils';
import { isAfter, isBefore } from 'date-fns';
import { formatVnd, formatVnDate, formatVnDateTime } from '@/lib/format';
import { request } from '@/lib/api/http';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BranchMultiSelect } from '@/components/admin/BranchMultiSelect';
import { BranchIdsBadge } from '@/components/admin/BranchIdsBadge';
import { BranchTag, short_branch_name } from '@/components/admin/BranchTag';
import { branch_scope_of, branch_scope_payload, branch_scope_status, scope_covers_branch, type BranchScope } from '@/lib/branch-scope';
import { BranchGroupHeader, group_items_by_branch } from '@/components/admin/BranchGroups';
import { useNavigate } from 'react-router-dom';
import {
    createVoucherApi,
    updateVoucherApi,
    toggleVoucherStatusApi,
    listVRTicketPackagesForVoucher,
    getAdminBranchOptions,
    listStaffOptionsApi,
    type VoucherListFilters
} from '@/lib/api';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { VnDateTimeInput } from '@/components/admin/common/VnDateTimeInput';
import { notify } from '@/components/admin/common/notify';
import {
    ADMIN_INPUT,
    ADMIN_BTN_OUTLINE,
    ADMIN_BTN_PRIMARY,
    ADMIN_CARD,
    ADMIN_TABLE_HEAD,
    ADMIN_TEXT,
    ADMIN_TH,
    ADMIN_COL_TEXT,
    ADMIN_COL_NUM,
    ADMIN_COL_CHIP,
    ADMIN_COL_ACTIONS
} from '@/components/admin/common/adminTokens';

interface VoucherItem {
    id: number;
    code: string;
    name: string;
    description?: string;
    note?: string;
    sale_staff_id?: number | null;
    sale_name?: string | null;
    sale_email?: string | null;
    total_revenue?: number;
    scope?: string;
    discount_type: 'percent' | 'fixed';
    discount_value: number;
    max_discount?: number | null;
    min_order_value?: number | null;
    usage_limit?: number | null;
    per_user_limit?: number;
    used_count?: number;
    redemption_total_count?: number;
    valid_from?: string | null;
    valid_until?: string | null;
    // all_packages = every package of the scope; otherwise the packages in package_ids
    all_packages?: boolean;
    package_ids?: number[];
    all_branches?: boolean;
    branch_ids?: number[];
    is_active?: boolean;
    is_deleted?: boolean;
    deleted_at?: string | null;
    deleted_by_staff_name?: string | null;
    created_at?: string;
    updated_at?: string;
    created_by_staff_id?: number | null;
    updated_by_staff_id?: number | null;
    created_by_staff_name?: string;
    updated_by_staff_name?: string;
    recent_redemptions?: any[];
}

interface Props {
    data: VoucherItem[];
    totalPages: number;
    currentPage: number;
    setPage: React.Dispatch<React.SetStateAction<number>>;
    onCreate: () => void;
    onEdit: (v: VoucherItem) => void;
    onRefresh: () => Promise<void>;
    isEditOpen: boolean;
    setIsEditOpen: (open: boolean) => void;
    editData: any;
    setEditData: (d: any) => void;
    deleteVoucherApi: (id: number) => Promise<any>;
    restoreVoucherApi?: (id: number) => Promise<any>;
    isLoading?: boolean;
    showActiveOnly: boolean;
    setShowActiveOnly: (v: boolean) => void;
    scopeFilter: VoucherListFilters['scope'];
    setScopeFilter: (v: VoucherListFilters['scope']) => void;
    branches?: any[];
    selectedBranchId?: number | 'all' | null;
    setSelectedBranchId?: (id: number | 'all' | null) => void;
    selectedSaleId?: string | number;
    setSelectedSaleId?: (id: string | number) => void;
    searchText: string;
    setSearchText: (s: string) => void;
    isDeletedView?: boolean;
    onDelete?: (v: VoucherItem) => void;
    onRestore?: (v: VoucherItem) => void;
    // Status filter and sortable columns (only the active list uses them)
    statusFilter?: string;
    setStatusFilter?: (status: string) => void;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
    onSortChange?: (sortKey: string) => void;
}

// Required fields of the voucher form: the order they are checked and focused in (top to bottom on screen)
type VoucherField = 'code' | 'name' | 'discount_value' | 'valid_until' | 'packages' | 'branch_ids';
const VOUCHER_FIELD_ORDER: VoucherField[] = ['code', 'name', 'discount_value', 'valid_until', 'packages', 'branch_ids'];
const VOUCHER_FIELD_IDS: Record<VoucherField, string> = {
    code: 'fmi_voucher_code',
    name: 'fmi_voucher_name',
    discount_value: 'fmi_voucher_discount_value',
    valid_until: 'fmi_voucher_valid_until',
    packages: 'div_voucher_packages',
    branch_ids: 'div_voucher_branch_ids'
};
// Which form field's error goes away when a given editData key changes
const VOUCHER_KEY_TO_FIELD: Record<string, VoucherField> = {
    code: 'code',
    name: 'name',
    discount_value: 'discount_value',
    valid_from: 'valid_until',
    valid_until: 'valid_until',
    all_packages: 'packages',
    package_ids: 'packages',
    all_branches: 'branch_ids',
    branch_ids: 'branch_ids'
};

// How many redemptions the detail asks for: the first page, then "xem thêm" steps (the server caps at 200)
const REDEMPTION_LIMIT_STEPS = [20, 100, 200];

// A voucher counts as "nearly out" when this share of its quota is used (same rule as the server filter)
const LOW_QUOTA_SHARE = 0.9;

// The package pick-list of the form gets a name filter from this many packages on
const PACKAGE_FILTER_MIN_COUNT = 6;

// Lower case without Vietnamese accents, so "ve xem" finds "VÉ XEM PHIM"
const fold_text = (text: string): string =>
    String(text || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase();

// Red text under a form field
function FieldError({ message }: { message?: string }) {
    if (!message) return null;
    return (
        <p role="alert" className="text-[11px] text-red-600 mt-1">
            {message}
        </p>
    );
}

// A voucher is "permanent" when it has neither a start nor an end date
const is_voucher_permanent = (voucher: any): boolean => {
    if (!voucher || !voucher.id) return false;
    return !voucher.valid_until && !voucher.valid_from;
};

// Number list as a sorted copy (order does not matter for ids)
const sorted_id_list = (ids: unknown): number[] => {
    if (!Array.isArray(ids)) return [];
    return ids.map((id) => Number(id)).sort((a, b) => a - b);
};

// The packages of a voucher form or row: every package, or the ones in package_ids.
// A missing flag reads as "not all" (never silently "every package"); an empty list = no package chosen yet.
const package_choice_of = (form: any): { all_packages: boolean; package_ids: number[] } => {
    const all_packages = form?.all_packages === true || form?.all_packages === 1;
    return { all_packages, package_ids: all_packages ? [] : sorted_id_list(form?.package_ids) };
};

// Every editable field of the voucher form in a fixed shape, so two states can be compared by content
const voucher_form_snapshot = (form: any, permanent: boolean): string => {
    const source = form || {};
    return JSON.stringify({
        code: source.code || '',
        name: source.name || '',
        sale_staff_id: source.sale_staff_id ? Number(source.sale_staff_id) : null,
        note: (source.note !== undefined ? source.note : source.description) || '',
        scope: source.scope || 'all',
        discount_type: source.discount_type || 'percent',
        discount_value: Number(source.discount_value || 0),
        max_discount: Number(source.max_discount || 0),
        min_order_value: Number(source.min_order_value || 0),
        usage_limit: source.usage_limit === null || source.usage_limit === undefined ? null : Number(source.usage_limit),
        per_user_limit: Number(source.per_user_limit ?? 1),
        valid_from: permanent ? null : source.valid_from || null,
        valid_until: permanent ? null : source.valid_until || null,
        permanent,
        ...package_choice_of(source),
        ...branch_scope_of(source),
        is_active: !!(source.is_active ?? true)
    });
};

const generateRandomCode = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let s = '';
    for (let i = 0; i < 6; i++) {
        s += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return s;
};

const toLocalDatetimeString = (dateStr: string | Date | null | undefined): string => {
    if (!dateStr) return '';
    return formatToVNDatetimeLocal(dateStr);
};

const fromLocalDatetimeString = (val: string): string | null => {
    if (!val) return null;
    return vnDatetimeLocalToUTC(val);
};

const getTodayStartIso = () => {
    const d = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    const parts = formatter.formatToParts(d);
    const getPart = (type: string) => parts.find(p => p.type === type)?.value || '';
    const dateStr = `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
    return new Date(`${dateStr}T00:00:00+07:00`).toISOString();
};

const getTodayEndIso = () => {
    const d = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    const parts = formatter.formatToParts(d);
    const getPart = (type: string) => parts.find(p => p.type === type)?.value || '';
    const dateStr = `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
    return new Date(`${dateStr}T23:59:59+07:00`).toISOString();
};

// Is a ticket package sold at one of the voucher's branches? Only narrows the pick-list; the server decides at checkout.
// A voucher for every branch shows every package; a voucher with no branch chosen shows none.
function package_in_voucher_branches(pkg: any, voucher_scope: BranchScope): boolean {
    if (voucher_scope.all_branches) return true;
    const package_scope = branch_scope_of(pkg);
    return voucher_scope.branch_ids.some((branch_id) => scope_covers_branch(package_scope, branch_id));
}

// Start of a validity range in the list: "01/12" when the end date is in the same year ("01/12 → 31/12/2026")
function valid_range_start(valid_from: string, valid_until?: string | null): string {
    const start = formatVnDate(valid_from);
    if (!valid_until) return start;
    const end = formatVnDate(valid_until);
    return start.slice(-4) === end.slice(-4) ? start.slice(0, 5) : start;
}

// The branches of a voucher under its code in the list, always one line: one branch by its place name ("Vạn Hạnh Mall"),
// several as "N chi nhánh". The full names are in the tooltip. (Branch codes are random letters, so they are not used.)
function VoucherBranchLine({ voucher, branches }: { voucher: VoucherItem; branches: { id: number; name: string }[] }) {
    const scope = branch_scope_of(voucher);
    const status = branch_scope_status(scope);
    const full_names = scope.branch_ids.map(
        (branch_id) => branches.find((branch) => Number(branch.id) === branch_id)?.name || 'Chi nhánh khác'
    );
    let label: string;
    let title: string;
    if (status === 'all') {
        label = 'Tất cả chi nhánh';
        title = 'Áp dụng cho tất cả chi nhánh';
    } else if (status === 'none') {
        label = 'Chưa gắn chi nhánh';
        title = 'Voucher chưa áp dụng cho chi nhánh nào';
    } else if (full_names.length === 1) {
        label = short_branch_name(full_names[0]);
        title = full_names[0];
    } else {
        label = `${full_names.length} chi nhánh`;
        title = full_names.join('\n');
    }
    const tone =
        status === 'none'
            ? 'border-amber-200 bg-amber-50 text-amber-700'
            : status === 'all'
              ? 'border-blue-200 bg-blue-50 text-blue-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800';
    return (
        <span
            className={`inline-block max-w-[130px] truncate whitespace-nowrap rounded-md border px-1.5 py-px text-[11px] font-medium leading-4 ${tone}`}
            title={title}
        >
            {label}
        </span>
    );
}

// ==== VOUCHER DETAIL DIALOG (read-only) ====
// In this part, in order: helpers, the status chip, the 4 stat cards, the recent uses table,
// the "Điều kiện & giới hạn" card, the "Áp dụng cho" card, the system info box, then the body that puts them together.

const DAY_MS = 24 * 60 * 60 * 1000;

// Scope of a voucher as shown on its chips
const SCOPE_TEXT: Record<string, string> = { vr: 'Chỉ VR', movie: 'Chỉ phim', all: 'Cả phim và VR' };

// Money as "50.000 đ"; a missing amount reads as 0
const money_text = (value: number | string | null | undefined): string => formatVnd(Number(value || 0));

// A count as "1.234"
const count_text = (value: number): string => Number(value || 0).toLocaleString('vi-VN');

// Uses of a voucher: the list count, else the redemption count of the detail (same rule as the list row)
const voucher_used_count = (voucher: VoucherItem): number => Number(voucher.used_count ?? voucher.redemption_total_count ?? 0);

// Where the voucher stands in time (same rule as the "Hiệu lực" column of the list)
type VoucherTimeState = 'ended' | 'not_started' | 'running';
const voucher_time_state = (voucher: VoucherItem, now: Date): VoucherTimeState => {
    if (voucher.valid_until && isAfter(now, new Date(voucher.valid_until))) return 'ended';
    if (voucher.valid_from && isBefore(now, new Date(voucher.valid_from))) return 'not_started';
    return 'running';
};

// Calendar day number of a date in Vietnam time, so "Còn N ngày" counts days, not 24-hour blocks
const vn_day_number = (value: string | Date): number => {
    const [day, month, year] = formatVnDate(value).split('/').map(Number);
    return Date.UTC(year, month - 1, day) / DAY_MS;
};

// "01/12 → 20/12/2026", "Từ 01/12/2026", "Đến 20/12/2026" or "Không thời hạn"
function validity_range_text(voucher: VoucherItem): string {
    const { valid_from, valid_until } = voucher;
    if (valid_from && valid_until) return `${valid_range_start(valid_from, valid_until)} → ${formatVnDate(valid_until)}`;
    if (valid_until) return `Đến ${formatVnDate(valid_until)}`;
    if (valid_from) return `Từ ${formatVnDate(valid_from)}`;
    return 'Không thời hạn';
}

// The line under the validity range: days left, or why the voucher cannot be used now
function validity_hint_text(voucher: VoucherItem, time_state: VoucherTimeState, now: Date): string {
    if (time_state === 'ended') return 'Đã hết hạn';
    if (time_state === 'not_started') return 'Chưa bắt đầu';
    if (!voucher.valid_until) return 'Không có ngày hết hạn';
    const days_left = vn_day_number(voucher.valid_until) - vn_day_number(now);
    return days_left <= 0 ? 'Hết hạn cuối hôm nay' : `Còn ${count_text(days_left)} ngày`;
}

// Status chip of the dialog title: deleted, paused, expired, not started yet or active
function VoucherDetailStatus({ voucher }: { voucher: VoucherItem }) {
    const time_state = voucher_time_state(voucher, new Date());
    if (voucher.is_deleted || voucher.deleted_at) return <StatusBadge tone="danger" className="text-[11px]">Đã xóa</StatusBadge>;
    if (!voucher.is_active) return <StatusBadge status="inactive" className="text-[11px]" />;
    if (time_state === 'ended') return <StatusBadge tone="danger" className="text-[11px]">Đã hết hạn</StatusBadge>;
    if (time_state === 'not_started') return <StatusBadge tone="info" className="text-[11px]">Chưa bắt đầu</StatusBadge>;
    return <StatusBadge status="active" className="text-[11px]" />;
}

// Small caps heading of a detail section, with an optional note or chip on the right
function DetailSectionTitle({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }) {
    return (
        <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">{children}</h3>
            {extra}
        </div>
    );
}

// One stat card of the top strip: label, big value, a line under it
function DetailStatCard({
    label,
    value,
    hint,
    highlight = false,
    children
}: {
    label: string;
    value: React.ReactNode;
    hint: React.ReactNode;
    highlight?: boolean;
    children?: React.ReactNode;
}) {
    const card_tone = highlight ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white';
    return (
        <div className={`min-w-0 rounded-xl border p-3.5 shadow-sm ${card_tone}`}>
            <p className={`text-[11px] font-bold uppercase tracking-wide ${highlight ? 'text-emerald-700' : 'text-slate-500'}`}>{label}</p>
            <div className="mt-1.5 break-words text-base font-bold leading-tight tabular-nums sm:text-lg">{value}</div>
            {children}
            <div className="mt-1 text-xs text-slate-500">{hint}</div>
        </div>
    );
}

// Mức giảm: the amount or percent, and the minimum order under it
function DiscountStat({ voucher }: { voucher: VoucherItem }) {
    const amount = voucher.discount_type === 'percent' ? `${voucher.discount_value}%` : money_text(voucher.discount_value);
    const min_order = Number(voucher.min_order_value || 0);
    return (
        <DetailStatCard
            label="Mức giảm"
            value={<span className="text-rose-600">{amount}</span>}
            hint={min_order > 0 ? `Đơn từ ${money_text(min_order)}` : 'Không yêu cầu đơn tối thiểu'}
        />
    );
}

// Đã dùng: "x / y lượt" with a thin progress bar, or "x lượt" when there is no limit
function UsageStat({ voucher }: { voucher: VoucherItem }) {
    const used = voucher_used_count(voucher);
    const limit = voucher.usage_limit ? Number(voucher.usage_limit) : null;
    if (!limit) {
        return <DetailStatCard label="Đã dùng" value={<span className="text-slate-900">{count_text(used)} lượt</span>} hint="Không giới hạn" />;
    }
    const remaining = Math.max(0, limit - used);
    const used_share = Math.min(1, used / limit);
    const bar_tone = remaining === 0 ? 'bg-red-500' : used_share >= LOW_QUOTA_SHARE ? 'bg-amber-500' : 'bg-blue-600';
    return (
        <DetailStatCard
            label="Đã dùng"
            value={
                <span className="text-slate-900">
                    {count_text(used)}
                    <span className="text-sm font-medium text-slate-500"> / {count_text(limit)} lượt</span>
                </span>
            }
            hint={remaining === 0 ? <span className="font-semibold text-red-600">Đã hết lượt</span> : `Còn ${count_text(remaining)} lượt`}
        >
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className={`h-full rounded-full ${bar_tone}`} style={{ width: `${used_share * 100}%` }} />
            </div>
        </DetailStatCard>
    );
}

// Doanh thu mang về: paid orders that used the voucher (the list figure). The list of deleted vouchers does not
// count it, so there the card says so instead of showing 0
function RevenueStat({ voucher }: { voucher: VoucherItem }) {
    // The paid orders the revenue comes from (the detail count, inside the staff branches). Not used_count: that also
    // holds the slots of orders still waiting for payment. No line until the detail has loaded
    const paidOrders = voucher.redemption_total_count;
    if (voucher.total_revenue === undefined || voucher.total_revenue === null) {
        return (
            <DetailStatCard
                label="Doanh thu mang về"
                highlight
                value={<span className="text-slate-400">—</span>}
                hint="Không tính cho voucher đã xóa"
            />
        );
    }
    return (
        <DetailStatCard
            label="Doanh thu mang về"
            highlight
            value={<span className="text-emerald-700">{money_text(voucher.total_revenue)}</span>}
            hint={
                paidOrders === undefined
                    ? undefined
                    : paidOrders > 0
                      ? `từ ${count_text(paidOrders)} đơn đã thanh toán`
                      : 'Chưa có đơn nào thanh toán'
            }
        />
    );
}

// Hiệu lực: the date range and the days left
function ValidityStat({ voucher }: { voucher: VoucherItem }) {
    const now = new Date();
    const time_state = voucher_time_state(voucher, now);
    const hint = validity_hint_text(voucher, time_state, now);
    return (
        <DetailStatCard
            label="Hiệu lực"
            value={<span className="text-[15px] text-slate-900 sm:whitespace-nowrap">{validity_range_text(voucher)}</span>}
            hint={time_state === 'ended' ? <span className="font-semibold text-red-600">{hint}</span> : hint}
        />
    );
}

// The 4 stat cards at the top: 4 across on a wide screen, 2x2 on smaller ones
function VoucherDetailStats({ voucher }: { voucher: VoucherItem }) {
    return (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <DiscountStat voucher={voucher} />
            <UsageStat voucher={voucher} />
            <RevenueStat voucher={voucher} />
            <ValidityStat voucher={voucher} />
        </div>
    );
}

// "Lần dùng gần đây": order code, when, how much was taken off. Codes are plain text (the orders page has no
// link by code); the copy button puts the code on the clipboard for the search box of the orders page.
function RecentRedemptions({
    redemptions,
    total_count,
    is_loading,
    can_load_more,
    on_load_more,
    on_copy_booking_code
}: {
    redemptions: any[];
    total_count: number;
    is_loading: boolean;
    can_load_more: boolean;
    on_load_more: () => void;
    on_copy_booking_code: (booking_code: string) => void;
}) {
    const shown_text = `${count_text(redemptions.length)} / ${count_text(Math.max(total_count, redemptions.length))} lần`;
    const head_class = 'h-9 px-3 text-[11px] font-bold uppercase tracking-wide text-slate-500';
    return (
        <section className={`${ADMIN_CARD} p-4`}>
            <DetailSectionTitle extra={redemptions.length > 0 ? <span className="text-xs font-semibold text-slate-500">{shown_text}</span> : null}>
                Lần dùng gần đây
            </DetailSectionTitle>
            {redemptions.length === 0 ? (
                <p className="py-2 text-sm text-slate-400">{is_loading ? 'Đang tải...' : 'Chưa có đơn nào dùng mã này'}</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow className="border-slate-100 hover:bg-transparent">
                            <TableHead className={`${head_class} ${ADMIN_COL_TEXT}`}>Mã đơn</TableHead>
                            <TableHead className={`${head_class} ${ADMIN_COL_TEXT}`}>Lúc dùng</TableHead>
                            <TableHead className={`${head_class} ${ADMIN_COL_NUM}`}>Đã giảm</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {redemptions.map((redemption: any, row_no: number) => (
                            <TableRow key={`redemption-${redemption.id || row_no}`} className="border-slate-100 hover:bg-slate-50">
                                <TableCell className={`px-3 py-2.5 text-sm text-slate-800 ${ADMIN_COL_TEXT}`}>
                                    {redemption.booking_code ? (
                                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                            <CodeText>{redemption.booking_code}</CodeText>
                                            <button
                                                type="button"
                                                onClick={() => on_copy_booking_code(redemption.booking_code)}
                                                className="text-slate-400 hover:text-slate-700"
                                                aria-label="Sao chép mã đơn"
                                                title="Sao chép mã đơn (dán vào ô tìm kiếm ở trang Đơn hàng)"
                                            >
                                                <Copy className="h-3 w-3" />
                                            </button>
                                        </span>
                                    ) : (
                                        '-'
                                    )}
                                </TableCell>
                                <TableCell className={`whitespace-nowrap px-3 py-2.5 text-sm text-slate-600 ${ADMIN_COL_TEXT}`}>
                                    {formatVnDateTime(redemption.redeemed_at)}
                                </TableCell>
                                <TableCell className={`whitespace-nowrap px-3 py-2.5 text-sm font-semibold text-slate-900 ${ADMIN_COL_NUM}`}>
                                    {money_text(redemption.discount_amount_applied)}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
            {can_load_more && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={is_loading}
                    onClick={on_load_more}
                    className="mt-3 w-full rounded-lg text-xs"
                >
                    {is_loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Xem thêm'}
                </Button>
            )}
        </section>
    );
}

// One label / value row of the conditions card
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
            <span className="shrink-0 text-slate-500">{label}</span>
            <div className="min-w-0 text-right font-semibold text-slate-800">{children}</div>
        </div>
    );
}

// "Điều kiện & giới hạn": caps, minimum order, uses per customer, branches, the Sales person and the internal note
function VoucherConditionsCard({ voucher, branches }: { voucher: VoucherItem; branches: { id: number; name: string }[] }) {
    const max_discount = voucher.discount_type === 'percent' && voucher.max_discount ? money_text(voucher.max_discount) : 'Không giới hạn';
    const min_order = Number(voucher.min_order_value || 0);
    return (
        <section className={`${ADMIN_CARD} p-4`}>
            <DetailSectionTitle>Điều kiện & giới hạn</DetailSectionTitle>
            <DetailRow label="Giảm tối đa">{max_discount}</DetailRow>
            <DetailRow label="Đơn tối thiểu">{min_order > 0 ? money_text(min_order) : 'Không yêu cầu'}</DetailRow>
            <DetailRow label="Lượt mỗi khách">{count_text(voucher.per_user_limit ?? 1)} lượt</DetailRow>
            <DetailRow label="Chi nhánh">
                <div className="flex justify-end">
                    <BranchIdsBadge
                        all_branches={voucher.all_branches}
                        branch_ids={voucher.branch_ids}
                        branches={branches}
                        className="justify-end text-[11px]"
                    />
                </div>
            </DetailRow>
            <DetailRow label="NV bán hàng">
                {voucher.sale_name ? (
                    <>
                        <p className="truncate" title={voucher.sale_name}>{voucher.sale_name}</p>
                        {voucher.sale_email && (
                            <p className="truncate text-xs font-normal text-slate-500" title={voucher.sale_email}>{voucher.sale_email}</p>
                        )}
                    </>
                ) : (
                    <span className="font-normal text-slate-400">Không gán</span>
                )}
            </DetailRow>
            <div className="mt-2 border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-500">Ghi chú nội bộ</p>
                {voucher.note ? (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm italic text-slate-700">{voucher.note}</p>
                ) : (
                    <p className="mt-1 text-sm text-slate-400">Không có ghi chú</p>
                )}
            </div>
        </section>
    );
}

// One package row: the name takes the free space (cut with "...", full name on hover), the price never shrinks
function PackageRow({ name, price, missing = false }: { name: string; price?: number | null; missing?: boolean }) {
    return (
        <li className="flex items-center gap-3 py-2 text-sm">
            <span className={`min-w-0 flex-1 truncate ${missing ? 'italic text-slate-400' : 'text-slate-800'}`} title={name}>
                {name}
            </span>
            {price ? <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-slate-900">{money_text(price)}</span> : null}
        </li>
    );
}

// "Áp dụng cho": the chosen packages, every package of the scope, or none chosen yet
function VoucherPackagesCard({ voucher, packages }: { voucher: VoucherItem; packages: any[] }) {
    const choice = package_choice_of(voucher);
    const chosen_ids = choice.package_ids;
    const scope_text = SCOPE_TEXT[voucher.scope || 'all'] || SCOPE_TEXT.all;
    // Not "all packages" and an empty list = no package chosen yet (a type 'all' voucher covers every package)
    const no_package_yet = (voucher.scope || 'all') !== 'all' && !choice.all_packages && chosen_ids.length === 0;
    const has_chosen_packages = chosen_ids.length > 0;

    const chip = no_package_yet ? (
        <Badge variant="outline" className="rounded-full border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
            Chưa chọn gói
        </Badge>
    ) : (
        <Badge variant="outline" className="rounded-full border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {scope_text} · {has_chosen_packages ? `${chosen_ids.length} gói` : 'Tất cả gói'}
        </Badge>
    );

    let body: React.ReactNode;
    if (no_package_yet) {
        body = <p className="py-2 text-sm italic text-slate-400">Voucher chưa áp dụng cho gói nào</p>;
    } else if (has_chosen_packages) {
        body = (
            <ul className="divide-y divide-slate-100">
                {chosen_ids.map((package_id) => {
                    const ticket_package = packages.find((item) => Number(item.id) === Number(package_id));
                    return ticket_package ? (
                        <PackageRow key={`package-${package_id}`} name={ticket_package.name} price={ticket_package.price} />
                    ) : (
                        <PackageRow key={`package-${package_id}`} name="Gói không còn khả dụng" missing />
                    );
                })}
            </ul>
        );
    } else if (packages.length === 0) {
        body = <p className="py-2 text-sm italic text-slate-400">Đang tải danh sách gói vé...</p>;
    } else {
        body = (
            <ul className="divide-y divide-slate-100">
                {packages.map((ticket_package) => (
                    <PackageRow key={`package-all-${ticket_package.id}`} name={ticket_package.name} price={ticket_package.price} />
                ))}
            </ul>
        );
    }

    return (
        <section className={`${ADMIN_CARD} min-w-0 p-4`}>
            <DetailSectionTitle extra={chip}>Áp dụng cho</DetailSectionTitle>
            {body}
        </section>
    );
}

// One cell of the system info box
function SystemInfoCell({ label, value }: { label: string; value: string }) {
    return (
        <div className="min-w-0">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="truncate text-sm font-semibold text-slate-800" title={value}>{value}</p>
        </div>
    );
}

// "Thông tin hệ thống": who created and last changed the voucher, and when
function VoucherSystemInfo({ voucher }: { voucher: VoucherItem }) {
    return (
        <section>
            <DetailSectionTitle>Thông tin hệ thống</DetailSectionTitle>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 lg:grid-cols-4">
                <SystemInfoCell label="Tạo lúc" value={formatVnDateTime(voucher.created_at)} />
                <SystemInfoCell label="Người tạo" value={voucher.created_by_staff_name || 'Hệ thống'} />
                <SystemInfoCell label="Sửa lần cuối" value={formatVnDateTime(voucher.updated_at)} />
                <SystemInfoCell label="Người sửa" value={voucher.updated_by_staff_name || 'Hệ thống'} />
            </div>
        </section>
    );
}

// The whole read-only body of the detail dialog, top to bottom
function VoucherDetailBody({
    voucher,
    packages,
    branches,
    is_loading,
    can_load_more,
    on_load_more,
    on_copy_booking_code
}: {
    voucher: VoucherItem;
    packages: any[];
    branches: { id: number; name: string }[];
    is_loading: boolean;
    can_load_more: boolean;
    on_load_more: () => void;
    on_copy_booking_code: (booking_code: string) => void;
}) {
    const redemptions = Array.isArray(voucher.recent_redemptions) ? voucher.recent_redemptions : [];
    return (
        <div className="space-y-4 text-slate-800">
            <VoucherDetailStats voucher={voucher} />
            <RecentRedemptions
                redemptions={redemptions}
                total_count={Number(voucher.redemption_total_count || 0)}
                is_loading={is_loading}
                can_load_more={can_load_more}
                on_load_more={on_load_more}
                on_copy_booking_code={on_copy_booking_code}
            />
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <VoucherConditionsCard voucher={voucher} branches={branches} />
                <VoucherPackagesCard voucher={voucher} packages={packages} />
            </div>
            <VoucherSystemInfo voucher={voucher} />
        </div>
    );
}

export default function VouchersContent(props: Props) {
    const navigate = useNavigate();
    const permissions = useStaffPermissions();
    const isSuperAdmin = useIsSuperAdmin();

    const hasPermission = (module: string, action: string) => {
        if (isSuperAdmin) return true;
        return permissions.some((p) => p.module === module && p.action === action);
    };

    // A voucher for all branches, for no branch, or for a branch the staff member does not manage can only be changed by
    // the Super Admin. The server enforces this too; here the Save button is locked and the reason shown.
    const isVoucherLockedForStaff = (voucher: any, managedBranchIds: number[]) => {
        if (isSuperAdmin) return false;
        const scope = branch_scope_of(voucher);
        if (scope.all_branches || scope.branch_ids.length === 0) return true;
        return scope.branch_ids.some((id) => !managedBranchIds.includes(Number(id)));
    };

    const {
        data,
        totalPages,
        currentPage,
        setPage,
        onCreate,
        onEdit,
        onRefresh,
        isEditOpen,
        setIsEditOpen,
        editData,
        setEditData,
        deleteVoucherApi,
        restoreVoucherApi,
        showActiveOnly,
        setShowActiveOnly,
        scopeFilter,
        setScopeFilter,
        branches = [],
        selectedBranchId = null,
        setSelectedBranchId = () => { },
        selectedSaleId = 'all',
        setSelectedSaleId = () => { },
        searchText,
        setSearchText,
        isDeletedView = false,
        onDelete,
        onRestore,
        statusFilter = 'all',
        setStatusFilter,
        sortBy = 'created_at',
        sortDir = 'desc',
        onSortChange
    } = props;
    const { isLoading = false } = props as any;

    const [isDeletingId, setIsDeletingId] = useState<number | null>(null);
    // The voucher a confirm dialog is about (one dialog for the whole list, not one per row)
    const [voucherToDelete, setVoucherToDelete] = useState<VoucherItem | null>(null);
    const [voucherToRestore, setVoucherToRestore] = useState<VoucherItem | null>(null);
    // Asks before the edit form is cancelled while it has unsaved changes
    const [askDiscardEdit, setAskDiscardEdit] = useState(false);
    const [isRestoringId, setIsRestoringId] = useState<number | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isTogglingId, setIsTogglingId] = useState<number | null>(null);
    const [vrPackages, setVrPackages] = useState<any[]>([]);
    const [branchOptions, setBranchOptions] = useState<any[]>([]);
    const [staffList, setStaffList] = useState<Array<{ id: number; fullname: string; email: string }>>([]);
    const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false);
    const [selectedVoucher, setSelectedVoucher] = useState<VoucherItem | null>(null);
    const [detailPackages, setDetailPackages] = useState<any[]>([]);
    const [localSearchText, setLocalSearchText] = useState(searchText);
    const [voucherToToggle, setVoucherToToggle] = useState<{ id: number; currentStatus: boolean } | null>(null);
    // Initialised from the voucher being edited, so the first render of the dialog already shows the right value
    const [isPermanent, setIsPermanent] = useState(() => (isEditOpen ? is_voucher_permanent(editData) : false));
    // Which voucher the form was last set up for ('' = dialog closed); re-syncs isPermanent during render, before paint
    const form_key = isEditOpen && editData ? String(editData.id || 0) : '';
    const [synced_form_key, setSyncedFormKey] = useState(form_key);
    // Filter text of the package pick-list in the form; cleared each time the form is set up
    const [packageFilter, setPackageFilter] = useState('');
    if (synced_form_key !== form_key) {
        setSyncedFormKey(form_key);
        if (form_key) {
            setIsPermanent(is_voucher_permanent(editData));
            setPackageFilter('');
        }
    }
    // The form as it was right after it was set up; null until the open effect has initialised it
    const [initial_form_snapshot, setInitialFormSnapshot] = useState<string | null>(null);
    const [isCodeEditable, setIsCodeEditable] = useState(false);
    const [confirmSaveData, setConfirmSaveData] = useState<{ payload: any; changes: string[] } | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<VoucherField, string>>>({});
    const [redemptionLimitStep, setRedemptionLimitStep] = useState(0);
    const [isLoadingDetail, setIsLoadingDetail] = useState(false);

    // Dirty = any editable field differs from the snapshot taken when the form was set up
    const isDirty = React.useMemo(() => {
        if (!isEditOpen || !editData || initial_form_snapshot === null) return false;
        return voucher_form_snapshot(editData, isPermanent) !== initial_form_snapshot;
    }, [isEditOpen, editData, isPermanent, initial_form_snapshot]);

    // Called by AdminDialog after the unsaved-changes prompt (if any) was accepted
    // The form keeps its data while the dialog fades out (clearing it flashed "Thêm voucher VR" and empty fields);
    // opening the dialog always sets fresh data
    const close_edit_dialog = () => {
        setAskDiscardEdit(false);
        setIsEditOpen(false);
    };

    // The footer "Hủy" button: ask first when the form has unsaved changes
    const request_close_edit = () => {
        if (isDirty) {
            setAskDiscardEdit(true);
            return;
        }
        close_edit_dialog();
    };

    useEffect(() => {
        if (isEditOpen && editData) {
            // Always reset code editability (and old form errors) when dialog opens
            setIsCodeEditable(false);
            setFieldErrors({});
            let initialForm = editData;
            if (!editData.id || editData.id === 0) {
                // When creating new voucher: if no dates provided, initialize to today start & end
                if (!editData.valid_from && !editData.valid_until) {
                    initialForm = {
                        ...editData,
                        valid_from: getTodayStartIso(),
                        valid_until: getTodayEndIso()
                    };
                    setEditData(initialForm);
                }
            }
            // Snapshot AFTER the defaults above, so opening the form never counts as a change
            setInitialFormSnapshot(voucher_form_snapshot(initialForm, is_voucher_permanent(initialForm)));
        } else {
            setInitialFormSnapshot(null);
        }
    }, [isEditOpen, editData?.id]);

    useEffect(() => {
        listStaffOptionsApi()
            .then((res) => {
                if (res?.items && Array.isArray(res.items)) {
                    setStaffList(
                        res.items.map((s: any) => ({
                            id: s.id,
                            fullname: s.fullname || s.email,
                            email: s.email
                        }))
                    );
                }
            })
            .catch(() => { });
    }, []);

    useEffect(() => {
        setLocalSearchText(searchText);
    }, [searchText]);

    const handleSearchSubmit = (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setSearchText(localSearchText);
        setPage(1);
    };

    // Packages of the chosen scope, narrowed to the chosen branches. Reloads when the scope or the branches change.
    const packagesScopeRef = React.useRef<string | null>(null);
    // Scope + branches the package list was last loaded for; null until the first load after the form opens
    const packagesLoadedKeyRef = React.useRef<string | null>(null);
    useEffect(() => {
        if (!isEditOpen) {
            packagesScopeRef.current = null;
            packagesLoadedKeyRef.current = null;
            return;
        }
        let cancelled = false;
        const scope = editData?.scope || 'vr';
        const voucherBranches = branch_scope_of(editData);
        // Do not show packages of the previous scope while the new list loads
        if (packagesScopeRef.current !== scope) {
            setVrPackages([]);
            packagesScopeRef.current = scope;
        }
        listVRTicketPackagesForVoucher(scope)
            .then((res) => {
                if (cancelled) return;
                const packages = res.items || [];
                const visiblePackages = packages.filter((pkg: any) => package_in_voucher_branches(pkg, voucherBranches));
                setVrPackages(visiblePackages);
                // After the user changed the type or the branches (not on the first load): keep the package choice and
                // drop only the chosen packages that no longer fit. An emptied list stays empty; it never becomes "all".
                const loadedKey = JSON.stringify([scope, voucherBranches]);
                const choiceChanged = packagesLoadedKeyRef.current !== null && packagesLoadedKeyRef.current !== loadedKey;
                packagesLoadedKeyRef.current = loadedKey;
                if (!choiceChanged || (editData?.scope || 'all') === 'all') return;
                const validIds = new Set(visiblePackages.map((pkg: any) => Number(pkg.id)));
                setEditData((current: any) => {
                    if (!current || package_choice_of(current).all_packages) return current;
                    const keptIds = sorted_id_list(current.package_ids).filter((id) => validIds.has(id));
                    if (keptIds.length === sorted_id_list(current.package_ids).length) return current;
                    return { ...current, all_packages: false, package_ids: keptIds };
                });
            })
            .catch(() => { });
        return () => {
            cancelled = true;
        };
    }, [isEditOpen, editData?.scope, !!editData?.all_branches, JSON.stringify(editData?.branch_ids)]);

    useEffect(() => {
        if (!isEditOpen) return;
        getAdminBranchOptions({ includeInactive: true })
            .then((res) => {
                setBranchOptions(res.items || []);
            })
            .catch(() => { });
    }, [isEditOpen]);

    useEffect(() => {
        if (isDetailDialogOpen && selectedVoucher) {
            const scope = selectedVoucher.scope || 'all';
            listVRTicketPackagesForVoucher(scope)
                .then((res) => {
                    setDetailPackages(res.items || []);
                })
                .catch(() => { });
        }
    }, [isDetailDialogOpen, selectedVoucher?.id, selectedVoucher?.scope]);

    // The list rows carry no redemption history or creator name, so the detail endpoint is read when the detail opens
    useEffect(() => {
        if (!isDetailDialogOpen || !selectedVoucher) return;
        const voucherId = selectedVoucher.id;
        let cancelled = false;
        setIsLoadingDetail(true);
        request<any>(`/api/admin/vouchers/${voucherId}?redemption_limit=${REDEMPTION_LIMIT_STEPS[redemptionLimitStep]}`)
            .then((detail) => {
                if (cancelled || !detail) return;
                // used_count and total_revenue stay as the list computed them
                const { used_count: _usedCount, total_revenue: _totalRevenue, ...detailFields } = detail;
                setSelectedVoucher((current) => (current && current.id === voucherId ? { ...current, ...detailFields } : current));
            })
            .catch(() => { })
            .finally(() => {
                if (!cancelled) setIsLoadingDetail(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isDetailDialogOpen, selectedVoucher?.id, redemptionLimitStep]);

    const openDetail = (voucher: VoucherItem) => {
        setRedemptionLimitStep(0);
        setSelectedVoucher(voucher);
        setIsDetailDialogOpen(true);
    };

    const handleCopyBookingCode = (bookingCode: string) => {
        navigator.clipboard.writeText(bookingCode);
        notify.copied('mã đặt vé');
    };

    const handleToggleStatus = async (id: number, currentStatus: boolean) => {
        setIsTogglingId(id);
        try {
            await toggleVoucherStatusApi(id);
            notify.success(!currentStatus ? 'Đã kích hoạt voucher' : 'Đã ngừng hoạt động voucher');
            setVoucherToToggle(null);
            onRefresh();
        } catch (err: any) {
            notify.error(err, 'Không đổi được trạng thái voucher');
        } finally {
            setIsTogglingId(null);
        }
    };

    const handleDeleteConfirm = async (voucher: VoucherItem) => {
        setIsDeletingId(voucher.id);
        try {
            await deleteVoucherApi(voucher.id);
            notify.deleted('voucher');
            setVoucherToDelete(null);
            onRefresh();
        } catch (err: any) {
            notify.error(err, 'Không xóa được voucher');
        } finally {
            setIsDeletingId(null);
        }
    };

    const handleRestore = async (voucher: VoucherItem) => {
        if (!restoreVoucherApi) return;
        setIsRestoringId(voucher.id);
        try {
            await restoreVoucherApi(voucher.id);
            notify.restored('voucher');
            setVoucherToRestore(null);
            onRefresh();
        } catch (err: any) {
            notify.error(err, 'Không khôi phục được voucher');
        } finally {
            setIsRestoringId(null);
        }
    };

    const formatMoney = (n: number | null | undefined) => {
        if (n === null || n === undefined || isNaN(Number(n))) return '0 đ';
        return Number(n).toLocaleString('vi-VN') + ' đ';
    };

    const executeSave = async (payload: any) => {
        setIsSaving(true);
        try {
            if (editData.id && editData.id > 0) {
                await updateVoucherApi(editData.id, payload);
                notify.saved('voucher');
            } else {
                await createVoucherApi(payload);
                notify.created('voucher');
            }
            setConfirmSaveData(null);
            setIsEditOpen(false);
            onRefresh();
        } catch (err: any) {
            const message = err.message || 'Không lưu được voucher';
            if (String(message).includes('đã tồn tại')) {
                // Duplicate code: show it under the code field
                setConfirmSaveData(null);
                show_field_errors({ code: message });
            } else {
                notify.error(message);
            }
        } finally {
            setIsSaving(false);
        }
    };

    const isEditLocked = !!editData?.id && isVoucherLockedForStaff(editData, branchOptions.map((b) => b.id));
    // A voucher for only VR or only movies picks its packages; one for both applies to every package
    const show_package_section = !!editData?.scope && editData.scope !== 'all';

    // Changes some fields of the form and clears the errors those fields had
    const update_fields = (patch: Record<string, any>) => {
        setEditData({ ...editData, ...patch });
        if (Object.keys(fieldErrors).length === 0) return;
        const nextErrors = { ...fieldErrors };
        Object.keys(patch).forEach((key) => {
            const field = VOUCHER_KEY_TO_FIELD[key];
            if (field) delete nextErrors[field];
        });
        setFieldErrors(nextErrors);
    };

    // Shows the errors under their fields and puts the cursor on the first one
    const show_field_errors = (errors: Partial<Record<VoucherField, string>>) => {
        setFieldErrors(errors);
        const firstField = VOUCHER_FIELD_ORDER.find((field) => errors[field]);
        if (!firstField) return;
        const element = document.getElementById(VOUCHER_FIELD_IDS[firstField]);
        if (!element) return;
        element.scrollIntoView({ block: 'center' });
        element.focus();
    };

    // What is wrong with the form, field by field. A limited staff member names branches of their own; a voucher limited to
    // packages names at least one.
    const collect_voucher_errors = (payload: any, discountValue: number) => {
        const errors: Partial<Record<VoucherField, string>> = {};
        if (!payload.code || payload.code.trim() === '') errors.code = 'Vui lòng nhập mã voucher';
        if (!payload.name || payload.name.trim() === '') errors.name = 'Vui lòng nhập tên chương trình';
        if (isNaN(discountValue) || discountValue <= 0) {
            errors.discount_value = 'Giá trị giảm giá phải lớn hơn 0';
        } else if (payload.discount_type === 'percent' && (discountValue < 1 || discountValue > 100)) {
            errors.discount_value = 'Phần trăm giảm giá phải từ 1 đến 100';
        }
        if (!isPermanent && payload.valid_from && payload.valid_until) {
            if (new Date(payload.valid_until).getTime() <= new Date(payload.valid_from).getTime()) {
                errors.valid_until = 'Ngày hết hạn phải sau ngày bắt đầu';
            }
        }
        // A voucher limited to packages needs at least one package (a voucher of every type covers every package).
        // For a Super Admin, an empty branch list is allowed (not linked to any branch yet).
        if (payload.scope !== 'all') {
            const packages_chosen = package_choice_of(payload);
            if (!packages_chosen.all_packages && packages_chosen.package_ids.length === 0) {
                errors.packages = 'Vui lòng chọn ít nhất một gói áp dụng hoặc chọn "Tất cả gói"';
            }
        }
        const branches_chosen = branch_scope_of(payload);
        if (!isSuperAdmin && (branches_chosen.all_branches || branches_chosen.branch_ids.length === 0)) {
            errors.branch_ids = 'Vui lòng chọn ít nhất một chi nhánh';
        }
        return errors;
    };

    const handleSave = async () => {
        if (!editData) return;
        const payload = { ...editData };
        if (!['percent', 'fixed'].includes(payload.discount_type)) {
            notify.error('Loại giảm giá không hợp lệ');
            return;
        }
        const value = Number(payload.discount_value);
        const errors = collect_voucher_errors(payload, value);
        if (Object.keys(errors).length > 0) {
            show_field_errors(errors);
            return;
        }
        setFieldErrors({});
        // { all_branches: true } or { all_branches: false, branch_ids: [...] }
        delete payload.all_branches;
        delete payload.branch_ids;
        Object.assign(payload, branch_scope_payload(branch_scope_of(editData)));
        payload.code = payload.code.toUpperCase().trim();
        payload.scope = editData.scope || 'all';
        payload.discount_value = value;
        payload.sale_staff_id = editData.sale_staff_id ? Number(editData.sale_staff_id) : null;
        payload.sale_name = editData.sale_name || null;
        payload.sale_email = editData.sale_email || null;
        payload.note = editData.note || editData.description || '';
        payload.max_discount =
            payload.discount_type === 'percent' && payload.max_discount
                ? Number(payload.max_discount)
                : payload.max_discount
                    ? Number(payload.max_discount)
                    : null;
        payload.min_order_value = payload.min_order_value ? Number(payload.min_order_value) : 0;
        payload.usage_limit = payload.usage_limit ? Number(payload.usage_limit) : null;
        payload.is_active = !!payload.is_active;
        if (isPermanent) {
            payload.valid_from = null;
            payload.valid_until = null;
        } else {
            payload.valid_from = payload.valid_from || null;
            payload.valid_until = payload.valid_until || null;
        }
        // Always explicit: { all_packages: true } or { all_packages: false, package_ids: [...] } (empty = no package yet)
        const packageChoice = payload.scope === 'all' ? { all_packages: true, package_ids: [] } : package_choice_of(editData);
        delete payload.package_ids;
        payload.all_packages = packageChoice.all_packages;
        if (!packageChoice.all_packages) payload.package_ids = packageChoice.package_ids;

        if (editData.id && editData.id > 0) {
            const originalItem = data.find((v) => v.id === editData.id);
            if (originalItem) {
                const changes: string[] = [];
                if (originalItem.discount_type !== payload.discount_type) {
                    changes.push(
                        `Loại giảm giá: ${originalItem.discount_type === 'percent' ? 'Phần trăm (%)' : 'Số tiền cố định (đ)'} → ${payload.discount_type === 'percent' ? 'Phần trăm (%)' : 'Số tiền cố định (đ)'}`
                    );
                }
                if (Number(originalItem.discount_value) !== Number(payload.discount_value)) {
                    const oldVal =
                        originalItem.discount_type === 'percent'
                            ? `${originalItem.discount_value}%`
                            : formatMoney(originalItem.discount_value);
                    const newVal =
                        payload.discount_type === 'percent' ? `${payload.discount_value}%` : formatMoney(payload.discount_value);
                    changes.push(`Mức giảm giá: ${oldVal} → ${newVal}`);
                }
                if (Number(originalItem.max_discount || 0) !== Number(payload.max_discount || 0)) {
                    changes.push(
                        `Giảm tối đa: ${formatMoney(originalItem.max_discount)} → ${formatMoney(payload.max_discount)}`
                    );
                }
                if (Number(originalItem.min_order_value || 0) !== Number(payload.min_order_value || 0)) {
                    changes.push(
                        `Đơn tối thiểu: ${formatMoney(originalItem.min_order_value)} → ${formatMoney(payload.min_order_value)}`
                    );
                }

                if (changes.length > 0) {
                    setConfirmSaveData({ payload, changes });
                    return;
                }
            }
        }

        await executeSave(payload);
    };

    const isExpired = (v: VoucherItem) => {
        if (!v.valid_until) return false;
        return isAfter(new Date(), new Date(v.valid_until));
    };

    const isFuture = (v: VoucherItem) => {
        if (!v.valid_from) return false;
        return isBefore(new Date(), new Date(v.valid_from));
    };

    const handleCopyCode = (code: string) => {
        if (!code) return;
        navigator.clipboard.writeText(code);
        notify.copied('mã voucher');
    };

    // Column header; a button that sorts the list when the page supports it. align = the same ADMIN_COL_* as the cells
    const sort_head = (label: string, sortKey: string, align: string = ADMIN_COL_TEXT, extraClass = '') => {
        const isSorted = sortBy === sortKey;
        const SortIcon = isSorted ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
        return (
            <TableHead
                className={`${ADMIN_TH} py-3.5 ${align} ${extraClass}`}
                aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
            >
                {onSortChange && !isDeletedView ? (
                    <button
                        type="button"
                        onClick={() => onSortChange(sortKey)}
                        className="inline-flex items-center gap-1 uppercase hover:text-slate-900"
                        title="Bấm để sắp xếp"
                    >
                        {label}
                        <SortIcon className={`w-3 h-3 ${isSorted ? 'text-blue-600' : 'text-gray-400'}`} />
                    </button>
                ) : (
                    label
                )}
            </TableHead>
        );
    };

    // Is any filter hiding vouchers? The "Chỉ hiện đang hoạt động" switch counts too (it is on by default and hides the
    // vouchers that were turned off). The branch only counts for the Super Admin: branch staff always see one branch.
    const isBranchFiltered = isSuperAdmin && selectedBranchId !== null && selectedBranchId !== 'all';
    const isFiltered =
        !!searchText ||
        scopeFilter !== 'all' ||
        isBranchFiltered ||
        (!isDeletedView && (showActiveOnly || statusFilter !== 'all' || String(selectedSaleId ?? 'all') !== 'all'));

    // "Bỏ lọc": every filter back to "show everything" (the active switch off, so turned-off vouchers show as well)
    const clear_filters = () => {
        setLocalSearchText('');
        setSearchText('');
        setScopeFilter('all');
        setShowActiveOnly(false);
        setStatusFilter?.('all');
        setSelectedSaleId('all');
        if (isSuperAdmin) setSelectedBranchId('all');
        setPage(1);
    };

    // The validity card of the form. With a package card the right column is the long one, so the card moves under
    // the discount card on the left; the two columns then end close to each other.
    const render_validity_section = () => (
        <FormSection
            title="Thời gian hiệu lực"
            icon={<CalendarDays size={14} className="text-indigo-500" />}
            className="space-y-3"
            action={
                <div className="flex items-center space-x-2 bg-indigo-50/70 hover:bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100 transition-colors">
                    <Checkbox
                        id="voucher-is-permanent"
                        checked={isPermanent}
                        onCheckedChange={(checked) => {
                            const nextPermanent = !!checked;
                            setIsPermanent(nextPermanent);
                            if (nextPermanent) {
                                setEditData({
                                    ...editData,
                                    valid_from: null,
                                    valid_until: null
                                });
                            } else {
                                setEditData({
                                    ...editData,
                                    valid_from: editData?.valid_from || getTodayStartIso(),
                                    valid_until: editData?.valid_until || getTodayEndIso()
                                });
                            }
                        }}
                    />
                    <label
                        htmlFor="voucher-is-permanent"
                        className="text-xs font-bold text-indigo-700 cursor-pointer select-none"
                    >
                        Không thời hạn
                    </label>
                </div>
            }
        >
            <div
                className={`grid grid-cols-2 gap-3 transition-opacity ${isPermanent ? 'opacity-40 pointer-events-none' : ''}`}
            >
                <FormField label="Bắt đầu từ" htmlFor="fmi_voucher_valid_from">
                    <VnDateTimeInput
                        id="fmi_voucher_valid_from"
                        disabled={isPermanent}
                        value={toLocalDatetimeString(editData?.valid_from)}
                        onChange={(dt) => {
                            update_fields({ valid_from: dt ? fromLocalDatetimeString(dt) : null });
                        }}
                        inputClassName={ADMIN_INPUT}
                    />
                </FormField>
                <FormField label="Hết hạn" htmlFor="fmi_voucher_valid_until" error={fieldErrors.valid_until}>
                    <VnDateTimeInput
                        id="fmi_voucher_valid_until"
                        aria-invalid={!!fieldErrors.valid_until}
                        disabled={isPermanent}
                        value={toLocalDatetimeString(editData?.valid_until)}
                        onChange={(dt) => {
                            update_fields({ valid_until: dt ? fromLocalDatetimeString(dt) : null });
                        }}
                        inputClassName={ADMIN_INPUT}
                    />
                </FormField>
            </div>
            <p className="text-[11px] text-slate-400">
                {isPermanent
                    ? 'Voucher dùng được ngay và không có hạn.'
                    : 'Voucher bắt đầu và kết thúc theo ngày giờ đã chọn ở trên.'}
            </p>
        </FormSection>
    );

    // Nothing in the list: "Chưa có" only when no filter is on, otherwise "Không có ... khớp bộ lọc" with "Bỏ lọc"
    const renderEmptyState = () => {
        if (isFiltered) {
            return (
                <EmptyState
                    title={isDeletedView ? 'Không có voucher đã xóa khớp bộ lọc' : 'Không có voucher khớp bộ lọc'}
                    icon={<Tag className="h-6 w-6" />}
                    action={<ClearFiltersButton onClick={clear_filters} />}
                />
            );
        }
        if (isDeletedView) return <EmptyState title="Chưa có voucher nào bị xóa" icon={<Tag className="h-6 w-6" />} />;
        return (
            <EmptyState
                title="Chưa có voucher nào"
                description={hasPermission('vouchers', 'create') ? 'Bấm "Thêm voucher" để tạo ưu đãi đầu tiên' : undefined}
                icon={<Tag className="h-6 w-6" />}
            />
        );
    };

    return (
        <div className="space-y-6 font-sans">
            {/* PAGE HEADER */}
            <PageHeader
                title={isDeletedView ? 'Voucher đã xóa' : 'Mã giảm giá (Voucher)'}
                description={
                    isDeletedView
                        ? `Đang hiển thị ${data.length} voucher đã xóa`
                        : `Đang hiển thị ${data.length} voucher`
                }
            />

            {/* TOOLBAR */}
            <div className={`${ADMIN_CARD} flex flex-col items-start justify-between gap-4 p-4 xl:flex-row xl:items-center`}>
                <div className="flex flex-wrap items-center gap-3 flex-1 w-full xl:w-auto">
                    {/* Search Form */}
                    <form onSubmit={handleSearchSubmit} className="flex flex-1 min-w-[260px] max-w-md gap-2">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                            <input
                                type="text"
                                placeholder="Tìm mã hoặc tên voucher..."
                                value={localSearchText}
                                onChange={(e) => setLocalSearchText(e.target.value)}
                                className="w-full pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 focus:bg-white focus:ring-2 focus:ring-blue-500 rounded-xl transition-all outline-none text-sm h-10"
                            />
                            {localSearchText && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setLocalSearchText('');
                                        setSearchText('');
                                        setPage(1);
                                    }}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    title="Xóa tìm kiếm"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                        <Button type="submit" className={`${ADMIN_BTN_PRIMARY} flex shrink-0 items-center gap-1.5`}>
                            <Search className="w-3.5 h-3.5" /> {ADMIN_TEXT.search}
                        </Button>
                    </form>

                    {/* Scope Filter Pills */}
                    <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 h-10">
                        <button
                            type="button"
                            onClick={() => {
                                setScopeFilter('all');
                                setPage(1);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${scopeFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                                }`}
                        >
                            Tất cả
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setScopeFilter('vr');
                                setPage(1);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${scopeFilter === 'vr' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
                                }`}
                        >
                            <Gamepad2 className="w-3.5 h-3.5" /> Chỉ VR
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setScopeFilter('movie');
                                setPage(1);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${scopeFilter === 'movie' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-900'
                                }`}
                        >
                            <Film className="w-3.5 h-3.5" /> Chỉ phim
                        </button>
                    </div>

                    {/* Two different filters, both kept: the switch reads the on/off flag of the "Trạng thái" column
                        (is_active=true, or is_active=all when off); the select below reads the dates and the quota (status=...) */}
                    {!isDeletedView && (
                        <div
                            className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 rounded-xl border border-slate-200 h-10"
                            title="Ẩn các voucher đã tắt ở cột Trạng thái"
                        >
                            <span className="text-[11px] font-bold text-slate-500 uppercase whitespace-nowrap">
                                Chỉ hiện đang hoạt động
                            </span>
                            <Switch
                                checked={showActiveOnly}
                                aria-label="Chỉ hiện voucher đang hoạt động"
                                onCheckedChange={setShowActiveOnly}
                                className="data-[state=checked]:bg-green-500 data-[state=unchecked]:bg-gray-300 cursor-pointer"
                            />
                        </div>
                    )}

                    {/* Status filter: expired / not started / quota */}
                    {!isDeletedView && setStatusFilter && (
                        <select
                            aria-label="Lọc theo tình trạng voucher"
                            title="Lọc theo thời hạn và số lượt dùng"
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                setPage(1);
                            }}
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm cursor-pointer h-10"
                        >
                            <option value="all">Mọi tình trạng</option>
                            <option value="expired">Đã hết hạn</option>
                            <option value="upcoming">Chưa bắt đầu</option>
                            <option value="low_quota">Sắp hết lượt</option>
                            <option value="out_of_quota">Hết lượt dùng</option>
                        </select>
                    )}
                </div>

                {/* Right actions */}
                <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto justify-start xl:justify-end">
                    {branches.length > 0 ? (
                        <select
                            value={String(selectedBranchId ?? 'all')}
                            onChange={(e) => {
                                setSelectedBranchId(e.target.value === 'all' ? 'all' : Number(e.target.value));
                                setPage(1);
                            }}
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm cursor-pointer h-10"
                        >
                            {isSuperAdmin && <option value="all">Tất cả chi nhánh</option>}
                            {branches.map((b) => (
                                <option key={b.id} value={String(b.id)}>
                                    {b.name}
                                </option>
                            ))}
                        </select>
                    ) : null}

                    {/* The deleted list has no sale filter (its endpoint ignores sale_staff_id) */}
                    {!isDeletedView && staffList.length > 0 && (
                        <select
                            value={String(selectedSaleId ?? 'all')}
                            onChange={(e) => {
                                setSelectedSaleId(e.target.value);
                                setPage(1);
                            }}
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-blue-500 outline-none shadow-sm cursor-pointer h-10"
                        >
                            <option value="all">Tất cả nhân viên bán hàng</option>
                            {staffList.map((st) => (
                                <option key={st.id} value={String(st.id)}>
                                    {st.fullname}
                                </option>
                            ))}
                        </select>
                    )}

                    {!isDeletedView && hasPermission('vouchers', 'view_deleted') && (
                        <Button
                            variant="outline"
                            onClick={() => navigate('/deleted/vouchers')}
                            className={`${ADMIN_BTN_OUTLINE} flex items-center gap-2`}
                        >
                            <Trash2 className="w-4 h-4 text-slate-500" />
                            <span className="hidden sm:inline">Xem đã xóa</span>
                        </Button>
                    )}

                    {isDeletedView && (
                        <Button
                            variant="outline"
                            onClick={() => navigate('/vouchers')}
                            className={`${ADMIN_BTN_OUTLINE} flex items-center gap-2`}
                        >
                            <RotateCcw className="w-4 h-4" />
                            <span>Về danh sách</span>
                        </Button>
                    )}

                    {!isDeletedView && hasPermission('vouchers', 'create') && (
                        <Button
                            onClick={onCreate}
                            className={`${ADMIN_BTN_PRIMARY} gap-2 whitespace-nowrap`}
                        >
                            <Plus className="w-4 h-4" />
                            {scopeFilter === 'movie'
                                ? 'Thêm voucher phim'
                                : scopeFilter === 'all'
                                    ? 'Thêm voucher'
                                    : 'Thêm voucher VR'}
                        </Button>
                    )}

                    <Button
                        variant="outline"
                        onClick={onRefresh}
                        className={`${ADMIN_BTN_OUTLINE} w-10 shrink-0 px-0`}
                        title={ADMIN_TEXT.refresh}
                        aria-label="Làm mới danh sách"
                    >
                        <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                    </Button>
                </div>
            </div>

            {/* TABLE */}
            <div className={`${ADMIN_CARD} overflow-hidden`}>
                <Table className="[&_td]:px-2.5 [&_th]:px-2.5">
                    <TableHeader className={ADMIN_TABLE_HEAD}>
                        <TableRow className="hover:bg-transparent border-none">
                            {sort_head('Mã voucher', 'code')}
                            {sort_head('Tên chương trình', 'name')}
                            {sort_head('Mức giảm', 'discount_value')}
                            {sort_head('Đã dùng / Còn lại', 'used_count', ADMIN_COL_TEXT, 'min-w-[100px] whitespace-normal')}
                            <TableHead className={`${ADMIN_TH} py-3.5 ${ADMIN_COL_NUM}`}>Doanh thu</TableHead>
                            <TableHead className={`${ADMIN_TH} py-3.5 ${ADMIN_COL_TEXT}`}>Nhân viên bán</TableHead>
                            {sort_head('Hiệu lực', 'valid_until')}
                            <TableHead className={`${ADMIN_TH} whitespace-normal py-3.5 ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
                            <TableHead className={`${ADMIN_TH} py-3.5 pr-4 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading ? (
                            <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={9} className="p-0">
                                    <TableSkeleton rows={5} />
                                </TableCell>
                            </TableRow>
                        ) : data.length === 0 ? (
                            <TableRow className="hover:bg-transparent">
                                <TableCell colSpan={9} className="p-0">
                                    {renderEmptyState()}
                                </TableCell>
                            </TableRow>
                        ) : (
                            data.map((v) => {
                                const expired = isExpired(v);
                                const future = isFuture(v);
                                const used = v.used_count ?? v.redemption_total_count ?? 0;
                                const limit = v.usage_limit;
                                const remaining = limit ? Math.max(0, Number(limit) - used) : null;
                                const isOutOfQuota = !!limit && used >= Number(limit);
                                const isLowQuota = !!limit && !isOutOfQuota && used >= Number(limit) * LOW_QUOTA_SHARE;
                                return (
                                    <TableRow
                                        key={v.id}
                                        className={`group border-b border-slate-100 transition-colors hover:bg-slate-50 ${expired ? 'opacity-60' : future ? 'opacity-70' : ''}`}
                                    >
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            <div className="flex flex-col items-start gap-1.5">
                                                <span
                                                    onClick={() => handleCopyCode(v.code)}
                                                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/50 px-2.5 py-1 text-xs text-purple-700 transition-all hover:bg-purple-100/80 active:scale-95"
                                                    title="Bấm để sao chép mã"
                                                >
                                                    <CodeText>{v.code}</CodeText>
                                                    <Copy className="h-3 w-3 text-purple-400 opacity-70" />
                                                </span>
                                                <VoucherBranchLine voucher={v} branches={branches} />
                                            </div>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            <div className="flex min-w-[140px] max-w-[220px] flex-col items-start gap-1">
                                                <p className="line-clamp-2 whitespace-normal break-words text-sm font-semibold leading-tight text-slate-800" title={v.name}>
                                                    {v.name}
                                                </p>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {v.scope === 'movie' ? (
                                                        <Badge variant="outline" className="gap-1 border-blue-200 bg-blue-50 text-[11px] font-semibold text-blue-700">
                                                            <Film size={10} /> Chỉ phim
                                                        </Badge>
                                                    ) : v.scope === 'all' ? (
                                                        <Badge variant="outline" className="gap-1 border-indigo-200 bg-indigo-50 text-[11px] font-semibold text-indigo-700">
                                                            <TicketIcon size={10} /> Cả phim và VR
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="outline" className="gap-1 border-purple-200 bg-purple-50 text-[11px] font-semibold text-purple-700">
                                                            <Gamepad2 size={10} /> Chỉ VR
                                                        </Badge>
                                                    )}
                                                </div>
                                            </div>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            {/* The amount, then its conditions: the cap of a percent discount and the minimum order */}
                                            <div className="flex flex-col items-start gap-0.5">
                                                {v.discount_type === 'percent' ? (
                                                    <Badge variant="outline" className="gap-1 whitespace-nowrap border-amber-300 bg-amber-50 text-xs font-bold text-amber-800">
                                                        <Percent className="h-3 w-3" />
                                                        {v.discount_value}%
                                                    </Badge>
                                                ) : (
                                                    <Badge variant="outline" className="gap-1 whitespace-nowrap border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-800">
                                                        <CircleDollarSign className="h-3 w-3" />
                                                        {formatMoney(v.discount_value)}
                                                    </Badge>
                                                )}
                                                {v.discount_type === 'percent' && v.max_discount ? (
                                                    <span className="text-[11px] text-slate-500">tối đa {formatMoney(v.max_discount)}</span>
                                                ) : null}
                                                {v.min_order_value && v.min_order_value > 0 ? (
                                                    <span className="text-[11px] text-slate-500" title={`Đơn tối thiểu: ${formatMoney(v.min_order_value)}`}>
                                                        đơn từ {formatMoney(v.min_order_value)}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            <div className="flex flex-col gap-0.5 whitespace-normal">
                                                <span className="whitespace-nowrap text-xs font-medium text-slate-700">
                                                    <span className="font-bold text-purple-600">{used}</span>
                                                    <span className="mx-1 text-slate-400">/</span>
                                                    <span className={limit ? 'font-semibold text-slate-700' : 'text-slate-400'}>
                                                        {limit ? Number(limit).toLocaleString() : '∞'}
                                                    </span>
                                                </span>
                                                {remaining !== null ? (
                                                    isOutOfQuota ? (
                                                        <StatusBadge tone="danger" className="w-fit">
                                                            Hết lượt
                                                        </StatusBadge>
                                                    ) : (
                                                        <span className={`text-[11px] font-semibold ${isLowQuota ? 'text-amber-600' : 'text-slate-500'}`}>
                                                            Còn {remaining.toLocaleString()} lượt{isLowQuota ? ' - sắp hết' : ''}
                                                        </span>
                                                    )
                                                ) : null}
                                                {v.per_user_limit ? (
                                                    <span className="text-[11px] text-slate-400">{v.per_user_limit} lượt mỗi khách</span>
                                                ) : null}
                                            </div>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_NUM}>
                                            {/* Paid orders that used the voucher (the server counts only the staff member's branches) */}
                                            <span
                                                className={`whitespace-nowrap text-sm tabular-nums ${
                                                    Number(v.total_revenue || 0) > 0 ? 'font-semibold text-slate-800' : 'text-slate-400'
                                                }`}
                                            >
                                                {formatVnd(Number(v.total_revenue || 0))}
                                            </span>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            {v.sale_name ? (
                                                <div className="flex w-[140px] flex-col">
                                                    <span className="truncate text-sm font-medium text-slate-800" title={v.sale_name}>
                                                        {v.sale_name}
                                                    </span>
                                                    {v.sale_email ? (
                                                        <span className="truncate text-[11px] text-slate-500" title={v.sale_email}>
                                                            {v.sale_email}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            ) : (
                                                <span className="whitespace-nowrap text-xs text-slate-400">Voucher chung</span>
                                            )}
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_TEXT}>
                                            <div className="flex flex-col items-start gap-1">
                                                {expired ? (
                                                    <StatusBadge tone="danger">Đã hết hạn</StatusBadge>
                                                ) : future ? (
                                                    <StatusBadge tone="info">Chưa bắt đầu</StatusBadge>
                                                ) : (
                                                    <StatusBadge tone="success">Đang hiệu lực</StatusBadge>
                                                )}
                                                <span className="flex items-center gap-1 text-[11px] text-slate-500">
                                                    <CalendarDays className="h-3 w-3 shrink-0 text-slate-400" />
                                                    {v.valid_from ? (
                                                        <>
                                                            {valid_range_start(v.valid_from, v.valid_until)}
                                                            {v.valid_until ? <> → {formatVnDate(v.valid_until)}</> : ' → Không thời hạn'}
                                                        </>
                                                    ) : v.valid_until ? (
                                                        <>→ hết {formatVnDate(v.valid_until)}</>
                                                    ) : (
                                                        <span className="font-medium text-slate-400">Không thời hạn</span>
                                                    )}
                                                </span>
                                            </div>
                                        </TableCell>
                                        <TableCell className={ADMIN_COL_CHIP}>
                                            {isDeletedView ? (
                                                <div className="flex flex-col items-center gap-1">
                                                    <StatusBadge tone="danger">Đã xóa</StatusBadge>
                                                    {v.deleted_at && (
                                                        <span className="text-[11px] text-slate-500">{formatVnDateTime(v.deleted_at)}</span>
                                                    )}
                                                    {v.deleted_by_staff_name && (
                                                        <span className="text-[11px] text-slate-500">bởi {v.deleted_by_staff_name}</span>
                                                    )}
                                                </div>
                                            ) : isTogglingId === v.id ? (
                                                <Loader2 className="mx-auto h-4 w-4 animate-spin text-slate-400" />
                                            ) : hasPermission('vouchers', 'toggle_status') ? (
                                                <div className="flex items-center justify-center">
                                                    <Switch
                                                        checked={!!v.is_active}
                                                        aria-label={`Đổi trạng thái voucher ${v.code}`}
                                                        className="cursor-pointer border-2 border-transparent opacity-100 shadow-none transition-all data-[state=checked]:bg-emerald-500 data-[state=unchecked]:bg-gray-300"
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            setVoucherToToggle({ id: v.id, currentStatus: !!v.is_active });
                                                        }}
                                                    />
                                                </div>
                                            ) : (
                                                <StatusBadge status={v.is_active ? 'active' : 'inactive'} />
                                            )}
                                        </TableCell>
                                        <TableCell className={`pr-4 ${ADMIN_COL_ACTIONS}`}>
                                            <RowActions>
                                                <RowActionButton action="view" label={`Xem chi tiết voucher ${v.code}`} onClick={() => openDetail(v)} />
                                                {!isDeletedView && hasPermission('vouchers', 'edit') && (
                                                    <RowActionButton action="edit" label={`Chỉnh sửa voucher ${v.code}`} onClick={() => onEdit(v)} />
                                                )}
                                                {isDeletedView && restoreVoucherApi && onRestore && hasPermission('vouchers', 'restore') && (
                                                    <RowActionButton
                                                        action="restore"
                                                        label={`Khôi phục voucher ${v.code}`}
                                                        disabled={isRestoringId === v.id}
                                                        onClick={() => setVoucherToRestore(v)}
                                                    />
                                                )}
                                                {!isDeletedView && onDelete && hasPermission('vouchers', 'delete') && (
                                                    <RowActionButton
                                                        action="delete"
                                                        label={`Xóa voucher ${v.code}`}
                                                        disabled={isDeletingId === v.id}
                                                        onClick={() => setVoucherToDelete(v)}
                                                    />
                                                )}
                                            </RowActions>
                                        </TableCell>
                                    </TableRow>
                                );
                            })
                        )}
                    </TableBody>
                </Table>
                <div className="border-t border-slate-200 px-4">
                    <AdminPagination page={currentPage} totalPages={totalPages} onPageChange={setPage} />
                </div>
            </div>

            {/* CREATE / EDIT DIALOG */}
            <AdminDialog
                open={isEditOpen}
                onClose={close_edit_dialog}
                mode="form"
                size="xl"
                dirty={isDirty}
                busy={isSaving}
                icon={<TicketIcon className="h-5 w-5" />}
                title={
                    editData?.id
                        ? editData?.scope === 'movie'
                            ? 'Chỉnh sửa voucher phim'
                            : editData?.scope === 'all'
                                ? 'Chỉnh sửa voucher cả phim và VR'
                                : 'Chỉnh sửa voucher VR'
                        : editData?.scope === 'movie'
                            ? 'Thêm voucher phim'
                            : editData?.scope === 'all'
                                ? 'Thêm voucher'
                                : 'Thêm voucher VR'
                }
                subtitle={
                    editData?.scope === 'movie'
                        ? 'Chỉ phim: mức giảm, giới hạn và chi nhánh'
                        : editData?.scope === 'all'
                            ? 'Cả phim và VR: mức giảm, giới hạn và chi nhánh'
                            : 'Chỉ VR: mức giảm, giới hạn và chi nhánh'
                }
                footer={
                    <AdminDialogFooter
                        onCancel={request_close_edit}
                        onSubmit={handleSave}
                        submitText={editData?.id ? ADMIN_TEXT.save : ADMIN_TEXT.create}
                        busy={isSaving}
                        submitDisabled={isEditLocked}
                        leading={
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                                {editData?.scope === 'movie' ? (
                                    <Badge variant="outline" className="border-blue-200 bg-blue-50 text-[11px] font-semibold text-blue-700">
                                        <Film className="mr-1 inline h-3 w-3" /> Phạm vi: Chỉ phim
                                    </Badge>
                                ) : editData?.scope === 'all' ? (
                                    <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-[11px] font-semibold text-indigo-700">
                                        <TicketIcon className="mr-1 inline h-3 w-3" /> Phạm vi: Cả phim và VR
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="border-purple-200 bg-purple-50 text-[11px] font-semibold text-purple-700">
                                        <Gamepad2 className="mr-1 inline h-3 w-3" /> Phạm vi: Chỉ VR
                                    </Badge>
                                )}
                                <span className="hidden md:inline">
                                    {editData?.id
                                        ? `Cập nhật lần cuối: ${formatVnDateTime(editData.updated_at)}`
                                        : 'Voucher mới: mã sẽ được viết hoa tự động'}
                                </span>
                            </div>
                        }
                    />
                }
            >
                <div>
                    <div>
                        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                            {/* Cột trái: Thông tin cơ bản & Giảm giá */}
                            <div className="space-y-4">
                                {/* Basic Info Card */}
                                <FormSection
                                    title="Thông tin voucher"
                                    icon={<Sparkles size={14} className="text-purple-500" />}
                                    className="space-y-4"
                                >
                                    {/* Code and scope share a row: the code (with its buttons) takes the wider part */}
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                                    <FormField label="Mã voucher" htmlFor="fmi_voucher_code" required error={fieldErrors.code}>
                                        <div className="flex gap-2 items-center">
                                            <Input
                                                id="fmi_voucher_code"
                                                aria-invalid={!!fieldErrors.code}
                                                placeholder="Ví dụ: VR20OFF"
                                                value={editData?.code || ''}
                                                onChange={(e) => update_fields({ code: e.target.value.replace(/[^a-zA-Z0-9_\-]/g, '') })}
                                                disabled={!isCodeEditable}
                                                className={`${ADMIN_INPUT} min-w-0 flex-1 uppercase ${CODE_TEXT} ${!isCodeEditable ? 'bg-gray-100 text-gray-600' : ''}`}
                                                maxLength={30}
                                            />
                                            {editData?.code && (
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="icon"
                                                    onClick={() => handleCopyCode(editData.code)}
                                                    className="h-10 rounded-xl w-10 shrink-0 text-gray-500 hover:text-gray-800"
                                                    title="Sao chép mã"
                                                >
                                                    <Copy className="w-3.5 h-3.5" />
                                                </Button>
                                            )}
                                            {/* Only allow editing code on NEW vouchers: show pencil + auto-gen */}
                                            {(!editData?.id || editData.id === 0) && (
                                                <>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="icon"
                                                        onClick={() => setIsCodeEditable(!isCodeEditable)}
                                                        className="h-10 rounded-xl w-10 shrink-0"
                                                        title={isCodeEditable ? 'Khóa mã' : 'Nhập mã thủ công'}
                                                    >
                                                        <Pencil className="w-3.5 h-3.5" />
                                                    </Button>
                                                    {isCodeEditable && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            onClick={() => update_fields({ code: generateRandomCode() })}
                                                            className="h-10 rounded-xl px-2.5 gap-1.5 border-purple-200 text-purple-700 hover:bg-purple-50 shrink-0"
                                                        >
                                                            <Sparkles className="w-3.5 h-3.5" />
                                                            Tự tạo
                                                        </Button>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    </FormField>

                                    <FormField label="Phạm vi áp dụng" required>
                                        <Select
                                            value={editData?.scope || 'all'}
                                            onValueChange={(val) => {
                                                // The package choice is kept; packages that do not fit the new type are dropped once the list loads
                                                update_fields({ scope: val });
                                            }}
                                        >
                                            <SelectTrigger className={ADMIN_INPUT}>
                                                <SelectValue placeholder="Chọn phạm vi áp dụng" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all">Cả phim và VR</SelectItem>
                                                <SelectItem value="vr">Chỉ VR</SelectItem>
                                                <SelectItem value="movie">Chỉ phim</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </FormField>
                                    </div>

                                    <FormField label="Tên chương trình" htmlFor="fmi_voucher_name" required error={fieldErrors.name}>
                                        <Input
                                            id="fmi_voucher_name"
                                            aria-invalid={!!fieldErrors.name}
                                            placeholder="Ví dụ: Khai trương VR giảm 20%"
                                            value={editData?.name || ''}
                                            onChange={(e) => update_fields({ name: e.target.value })}
                                            className={ADMIN_INPUT}
                                            maxLength={150}
                                        />
                                    </FormField>

                                    <FormField label="Nhân viên bán hàng phụ trách" helper="Ghi nhận doanh số theo nhân viên">
                                        <Select
                                            value={editData?.sale_staff_id ? String(editData.sale_staff_id) : 'none'}
                                            onValueChange={(val) => {
                                                if (val === 'none') {
                                                    setEditData({ ...editData, sale_staff_id: null, sale_name: null, sale_email: null });
                                                } else {
                                                    const selected = staffList.find((s) => String(s.id) === val);
                                                    setEditData({
                                                        ...editData,
                                                        sale_staff_id: Number(val),
                                                        sale_name: selected?.fullname || null,
                                                        sale_email: selected?.email || null
                                                    });
                                                }
                                            }}
                                        >
                                            <SelectTrigger className={`${ADMIN_INPUT} bg-white`}>
                                                <SelectValue placeholder="Chọn nhân viên bán hàng phụ trách" />
                                            </SelectTrigger>
                                            <SelectContent className="rounded-xl">
                                                <SelectItem value="none">Không gán nhân viên (voucher chung)</SelectItem>
                                                {staffList.map((st) => (
                                                    <SelectItem key={st.id} value={String(st.id)}>
                                                        {st.fullname} ({st.email})
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </FormField>

                                    <FormField label="Ghi chú / Mô tả (tùy chọn)">
                                        <Textarea
                                            placeholder="Mô tả ngắn gọn về voucher hoặc ghi chú nội bộ..."
                                            value={editData?.note !== undefined ? editData.note : editData?.description || ''}
                                            onChange={(e) => setEditData({ ...editData, note: e.target.value, description: e.target.value })}
                                            rows={2}
                                            className="min-h-[60px] w-full text-xs resize-none"
                                        />
                                    </FormField>
                                </FormSection>

                                {/* Discount Card */}
                                <FormSection
                                    title="Cấu hình giảm giá"
                                    icon={<Percent size={15} className="text-purple-600" />}
                                    className="space-y-4 border-purple-100 bg-purple-50/20"
                                >

                                    {/* Discount Type Tabs */}
                                    <div className="flex gap-2 p-1 bg-purple-100/60 rounded-xl">
                                        <button
                                            type="button"
                                            onClick={() => setEditData({ ...editData, discount_type: 'percent' })}
                                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${editData?.discount_type !== 'fixed'
                                                    ? 'bg-white text-purple-700 shadow-sm border border-purple-200/80'
                                                    : 'text-purple-700/70 hover:text-purple-900'
                                                }`}
                                        >
                                            <Percent className="w-4 h-4" /> Theo %
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setEditData({ ...editData, discount_type: 'fixed' })}
                                            className={`flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${editData?.discount_type === 'fixed'
                                                    ? 'bg-white text-emerald-700 shadow-sm border border-emerald-200/80'
                                                    : 'text-emerald-700/70 hover:text-emerald-900'
                                                }`}
                                        >
                                            <CircleDollarSign className="w-4 h-4" /> Theo VND
                                        </button>
                                    </div>

                                    {/* Amount, cap and minimum order on one row (the cap only exists for a percent discount) */}
                                    <div className={`grid grid-cols-1 gap-3 ${editData?.discount_type === 'percent' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                                        <FormField
                                            label={`Giá trị giảm (${editData?.discount_type === 'fixed' ? 'đ' : '%'})`}
                                            htmlFor="fmi_voucher_discount_value"
                                            required
                                            error={fieldErrors.discount_value}
                                        >
                                            <Input
                                                id="fmi_voucher_discount_value"
                                                aria-invalid={!!fieldErrors.discount_value}
                                                type="text"
                                                placeholder={editData?.discount_type === 'fixed' ? 'Ví dụ: 50000' : 'Từ 1 đến 100'}
                                                value={
                                                    editData?.discount_value !== undefined && editData?.discount_value !== null
                                                        ? Number(editData.discount_value).toLocaleString('vi-VN')
                                                        : ''
                                                }
                                                onChange={(e) => {
                                                    const v = Number(e.target.value.replace(/[^\d]/g, ''));
                                                    update_fields({ discount_value: isNaN(v) ? 0 : v });
                                                }}
                                                className={`${ADMIN_INPUT} font-bold text-slate-800`}
                                            />
                                        </FormField>

                                        {editData?.discount_type === 'percent' ? (
                                            <FormField label="Giảm tối đa / đơn" htmlFor="fmi_voucher_max_discount">
                                                <Input
                                                    id="fmi_voucher_max_discount"
                                                    type="text"
                                                    placeholder="Không giới hạn"
                                                    value={editData?.max_discount ? Number(editData.max_discount).toLocaleString('vi-VN') : ''}
                                                    onChange={(e) => {
                                                        const v = Number(e.target.value.replace(/[^\d]/g, ''));
                                                        setEditData({
                                                            ...editData,
                                                            max_discount: isNaN(v) || v <= 0 ? null : v
                                                        });
                                                    }}
                                                    className={`${ADMIN_INPUT} text-slate-800`}
                                                />
                                            </FormField>
                                        ) : null}

                                        <FormField label="Đơn tối thiểu (đ)" htmlFor="fmi_voucher_min_order_value">
                                            <Input
                                                id="fmi_voucher_min_order_value"
                                                type="text"
                                                placeholder="Không yêu cầu"
                                                value={editData?.min_order_value ? Number(editData.min_order_value).toLocaleString('vi-VN') : ''}
                                                onChange={(e) => {
                                                    const v = Number(e.target.value.replace(/[^\d]/g, ''));
                                                    setEditData({
                                                        ...editData,
                                                        min_order_value: isNaN(v) || v <= 0 ? 0 : v
                                                    });
                                                }}
                                                className={`${ADMIN_INPUT} text-slate-800`}
                                            />
                                        </FormField>
                                    </div>

                                    {/* Usage limits: part of the same card, under the amounts */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <FormField label="Tổng lượt dùng (mọi khách)" htmlFor="fmi_voucher_usage_limit">
                                            <Input
                                                id="fmi_voucher_usage_limit"
                                                placeholder="Không giới hạn"
                                                value={editData?.usage_limit ?? ''}
                                                onChange={(e) => {
                                                    const v = e.target.value;
                                                    setEditData({
                                                        ...editData,
                                                        usage_limit: v === '' ? null : Number(v)
                                                    });
                                                }}
                                                type="number"
                                                min="0"
                                                className={ADMIN_INPUT}
                                            />
                                        </FormField>
                                        <FormField label="Số lượt mỗi khách" htmlFor="fmi_voucher_per_user_limit">
                                            <Input
                                                id="fmi_voucher_per_user_limit"
                                                placeholder="Mặc định 1"
                                                value={editData?.per_user_limit ?? 1}
                                                onChange={(e) => {
                                                    const v = Number(e.target.value);
                                                    setEditData({
                                                        ...editData,
                                                        per_user_limit: isNaN(v) || v <= 0 ? 1 : v
                                                    });
                                                }}
                                                type="number"
                                                min="1"
                                                className={ADMIN_INPUT}
                                            />
                                        </FormField>
                                    </div>
                                </FormSection>

                                {show_package_section && render_validity_section()}
                            </div>

                            {/* Cột phải: Hiệu lực / Chi nhánh / Áp dụng gói */}
                            <div className="space-y-4">
                                {/* Without a package card the right column is short: the validity card sits on top of it */}
                                {!show_package_section && render_validity_section()}

                                {/* Branches */}
                                <FormSection
                                    title="Chi nhánh & cài đặt"
                                    icon={<Film size={14} className="text-blue-500" />}
                                    className="space-y-3"
                                >
                                    <FormField
                                        label="Chi nhánh áp dụng"
                                        required
                                        error={
                                            fieldErrors.branch_ids ||
                                            (isEditLocked
                                                ? 'Chỉ siêu quản trị sửa được voucher này (voucher dùng cho tất cả chi nhánh, chưa gắn chi nhánh, hoặc có chi nhánh bạn không quản lý)'
                                                : undefined)
                                        }
                                        helper={
                                            isSuperAdmin
                                                ? 'Chọn các chi nhánh áp dụng, hoặc để trống (chưa gắn chi nhánh). Chi nhánh mở sau phải chọn thêm.'
                                                : 'Chọn ít nhất một chi nhánh bạn quản lý'
                                        }
                                    >
                                        <div id="div_voucher_branch_ids" tabIndex={-1} className="outline-none">
                                        {isEditLocked ? (
                                            // Read-only summary: the staff member cannot change branches they do not manage
                                            <BranchIdsBadge
                                                all_branches={editData?.all_branches}
                                                branch_ids={editData?.branch_ids}
                                                branches={branches}
                                                className="text-[11px]"
                                            />
                                        ) : (
                                            <BranchMultiSelect
                                                branches={branchOptions.length > 0 ? branchOptions : branches}
                                                value={branch_scope_of(editData)}
                                                // The package choice is kept; packages not sold at the new branches are dropped once the list loads
                                                onChange={(scope) => update_fields({ ...scope })}
                                                // No "every branch" for a voucher: a branch opened later is ticked by hand
                                                allowAll={false}
                                                className="rounded-lg text-xs"
                                            />
                                        )}
                                        </div>
                                    </FormField>

                                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                                        <div>
                                            <Label htmlFor="fmi_voucher_is_active" className="text-xs font-semibold text-gray-700 block">Kích hoạt</Label>
                                            <p className="text-[11px] text-slate-400">Bật để khách dùng được mã này</p>
                                        </div>
                                        <Switch
                                            id="fmi_voucher_is_active"
                                            checked={!!(editData?.is_active ?? true)}
                                            onCheckedChange={(v) => setEditData({ ...editData, is_active: v })}
                                            className="data-[state=checked]:bg-green-500 data-[state=unchecked]:bg-gray-300"
                                        />
                                    </div>
                                </FormSection>

                                {/* Applied Ticket Packages based on Scope (only for vr / movie, hidden for 'all') */}
                                {show_package_section
                                    ? (() => {
                                        const scopeType = editData?.scope || 'vr';
                                        const scopeConfig = {
                                            vr: {
                                                title: 'Áp dụng cho gói VR cụ thể',
                                                hint: 'Bỏ chọn hết = chưa áp dụng gói VR nào',
                                                empty: 'Không có gói VR — vui lòng tạo ít nhất 1 gói VR trước',
                                                icon: <Gamepad2 size={14} className="text-purple-500" />
                                            },
                                            movie: {
                                                title: 'Áp dụng cho gói phim cụ thể',
                                                hint: 'Bỏ chọn hết = chưa áp dụng gói phim nào',
                                                empty: 'Không có gói phim — vui lòng tạo ít nhất 1 gói phim trước',
                                                icon: <Film size={14} className="text-blue-500" />
                                            }
                                        }[scopeType as 'vr' | 'movie'] || {
                                            title: 'Áp dụng cho gói VR cụ thể',
                                            hint: 'Bỏ chọn hết = chưa áp dụng gói VR nào',
                                            empty: 'Không có gói VR — vui lòng tạo ít nhất 1 gói VR trước',
                                            icon: <Gamepad2 size={14} className="text-purple-500" />
                                        };

                                        // "Tất cả gói" ticks every row; unticking one row turns it into a list of the others
                                        const packageChoice = package_choice_of(editData);
                                        const isAllChecked = packageChoice.all_packages;
                                        const appliedList: number[] = isAllChecked
                                            ? vrPackages.map((p: any) => Number(p.id))
                                            : packageChoice.package_ids;
                                        const mode: 'all' | 'whitelist' = isAllChecked ? 'all' : 'whitelist';
                                        const set_chosen_packages = (package_ids: number[]) =>
                                            update_fields({ all_packages: false, package_ids: Array.from(new Set(package_ids.map(Number))) });

                                        // Several branches at once: list the packages branch by branch (a package shared by several branches keeps a tag)
                                        const voucherBranches = branch_scope_of(editData);
                                        const show_branch_groups = voucherBranches.all_branches || voucherBranches.branch_ids.length > 1;
                                        // A long list gets a name filter; the filter only narrows what is shown, never the choice itself
                                        const show_package_filter = vrPackages.length >= PACKAGE_FILTER_MIN_COUNT;
                                        const filter_text = show_package_filter ? fold_text(packageFilter.trim()) : '';
                                        const shown_packages = filter_text
                                            ? vrPackages.filter((pkg: any) => fold_text(pkg.name).includes(filter_text))
                                            : vrPackages;
                                        const package_groups = group_items_by_branch(
                                            shown_packages,
                                            (pkg: any) => branch_scope_of(pkg),
                                            branchOptions.length > 0 ? branchOptions : branches
                                        );
                                        const toggle_package_group = (items: any[]) => {
                                            const group_ids: number[] = items.map((pkg: any) => Number(pkg.id));
                                            const whole_group_ticked = group_ids.every((id) => appliedList.includes(id));
                                            const next_applied = whole_group_ticked
                                                ? appliedList.filter((id: number) => !group_ids.includes(id))
                                                : [...appliedList, ...group_ids.filter((id) => !appliedList.includes(id))];
                                            set_chosen_packages(next_applied);
                                        };
                                        const render_package_row = (pkg: any, show_tag: boolean) => {
                                            const applied = appliedList.includes(Number(pkg.id));
                                            return (
                                                <div
                                                    key={pkg.id}
                                                    className="flex items-center space-x-2 p-1.5 rounded-lg border border-transparent transition-colors hover:bg-slate-50"
                                                >
                                                    <div>
                                                        <Checkbox
                                                            id={`vrpkg-apply-${pkg.id}`}
                                                            checked={applied}
                                                            onCheckedChange={(checked) => {
                                                                const nextApplied = checked
                                                                    ? [...appliedList, Number(pkg.id)]
                                                                    : appliedList.filter((id: number) => id !== Number(pkg.id));
                                                                set_chosen_packages(nextApplied);
                                                            }}
                                                        />
                                                    </div>
                                                    <label
                                                        htmlFor={`vrpkg-apply-${pkg.id}`}
                                                        className={`min-w-0 text-xs font-medium leading-none cursor-pointer flex-1 truncate ${
                                                            applied ? 'text-slate-800 font-semibold' : 'text-slate-700'
                                                        }`}
                                                        title={pkg.name}
                                                    >
                                                        {pkg.name}
                                                        <span className="ml-1 text-[11px] text-slate-400">({formatMoney(pkg.price)})</span>
                                                    </label>
                                                    {show_tag && (
                                                        <BranchTag
                                                            all_branches={pkg.all_branches}
                                                            branch_ids={pkg.branch_ids}
                                                            branches={branchOptions.length > 0 ? branchOptions : branches}
                                                        />
                                                    )}
                                                </div>
                                            );
                                        };

                                        return (
                                            <FormSection
                                                title={scopeConfig.title}
                                                icon={scopeConfig.icon}
                                                className="space-y-3"
                                                action={
                                                    mode === 'whitelist' ? (
                                                        <Badge
                                                            variant="outline"
                                                            className="shrink-0 text-[11px] border-green-300 bg-green-50 text-green-700 px-2 py-0 rounded-full"
                                                        >
                                                            <Check className="mr-1 inline h-3 w-3" />
                                                            Chỉ áp dụng {appliedList.length} gói
                                                        </Badge>
                                                    ) : (
                                                        <Badge
                                                            variant="outline"
                                                            className="shrink-0 text-[11px] border-slate-300 bg-slate-50 text-slate-600 px-2 py-0 rounded-full"
                                                        >
                                                            Áp dụng mọi gói
                                                        </Badge>
                                                    )
                                                }
                                            >
                                                {show_package_filter && (
                                                    <div className="relative">
                                                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                                        <Input
                                                            id="fmi_voucher_package_filter"
                                                            value={packageFilter}
                                                            onChange={(e) => setPackageFilter(e.target.value)}
                                                            placeholder="Lọc gói theo tên..."
                                                            aria-label="Lọc gói theo tên"
                                                            className={`${ADMIN_INPUT} h-9 pl-8 text-xs`}
                                                        />
                                                    </div>
                                                )}

                                                {/* Grows with its rows up to 320px, then scrolls */}
                                                <div
                                                    id="div_voucher_packages"
                                                    tabIndex={-1}
                                                    className="border border-slate-200 rounded-xl p-2.5 max-h-80 overflow-y-auto space-y-1.5 bg-white"
                                                >
                                                    {vrPackages.length === 0 ? (
                                                        <p className="text-xs text-gray-400 text-center py-6">
                                                            {branch_scope_status(voucherBranches) === 'none'
                                                                ? 'Chọn chi nhánh áp dụng để xem các gói'
                                                                : scopeConfig.empty}
                                                        </p>
                                                    ) : (
                                                        <>
                                                            <div className="flex items-center space-x-2 p-1.5 rounded-lg border border-transparent transition-colors mb-2 bg-slate-50 hover:bg-slate-100">
                                                                <div>
                                                                    <Checkbox
                                                                        id="vrpkg-apply-all"
                                                                        checked={isAllChecked}
                                                                        onCheckedChange={(checked) => {
                                                                            update_fields({ all_packages: !!checked, package_ids: [] });
                                                                        }}
                                                                    />
                                                                </div>
                                                                <label
                                                                    htmlFor="vrpkg-apply-all"
                                                                    className="text-xs font-semibold leading-none cursor-pointer flex-1 text-slate-800"
                                                                >
                                                                    Tất cả gói
                                                                </label>
                                                            </div>
                                                            {shown_packages.length === 0 ? (
                                                                <p className="py-3 text-center text-xs text-slate-400">Không có gói nào khớp với từ lọc</p>
                                                            ) : show_branch_groups ? (
                                                                package_groups.map((group) => (
                                                                    <div key={group.key}>
                                                                        <BranchGroupHeader
                                                                            label={group.label}
                                                                            count={group.items.length}
                                                                            all_selected={group.items.every((pkg: any) => appliedList.includes(pkg.id))}
                                                                            on_toggle={() => toggle_package_group(group.items)}
                                                                        />
                                                                        {group.items.map((pkg: any) => render_package_row(pkg, group.key === 'multi'))}
                                                                    </div>
                                                                ))
                                                            ) : (
                                                                shown_packages.map((pkg: any) => render_package_row(pkg, false))
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                                <p className="text-[11px] text-slate-500">{scopeConfig.hint}</p>
                                                {mode === 'whitelist' && appliedList.length === 0 && (
                                                    <p className="rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700">
                                                        Chưa chọn gói nào: hãy chọn gói áp dụng hoặc chọn "Tất cả gói"
                                                    </p>
                                                )}
                                                <FieldError message={fieldErrors.packages} />
                                            </FormSection>
                                        );
                                    })()
                                    : null}
                            </div>
                        </div>
                    </div>
                </div>
            </AdminDialog>

            {/* UNSAVED CHANGES (footer Hủy button) */}
            <ConfirmDialog
                open={askDiscardEdit}
                onOpenChange={setAskDiscardEdit}
                variant="warning"
                title="Thay đổi chưa được lưu"
                description="Bạn đang có thay đổi chưa lưu. Nếu thoát bây giờ, nội dung vừa nhập sẽ bị mất."
                confirmText="Thoát, bỏ thay đổi"
                cancelText="Tiếp tục chỉnh sửa"
                onConfirm={close_edit_dialog}
            />

            {/* DETAIL DIALOG */}
            <AdminDialog
                open={isDetailDialogOpen}
                onClose={() => setIsDetailDialogOpen(false)}
                mode="view"
                size="lg"
                icon={<Eye className="h-5 w-5" />}
                title="Chi tiết voucher"
                titleExtra={
                    selectedVoucher ? (
                        <>
                            <CodeText size="base" className="rounded-md border border-purple-200 bg-purple-100/70 px-2.5 py-0.5 text-purple-700">
                                {selectedVoucher.code}
                            </CodeText>
                            {selectedVoucher.scope === 'vr' && (
                                <Badge variant="outline" className="gap-1 border-purple-200 bg-purple-50 text-[11px] font-bold uppercase text-purple-700">
                                    <Gamepad2 className="h-3 w-3" /> Chỉ VR
                                </Badge>
                            )}
                            {selectedVoucher.scope === 'movie' && (
                                <Badge variant="outline" className="gap-1 border-blue-200 bg-blue-50 text-[11px] font-bold uppercase text-blue-700">
                                    <Film className="h-3 w-3" /> Chỉ phim
                                </Badge>
                            )}
                            {(!selectedVoucher.scope || selectedVoucher.scope === 'all') && (
                                <Badge variant="outline" className="gap-1 border-indigo-200 bg-indigo-50 text-[11px] font-bold uppercase text-indigo-700">
                                    <TicketIcon className="h-3 w-3" /> Cả phim và VR
                                </Badge>
                            )}
                            <VoucherDetailStatus voucher={selectedVoucher} />
                        </>
                    ) : undefined
                }
                subtitle={selectedVoucher?.name}
                footer={
                    <>
                        <Button variant="outline" onClick={() => setIsDetailDialogOpen(false)} className={ADMIN_BTN_OUTLINE}>
                            {ADMIN_TEXT.close}
                        </Button>
                        {selectedVoucher && !isDeletedView && hasPermission('vouchers', 'edit') && (
                            <Button
                                onClick={() => {
                                    // Edit the list row: the detail copy carries extra read-only fields
                                    const listRow = data.find((row) => row.id === selectedVoucher.id) ?? selectedVoucher;
                                    setIsDetailDialogOpen(false);
                                    onEdit(listRow);
                                }}
                                className={`${ADMIN_BTN_PRIMARY} gap-2`}
                            >
                                <Pencil className="h-4 w-4" /> {ADMIN_TEXT.edit}
                            </Button>
                        )}
                    </>
                }
            >
                {selectedVoucher && (
                    <VoucherDetailBody
                        voucher={selectedVoucher}
                        packages={detailPackages}
                        branches={branches}
                        is_loading={isLoadingDetail}
                        can_load_more={
                            (selectedVoucher.redemption_total_count ?? 0) > (selectedVoucher.recent_redemptions?.length ?? 0) &&
                            redemptionLimitStep < REDEMPTION_LIMIT_STEPS.length - 1
                        }
                        on_load_more={() => setRedemptionLimitStep(redemptionLimitStep + 1)}
                        on_copy_booking_code={handleCopyBookingCode}
                    />
                )}
            </AdminDialog>

            {/* DIALOG XÁC NHẬN SỬA TRƯỜNG QUAN TRỌNG */}
            <ConfirmDialog
                open={!!confirmSaveData}
                onOpenChange={(open) => !open && setConfirmSaveData(null)}
                variant="warning"
                title="Xác nhận thay đổi voucher"
                description={
                    <span className="block space-y-3">
                        <span className="block">
                            Bạn đang thay đổi các thông số quan trọng của voucher <CodeText>{editData?.code}</CodeText>:
                        </span>
                        <span className="block space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                            {confirmSaveData?.changes.map((change) => (
                                <span key={change} className="flex items-center gap-1.5">
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                                    <span>{change}</span>
                                </span>
                            ))}
                        </span>
                        <span className="block text-xs italic text-slate-500">
                            Thay đổi này sẽ tác động trực tiếp đến mức ưu đãi khi khách hàng áp dụng voucher cho các đơn mới.
                        </span>
                    </span>
                }
                confirmText="Lưu"
                busy={isSaving}
                onConfirm={() => confirmSaveData && executeSave(confirmSaveData.payload)}
            />

            {/* TOGGLE STATUS CONFIRM */}
            <ConfirmDialog
                open={!!voucherToToggle}
                onOpenChange={(open) => !open && setVoucherToToggle(null)}
                variant={voucherToToggle?.currentStatus ? 'warning' : 'info'}
                title={voucherToToggle?.currentStatus ? 'Ngừng hoạt động voucher?' : 'Kích hoạt voucher?'}
                description={(() => {
                    const toggled = data.find((row) => row.id === voucherToToggle?.id);
                    return (
                        <span className="block space-y-1">
                            <span className="block">
                                Voucher <CodeText className="rounded bg-slate-100 px-1.5 py-0.5">{toggled?.code}</CodeText>
                                {toggled?.name ? ` — ${toggled.name}` : ''}
                            </span>
                            <span className="block">
                                {voucherToToggle?.currentStatus ? (
                                    <>
                                        Khách <strong>không dùng được</strong> mã này nữa.
                                    </>
                                ) : (
                                    <>
                                        Khách dùng được mã này.
                                    </>
                                )}
                            </span>
                        </span>
                    );
                })()}
                confirmText={voucherToToggle?.currentStatus ? 'Ngừng hoạt động' : 'Kích hoạt'}
                busy={isTogglingId !== null}
                onConfirm={() => {
                    if (voucherToToggle) handleToggleStatus(voucherToToggle.id, voucherToToggle.currentStatus);
                }}
            />

            {/* DELETE CONFIRM */}
            <ConfirmDialog
                open={!!voucherToDelete}
                onOpenChange={(open) => !open && setVoucherToDelete(null)}
                variant="danger"
                title="Xác nhận xóa voucher?"
                description={
                    <span className="block space-y-1">
                        <span className="block">
                            Voucher <CodeText className="rounded bg-slate-100 px-1.5 py-0.5">{voucherToDelete?.code}</CodeText> ({voucherToDelete?.name}) sẽ
                            được chuyển vào danh sách đã xóa.
                        </span>
                        <span className="block">Bạn có thể khôi phục lại từ mục "Xem đã xóa".</span>
                    </span>
                }
                confirmText="Xác nhận xóa"
                busy={isDeletingId !== null}
                onConfirm={() => voucherToDelete && handleDeleteConfirm(voucherToDelete)}
            />

            {/* RESTORE CONFIRM */}
            <ConfirmDialog
                open={!!voucherToRestore}
                onOpenChange={(open) => !open && setVoucherToRestore(null)}
                variant="restore"
                title="Khôi phục voucher?"
                description={
                    <span className="block">
                        Voucher <CodeText className="rounded bg-slate-100 px-1.5 py-0.5">{voucherToRestore?.code}</CodeText> ({voucherToRestore?.name}) sẽ được đưa
                        trở lại danh sách đang dùng.
                    </span>
                }
                confirmText={ADMIN_TEXT.restore}
                busy={isRestoringId !== null}
                onConfirm={() => voucherToRestore && handleRestore(voucherToRestore)}
            />
        </div>
    );
}
