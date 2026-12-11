import React, { useState, useEffect } from 'react';
import { fold_search_text } from '@/lib/search-text';
import {
    Ticket as TicketIcon,
    Search,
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
    ArrowLeft,
    Loader2,
    Copy,
    Info,
    Lock,
    ReceiptText
} from 'lucide-react';
import { cn, formatToVNDatetimeLocal, vnDatetimeLocalToUTC } from '@/lib/utils';
import { isAfter, isBefore } from 'date-fns';
import { formatVnd, formatVnDate, formatVnDateTime } from '@/lib/format';
import { request } from '@/lib/api/http';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BranchMultiSelect, branch_tick_all_label } from '@/components/admin/BranchMultiSelect';
import { BranchIdsBadge } from '@/components/admin/BranchIdsBadge';
import { BranchTag, short_branch_name } from '@/components/admin/BranchTag';
import { branch_scope_of, branch_scope_payload, branch_scope_status, scope_covers_branch, type BranchScope } from '@/lib/branch-scope';
import { BranchGroupHeader, group_items_by_branch } from '@/components/admin/BranchGroups';
import { Link, useNavigate } from 'react-router-dom';
import {
    createVoucherApi,
    updateVoucherApi,
    toggleVoucherStatusApi,
    listVRTicketPackagesForVoucher,
    getAdminBranchOptions,
    listStaffOptionsApi,
    type VoucherListFilters
} from '@/lib/api';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, InlineLoading, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { SuffixInput } from '@/components/admin/common/SuffixInput';
import { IntegerInput } from '@/components/admin/common/IntegerInput';
import { VnDateTimeInput } from '@/components/admin/common/VnDateTimeInput';
import { notify } from '@/components/admin/common/notify';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSelect, type FilterOption } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, type useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import {
    ADMIN_INPUT,
    ADMIN_TEXTAREA,
    ADMIN_BTN_OUTLINE,
    ADMIN_BTN_PRIMARY,
    ADMIN_CARD,
    ADMIN_TABLE_HEAD,
    ADMIN_TEXT,
    ADMIN_TH,
    ADMIN_COL_TEXT,
    ADMIN_COL_NUM,
    ADMIN_COL_CHIP,
    ADMIN_COL_ACTIONS,
    loading_count_text
} from '@/components/admin/common/adminTokens';
import { Skeleton } from '@/components/ui/skeleton';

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

// The filters of both voucher lists, in the address (?q=&status=&scope=&branch=&sale_staff=&sort=&dir=&page=&size=).
// The deleted list reads only q, scope and branch (its endpoint has no status, sale or sort).
export const VOUCHER_FILTER_DEFAULTS = {
    // Voucher code or name
    q: '',
    // '' (Đang bật, the list opens on it) / all / usable / inactive / upcoming / expired / low_quota / out_of_quota.
    // 'active' = '' (older links and remembered filters)
    status: '',
    // '' (every scope) / whole_order (Toàn đơn: stored as scope 'all') / movie / vr
    scope: '',
    // Branch id; '' = every branch (every branch of mine for scoped staff)
    branch: '',
    // Sales staff id the voucher is credited to
    sale_staff: '',
    // Column title clicked last; '' = newest voucher first
    sort: '',
    dir: 'desc'
};
export type VoucherFilters = typeof VOUCHER_FILTER_DEFAULTS;

/** The list filters as the API reads them */
export function voucher_api_filters(filters: VoucherFilters, is_deleted_view: boolean): VoucherListFilters {
    const shared: VoucherListFilters = {
        q: filters.q || undefined,
        scope: (filters.scope || 'all') as VoucherListFilters['scope'],
        branch_id: filters.branch ? Number(filters.branch) : undefined
    };
    if (is_deleted_view) return shared;
    return {
        ...shared,
        // '' = the turned-on vouchers; 'all' = no status filter
        status: filters.status === 'all' ? undefined : filters.status || 'active',
        sale_staff_id: filters.sale_staff || undefined,
        sort_by: filters.sort || 'created_at',
        sort_dir: filters.dir === 'asc' ? 'asc' : 'desc'
    };
}

// "Show all" first, then two groups: the on / off switch, and what a customer meets. The list opens on '' (Đang bật),
// so the select passes neutralValue="". "Khách dùng được" and "Sắp hết lượt" count switched-on vouchers only; the
// date and quota states (Chưa bắt đầu, Đã hết hạn, Hết lượt dùng) list them on or off.
const VOUCHER_STATUS_OPTIONS: FilterOption[] = [
    { value: 'all', label: 'Mọi trạng thái' },
    { value: '', label: 'Đang bật', group: 'Công tắc' },
    { value: 'inactive', label: 'Đã tắt', group: 'Công tắc' },
    { value: 'usable', label: 'Khách dùng được', group: 'Với khách' },
    { value: 'upcoming', label: 'Chưa bắt đầu', group: 'Với khách' },
    { value: 'expired', label: 'Đã hết hạn', group: 'Với khách' },
    { value: 'low_quota', label: 'Sắp hết lượt', group: 'Với khách' },
    { value: 'out_of_quota', label: 'Hết lượt dùng', group: 'Với khách' }
];

// Same order as the switch of the form: Toàn đơn, movie, VR. 'whole_order' is its own value because the API reads
// scope 'all' as "no filter".
const VOUCHER_SCOPE_FILTER_OPTIONS: FilterOption[] = [
    { value: '', label: 'Mọi phạm vi' },
    { value: 'whole_order', label: 'Toàn đơn' },
    { value: 'movie', label: 'Chỉ vé phim' },
    { value: 'vr', label: 'Chỉ VR' }
];

// The first click on a column: A-Z for text, largest / latest first for the rest
const VOUCHER_SORT_FIRST_DIR: Record<string, SortDir> = { code: 'asc', name: 'asc' };

interface Props {
    data: VoucherItem[];
    totalPages: number;
    // The real number of vouchers matching the filters (not the rows of this page)
    total: number;
    // Filters, page and page size, kept in the address
    list: ListFilters<VoucherFilters>;
    // The branches this staff member sees (filter, branch names, which vouchers they may change)
    branchOptions: ReturnType<typeof useBranchOptions>;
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
    isDeletedView?: boolean;
    onDelete?: (v: VoucherItem) => void;
    onRestore?: (v: VoucherItem) => void;
}

// Required fields of the voucher form: the order they are checked and focused in (left column, then right column)
type VoucherField = 'code' | 'name' | 'discount_value' | 'valid_until' | 'packages' | 'branch_ids';
const VOUCHER_FIELD_ORDER: VoucherField[] = ['name', 'code', 'discount_value', 'valid_until', 'branch_ids', 'packages'];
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
    // "Theo % / Theo số tiền": the old amount error (1 to 100) no longer applies
    discount_type: 'discount_value',
    valid_from: 'valid_until',
    valid_until: 'valid_until',
    all_packages: 'packages',
    package_ids: 'packages',
    // Another scope shows another package list (or none)
    scope: 'packages',
    all_branches: 'branch_ids',
    branch_ids: 'branch_ids'
};

// How many redemptions the detail asks for: the first page, then "xem thêm" steps (the server caps at 200)
const REDEMPTION_LIMIT_STEPS = [20, 100, 200];

// A voucher counts as "nearly out" when this share of its quota is used (same rule as the server filter)
const LOW_QUOTA_SHARE = 0.9;

// The package pick-list of the form gets a name filter from this many packages on
const PACKAGE_FILTER_MIN_COUNT = 6;
// While packages are picked the form is as tall as the dialog allows (90% of the screen less 192px: dialog
// header (77px), footer (66px) and padding (48px), plus 1px for rounding), so the package list fills the right column
// instead of the dialog scrolling. Same idea as the package form.
const PICKING_FORM_MIN_HEIGHT_CLASS = 'lg:min-h-[calc(90vh-192px)]';
// Lowest height of the package list (about 5 rows); above that it takes whatever the right column has left
const PACKAGE_LIST_MIN_HEIGHT = 140;
// Room kept on the right of a number box for its unit: "đ" / "%" (32px), "lượt" (44px). In the 3-column grid at
// 1440 a box is 161px wide, so "Không giới hạn" (99px) still fits next to the unit.
const UNIT_ROOM_MONEY = 'pr-8';
const UNIT_ROOM_COUNT = 'pr-11';

// The switch at the top of the form: which orders the voucher discounts
type VoucherScope = 'all' | 'movie' | 'vr';
const VOUCHER_SCOPE_OPTIONS: Array<{ value: VoucherScope; label: string; icon: React.ReactNode; activeClass: string }> = [
    { value: 'all', label: 'Toàn đơn', icon: <TicketIcon className="h-3.5 w-3.5" />, activeClass: 'bg-white text-indigo-700 shadow-sm' },
    { value: 'movie', label: 'Chỉ phim', icon: <Film className="h-3.5 w-3.5" />, activeClass: 'bg-white text-blue-700 shadow-sm' },
    { value: 'vr', label: 'Chỉ VR', icon: <Gamepad2 className="h-3.5 w-3.5" />, activeClass: 'bg-purple-600 text-white shadow-sm' }
];
// The line under the form title, by scope
const VOUCHER_SCOPE_SUBTITLE: Record<VoucherScope, string> = {
    all: 'Toàn đơn: giảm trên cả đơn hàng, gồm vé phim và gói VR, ở chi nhánh đã chọn',
    movie: 'Chỉ phim: chỉ giảm cho các gói phim đã chọn',
    vr: 'Chỉ VR: chỉ giảm cho các gói VR đã chọn'
};
// The package card of a voucher limited to one type
const PACKAGE_SECTION_TEXT: Record<'movie' | 'vr', { title: string; hint: string; empty: string }> = {
    movie: {
        title: 'Gói phim áp dụng',
        hint: 'Bỏ chọn hết = chưa áp dụng gói phim nào',
        empty: 'Không có gói phim — vui lòng tạo ít nhất 1 gói phim trước'
    },
    vr: {
        title: 'Gói VR áp dụng',
        hint: 'Bỏ chọn hết = chưa áp dụng gói VR nào',
        empty: 'Không có gói VR — vui lòng tạo ít nhất 1 gói VR trước'
    }
};

// Red text under a form field (same as the error of FormField)
function FieldError({ message }: { message?: string }) {
    if (!message) return null;
    return (
        <p role="alert" className="text-xs font-medium text-red-600">
            {message}
        </p>
    );
}

// ⓘ next to a card title: the hint shows on hover, so it takes no line of the form
function InfoHint({ text }: { text: string }) {
    return (
        <span title={text} aria-label={text} className="inline-flex cursor-help text-slate-400 hover:text-slate-600">
            <Info className="h-3.5 w-3.5" />
        </span>
    );
}

// A small two-way switch in a card title ("Theo % | Theo số tiền"), like "Mọi phim | Chọn phim" of the package form
function TitleSwitch<T extends string>({
    label,
    value,
    options,
    onChange
}: {
    label: string;
    value: T;
    options: Array<{ value: T; text: string }>;
    onChange: (value: T) => void;
}) {
    return (
        <div className="inline-flex gap-0.5 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label={label}>
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    tabIndex={value === option.value ? 0 : -1}
                    onClick={() => onChange(option.value)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold normal-case tracking-normal transition-colors ${
                        value === option.value ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                    {option.text}
                </button>
            ))}
        </div>
    );
}

// A switch in a box as tall as an input ("Hoạt động", like the package form)
function SwitchBox({
    id,
    label,
    checked,
    onChange,
    disabledReason = ''
}: {
    id: string;
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    /** Set: the switch is greyed out and this says why */
    disabledReason?: string;
}) {
    return (
        <label
            htmlFor={id}
            title={disabledReason || undefined}
            className={cn(
                'flex h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3',
                disabledReason ? 'cursor-not-allowed bg-slate-50' : 'cursor-pointer'
            )}
        >
            <span className="truncate text-sm text-slate-700">{label}</span>
            <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={!!disabledReason} className="shrink-0" />
        </label>
    );
}

// Digits typed in a number box; '' when there are none
const digits_of = (text: string): string => text.replace(/[^\d]/g, '');
// A whole number shown with dots (50.000); '' for nothing or 0 when zero_is_empty
const grouped_number = (value: unknown, zero_is_empty = true): string => {
    if (value === undefined || value === null || value === '') return '';
    const number = Number(value);
    if (isNaN(number) || (zero_is_empty && number === 0)) return '';
    return number.toLocaleString('vi-VN');
};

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
const SCOPE_TEXT: Record<string, string> = { vr: 'Chỉ VR', movie: 'Chỉ phim', all: 'Toàn đơn' };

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

// "Lần dùng gần đây": order code, when, how much was taken off. A code opens "Đơn hàng" searched by it; the copy
// button stays for pasting the code elsewhere.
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
                                            <Link
                                                to={`/transactions?q=${encodeURIComponent(redemption.booking_code)}`}
                                                className="rounded text-blue-700 hover:bg-blue-50 hover:underline"
                                                title="Mở đơn này ở Đơn hàng"
                                            >
                                                <CodeText>{redemption.booking_code}</CodeText>
                                            </Link>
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
                <p className="text-xs font-semibold text-slate-500">Mô tả cho khách</p>
                {voucher.note ? (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm italic text-slate-700">{voucher.note}</p>
                ) : (
                    <p className="mt-1 text-sm text-slate-400">Không có mô tả</p>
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
function VoucherPackagesCard({ voucher, packages, is_loading }: { voucher: VoucherItem; packages: any[]; is_loading: boolean }) {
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
    } else if (is_loading) {
        // Names come from the package list: not "Gói không còn khả dụng" for every package before it arrives
        body = <p className="py-2 text-sm italic text-slate-400">Đang tải danh sách gói vé...</p>;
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
        body = <p className="py-2 text-sm italic text-slate-400">Chưa có gói vé nào</p>;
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
function SystemInfoCell({ label, value, is_loading = false }: { label: string; value: string; is_loading?: boolean }) {
    return (
        <div className="min-w-0">
            <p className="text-xs text-slate-500">{label}</p>
            {is_loading ? (
                <Skeleton className="mt-1 h-4 w-24 rounded" />
            ) : (
                <p className="truncate text-sm font-semibold text-slate-800" title={value}>{value}</p>
            )}
        </div>
    );
}

// "Thông tin hệ thống": who created and last changed the voucher, and when. The names come from the detail request
// (the list rows carry none), so they are placeholders until it answers instead of "Hệ thống".
function VoucherSystemInfo({ voucher, is_loading }: { voucher: VoucherItem; is_loading: boolean }) {
    return (
        <section>
            <DetailSectionTitle>Thông tin hệ thống</DetailSectionTitle>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 lg:grid-cols-4">
                <SystemInfoCell label="Tạo lúc" value={formatVnDateTime(voucher.created_at)} />
                <SystemInfoCell
                    label="Người tạo"
                    value={voucher.created_by_staff_name || 'Hệ thống'}
                    is_loading={is_loading && !voucher.created_by_staff_name}
                />
                <SystemInfoCell label="Sửa lần cuối" value={formatVnDateTime(voucher.updated_at)} />
                <SystemInfoCell
                    label="Người sửa"
                    value={voucher.updated_by_staff_name || 'Hệ thống'}
                    is_loading={is_loading && !voucher.updated_by_staff_name}
                />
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
    is_loading_packages,
    can_load_more,
    on_load_more,
    on_copy_booking_code
}: {
    voucher: VoucherItem;
    packages: any[];
    branches: { id: number; name: string }[];
    is_loading: boolean;
    is_loading_packages: boolean;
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
                <VoucherPackagesCard voucher={voucher} packages={packages} is_loading={is_loading_packages} />
            </div>
            <VoucherSystemInfo voucher={voucher} is_loading={is_loading} />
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
    const VOUCHER_LOCKED_TEXT =
        'Chỉ siêu quản trị sửa được voucher này (voucher dùng cho tất cả chi nhánh, chưa gắn chi nhánh, hoặc có chi nhánh bạn không quản lý)';
    const isVoucherLockedForStaff = (voucher: any, managedBranchIds: number[]) => {
        if (isSuperAdmin) return false;
        const scope = branch_scope_of(voucher);
        if (scope.all_branches || scope.branch_ids.length === 0) return true;
        return scope.branch_ids.some((id) => !managedBranchIds.includes(Number(id)));
    };

    const {
        data,
        totalPages,
        total,
        list,
        branchOptions: listBranchOptions,
        onCreate,
        onEdit,
        onRefresh,
        isEditOpen,
        setIsEditOpen,
        editData,
        setEditData,
        deleteVoucherApi,
        restoreVoucherApi,
        isDeletedView = false,
        onDelete,
        onRestore
    } = props;
    const { filters, setFilter, setFilters } = list;
    const branches = listBranchOptions.branches;
    const canViewOrders = useHasStaffPermission()('transactions', 'view');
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
    // Loading flags: the form's package list, the form's branch list, the staff list, the detail's package names
    const [isLoadingPackages, setIsLoadingPackages] = useState(false);
    const [isLoadingBranchOptions, setIsLoadingBranchOptions] = useState(false);
    const [isLoadingStaff, setIsLoadingStaff] = useState(true);
    const [isLoadingDetailPackages, setIsLoadingDetailPackages] = useState(false);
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
            // Never show the previous voucher's packages: the list is empty and loading until this voucher's arrives
            setVrPackages([]);
            setIsLoadingPackages(true);
            if (branchOptions.length === 0) setIsLoadingBranchOptions(true);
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
            .catch(() => { })
            .finally(() => setIsLoadingStaff(false));
    }, []);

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
            setIsLoadingPackages(true);
            packagesScopeRef.current = scope;
        }
        listVRTicketPackagesForVoucher(scope)
            .then((res) => {
                if (cancelled) return;
                const packages = res.items || [];
                const visiblePackages = packages.filter((pkg: any) => package_in_voucher_branches(pkg, voucherBranches));
                setVrPackages(visiblePackages);
                setIsLoadingPackages(false);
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
            .catch(() => {
                if (!cancelled) setIsLoadingPackages(false);
            });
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
            .catch(() => { })
            .finally(() => setIsLoadingBranchOptions(false));
    }, [isEditOpen]);

    useEffect(() => {
        if (!isDetailDialogOpen || !selectedVoucher) return;
        let cancelled = false;
        const scope = selectedVoucher.scope || 'all';
        setIsLoadingDetailPackages(true);
        listVRTicketPackagesForVoucher(scope)
            .then((res) => {
                if (!cancelled) setDetailPackages(res.items || []);
            })
            .catch(() => { })
            .finally(() => {
                if (!cancelled) setIsLoadingDetailPackages(false);
            });
        return () => {
            cancelled = true;
        };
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
        // Loading from the first frame: no "no orders yet" / "Hệ thống" / previous voucher's packages before the fetches
        setIsLoadingDetail(true);
        setDetailPackages([]);
        setIsLoadingDetailPackages(true);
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

    // The form's branches: its own list once loaded, else the page's (same endpoint). Empty and still loading = loading.
    const formBranches: Array<{ id: number; name: string }> = branchOptions.length > 0 ? branchOptions : branches;
    const isLoadingFormBranches = formBranches.length === 0 && (isLoadingBranchOptions || listBranchOptions.loading);
    // Not judged while the branches load (a staff member would see the lock flash, then go away)
    const isEditLocked =
        !!editData?.id && !isLoadingFormBranches && isVoucherLockedForStaff(editData, formBranches.map((branch) => Number(branch.id)));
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

    // The tooltip of a row button: what it does, or why it is locked (no right, or a voucher of other branches)
    const row_action_label = (can_modify: boolean, action: string, label: string, right_name: string) => {
        if (!hasPermission('vouchers', action)) return `${label}: cần quyền "Voucher – ${right_name}"`;
        return can_modify ? label : VOUCHER_LOCKED_TEXT;
    };

    // ==== SORTING (the deleted list keeps the server's order: last deleted first) ====
    const sortState = { sort: filters.sort || 'created_at', dir: (filters.dir as SortDir) || 'desc' };
    const sort_by = (column: string) => {
        const next = next_sort(sortState, column, VOUCHER_SORT_FIRST_DIR[column] || 'desc');
        setFilters({ sort: next.sort === 'created_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
    };
    // A column title: sortable on the voucher list, plain text on the deleted list
    const sort_head = (label: string, column: string, align: string = ADMIN_COL_TEXT, extraClass = '') =>
        isDeletedView ? (
            <TableHead className={`${ADMIN_TH} py-3.5 ${align} ${extraClass}`}>{label}</TableHead>
        ) : (
            <SortableHead label={label} column={column} align={align} className={`py-3.5 ${extraClass}`} {...sortState} onSort={sort_by} />
        );

    // ==== FILTERS ====
    // The deleted list has no status, sale or sort; a value typed in its address for them is not counted
    const filterNames: Array<keyof VoucherFilters> = isDeletedView ? ['q', 'scope', 'branch'] : ['q', 'status', 'scope', 'branch', 'sale_staff'];
    // 'active' (older links and remembered filters) is the same as '' (Đang bật)
    const statusValue = filters.status === 'active' ? '' : filters.status;
    const filterCount = filterNames.filter((name) => (name === 'status' ? statusValue : filters[name])).length;
    const isFiltered = filterCount > 0;
    // What the count and the empty list speak of: 'on' = the list as it opens (Đang bật, nothing else), 'all' =
    // "Mọi trạng thái" and nothing else (every voucher), 'filtered' = anything more
    // (the deleted list has no status: 'all' or 'filtered')
    const otherFilterCount = filterNames.filter((name) => name !== 'status' && filters[name]).length;
    const list_mode = (): 'on' | 'all' | 'filtered' => {
        if (isDeletedView) return isFiltered ? 'filtered' : 'all';
        if (otherFilterCount > 0) return 'filtered';
        if (statusValue === '') return 'on';
        return statusValue === 'all' ? 'all' : 'filtered';
    };
    const listMode = list_mode();
    // "Bỏ lọc": every filter back to "show everything"; the sort order stays
    const clear_filters = () => setFilters({ q: '', status: '', scope: '', branch: '', sale_staff: '' });
    const saleOptions = [
        { value: '', label: 'Mọi nhân viên bán' },
        // 'none' = no sales staff credited (the server reads sale_staff_id in the description), not "every branch"
        { value: 'none', label: 'Không gắn NV bán' },
        ...staffList.map((staff) => ({ value: String(staff.id), label: staff.fullname }))
    ];
    // A staff member chosen in the address while the list loads: "Đang tải..." in the box, not "Mọi nhân viên bán"
    if (isLoadingStaff && filters.sale_staff && filters.sale_staff !== 'none') {
        saleOptions.push({ value: filters.sale_staff, label: 'Đang tải...' });
    }
    // Which vouchers this staff member may change: their branches (the form's list once it has loaded)
    const managedBranchIds = formBranches.map((branch: any) => Number(branch.id));

    // ==== FORM PARTS (create / edit dialog) ====
    // In order: the scope switch next to the title, then the left column (info, discount & validity) and the right
    // column (branches, packages). Each part is one function so the dialog below reads like the form.

    const form_scope: VoucherScope = VOUCHER_SCOPE_SUBTITLE[editData?.scope as VoucherScope] ? editData.scope : 'all';

    // Next to the dialog title: Toàn đơn | Chỉ phim | Chỉ VR. Changing it while editing keeps the package choice;
    // packages that do not fit the new scope are dropped once the list loads.
    const render_scope_switch = () => (
        <div className="-my-1 ml-auto flex items-center gap-2">
            <span className="hidden text-xs font-semibold text-slate-500 sm:inline">Phạm vi</span>
            <div className="inline-flex flex-wrap gap-0.5 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="Phạm vi áp dụng">
                {VOUCHER_SCOPE_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={form_scope === option.value}
                        // Only the chosen scope is in the Tab order, so the dialog opens with the focus on it
                        tabIndex={form_scope === option.value ? 0 : -1}
                        onClick={() => {
                            if (form_scope !== option.value) update_fields({ scope: option.value });
                        }}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                            form_scope === option.value ? option.activeClass : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                        <span className="hidden sm:inline-flex">{option.icon}</span>
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    );

    // Buttons inside the code box: copy; on a new voucher also ✎ "Nhập mã thủ công" (🔒 locks it again) and ✨ "Tự tạo"
    const render_code_field = () => {
        const isNew = !editData?.id;
        const code_button = (label: string, icon: React.ReactNode, onClick: () => void) => (
            <button
                type="button"
                onClick={onClick}
                title={label}
                aria-label={label}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
            >
                {icon}
            </button>
        );
        // Room on the right for 0, 1, 2 or 3 buttons
        const suffix_padding = ['pr-3', 'pr-10', 'pr-16', 'pr-24'];
        const button_count = (editData?.code ? 1 : 0) + (isNew ? 1 : 0) + (isNew && isCodeEditable ? 1 : 0);
        return (
            <FormField label="Mã voucher" htmlFor="fmi_voucher_code" required error={fieldErrors.code}>
                <SuffixInput
                    id="fmi_voucher_code"
                    aria-invalid={!!fieldErrors.code}
                    hasError={!!fieldErrors.code}
                    placeholder="Ví dụ: VR20OFF"
                    value={editData?.code || ''}
                    onChange={(e) => update_fields({ code: e.target.value.replace(/[^a-zA-Z0-9_\-]/g, '') })}
                    disabled={!isCodeEditable}
                    maxLength={30}
                    suffixWidthClass={suffix_padding[button_count]}
                    className={`uppercase ${CODE_TEXT} ${!isCodeEditable ? 'bg-slate-100 text-slate-600 disabled:opacity-100' : ''}`}
                    suffix={
                        <>
                            {isNew &&
                                isCodeEditable &&
                                code_button('Tự tạo mã', <Sparkles className="h-3.5 w-3.5 text-purple-600" />, () =>
                                    update_fields({ code: generateRandomCode() })
                                )}
                            {isNew &&
                                code_button(
                                    isCodeEditable ? 'Khóa mã' : 'Nhập mã thủ công',
                                    isCodeEditable ? <Lock className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />,
                                    () => setIsCodeEditable(!isCodeEditable)
                                )}
                            {editData?.code && code_button('Sao chép mã', <Copy className="h-3.5 w-3.5" />, () => handleCopyCode(editData.code))}
                        </>
                    }
                />
            </FormField>
        );
    };

    // Name | code, then sales person | description (the description is shown to the customer when the code is applied)
    const render_info_section = () => (
        <FormSection title="Thông tin voucher" className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Tên chương trình" htmlFor="fmi_voucher_name" required error={fieldErrors.name}>
                    <Input
                        id="fmi_voucher_name"
                        aria-invalid={!!fieldErrors.name}
                        placeholder="Ví dụ: Khai trương VR giảm 20%"
                        value={editData?.name || ''}
                        onChange={(e) => update_fields({ name: e.target.value })}
                        className={`${ADMIN_INPUT} ${fieldErrors.name ? 'border-red-500' : ''}`}
                        maxLength={150}
                    />
                </FormField>
                {render_code_field()}
            </div>
            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
                <FormField label="Nhân viên bán hàng" htmlFor="fmi_voucher_sale_staff">
                    <Select
                        // While the staff list loads the chosen name is not known yet: a disabled box with "Đang tải..."
                        value={isLoadingStaff ? '' : editData?.sale_staff_id ? String(editData.sale_staff_id) : 'none'}
                        disabled={isLoadingStaff}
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
                        <SelectTrigger id="fmi_voucher_sale_staff" className={`${ADMIN_INPUT} bg-white`} title="Ghi nhận doanh số theo nhân viên">
                            <SelectValue placeholder={isLoadingStaff ? 'Đang tải...' : 'Chọn nhân viên bán hàng'} />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl">
                            <SelectItem value="none">Không gán (voucher chung)</SelectItem>
                            {staffList.map((st) => (
                                <SelectItem key={st.id} value={String(st.id)}>
                                    {st.fullname} ({st.email})
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>
                <FormField label="Mô tả cho khách" htmlFor="fmi_voucher_note">
                    <textarea
                        id="fmi_voucher_note"
                        rows={2}
                        placeholder="Khách thấy khi áp mã (tùy chọn)"
                        value={(editData?.note !== undefined ? editData.note : editData?.description) || ''}
                        onChange={(e) => setEditData({ ...editData, note: e.target.value, description: e.target.value })}
                        className={cn(ADMIN_TEXTAREA, 'min-h-16')}
                    />
                </FormField>
            </div>
        </FormSection>
    );

    // "Không thời hạn" on: no dates (the boxes fade); off: the dates come back (today when there were none)
    const set_permanent = (nextPermanent: boolean) => {
        setIsPermanent(nextPermanent);
        if (nextPermanent) {
            setEditData({ ...editData, valid_from: null, valid_until: null });
        } else {
            setEditData({
                ...editData,
                valid_from: editData?.valid_from || getTodayStartIso(),
                valid_until: editData?.valid_until || getTodayEndIso()
            });
        }
    };

    // Amounts and limits in one grid (3 columns from 1280px, 2 below), the active switch, then the validity row
    const render_discount_section = () => {
        const isPercent = editData?.discount_type !== 'fixed';
        return (
            <FormSection
                title="Giảm giá & hiệu lực"
                className="space-y-4"
                action={
                    <TitleSwitch
                        label="Loại giảm giá"
                        value={isPercent ? 'percent' : 'fixed'}
                        options={[
                            { value: 'percent', text: 'Theo %' },
                            { value: 'fixed', text: 'Theo số tiền' }
                        ]}
                        onChange={(discount_type) => update_fields({ discount_type })}
                    />
                }
            >
                <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
                    <FormField label="Mức giảm" htmlFor="fmi_voucher_discount_value" required error={fieldErrors.discount_value}>
                        <SuffixInput
                            id="fmi_voucher_discount_value"
                            aria-invalid={!!fieldErrors.discount_value}
                            hasError={!!fieldErrors.discount_value}
                            inputMode="numeric"
                            placeholder={isPercent ? '1 – 100' : 'Ví dụ: 50.000'}
                            value={grouped_number(editData?.discount_value)}
                            onChange={(e) => update_fields({ discount_value: Number(digits_of(e.target.value)) })}
                            className="font-semibold text-slate-800"
                            suffix={isPercent ? '%' : 'đ'}
                            suffixWidthClass={UNIT_ROOM_MONEY}
                        />
                    </FormField>
                    {/* The cap only exists for a percent discount */}
                    {isPercent && (
                        <FormField label="Giảm tối đa" htmlFor="fmi_voucher_max_discount">
                            <SuffixInput
                                id="fmi_voucher_max_discount"
                                inputMode="numeric"
                                placeholder="Không giới hạn"
                                value={grouped_number(editData?.max_discount)}
                                onChange={(e) => {
                                    const amount = Number(digits_of(e.target.value));
                                    update_fields({ max_discount: amount > 0 ? amount : null });
                                }}
                                suffix="đ"
                                suffixWidthClass={UNIT_ROOM_MONEY}
                            />
                        </FormField>
                    )}
                    <FormField label="Đơn tối thiểu" htmlFor="fmi_voucher_min_order_value">
                        <SuffixInput
                            id="fmi_voucher_min_order_value"
                            inputMode="numeric"
                            placeholder="Không yêu cầu"
                            value={grouped_number(editData?.min_order_value)}
                            onChange={(e) => update_fields({ min_order_value: Number(digits_of(e.target.value)) })}
                            suffix="đ"
                            suffixWidthClass={UNIT_ROOM_MONEY}
                        />
                    </FormField>
                    {/* Keeps the limits on their own row of three when there is no cap */}
                    {!isPercent && <div className="hidden xl:block" aria-hidden="true" />}
                    <FormField label="Tổng lượt dùng" htmlFor="fmi_voucher_usage_limit">
                        <SuffixInput
                            id="fmi_voucher_usage_limit"
                            inputMode="numeric"
                            placeholder="Không giới hạn"
                            value={editData?.usage_limit ?? ''}
                            onChange={(e) => {
                                const digits = digits_of(e.target.value);
                                update_fields({ usage_limit: digits === '' ? null : Number(digits) });
                            }}
                            title="Tổng số lượt của mọi khách"
                            suffix="lượt"
                            suffixWidthClass={UNIT_ROOM_COUNT}
                        />
                    </FormField>
                    <FormField label="Mỗi khách dùng" htmlFor="fmi_voucher_per_user_limit">
                        <IntegerInput
                            id="fmi_voucher_per_user_limit"
                            label="Mỗi khách dùng"
                            fallback={1}
                            min={1}
                            placeholder="1"
                            value={editData?.per_user_limit ?? 1}
                            onValueChange={(per_user_limit) => update_fields({ per_user_limit })}
                            suffix="lượt"
                            suffixWidthClass={UNIT_ROOM_COUNT}
                        />
                    </FormField>
                    <FormField label="Trạng thái" htmlFor="fmi_voucher_is_active">
                        <SwitchBox
                            id="fmi_voucher_is_active"
                            label="Hoạt động"
                            checked={!!(editData?.is_active ?? true)}
                            onChange={(is_active) => update_fields({ is_active })}
                            // Editing: turning the voucher on or off is its own right (the server ignores it otherwise)
                            disabledReason={editData?.id && !hasPermission('vouchers', 'toggle_status') ? 'Cần quyền Bật/tắt để đổi trạng thái' : ''}
                        />
                    </FormField>
                </div>

                <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <Label htmlFor="fmi_voucher_valid_from" className="text-sm font-medium text-slate-700">
                            Hiệu lực
                        </Label>
                        <label htmlFor="fmi_voucher_is_permanent" className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                            Không thời hạn
                            <Switch id="fmi_voucher_is_permanent" checked={isPermanent} onCheckedChange={set_permanent} />
                        </label>
                    </div>
                    {/* From → until on one row; on a phone one under the other */}
                    <div
                        className={`grid grid-cols-1 items-start gap-2 transition-opacity sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] ${
                            isPermanent ? 'pointer-events-none opacity-40' : ''
                        }`}
                    >
                        <VnDateTimeInput
                            id="fmi_voucher_valid_from"
                            aria-label="Bắt đầu từ"
                            title="Bắt đầu từ"
                            disabled={isPermanent}
                            value={toLocalDatetimeString(editData?.valid_from)}
                            onChange={(dt) => update_fields({ valid_from: dt ? fromLocalDatetimeString(dt) : null })}
                            inputClassName={ADMIN_INPUT}
                        />
                        <span className="hidden pt-2.5 text-slate-400 sm:block" aria-hidden="true">
                            →
                        </span>
                        <VnDateTimeInput
                            id="fmi_voucher_valid_until"
                            aria-label="Hết hạn"
                            title="Hết hạn"
                            aria-invalid={!!fieldErrors.valid_until}
                            disabled={isPermanent}
                            value={toLocalDatetimeString(editData?.valid_until)}
                            onChange={(dt) => update_fields({ valid_until: dt ? fromLocalDatetimeString(dt) : null })}
                            inputClassName={ADMIN_INPUT}
                        />
                    </div>
                    {fieldErrors.valid_until && <p className="mt-1.5 text-xs font-medium text-red-600">{fieldErrors.valid_until}</p>}
                </div>
            </FormSection>
        );
    };

    // Branches in two columns, "Đã chọn x/N · Chọn tất cả" in the title. Read-only for a staff member who may not edit it.
    const render_branch_section = () => {
        const options = formBranches;
        const scope = branch_scope_of(editData);
        const chosenIds = scope.all_branches ? options.map((branch) => Number(branch.id)) : scope.branch_ids;
        const allTicked = options.length > 0 && options.every((branch) => chosenIds.includes(Number(branch.id)));
        const tick_all = () =>
            update_fields({ all_branches: false, branch_ids: allTicked ? [] : options.map((branch) => Number(branch.id)) });
        const lockedText = VOUCHER_LOCKED_TEXT;
        const hint = isSuperAdmin
            ? 'Chọn các chi nhánh áp dụng, hoặc để trống (chưa gắn chi nhánh). Chi nhánh mở sau phải chọn thêm.'
            : 'Chọn ít nhất một chi nhánh bạn quản lý. Chi nhánh mở sau phải chọn thêm.';
        const errorText = fieldErrors.branch_ids || (isEditLocked ? lockedText : '');
        return (
            <FormSection
                title={
                    <>
                        Chi nhánh áp dụng
                        {!isSuperAdmin && <span className="-ml-1.5 text-red-500">*</span>}
                        <InfoHint text={hint} />
                    </>
                }
                action={
                    !isEditLocked &&
                    options.length > 0 && (
                        <span className="flex items-center gap-2 text-xs">
                            <span className="text-slate-500">
                                Đã chọn {chosenIds.length}/{options.length}
                            </span>
                            {options.length > 1 && (
                                <button type="button" onClick={tick_all} className="font-semibold text-blue-600 hover:underline">
                                    {branch_tick_all_label(allTicked, options.length)}
                                </button>
                            )}
                        </span>
                    )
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
                            branches={options}
                            value={scope}
                            // The package choice is kept; packages not sold at the new branches are dropped once the list loads
                            onChange={(next) => update_fields({ ...next })}
                            // No "every branch" for a voucher: a branch opened later is ticked by hand
                            allowAll={false}
                            columns={2}
                            showTickAll={false}
                            isLoading={isLoadingFormBranches}
                        />
                    )}
                </div>
                {errorText && <p className="mt-2 text-xs font-medium text-red-600">{errorText}</p>}
            </FormSection>
        );
    };

    // "Chỉ phim" / "Chỉ VR": the packages of that type at the chosen branches. The list fills the rest of the right column.
    const render_package_section = () => {
        const text = PACKAGE_SECTION_TEXT[form_scope as 'movie' | 'vr'] || PACKAGE_SECTION_TEXT.vr;

        // "Tất cả gói" ticks every row; unticking one row turns it into a list of the others
        const packageChoice = package_choice_of(editData);
        const isAllChecked = packageChoice.all_packages;
        const appliedList: number[] = isAllChecked ? vrPackages.map((p: any) => Number(p.id)) : packageChoice.package_ids;
        const shownIds = new Set(vrPackages.map((p: any) => Number(p.id)));
        const chosenShownCount = appliedList.filter((id) => shownIds.has(id)).length;
        const set_chosen_packages = (package_ids: number[]) =>
            update_fields({ all_packages: false, package_ids: Array.from(new Set(package_ids.map(Number))) });

        // Several branches at once: list the packages branch by branch (a package shared by several branches keeps a tag)
        const voucherBranches = branch_scope_of(editData);
        const show_branch_groups = voucherBranches.all_branches || voucherBranches.branch_ids.length > 1;
        // A long list gets a name filter; the filter only narrows what is shown, never the choice itself
        const show_package_filter = vrPackages.length >= PACKAGE_FILTER_MIN_COUNT;
        const filter_text = show_package_filter ? fold_search_text(packageFilter.trim()) : '';
        const shown_packages = filter_text ? vrPackages.filter((pkg: any) => fold_search_text(pkg.name).includes(filter_text)) : vrPackages;
        const branch_list = formBranches;
        const package_groups = group_items_by_branch(shown_packages, (pkg: any) => branch_scope_of(pkg), branch_list);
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
                <div key={pkg.id} className="flex h-7 items-center gap-2 rounded-md px-1.5 transition-colors hover:bg-slate-50">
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
                    <label
                        htmlFor={`vrpkg-apply-${pkg.id}`}
                        className={`min-w-0 flex-1 cursor-pointer truncate text-sm ${applied ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
                        title={pkg.name}
                    >
                        {pkg.name}
                    </label>
                    {show_tag && <BranchTag all_branches={pkg.all_branches} branch_ids={pkg.branch_ids} branches={branch_list} />}
                    <span className="shrink-0 whitespace-nowrap text-xs text-slate-400">{formatMoney(pkg.price)}</span>
                </div>
            );
        };

        return (
            <FormSection
                title={
                    <>
                        {text.title}
                        <InfoHint text={text.hint} />
                    </>
                }
                className="flex flex-1 flex-col"
                action={
                    vrPackages.length > 0 && (
                        <span className="flex items-center gap-3 text-xs">
                            <span className="font-semibold text-blue-600">
                                Đã chọn {chosenShownCount}/{vrPackages.length}
                            </span>
                            <label htmlFor="vrpkg-apply-all" className="flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                                <Checkbox
                                    id="vrpkg-apply-all"
                                    checked={isAllChecked}
                                    onCheckedChange={(checked) => update_fields({ all_packages: !!checked, package_ids: [] })}
                                />
                                Tất cả gói
                            </label>
                        </span>
                    )
                }
            >
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                    {show_package_filter && (
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <Input
                                id="fmi_voucher_package_filter"
                                value={packageFilter}
                                onChange={(e) => setPackageFilter(e.target.value)}
                                placeholder="Lọc gói theo tên..."
                                aria-label="Lọc gói theo tên"
                                className={`${ADMIN_INPUT} pl-9`}
                            />
                        </div>
                    )}
                    {/* Grows to fill the column (no taller than the left column needs), never lower than PACKAGE_LIST_MIN_HEIGHT */}
                    <div
                        id="div_voucher_packages"
                        tabIndex={-1}
                        className={`flex-1 basis-0 overflow-y-auto rounded-xl border border-slate-200 bg-white px-1.5 pb-1.5 outline-none ${
                            show_branch_groups ? '' : 'pt-1.5'
                        }`}
                        style={{ minHeight: PACKAGE_LIST_MIN_HEIGHT }}
                    >
                        {isLoadingPackages && vrPackages.length === 0 ? (
                            <InlineLoading text="Đang tải danh sách gói..." />
                        ) : vrPackages.length === 0 ? (
                            <p className="py-6 text-center text-sm text-slate-400">
                                {branch_scope_status(voucherBranches) === 'none' ? 'Chọn chi nhánh áp dụng để xem các gói' : text.empty}
                            </p>
                        ) : shown_packages.length === 0 ? (
                            <p className="py-6 text-center text-sm text-slate-400">Không có gói nào khớp với từ lọc</p>
                        ) : show_branch_groups ? (
                            package_groups.map((group) => (
                                <div key={group.key}>
                                    <BranchGroupHeader
                                        label={group.label}
                                        count={group.items.length}
                                        all_selected={group.items.every((pkg: any) => appliedList.includes(Number(pkg.id)))}
                                        on_toggle={() => toggle_package_group(group.items)}
                                    />
                                    {group.items.map((pkg: any) => render_package_row(pkg, group.key === 'multi'))}
                                </div>
                            ))
                        ) : (
                            shown_packages.map((pkg: any) => render_package_row(pkg, false))
                        )}
                    </div>
                    {!isAllChecked && appliedList.length === 0 && (
                        <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">
                            Chưa chọn gói nào: hãy chọn gói áp dụng hoặc chọn "Tất cả gói"
                        </p>
                    )}
                    <FieldError message={fieldErrors.packages} />
                </div>
            </FormSection>
        );
    };

    // "Toàn đơn": the voucher takes the whole order (movie tickets and VR packages alike), so the card only says so
    const render_all_packages_note = () => (
        <FormSection title="Gói áp dụng">
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                Voucher giảm trên <b>toàn đơn hàng</b>: vé phim và gói VR, kể cả khi khách đặt cả hai trong một đơn. Dùng cho
                mọi gói ở chi nhánh đã chọn, gồm cả gói thêm sau này. Muốn giới hạn gói, chọn <b>Chỉ phim</b> hoặc{' '}
                <b>Chỉ VR</b> ở đầu form.
            </p>
        </FormSection>
    );

    // The count under the page title: the list opens on "Đang bật", so it never reads as the total of every voucher
    const header_count_text = () => {
        if (isDeletedView) {
            return listMode === 'filtered' ? `${total} voucher đã xóa khớp bộ lọc` : `${total} voucher đã xóa. Khôi phục để dùng lại.`;
        }
        if (listMode === 'on') return `${total} voucher đang bật`;
        if (listMode === 'all') return `Tổng cộng ${total} voucher`;
        return `${total} voucher khớp bộ lọc`;
    };

    // Nothing in the list: "Không có ... khớp bộ lọc" with "Bỏ lọc" when filtered; on the opening list (Đang bật) none is
    // switched on, which says nothing about the turned-off ones; "Chưa có" only when every voucher is listed
    const renderEmptyState = () => {
        if (listMode === 'filtered') {
            return (
                <EmptyState
                    title={isDeletedView ? 'Không có voucher đã xóa khớp bộ lọc' : 'Không có voucher khớp bộ lọc'}
                    icon={<Tag className="h-6 w-6" />}
                    action={<ClearFiltersButton onClick={clear_filters} />}
                />
            );
        }
        if (isDeletedView) return <EmptyState title="Chưa có voucher nào bị xóa" icon={<Tag className="h-6 w-6" />} />;
        if (listMode === 'on') {
            return (
                <EmptyState
                    title="Không có voucher nào đang bật"
                    description='Chọn "Mọi trạng thái" để xem cả voucher đã tắt'
                    icon={<Tag className="h-6 w-6" />}
                />
            );
        }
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
            {/* PAGE HEADER: Làm mới, Voucher đã xóa, Thêm voucher (the deleted list: Làm mới, Về danh sách) */}
            <PageHeader
                title={isDeletedView ? 'Voucher đã xóa' : 'Mã giảm giá (Voucher)'}
                description={loading_count_text(isLoading, total, header_count_text())}
                actions={
                    <>
                        <RefreshButton onClick={() => void onRefresh()} loading={isLoading} />
                        {isDeletedView ? (
                            <button type="button" onClick={() => navigate('/vouchers')} className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}>
                                <ArrowLeft className="h-4 w-4" />
                                Về danh sách
                            </button>
                        ) : (
                            <>
                                {hasPermission('vouchers', 'view_deleted') && (
                                    <button
                                        type="button"
                                        onClick={() => navigate('/deleted/vouchers')}
                                        className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}
                                    >
                                        <Trash2 className="h-4 w-4 text-slate-500" />
                                        Voucher đã xóa
                                    </button>
                                )}
                                {hasPermission('vouchers', 'create') && (
                                    <button type="button" onClick={onCreate} className={`${ADMIN_BTN_PRIMARY} inline-flex items-center gap-2 whitespace-nowrap`}>
                                        <Plus className="h-4 w-4" />
                                        Thêm voucher
                                    </button>
                                )}
                            </>
                        )}
                    </>
                }
            />

            {/* FILTER BAR: search, status (one select: the old "Chỉ đang hoạt động" switch is its "Đang bật") | scope,
                branch, sales staff. At 1024 the groups wrap whole. */}
            {/* The count at the end of the bar only while filtering (the page header says it otherwise), as on Phim / Bài viết */}
            <AdminFilterBar
                summary={listMode === 'filtered' ? loading_count_text(isLoading, total, `${total} kết quả`) : undefined}
                activeCount={filterCount}
                onClear={clear_filters}
            >
                <FilterGroup>
                    <FilterSearch value={filters.q} onSearch={(value) => setFilter('q', value)} placeholder="Mã hoặc tên voucher" className="sm:w-64" />
                    {!isDeletedView && (
                        <FilterSelect
                            label="Trạng thái"
                            value={statusValue}
                            onChange={(value) => setFilter('status', value)}
                            options={VOUCHER_STATUS_OPTIONS}
                            neutralValue=""
                            widthClass="w-44"
                        />
                    )}
                </FilterGroup>
                <FilterGroup>
                    <FilterSelect
                        label="Phạm vi"
                        value={filters.scope}
                        onChange={(value) => setFilter('scope', value)}
                        options={VOUCHER_SCOPE_FILTER_OPTIONS}
                        widthClass="w-36"
                    />
                    <BranchFilterSelect
                        value={filters.branch}
                        onChange={(value) => setFilter('branch', value)}
                        branches={branches}
                        loading={listBranchOptions.loading}
                        failed={listBranchOptions.failed}
                    />
                    {/* The deleted list has no sale filter (its endpoint ignores sale_staff_id) */}
                    {!isDeletedView && (
                        <FilterSelect
                            label="Nhân viên bán"
                            value={filters.sale_staff}
                            onChange={(value) => setFilter('sale_staff', value)}
                            options={saleOptions}
                            widthClass="w-48"
                            disabled={isLoadingStaff}
                        />
                    )}
                </FilterGroup>
            </AdminFilterBar>

            {/* TABLE */}
            <div className={`${ADMIN_CARD} overflow-hidden`}>
                <Table className="[&_td]:px-2 [&_th]:px-2">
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
                                // Same rule as the movie and package lists: a voucher with a branch the staff member does
                                // not manage shows its buttons locked (the server refuses the change anyway)
                                const can_modify = !isVoucherLockedForStaff(v, managedBranchIds);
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
                                                            <TicketIcon size={10} /> Toàn đơn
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
                                                        <span className="max-w-[120px] whitespace-normal text-center text-[11px] leading-snug text-slate-500">bởi {v.deleted_by_staff_name}</span>
                                                    )}
                                                </div>
                                            ) : isTogglingId === v.id ? (
                                                <Loader2 className="mx-auto h-4 w-4 animate-spin text-slate-400" />
                                            ) : hasPermission('vouchers', 'toggle_status') && can_modify ? (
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
                                                <span title={!can_modify ? VOUCHER_LOCKED_TEXT : undefined}>
                                                    <StatusBadge status={v.is_active ? 'active' : 'inactive'} />
                                                </span>
                                            )}
                                        </TableCell>
                                        <TableCell className={`pr-4 ${ADMIN_COL_ACTIONS}`}>
                                            <RowActions>
                                                <RowActionButton action="view" label={`Xem chi tiết voucher ${v.code}`} onClick={() => openDetail(v)} />
                                                {!isDeletedView && (
                                                    <RowActionButton
                                                        action="edit"
                                                        label={row_action_label(can_modify, 'edit', `Chỉnh sửa voucher ${v.code}`, 'Sửa')}
                                                        disabled={!can_modify || !hasPermission('vouchers', 'edit')}
                                                        onClick={() => can_modify && onEdit(v)}
                                                    />
                                                )}
                                                {isDeletedView && restoreVoucherApi && onRestore && (
                                                    <RowActionButton
                                                        action="restore"
                                                        label={row_action_label(can_modify, 'restore', `Khôi phục voucher ${v.code}`, 'Khôi phục')}
                                                        disabled={!can_modify || !hasPermission('vouchers', 'restore') || isRestoringId === v.id}
                                                        onClick={() => can_modify && setVoucherToRestore(v)}
                                                    />
                                                )}
                                                {!isDeletedView && onDelete && (
                                                    <RowActionButton
                                                        action="delete"
                                                        label={row_action_label(can_modify, 'delete', `Xóa voucher ${v.code}`, 'Xóa')}
                                                        disabled={!can_modify || !hasPermission('vouchers', 'delete') || isDeletingId === v.id}
                                                        onClick={() => can_modify && setVoucherToDelete(v)}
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
                    <AdminPagination
                        page={list.page}
                        totalPages={totalPages}
                        onPageChange={list.setPage}
                        totalLabel={loading_count_text(isLoading, total, `${total} voucher`)}
                        pageSize={list.pageSize}
                        onPageSizeChange={list.setPageSize}
                    />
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
                title={editData?.id ? 'Chỉnh sửa voucher' : 'Thêm voucher'}
                titleExtra={render_scope_switch()}
                subtitle={VOUCHER_SCOPE_SUBTITLE[form_scope]}
                footer={
                    <AdminDialogFooter
                        onCancel={request_close_edit}
                        onSubmit={handleSave}
                        submitText={editData?.id ? ADMIN_TEXT.save : ADMIN_TEXT.create}
                        busy={isSaving}
                        // A staff member's Save waits for the branch list (the lock rule needs it)
                        submitDisabled={isEditLocked || (!isSuperAdmin && isLoadingFormBranches)}
                        leading={
                            <span className="hidden text-xs text-slate-500 md:inline">
                                {editData?.id
                                    ? `Cập nhật lần cuối: ${formatVnDateTime(editData.updated_at)}`
                                    : 'Voucher mới: mã sẽ được viết hoa tự động'}
                            </span>
                        }
                    />
                }
            >
                <div className={`grid grid-cols-1 gap-5 lg:grid-cols-2 ${show_package_section ? PICKING_FORM_MIN_HEIGHT_CLASS : ''}`}>
                    <div className="space-y-4">
                        {render_info_section()}
                        {render_discount_section()}
                    </div>
                    {/* A column of its own height: the package list takes what is left, down to the bottom of the left column */}
                    <div className="flex flex-col gap-4">
                        {render_branch_section()}
                        {show_package_section ? render_package_section() : render_all_packages_note()}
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
                                    <TicketIcon className="h-3 w-3" /> Toàn đơn
                                </Badge>
                            )}
                            <VoucherDetailStatus voucher={selectedVoucher} />
                        </>
                    ) : undefined
                }
                subtitle={selectedVoucher?.name}
                footer={
                    <>
                        {selectedVoucher && (
                            <span className="mr-auto" title={canViewOrders ? 'Mở Đơn hàng, tìm theo mã voucher này' : 'Cần quyền "Đơn hàng – Xem"'}>
                                <button
                                    type="button"
                                    disabled={!canViewOrders}
                                    onClick={() => {
                                        setIsDetailDialogOpen(false);
                                        navigate('/transactions?q=' + encodeURIComponent(selectedVoucher.code));
                                    }}
                                    className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50`}
                                >
                                    <ReceiptText className="h-4 w-4" />
                                    Xem các đơn dùng mã
                                </button>
                            </span>
                        )}
                        <Button variant="outline" onClick={() => setIsDetailDialogOpen(false)} className={ADMIN_BTN_OUTLINE}>
                            {ADMIN_TEXT.close}
                        </Button>
                        {selectedVoucher && !isDeletedView && hasPermission('vouchers', 'edit') && (
                            <Button
                                disabled={isVoucherLockedForStaff(selectedVoucher, managedBranchIds)}
                                title={isVoucherLockedForStaff(selectedVoucher, managedBranchIds) ? VOUCHER_LOCKED_TEXT : undefined}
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
                        is_loading_packages={isLoadingDetailPackages}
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
