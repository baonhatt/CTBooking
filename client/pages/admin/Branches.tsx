import React, { useCallback, useEffect, useRef, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { contact_phone_chars, contactPhoneError } from '@shared/phone';
import {
  getBranches,
  getBranchById,
  getBranchUnusedCodes,
  deleteBranchApi,
  toggleBranchStatusApi,
  toggleBranchOpenApi
} from '@/lib/api/branches';
import { useNavigate } from 'react-router-dom';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { IntegerInput } from '@/components/admin/common/IntegerInput';
import {
  Edit2,
  Search,
  RefreshCw,
  Trash2,
  Plus,
  Building2,
  Phone,
  Mail,
  MapPin,
  BarChart3,
  History,
  Info,
  HelpCircle,
  Loader2,
  Upload,
  Image as ImageIcon,
  ExternalLink,
  CreditCard,
  CopyPlus
} from 'lucide-react';
import { uploadDirectToCloudinary } from '@/lib/api/uploads';
import { optimizeCloudinaryUrl } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { CODE_TEXT, CodeText } from '@/components/admin/common/CodeText';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { notify } from '@/components/admin/common/notify';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_INPUT,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { formatVnDateTime } from '@/lib/format';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';

// Shown when staff try to hide the default branch; the same words as the server's refusal
const DEFAULT_BRANCH_HIDE_MESSAGE =
  'Chi nhánh mặc định không ngừng hoạt động được. Hãy đặt chi nhánh khác làm mặc định trước.';

interface Branch {
  id: number;
  name: string;
  code: string;
  address?: string;
  phone?: string;
  email?: string;
  is_default: boolean;
  is_active: boolean;
  is_open: boolean;
  banner_images?: string | string[] | null;
  settings?: string;
  movie_count: number;
  package_count: number;
  booking_count: number;
  pending_bookings_count: number;
  paid_unused_count: number;
  created_at: string;
  updated_at: string;
  created_by_staff_name?: string;
  updated_by_staff_name?: string;
}

// LIST FILTERS: kept in the address bar (useListFilters); the status, open state and sort come back next time
const BRANCH_FILTER_DEFAULTS = {
  q: '',
  // '' (Đang hoạt động, the list opens on it) / 'inactive' / 'all'. 'active' = '' (older links and remembered filters)
  status: '',
  // '' / 'open' / 'closed'
  open: '',
  // Column title clicked last ('name' / 'code'); '' = default branch first, then the oldest
  sort: '',
  dir: 'asc'
};

const BRANCH_STATUS_OPTIONS = [
  { value: '', label: 'Đang hoạt động' },
  { value: 'inactive', label: 'Ngừng hoạt động' },
  { value: 'all', label: 'Mọi trạng thái' }
];

const BRANCH_OPEN_OPTIONS = [
  { value: '', label: 'Mọi tình trạng mở cửa' },
  { value: 'open', label: 'Đang mở cửa' },
  { value: 'closed', label: 'Đang đóng cửa' }
];

// Adding, hiding and deleting a branch stay with the Super Admin whatever a role holds (the server refuses them)
const NO_RIGHT = {
  create: 'Chỉ siêu quản trị thêm được chi nhánh',
  edit: 'Bạn không có quyền sửa chi nhánh',
  delete: 'Chỉ siêu quản trị xóa được chi nhánh'
};

export default function BranchesPage() {
  const navigate = useNavigate();
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  const list = useListFilters({ key: 'branches', defaults: BRANCH_FILTER_DEFAULTS, remember: ['status', 'open', 'sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;

  const [branches, setBranches] = useState<Branch[]>([]);
  const [total, setTotal] = useState(0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [activeTab, setActiveTab] = useState('branches');

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>(null);
  // true at first, so the empty-list message never flashes before the first answer
  const [isLoading, setIsLoading] = useState(true);

  // Sorting is not a filter: "Bỏ lọc" keeps it
  // 'active' (older links and remembered filters) is the same as '' (Đang hoạt động)
  const statusValue = filters.status === 'active' ? '' : filters.status;
  const filterCount = [filters.q, statusValue, filters.open].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', status: '', open: '' });
  // Header count: the list opens on the active branches, so it says so; "Mọi trạng thái" alone = every branch
  const onlyStatusChosen = !filters.q && !filters.open;
  const headerCountText =
    onlyStatusChosen && statusValue === ''
      ? `${total} chi nhánh đang hoạt động`
      : onlyStatusChosen && statusValue === 'all'
        ? `Tổng cộng ${total} chi nhánh`
        : `${total} chi nhánh khớp bộ lọc`;

  // Click a title: ascending, then descending, then back to the default order (default branch first)
  const sort_by = (column: string) => {
    if (filters.sort === column && filters.dir === 'desc') {
      setFilters({ sort: '', dir: 'asc' });
      return;
    }
    const next = next_sort({ sort: filters.sort, dir: (filters.dir as SortDir) || 'asc' }, column, 'asc');
    setFilters({ sort: next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort, dir: (filters.dir as SortDir) || 'asc', onSort: sort_by };

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<number | null>(null);
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  // Which store / active toggle is waiting for the user's confirmation
  const [statusAction, setStatusAction] = useState<{ kind: 'open' | 'active'; branch: Branch } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  // Codes of paid tickets never used, read when the close-branch dialog opens (null while loading)
  const [unusedCodes, setUnusedCodes] = useState<{ codes: string[]; total: number } | null>(null);

  // CLOSE-BRANCH WARNING: the unused ticket codes of the branch about to close
  const closingBranchId =
    statusAction?.kind === 'open' && statusAction.branch.is_open && statusAction.branch.paid_unused_count > 0
      ? statusAction.branch.id
      : null;
  useEffect(() => {
    setUnusedCodes(null);
    if (!closingBranchId) return;
    const controller = new AbortController();
    getBranchUnusedCodes(closingBranchId, { signal: controller.signal })
      .then((result) => setUnusedCodes(result))
      .catch(() => {
        if (!controller.signal.aborted) setUnusedCodes({ codes: [], total: 0 });
      });
    return () => controller.abort();
  }, [closingBranchId]);

  // DETAIL: the list rows carry no creator / editor names, so the detail is read when the dialog opens
  const detailBranchId = isDetailDialogOpen ? selectedBranch?.id : undefined;
  // Branch whose names have been read; derived loading, so the dialog never shows 'Hệ thống' before the answer
  const [detailNamesLoadedId, setDetailNamesLoadedId] = useState<number | null>(null);
  const isDetailNamesLoading = detailBranchId !== undefined && detailNamesLoadedId !== detailBranchId;
  useEffect(() => {
    if (!detailBranchId) return;
    const controller = new AbortController();
    getBranchById(detailBranchId, { signal: controller.signal })
      .then(({ branch }) => {
        setSelectedBranch((current) =>
          current && current.id === detailBranchId
            ? {
                ...current,
                created_by_staff_name: branch?.created_by_staff_name || undefined,
                updated_by_staff_name: branch?.updated_by_staff_name || undefined
              }
            : current
        );
        setDetailNamesLoadedId(detailBranchId);
      })
      .catch(() => {
        if (!controller.signal.aborted) setDetailNamesLoadedId(detailBranchId);
      });
    return () => {
      controller.abort();
      setDetailNamesLoadedId(null);
    };
  }, [detailBranchId]);

  const generateCode = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  const handleRefresh = useCallback(async () => {
    setIsLoading(true);
    try {
      // includeInactive: the status select decides ('' = the active ones, 'all' = the turned-off ones too)
      const { items, total } = await getBranches({
        page,
        pageSize,
        q: filters.q,
        includeInactive: true,
        status: filters.status === 'all' ? '' : filters.status === 'inactive' ? 'inactive' : 'active',
        open: filters.open,
        sort: filters.sort || undefined,
        dir: filters.sort ? (filters.dir as SortDir) : undefined
      });
      setBranches(items);
      setTotal(total);
    } catch (e: any) {
      notify.error(e, 'Không tải được danh sách chi nhánh');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    handleRefresh();
  }, [handleRefresh]);

  const openCreate = () => {
    setEditData({ id: 0, name: '', code: generateCode(), is_default: false, is_active: true });
    setIsEditOpen(true);
  };

  const openEdit = (data: Branch) => {
    setEditData({ ...data });
    setIsEditOpen(true);
  };

  const handleDelete = (id: number) => {
    setBranchToDelete(id);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!branchToDelete) return;
    setIsDeleting(true);
    try {
      await deleteBranchApi(branchToDelete);
      notify.deleted('chi nhánh');
      setDeleteDialogOpen(false);
      handleRefresh();
    } catch (e: any) {
      notify.error(e);
    } finally {
      setIsDeleting(false);
    }
  };

  // The default branch must stay active, so it cannot be hidden (the server refuses it too, with the same message)
  const requestToggleActive = (branch: Branch) => {
    if (branch.is_active && branch.is_default) {
      notify.error(DEFAULT_BRANCH_HIDE_MESSAGE);
      return;
    }
    setStatusAction({ kind: 'active', branch });
  };

  const handleConfirmActiveToggle = async () => {
    if (!statusAction) return;
    const { branch } = statusAction;
    setIsChangingStatus(true);
    try {
      await toggleBranchStatusApi(branch.id);
      notify.success(branch.is_active ? 'Đã ngừng hoạt động chi nhánh' : 'Đã kích hoạt chi nhánh');
      setStatusAction(null);
      handleRefresh();
    } catch (e: any) {
      notify.error(e);
    } finally {
      setIsChangingStatus(false);
    }
  };

  const handleConfirmOpenToggle = async () => {
    if (!statusAction) return;
    const { branch } = statusAction;
    if (branch.is_open) {
      if (branch.is_default) {
        notify.error('Chi nhánh mặc định không đóng cửa được');
        return;
      }
      if (branch.pending_bookings_count > 0) {
        notify.error(
          `Chưa đóng cửa được: còn ${branch.pending_bookings_count} đơn đang chờ khách thanh toán. Mỗi đơn chỉ chờ 10 phút, hãy thử lại sau ít phút.`
        );
        return;
      }
    }
    setIsChangingStatus(true);
    try {
      await toggleBranchOpenApi(branch.id);
      notify.success(branch.is_open ? 'Đã đóng cửa chi nhánh' : 'Đã mở cửa chi nhánh');
      setStatusAction(null);
      handleRefresh();
    } catch (e: any) {
      notify.error(e);
    } finally {
      setIsChangingStatus(false);
    }
  };

  // BRANCH TO DELETE (for the confirm text)
  const branchToDeleteItem = branches.find((item) => item.id === branchToDelete) || null;

  // PAGE BUTTONS: Làm mới, "Chi nhánh đã xóa" (Super Admin only, as the server), Thêm chi nhánh
  const canCreate = isSuperAdmin;
  const renderPageActions = () => (
    <>
      <RefreshButton onClick={handleRefresh} loading={isLoading} />
      {isSuperAdmin && (
        <Button variant="outline" onClick={() => navigate('/deleted/branches')} className={`${ADMIN_BTN_OUTLINE} gap-2`}>
          <Trash2 className="h-4 w-4" />
          Chi nhánh đã xóa
        </Button>
      )}
      {/* A disabled button gets no mouse events, so the reason is on a wrapper */}
      <span title={canCreate ? undefined : NO_RIGHT.create} className={canCreate ? undefined : 'cursor-not-allowed'}>
        <Button onClick={openCreate} disabled={!canCreate} className={`${ADMIN_BTN_PRIMARY} gap-2`}>
          <Plus className="h-4 w-4" /> Thêm chi nhánh
        </Button>
      </span>
    </>
  );

  // FILTER BAR: search, status, open / closed
  const renderFilterBar = () => (
    <AdminFilterBar summary={loading_count_text(isLoading, total, `${total} chi nhánh`)} activeCount={filterCount} onClear={clear_filters}>
      <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên, mã hoặc địa chỉ chi nhánh" />
      <FilterGroup>
        <FilterSelect label="Trạng thái" value={statusValue} onChange={(value) => setFilter('status', value)} options={BRANCH_STATUS_OPTIONS} />
        <FilterSelect label="Mở cửa" value={filters.open} onChange={(value) => setFilter('open', value)} options={BRANCH_OPEN_OPTIONS} />
      </FilterGroup>
    </AdminFilterBar>
  );

  const renderRowActions = (branch: Branch) => {
    const canEdit = hasPermission('branches', 'edit');
    const canDelete = isSuperAdmin;
    return (
      <RowActions>
        <RowActionButton
          action="view"
          onClick={() => {
            setSelectedBranch(branch);
            setIsDetailDialogOpen(true);
          }}
        />
        <RowActionButton action="edit" disabled={!canEdit} label={canEdit ? undefined : NO_RIGHT.edit} onClick={() => openEdit(branch)} />
        <RowActionButton
          action="delete"
          disabled={!canDelete}
          label={canDelete ? undefined : NO_RIGHT.delete}
          onClick={() => handleDelete(branch.id)}
        />
      </RowActions>
    );
  };

  const renderBranchRow = (branch: Branch) => (
    <TableRow key={branch.id} className="h-[52px]">
      <TableCell className={`whitespace-normal font-medium text-slate-900 ${ADMIN_COL_TEXT}`}>
        <span className="line-clamp-2 min-w-[172px] max-w-[240px] break-words leading-snug" title={branch.name}>
          {branch.name}
        </span>
        {/* The default branch is one row out of many, so a small tag under the name instead of a mostly empty column */}
        {branch.is_default && (
          <StatusBadge tone="info" className="mt-1 px-2 py-0 text-[11px]">
            Mặc định
          </StatusBadge>
        )}
      </TableCell>
      <TableCell className={`text-xs text-slate-500 ${ADMIN_COL_TEXT}`}>{branch.code}</TableCell>
      <TableCell className={`text-sm text-slate-600 ${ADMIN_COL_TEXT}`}>
        {/* The limit is on the text, not on the cell: a table cell grows to fit text that does not wrap */}
        <span className="block max-w-[180px] truncate" title={branch.address || ''}>
          {branch.address || '-'}
        </span>
        {(branch.phone || branch.email) && (
          <span
            className="mt-0.5 block max-w-[180px] truncate text-xs text-slate-500"
            title={[branch.phone, branch.email].filter(Boolean).join(' · ')}
          >
            {[branch.phone, branch.email].filter(Boolean).join(' · ')}
          </span>
        )}
      </TableCell>
      <TableCell className={`text-sm tabular-nums text-slate-700 ${ADMIN_COL_CHIP}`}>
        <span title={`${branch.movie_count} phim, ${branch.package_count} gói vé`}>
          {branch.movie_count} / {branch.package_count}
        </span>
      </TableCell>
      <TableCell className={`text-sm tabular-nums ${ADMIN_COL_CHIP}`}>
        <span title={`${branch.pending_bookings_count} đơn chờ thanh toán, ${branch.paid_unused_count} vé đã thanh toán chưa dùng`}>
          <span className={branch.pending_bookings_count > 0 ? 'font-semibold text-amber-600' : 'text-slate-700'}>
            {branch.pending_bookings_count}
          </span>
          <span className="text-slate-400"> / </span>
          <span className="text-slate-700">{branch.paid_unused_count}</span>
        </span>
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        {/* Opening / closing a branch stays with the Super Admin (the server refuses others) */}
        {isSuperAdmin ? (
          <button
            type="button"
            onClick={() => setStatusAction({ kind: 'open', branch })}
            className="rounded-full transition-opacity hover:opacity-80"
            aria-label={`Đổi trạng thái mở cửa của ${branch.name}`}
          >
            <StatusBadge tone={branch.is_open ? 'success' : 'danger'}>{branch.is_open ? 'Mở cửa' : 'Đóng cửa'}</StatusBadge>
          </button>
        ) : (
          <span title="Chỉ siêu quản trị mở hoặc đóng cửa chi nhánh">
            <StatusBadge tone={branch.is_open ? 'success' : 'danger'}>{branch.is_open ? 'Mở cửa' : 'Đóng cửa'}</StatusBadge>
          </span>
        )}
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        <BranchActiveToggle branch={branch} canToggle={isSuperAdmin} onToggle={() => requestToggleActive(branch)} />
      </TableCell>
      <TableCell className={ADMIN_COL_ACTIONS}>{renderRowActions(branch)}</TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton />;
    if (branches.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có chi nhánh khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có chi nhánh nào" />
      );
    }
    return (
      <Table className="[&_td]:px-3 [&_th]:px-3" /* tighter cells: every column fits the card at 1366 */>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <SortableHead label="Tên" column="name" {...sortState} />
            <SortableHead label="Mã" column="code" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Địa chỉ & liên hệ</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Phim / Gói</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>
              <span className="block leading-tight">Đơn chờ /</span>
              <span className="block leading-tight">Vé chưa dùng</span>
            </TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Mở cửa</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{branches.map(renderBranchRow)}</TableBody>
      </Table>
    );
  };

  return (
    <AdminLayout
      active={activeTab as any}
      setActive={setActiveTab as any}
      adminEmailState={localStorage.getItem('adminEmail') || 'admin@email.com'}
      handleLogout={() => {
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminEmail');
        window.dispatchEvent(new Event('admin-auth-changed'));
        window.location.href = '/';
      }}
    >
      <div className="space-y-4">
        <PageHeader
          title="Quản lý chi nhánh"
          description={loading_count_text(isLoading, total, headerCountText)}
          actions={renderPageActions()}
        />

        {renderFilterBar()}

        <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

        <AdminPagination
          page={page}
          totalPages={totalPages}
          onPageChange={list.setPage}
          totalLabel={loading_count_text(isLoading, total, `${total} chi nhánh`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      </div>

      {isEditOpen && (
        <BranchEditModal
          isOpen={isEditOpen}
          onClose={() => setIsEditOpen(false)}
          data={editData}
          onSave={handleRefresh}
        />
      )}

      {/* DELETE DIALOG */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        variant="danger"
        title="Xóa chi nhánh"
        description={
          <>
            Bạn có chắc chắn muốn xóa chi nhánh {branchToDeleteItem ? `"${branchToDeleteItem.name}"` : 'này'}?{' '}
            {isSuperAdmin ? 'Bạn có thể khôi phục lại ở trang "Chi nhánh đã xóa".' : 'Chỉ siêu quản trị khôi phục lại được.'}
          </>
        }
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
      />

      {/* OPEN / CLOSE STORE DIALOG */}
      <ConfirmDialog
        open={statusAction?.kind === 'open'}
        onOpenChange={(open) => !open && setStatusAction(null)}
        variant={statusAction?.branch.is_open ? 'warning' : 'info'}
        title="Mở hoặc đóng cửa chi nhánh"
        description={
          statusAction && (
            <span className="block space-y-3">
              <span className="block">
                {statusAction.branch.is_open
                  ? 'Bạn có chắc chắn muốn ĐÓNG CỬA chi nhánh này? Khách sẽ không đặt vé mới được.'
                  : 'Bạn có chắc chắn muốn MỞ CỬA chi nhánh này?'}
              </span>
              {statusAction.branch.is_open && statusAction.branch.paid_unused_count > 0 && (
                <span className="block space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <span className="flex items-center gap-2 text-sm font-semibold text-amber-800">
                    <Info className="h-4 w-4" />
                    Cảnh báo: Có {statusAction.branch.paid_unused_count} vé đã thanh toán chưa sử dụng!
                  </span>
                  <span className="block rounded border border-amber-100 bg-white/50 p-2">
                    <span className="mb-1 block text-[11px] font-bold uppercase text-amber-600">Danh sách mã đặt vé (để sao chép):</span>
                    <span className="block break-all text-xs leading-relaxed text-slate-700">
                      {unusedCodes === null ? (
                        'Đang tải...'
                      ) : unusedCodes.codes.length ? (
                        <>
                          <CodeText>{unusedCodes.codes.join(', ')}</CodeText>
                          {unusedCodes.total > unusedCodes.codes.length
                            ? ` (và ${unusedCodes.total - unusedCodes.codes.length} mã khác)`
                            : ''}
                        </>
                      ) : (
                        'Không có mã nào'
                      )}
                    </span>
                  </span>
                  <span className="block text-[11px] italic text-amber-600">
                    * Vui lòng liên hệ khách hàng hoặc đảm bảo có nhân viên trực trước khi đóng cửa.
                  </span>
                </span>
              )}
            </span>
          )
        }
        busy={isChangingStatus}
        onConfirm={handleConfirmOpenToggle}
      />

      {/* ACTIVATE / HIDE DIALOG */}
      <ConfirmDialog
        open={statusAction?.kind === 'active'}
        onOpenChange={(open) => !open && setStatusAction(null)}
        variant="warning"
        title="Kích hoạt hoặc ngừng hoạt động chi nhánh"
        description={`Bạn có chắc chắn muốn ${statusAction?.branch.is_active ? 'ngừng hoạt động' : 'kích hoạt'} chi nhánh này?`}
        busy={isChangingStatus}
        onConfirm={handleConfirmActiveToggle}
      />

      {/* DETAIL DIALOG */}
      <AdminDialog
        open={isDetailDialogOpen}
        onClose={() => setIsDetailDialogOpen(false)}
        title="Chi tiết chi nhánh"
        // Wide enough for three columns: the detail fits a 1440x900 screen without scrolling
        size="xl"
        mode="view"
        footer={
          <AdminDialogFooter
            onCancel={() => setIsDetailDialogOpen(false)}
            cancelText={ADMIN_TEXT.close}
            onSubmit={
              selectedBranch && hasPermission('branches', 'edit')
                ? () => {
                    setIsDetailDialogOpen(false);
                    openEdit(selectedBranch);
                  }
                : undefined
            }
            submitText={ADMIN_TEXT.edit}
          />
        }
      >
        {selectedBranch && <BranchDetailBody branch={selectedBranch} namesLoading={isDetailNamesLoading} />}
      </AdminDialog>
    </AdminLayout>
  );
}

// BRANCH DETAIL (view dialog)
// In this part, in order: the map link helper, the small layout pieces, then the body. The address details used to be in
// three places over two boxes; they are now one "Địa chỉ & liên hệ" box, with the map as a link instead of raw coordinates.

/** Settings JSON of a branch: {} when empty, null when it cannot be read */
function parseBranchSettings(settings?: string): Record<string, any> | null {
  if (!settings) return {};
  try {
    return JSON.parse(settings) || {};
  } catch {
    return null;
  }
}

/** Banner URLs of a branch (a JSON list, or already a list) */
function parseBannerImages(value: Branch['banner_images']): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * A Google Maps link to open in a new tab, built the way the customer footer reads the same settings: "lat,lng"
 * coordinates, then a pasted Google Maps URL, then the place name. Null when there is nothing to show.
 */
function googleMapsLinkFrom(settings: Record<string, any>): string | null {
  const coords = String(settings.map_coords || '').trim();
  const coordMatch = coords.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) return `https://www.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}`;
  if (/^https:\/\//i.test(coords)) return coords;
  const query = String(settings.map_query || '').trim();
  if (query && !/^https?:\/\//i.test(query)) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  return null;
}

// A titled box of the detail dialog
function DetailCard({ icon, title, extra, children }: { icon: React.ReactNode; title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className={`${ADMIN_CARD} overflow-hidden`}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h3>
        </div>
        {extra}
      </div>
      <CardContent className="p-4">{children}</CardContent>
    </Card>
  );
}

// One label + value pair of the detail dialog
function DetailItem({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 space-y-1 ${className || ''}`}>
      <p className="text-[11px] font-bold uppercase tracking-tight text-slate-500">{label}</p>
      <div className="text-sm text-slate-700">{children}</div>
    </div>
  );
}

// "Bởi: <name>" of the history box; a small placeholder while the names are still being read
function ByStaffLine({ name, loading }: { name?: string; loading: boolean }) {
  return (
    <div className="flex items-center gap-1 text-[11px] italic text-slate-400">
      Bởi: {loading ? <Skeleton className="h-3 w-20" /> : name || 'Hệ thống'}
    </div>
  );
}

function BranchDetailBody({ branch, namesLoading }: { branch: Branch; namesLoading: boolean }) {
  const settings = parseBranchSettings(branch.settings);
  const banners = parseBannerImages(branch.banner_images);
  const mapLink = settings ? googleMapsLinkFrom(settings) : null;
  const legalRows = (settings?.extra_info || []).filter((row: any) => String(row?.value || '').trim());
  const notSet = <span className="italic text-slate-400">Chưa cập nhật</span>;

  return (
    // Three columns on a wide screen (who / where / company and banners); on a tablet the third one goes under the
    // other two, on a phone everything is one column
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
      {/* FIRST COLUMN: WHO THE BRANCH IS, ITS FIGURES, WHO CHANGED IT */}
      <div className="space-y-4">
        <DetailCard icon={<Info className="h-4 w-4 text-blue-500" />} title="Thông tin cơ bản">
          <div className="grid grid-cols-2 gap-4">
            <DetailItem label="Tên chi nhánh">
              <span className="font-bold text-slate-900">{branch.name}</span>
            </DetailItem>
            <DetailItem label="Mã chi nhánh">
              <span className="font-bold text-blue-600">{branch.code}</span>
            </DetailItem>
            <DetailItem label="Trạng thái hiện tại" className="col-span-2">
              <div className="flex flex-wrap gap-2 pt-0.5">
                {branch.is_default && <StatusBadge tone="info">Mặc định</StatusBadge>}
                <StatusBadge status={branch.is_active ? 'active' : 'inactive'} />
                <StatusBadge tone={branch.is_open ? 'success' : 'danger'}>{branch.is_open ? 'Đang mở cửa' : 'Đã đóng cửa'}</StatusBadge>
              </div>
            </DetailItem>
          </div>
        </DetailCard>

        <DetailCard icon={<BarChart3 className="h-4 w-4 text-purple-500" />} title="Thống kê hoạt động">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-center">
              <div className="mb-1 text-[11px] font-black uppercase text-blue-500">Số phim</div>
              <div className="text-xl font-black text-blue-700">{branch.movie_count}</div>
            </div>
            <div className="rounded-xl border border-purple-100 bg-purple-50/50 p-3 text-center">
              <div className="mb-1 text-[11px] font-black uppercase text-purple-500">Số gói vé</div>
              <div className="text-xl font-black text-purple-700">{branch.package_count}</div>
            </div>
            <div className="rounded-xl border border-green-100 bg-green-50/50 p-3 text-center">
              <div className="mb-1 text-[11px] font-black uppercase text-green-500">Tổng lượt đặt vé</div>
              <div className="text-xl font-black text-green-700">{branch.booking_count}</div>
            </div>
            <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3 text-center">
              <div className="mb-1 text-[11px] font-black uppercase text-rose-500">Đang thanh toán</div>
              <div className="text-xl font-black text-rose-700">{branch.pending_bookings_count}</div>
            </div>
          </div>
        </DetailCard>

        <DetailCard icon={<History className="h-4 w-4 text-slate-500" />} title="Hệ thống">
          <div className="grid grid-cols-2 gap-4">
            <DetailItem label="Ngày tạo">
              <p className="font-medium">{formatVnDateTime(branch.created_at)}</p>
              <ByStaffLine name={branch.created_by_staff_name} loading={namesLoading} />
            </DetailItem>
            <DetailItem label="Cập nhật cuối">
              <p className="font-medium">{formatVnDateTime(branch.updated_at)}</p>
              <ByStaffLine name={branch.updated_by_staff_name} loading={namesLoading} />
            </DetailItem>
          </div>
        </DetailCard>
      </div>

      {/* SECOND COLUMN: WHERE TO FIND THE BRANCH */}
      <div className="space-y-4">
        <DetailCard icon={<MapPin className="h-4 w-4 text-orange-500" />} title="Địa chỉ & liên hệ">
          {settings === null && (
            <p className="mb-3 text-xs italic text-red-500">
              Không đọc được thông tin liên hệ & bản đồ đã lưu. Hãy mở Chỉnh sửa và nhập lại mục Liên hệ & bản đồ.
            </p>
          )}
          <div className="space-y-4">
            <DetailItem label="Địa chỉ chi nhánh">{branch.address || notSet}</DetailItem>
            <DetailItem label="Địa chỉ công ty">{settings?.company_address || notSet}</DetailItem>
            <DetailItem label="Bản đồ">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {settings?.map_query && <span>{settings.map_query}</span>}
                {mapLink ? (
                  <a
                    href={mapLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                  >
                    Mở bản đồ <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  !settings?.map_query && notSet
                )}
              </div>
            </DetailItem>
            <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
              <DetailItem label="Điện thoại">
                {branch.phone ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-slate-400" />
                    {branch.phone}
                  </span>
                ) : (
                  notSet
                )}
              </DetailItem>
              <DetailItem label="Hotline hỗ trợ">
                {settings?.hotline ? <span className="font-semibold text-cyan-700">{settings.hotline}</span> : notSet}
              </DetailItem>
              {/* Its own full row: in half a row a normal email address broke over two lines */}
              <DetailItem label="Email" className="col-span-2">
                {branch.email ? (
                  <span className="inline-flex max-w-full items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="[overflow-wrap:anywhere]">{branch.email}</span>
                  </span>
                ) : (
                  notSet
                )}
              </DetailItem>
            </div>
          </div>
        </DetailCard>
      </div>

      {/* THIRD COLUMN: ITS COMPANY, ITS BANNERS */}
      <div className="space-y-4 md:col-span-2 lg:col-span-1">
        <DetailCard icon={<Building2 className="h-4 w-4 text-purple-600" />} title="Công ty & pháp lý">
          <div className="space-y-3">
            <DetailItem label="Tên công ty hiển thị">
              {settings?.company_name ? <span className="font-semibold text-slate-800">{settings.company_name}</span> : notSet}
            </DetailItem>
            {legalRows.length === 0 ? (
              <p className="text-sm italic text-slate-400">Chưa có thông tin pháp lý bổ sung</p>
            ) : (
              <div className="space-y-2">
                {legalRows.map((row: any, rowIndex: number) => (
                  <div
                    key={rowIndex}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                  >
                    <span className="mt-0.5 shrink-0 text-[11px] font-bold uppercase tracking-tight text-slate-500">{row.label}</span>
                    <span className="text-right text-xs font-bold uppercase text-slate-800">{row.value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DetailCard>

        <DetailCard
          icon={<ImageIcon className="h-4 w-4 text-indigo-600" />}
          title="Ảnh banner trang chủ"
          extra={
            <Badge variant="secondary" className="text-[11px] font-bold">
              {banners.length} ảnh
            </Badge>
          }
        >
          {banners.length === 0 ? (
            <div className="py-6 text-center text-sm italic text-slate-400">
              Chưa có ảnh banner riêng. Đầu trang chủ đang hiện ảnh bìa của phim mới nhất ở chi nhánh này.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {banners.map((url, bannerIndex) => (
                <div
                  key={bannerIndex}
                  className="group relative aspect-[16/9] overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-xs"
                >
                  <img
                    src={optimizeCloudinaryUrl(url, 600) || url}
                    alt={`Banner ${bannerIndex + 1}`}
                    className="h-full w-full object-contain transition-transform group-hover:scale-105"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-white/90 p-1.5 text-slate-800 shadow-sm hover:bg-white"
                      title="Xem ảnh gốc"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs">
                    #{bannerIndex + 1}
                  </span>
                </div>
              ))}
            </div>
          )}
        </DetailCard>
      </div>
    </div>
  );
}

// ACTIVE STATUS IN THE LIST: one control, the switch with its word next to it (it used to be a switch plus a badge).
// Staff without the right see the word only; the default branch's switch is locked, since it must stay active.
function BranchActiveToggle({ branch, canToggle, onToggle }: { branch: Branch; canToggle: boolean; onToggle: () => void }) {
  if (!canToggle) return <StatusBadge status={branch.is_active ? 'active' : 'inactive'} />;
  const isLocked = branch.is_default && branch.is_active;
  return (
    <label
      title={isLocked ? DEFAULT_BRANCH_HIDE_MESSAGE : undefined}
      className={`inline-flex items-center gap-2 whitespace-nowrap ${isLocked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <Switch
        checked={branch.is_active}
        disabled={isLocked}
        aria-label={`Kích hoạt chi nhánh ${branch.name}`}
        onCheckedChange={onToggle}
        className={`data-[state=checked]:bg-emerald-500 data-[state=unchecked]:bg-gray-300 ${isLocked ? 'opacity-60' : 'cursor-pointer'}`}
      />
      <span className={`text-xs font-semibold ${branch.is_active ? 'text-emerald-700' : 'text-slate-500'}`}>
        {branch.is_active ? 'Hoạt động' : 'Ngừng'}
      </span>
    </label>
  );
}

// Sections of the branch form, in page order, for the tabs at the top of the form
type BranchFormSection = 'basic' | 'banner' | 'footer' | 'payment' | 'legal' | 'status';

const BRANCH_FORM_SECTIONS: Array<{ id: BranchFormSection; label: string }> = [
  { id: 'basic', label: 'Thông tin chung' },
  { id: 'banner', label: 'Banner' },
  { id: 'footer', label: 'Liên hệ & bản đồ' },
  { id: 'payment', label: 'Vé & thanh toán' },
  { id: 'legal', label: 'Pháp lý' },
  { id: 'status', label: 'Trạng thái' }
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A phone or hotline may hold digits, spaces, dots, dashes, brackets and a leading +; it needs 8 to 15 digits. The
// boxes keep only those characters while typing (contact_phone_chars) and the server checks the same rule.
function getPhoneError(value: string): string {
  return contactPhoneError(value);
}

// The legal rows of a branch's settings. Older branches kept them as separate fields, newer ones as extra_info.
function legalInfoFromSettings(parsed: any): Array<{ label: string; value: string }> {
  if (Array.isArray(parsed?.extra_info) && parsed.extra_info.length > 0) {
    return parsed.extra_info.map((row: any) => ({ label: String(row?.label || ''), value: String(row?.value || '') }));
  }
  return [
    { label: 'Tên người đại diện', value: parsed?.representative || '' },
    { label: 'Số ĐKKD', value: parsed?.business_reg_no || '' },
    { label: 'Cấp tại', value: parsed?.issued_at || '' },
    { label: 'Đăng ký lần đầu', value: parsed?.first_reg_date || '' },
    { label: 'Đăng ký thay đổi', value: parsed?.last_change_date || '' }
  ];
}

// PULL FROM THE DEFAULT BRANCH
// Three sections of the form can be filled from the default branch with one click, then edited before saving.
// Each entry lists the settings keys the section owns; nothing is saved until the form is saved.
type PullSection = 'footer' | 'payment' | 'legal';

/** Settings in the footer section that are legal details: only the Super Admin changes them (the server checks too) */
const SUPER_ADMIN_ONLY_SETTINGS_KEYS = ['company_name', 'company_address'];

const PULL_SECTIONS: Record<PullSection, { label: string; keys: string[] }> = {
  footer: {
    label: 'liên hệ & bản đồ',
    keys: ['company_name', 'hotline', 'company_address', 'map_query', 'map_coords', 'show_zalo_button', 'show_phone_button']
  },
  payment: { label: 'vé & thanh toán', keys: ['ticket_expiry_days', 'payment_config'] },
  legal: { label: 'thông tin pháp lý', keys: ['extra_info'] }
};

// The values a section takes from the default branch's settings
function sectionValuesFrom(section: PullSection, parsed: any): Record<string, any> {
  if (section === 'legal') return { extra_info: legalInfoFromSettings(parsed) };
  if (section === 'payment') {
    return {
      ticket_expiry_days: parsed?.ticket_expiry_days || 10,
      payment_config: {
        bank_name: parsed?.payment_config?.bank_name || '',
        bank_code: parsed?.payment_config?.bank_code || '',
        account_number: parsed?.payment_config?.account_number || '',
        account_name: parsed?.payment_config?.account_name || ''
      }
    };
  }
  return {
    company_name: parsed?.company_name || '',
    hotline: parsed?.hotline || '',
    company_address: parsed?.company_address || '',
    map_query: parsed?.map_query || '',
    map_coords: parsed?.map_coords || '',
    show_zalo_button: parsed?.show_zalo_button ?? true,
    show_phone_button: parsed?.show_phone_button ?? true
  };
}

// True when the section already holds something typed in, so pulling would replace it (asks first)
function sectionHasValues(section: PullSection, settings: any): boolean {
  if (section === 'legal') return (settings?.extra_info || []).some((row: any) => String(row?.value || '').trim());
  if (section === 'payment') return Object.values(settings?.payment_config || {}).some((value) => String(value || '').trim());
  return ['company_name', 'hotline', 'company_address', 'map_query', 'map_coords'].some((key) =>
    String(settings?.[key] || '').trim()
  );
}

// The small "Lấy từ chi nhánh mặc định" button shown on the right of a section title, with the default branch's name
// under it so the staff member knows where the data comes from
function PullFromDefaultButton({
  busy,
  onClick,
  sourceName,
  sourceLoading
}: {
  busy: boolean;
  onClick: () => void;
  sourceName: string;
  // true while the default branch's name is being read: the "Từ:" line is kept with a small placeholder
  sourceLoading: boolean;
}) {
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        title="Lấy dữ liệu mục này từ chi nhánh mặc định, rồi sửa lại trước khi lưu"
        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold normal-case tracking-normal text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:cursor-wait disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CopyPlus className="h-3.5 w-3.5" />}
        <span>Lấy từ chi nhánh mặc định</span>
      </button>
      {sourceLoading && <Skeleton className="h-3.5 w-24" />}
      {!sourceLoading && sourceName && (
        // The name in the admin's blue (the button's own hover colour), "Từ:" in grey: read at a glance, not a status
        <span className="max-w-[260px] truncate text-[11px] font-normal normal-case tracking-normal text-slate-500" title={sourceName}>
          Từ: <span className="font-semibold text-blue-700">{sourceName}</span>
        </span>
      )}
    </span>
  );
}

// One tab panel of the branch form. Hidden panels stay mounted, so switching tabs never drops what was typed.
function BranchFormPanel({
  section,
  activeSection,
  children
}: {
  section: BranchFormSection;
  activeSection: BranchFormSection;
  children: React.ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`branch_panel_${section}`}
      aria-labelledby={`branch_tab_${section}`}
      hidden={section !== activeSection}
    >
      {children}
    </div>
  );
}

// EDIT FORM START VALUES: read from the branch being edited (or the blank new branch)

/** Banner URLs of the branch: a JSON list, a list, or one bare URL */
function branchBannersOf(data: any): string[] {
  if (!data?.banner_images) return [];
  try {
    return Array.isArray(data.banner_images) ? data.banner_images : JSON.parse(data.banner_images);
  } catch {
    return typeof data.banner_images === 'string' && data.banner_images.startsWith('http') ? [data.banner_images] : [];
  }
}

/** The main form fields of the branch */
function branchFormDataOf(data: any) {
  return {
    name: data?.name || '',
    code: data?.code || '',
    address: data?.address || '',
    phone: data?.phone || '',
    email: data?.email || '',
    // Only the branch's own flag: the list on screen may be filtered or paged, so its length says nothing.
    // The very first branch is made the default by the server.
    is_default: Boolean(data?.is_default),
    is_active: data?.is_active ?? true,
    is_open: data?.is_open ?? true,
    banner_images: JSON.stringify(branchBannersOf(data)),
    settings: data?.settings || ''
  };
}

/** The settings fields of the branch (defaults when the settings are empty or cannot be read) */
function branchSettingsDataOf(data: any) {
  const defaults = {
    company_name: '',
    company_address: '',
    hotline: '',
    map_query: '',
    map_coords: '', // Exact coordinates
    show_zalo_button: true,
    show_phone_button: true,
    ticket_expiry_days: 10, // Default 10 days
    payment_config: {
      bank_name: '',
      bank_code: '',
      account_number: '',
      account_name: ''
    },
    extra_info: [
      { label: 'Tên người đại diện', value: '' },
      { label: 'Số ĐKKD', value: '' },
      { label: 'Cấp tại', value: '' },
      { label: 'Đăng ký lần đầu', value: '' },
      { label: 'Đăng ký thay đổi', value: '' }
    ]
  };
  try {
    const parsed = data?.settings ? JSON.parse(data.settings) : {};
    return {
      company_name: parsed.company_name || '',
      company_address: parsed.company_address || '',
      hotline: parsed.hotline || '',
      map_query: parsed.map_query || '',
      map_coords: parsed.map_coords || '',
      show_zalo_button: parsed.show_zalo_button ?? true,
      show_phone_button: parsed.show_phone_button ?? true,
      ticket_expiry_days: parsed.ticket_expiry_days || 10,
      payment_config: parsed.payment_config || defaults.payment_config,
      extra_info: legalInfoFromSettings(parsed)
    };
  } catch (e) {
    console.error('Error parsing branch settings:', e);
    return defaults;
  }
}

function BranchEditModal({ isOpen, onClose, data, onSave }: any) {
  // Staff who are not the Super Admin edit the display details only; the server ignores a change to the rest
  const isSuperAdmin = useIsSuperAdmin();
  const superAdminOnly = !isSuperAdmin;
  // The modal is mounted for each open with its branch (see isEditOpen), so the form starts from `data` in the first
  // render: no frame of an empty form, and the "unsaved changes" check starts clean
  const [formData, setFormData] = useState(() => branchFormDataOf(data));
  const [bannerImages, setBannerImages] = useState<string[]>(() => branchBannersOf(data));
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const [manualBannerUrl, setManualBannerUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isCodeEditable, setIsCodeEditable] = useState(false);
  // The form as it was loaded, to tell whether the user changed anything before closing (set once, on the first render)
  const loadedFormJsonRef = useRef<string | null>(null);
  if (loadedFormJsonRef.current === null) loadedFormJsonRef.current = JSON.stringify(formData);
  const [settingsData, setSettingsData] = useState<any>(() => branchSettingsDataOf(data));

  const handleSettingsChange = (field: string, value: any) => {
    const newSettings = { ...settingsData, [field]: value };
    setSettingsData(newSettings);
    setFormData((prev) => ({ ...prev, settings: JSON.stringify(newSettings) }));
  };

  // ---- Pull a section from the default branch (the default branch itself has no such button)
  const canPullFromDefault = !formData.is_default;
  const [pullingSection, setPullingSection] = useState<PullSection | null>(null);
  const [pullConfirmSection, setPullConfirmSection] = useState<PullSection | null>(null);
  // Name of the default branch, shown under the pull buttons ('' until known, or when there is none)
  const [defaultBranchName, setDefaultBranchName] = useState('');
  // true until the first answer, so the "Từ: <name>" line is reserved instead of appearing late
  const [defaultBranchLoading, setDefaultBranchLoading] = useState(true);
  useEffect(() => {
    if (!canPullFromDefault) return;
    let alive = true;
    getBranches({ page: 1, pageSize: 100, includeInactive: true })
      .then(({ items }) => {
        const defaultBranch = (items || []).find((branch: any) => branch.is_default && branch.id !== data?.id);
        if (alive) setDefaultBranchName(defaultBranch?.name || '');
      })
      .catch(() => {
        // Only the name under the buttons is missing; pulling still works and says where it came from
      })
      .finally(() => {
        if (alive) setDefaultBranchLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [canPullFromDefault, data?.id]);

  const pullFromDefault = async (section: PullSection) => {
    setPullingSection(section);
    try {
      // The list is ordered default branch first; any page holds it, so one page is enough
      const { items } = await getBranches({ page: 1, pageSize: 100, includeInactive: true });
      const defaultBranch = (items || []).find((branch: any) => branch.is_default && branch.id !== data?.id);
      if (!defaultBranch) {
        notify.error('Chưa có chi nhánh mặc định để lấy dữ liệu.');
        return;
      }
      let parsed: any = {};
      try {
        parsed = defaultBranch.settings ? JSON.parse(defaultBranch.settings) : {};
      } catch {
        parsed = {};
      }
      const pulled = sectionValuesFrom(section, parsed);
      // The company name and address are legal details: only the Super Admin changes them
      if (superAdminOnly) for (const key of SUPER_ADMIN_ONLY_SETTINGS_KEYS) delete pulled[key];
      const newSettings = { ...settingsData, ...pulled };
      setSettingsData(newSettings);
      setFormData((prev) => ({ ...prev, settings: JSON.stringify(newSettings) }));
      notify.success(
        `Đã lấy ${PULL_SECTIONS[section].label} từ ${defaultBranch.name}`,
        'Kiểm tra và sửa lại cho chi nhánh này, rồi bấm Lưu.'
      );
    } catch (error) {
      notify.error(error, 'Không lấy được dữ liệu chi nhánh mặc định');
    } finally {
      setPullingSection(null);
    }
  };

  // Asks first when the section already has values, since pulling replaces them
  const requestPull = (section: PullSection) => {
    if (sectionHasValues(section, settingsData)) setPullConfirmSection(section);
    else void pullFromDefault(section);
  };

  const pullButton = (section: PullSection) =>
    canPullFromDefault && (isSuperAdmin || section === 'footer') ? (
      <PullFromDefaultButton
        busy={pullingSection === section}
        onClick={() => requestPull(section)}
        sourceName={defaultBranchName}
        sourceLoading={defaultBranchLoading}
      />
    ) : undefined;

  const addExtraInfo = () => {
    const newExtra = [...(settingsData.extra_info || []), { label: '', value: '' }];
    handleSettingsChange('extra_info', newExtra);
  };

  const removeExtraInfo = (index: number) => {
    const newExtra = settingsData.extra_info.filter((_: any, i: number) => i !== index);
    handleSettingsChange('extra_info', newExtra);
  };

  const updateExtraInfo = (index: number, field: 'label' | 'value', value: string) => {
    const newExtra = [...settingsData.extra_info];
    newExtra[index][field] = value;
    handleSettingsChange('extra_info', newExtra);
  };

  const isFormDirty = JSON.stringify(formData) !== loadedFormJsonRef.current;
  const formRef = useRef<HTMLFormElement>(null);

  // FORM CHECKS, PER TAB: a wrong value shows its message at once; an empty required field only after a save attempt
  const [activeSection, setActiveSection] = useState<BranchFormSection>('basic');
  const [isSubmitAttempted, setIsSubmitAttempted] = useState(false);
  const emailError = formData.email.trim() && !EMAIL_PATTERN.test(formData.email.trim()) ? 'Email không hợp lệ' : '';
  const phoneError = getPhoneError(formData.phone);
  const hotlineError = getPhoneError(settingsData.hotline);
  const nameError = isSubmitAttempted && !formData.name.trim() ? 'Nhập tên chi nhánh' : '';
  const codeError = isSubmitAttempted && !formData.code.trim() ? 'Nhập mã chi nhánh' : '';
  // Only the Super Admin edits the ticket life (the field is locked for the others), so only they are held to it
  const expiryDays = Number(settingsData.ticket_expiry_days);
  const expiryError =
    isSuperAdmin && !(Number.isInteger(expiryDays) && expiryDays >= 1 && expiryDays <= 365) ? 'Nhập từ 1 đến 365 ngày' : '';

  // Which tabs hold an error. The form does not use the browser's own checks: they cannot reach a field on a hidden tab.
  const errorsBySection = (checkRequired: boolean): Record<BranchFormSection, boolean> => ({
    basic: Boolean(emailError || phoneError || (checkRequired && (!formData.name.trim() || !formData.code.trim()))),
    banner: false,
    footer: Boolean(hotlineError),
    payment: Boolean(expiryError),
    legal: false,
    status: false
  });
  const sectionErrors = errorsBySection(isSubmitAttempted);
  const errorSectionLabels = BRANCH_FORM_SECTIONS.filter((section) => sectionErrors[section.id]).map((section) => section.label);

  // TABS: one section at a time; the others stay mounted (hidden), so what was typed there is kept
  const selectSection = (section: BranchFormSection) => {
    setActiveSection(section);
    formRef.current?.closest<HTMLElement>('.overflow-y-auto')?.scrollTo({ top: 0 });
    // On a phone the tab row scrolls sideways: bring the chosen tab (e.g. the one with the error) into the middle
    const tab = document.getElementById(`branch_tab_${section}`);
    const tabList = tab?.parentElement;
    if (tab && tabList) tabList.scrollTo({ left: tab.offsetLeft - (tabList.clientWidth - tab.offsetWidth) / 2 });
  };

  // Left / right arrows move between tabs, as in any tab list
  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, tabIndex: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const nextSection = BRANCH_FORM_SECTIONS[(tabIndex + step + BRANCH_FORM_SECTIONS.length) % BRANCH_FORM_SECTIONS.length];
    selectSection(nextSection.id);
    document.getElementById(`branch_tab_${nextSection.id}`)?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitAttempted(true);
    const firstErrorSection = BRANCH_FORM_SECTIONS.find((section) => errorsBySection(true)[section.id]);
    if (firstErrorSection) {
      selectSection(firstErrorSection.id);
      notify.error('Vui lòng sửa các ô báo lỗi trước khi lưu');
      return;
    }
    setIsLoading(true);

    try {
      // Check for pending bookings when closing the branch
      if (data.id !== 0 && data.is_open && !formData.is_open) {
        if (data.pending_bookings_count > 0) {
          notify.error(
            `Chưa đóng cửa được: còn ${data.pending_bookings_count} đơn đang chờ khách thanh toán. Mỗi đơn chỉ chờ 10 phút; hãy đợi các đơn này thanh toán xong hoặc hết hạn rồi bấm Lưu lại.`
          );
          setIsLoading(false);
          return;
        }
      }

      const { createBranchApi, updateBranchApi } = await import('@/lib/api/branches');

      // is_default is sent only when the Super Admin turns it on for a branch that is not the default yet; otherwise it
      // is left out, so saving never moves the default flag by accident
      const { is_default: wantsDefault, ...rest } = formData;
      const turnsDefaultOn = isSuperAdmin && wantsDefault && !data.is_default;
      const payload = turnsDefaultOn ? { ...rest, is_default: true } : rest;

      if (data.id === 0) {
        await createBranchApi(payload as any);
        notify.created('chi nhánh');
      } else {
        await updateBranchApi(data.id, payload);
        notify.saved('chi nhánh');
      }

      onSave();
      onClose();
    } catch (e: any) {
      notify.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
    <AdminDialog
      open={isOpen}
      onClose={onClose}
      title={data.id === 0 ? 'Thêm chi nhánh mới' : 'Chỉnh sửa chi nhánh'}
      subtitle="Cấu hình thông tin hoạt động và hiển thị cho chi nhánh"
      size="xl"
      mode="form"
      dirty={isFormDirty}
      busy={isLoading}
      flushBody
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={() => formRef.current?.requestSubmit()}
          submitText={data.id === 0 ? ADMIN_TEXT.create : ADMIN_TEXT.save}
          busy={isLoading}
          leading={
            errorSectionLabels.length > 0 ? (
              <p role="alert" className="text-xs font-medium text-red-600">
                Có lỗi ở mục: {errorSectionLabels.join(', ')}
              </p>
            ) : undefined
          }
        />
      }
    >
        {/* The minimum height keeps the dialog from jumping in size when a short tab (Trạng thái) is picked */}
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="sm:min-h-[510px]">
          {/* SECTION TABS: one section shown at a time; a red dot marks a tab that holds an error */}
          <div
            role="tablist"
            aria-label="Các mục của biểu mẫu"
            className="sticky top-0 z-10 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 bg-white px-4 sm:px-6"
          >
            {BRANCH_FORM_SECTIONS.map((section, tabIndex) => {
              const isActive = activeSection === section.id;
              return (
                <button
                  key={section.id}
                  id={`branch_tab_${section.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`branch_panel_${section.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => selectSection(section.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, tabIndex)}
                  className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                    isActive ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {section.label}
                  {sectionErrors[section.id] && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-red-500">
                      <span className="sr-only">(có lỗi)</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="space-y-4 bg-slate-50/60 p-4 sm:p-6">
            {superAdminOnly && (
              <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Bạn sửa được thông tin hiển thị của chi nhánh. Tài khoản ngân hàng, hạn sử dụng vé, thông tin pháp lý, chi
                  nhánh mặc định, kích hoạt / ngừng hoạt động và đóng / mở cửa do siêu quản trị quản lý.
                </span>
              </p>
            )}
            {/* SECTION 1: BASIC INFO */}
            <BranchFormPanel section="basic" activeSection={activeSection}>
              <FormSection title="Thông tin chi nhánh" icon={<Info className="h-4 w-4 text-blue-600" />}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField label="Tên chi nhánh" required error={nameError}>
                    <Input
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className={ADMIN_INPUT}
                      placeholder="Nhập tên chi nhánh..."
                      required
                    />
                  </FormField>
                  <FormField
                    label="Mã chi nhánh"
                    required
                    error={codeError}
                    helper={
                      data.id !== 0 ? 'Mã chi nhánh được khóa sau khi tạo vì các vé và đơn đang dùng mã này.' : undefined
                    }
                  >
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        value={formData.code}
                        onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                        disabled={!isCodeEditable}
                        className={`${ADMIN_INPUT} flex-1 ${!isCodeEditable ? 'cursor-not-allowed bg-slate-50 text-slate-500' : ''}`}
                        required
                      />
                      {data.id === 0 && (
                        <button
                          type="button"
                          onClick={() => setIsCodeEditable(!isCodeEditable)}
                          className="h-10 rounded-xl border border-slate-200 bg-white px-3 shadow-sm transition-colors hover:bg-slate-50"
                          title={isCodeEditable ? 'Khóa mã' : 'Sửa mã'}
                          aria-label={isCodeEditable ? 'Khóa mã chi nhánh' : 'Sửa mã chi nhánh'}
                        >
                          <Edit2 className="h-4 w-4 text-slate-600" />
                        </button>
                      )}
                    </div>
                  </FormField>
                  <FormField label="Số điện thoại" error={phoneError}>
                    <Input
                      type="text"
                      inputMode="tel"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: contact_phone_chars(e.target.value) })}
                      className={ADMIN_INPUT}
                      placeholder="Nhập số điện thoại..."
                    />
                  </FormField>
                  <FormField label="Email" error={emailError}>
                    <Input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className={ADMIN_INPUT}
                      placeholder="email@chinhanh.com"
                    />
                  </FormField>
                  <FormField label="Địa chỉ" className="md:col-span-2">
                    <Input
                      type="text"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className={ADMIN_INPUT}
                      placeholder="Nhập địa chỉ chi nhánh..."
                    />
                  </FormField>
                </div>
              </FormSection>
            </BranchFormPanel>

            {/* SECTION: HERO BANNER CAROUSEL */}
            <BranchFormPanel section="banner" activeSection={activeSection}>
              <FormSection title="Ảnh banner chi nhánh (trình chiếu ở trang chủ)" icon={<ImageIcon className="h-4 w-4 text-indigo-600" />}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5 text-xs text-slate-500">
                    <p>Tải lên danh sách ảnh banner để tự động trình chiếu ở đầu trang chủ.</p>
                    <p>
                      Nên dùng ảnh ngang tỉ lệ <strong>16:9</strong> (ví dụ 1920 × 1080 px), các banner cùng một tỉ lệ. Trang chủ hiện
                      trọn ảnh, không cắt; ảnh cao hơn 16:9 hoặc khác tỉ lệ ảnh đầu tiên sẽ có viền tối hai bên.
                    </p>
                  </div>
                  <label className="cursor-pointer">
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      disabled={isUploadingBanner}
                      onChange={async (e) => {
                        const files = e.target.files;
                        if (!files || files.length === 0) return;
                        try {
                          setIsUploadingBanner(true);
                          const uploadedUrls: string[] = [];
                          for (let i = 0; i < files.length; i++) {
                            const res = await uploadDirectToCloudinary(files[i], 'branch_banners');
                            uploadedUrls.push(res.url);
                          }
                          const nextImages = [...bannerImages, ...uploadedUrls];
                          setBannerImages(nextImages);
                          setFormData((prev) => ({ ...prev, banner_images: JSON.stringify(nextImages) }));
                          notify.success(`Đã tải lên ${uploadedUrls.length} ảnh banner`);
                        } catch (err: any) {
                          notify.error(err, 'Không tải được ảnh banner');
                        } finally {
                          setIsUploadingBanner(false);
                          e.target.value = '';
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUploadingBanner}
                      className="flex h-8 items-center gap-1.5 rounded-xl border-indigo-200 text-xs text-indigo-700 hover:bg-indigo-50"
                      asChild
                    >
                      <span>
                        {isUploadingBanner ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        Tải ảnh lên
                      </span>
                    </Button>
                  </label>
                </div>

                {/* Banner List & Add by URL */}
                <div className="space-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2">
                    <Input
                      type="url"
                      placeholder="Hoặc dán URL ảnh trực tiếp (https://...)"
                      value={manualBannerUrl}
                      onChange={(e) => setManualBannerUrl(e.target.value)}
                      className={`${ADMIN_INPUT} flex-1 bg-white`}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (!manualBannerUrl.trim()) return;
                        const next = [...bannerImages, manualBannerUrl.trim()];
                        setBannerImages(next);
                        setFormData((prev) => ({ ...prev, banner_images: JSON.stringify(next) }));
                        setManualBannerUrl('');
                        notify.success('Đã thêm banner');
                      }}
                      className="h-10 rounded-xl px-4 text-xs font-semibold"
                    >
                      Thêm URL
                    </Button>
                  </div>

                  {bannerImages.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-3">
                      {bannerImages.map((url, idx) => (
                        <div
                          key={idx}
                          className="group relative aspect-[16/9] overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-xs"
                        >
                          <img
                            src={optimizeCloudinaryUrl(url, 600) || url}
                            alt={`Banner ${idx + 1}`}
                            className="h-full w-full object-contain transition-transform group-hover:scale-105"
                          />
                          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                            <a
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg bg-white/90 p-1.5 text-slate-800 shadow-sm hover:bg-white"
                              title="Xem ảnh gốc"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                const next = bannerImages.filter((_, i) => i !== idx);
                                setBannerImages(next);
                                setFormData((prev) => ({ ...prev, banner_images: JSON.stringify(next) }));
                              }}
                              className="cursor-pointer rounded-lg bg-rose-600 p-1.5 text-white shadow-sm hover:bg-rose-700"
                              title="Xóa banner này"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-xs">
                            #{idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border-2 border-dashed border-slate-200 bg-white/60 py-6 text-center">
                      <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                      <p className="text-xs font-medium text-slate-500">Chưa có ảnh banner nào cho chi nhánh này</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Bấm nút "Tải ảnh lên" hoặc dán URL ảnh để thêm vào danh sách
                      </p>
                    </div>
                  )}
                </div>
              </FormSection>
            </BranchFormPanel>

            {/* SECTION 2: FOOTER CONFIG */}
            <BranchFormPanel section="footer" activeSection={activeSection}>
              <FormSection
                title="Cấu hình chân trang (liên hệ & bản đồ)"
                icon={<Phone className="h-4 w-4 text-cyan-600" />}
                action={pullButton('footer')}
              >
                <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                  <FormField label="Tên Công ty">
                    <Input
                      type="text"
                      value={settingsData.company_name}
                      onChange={(e) => handleSettingsChange('company_name', e.target.value)}
                      disabled={superAdminOnly}
                      className={ADMIN_INPUT}
                      placeholder="CÔNG TY TNHH VR VIỆT NAM"
                    />
                  </FormField>
                  <FormField label="Hotline hỗ trợ" error={hotlineError}>
                    <Input
                      type="text"
                      inputMode="tel"
                      value={settingsData.hotline}
                      onChange={(e) => handleSettingsChange('hotline', contact_phone_chars(e.target.value))}
                      className={ADMIN_INPUT}
                      placeholder="036.6431.179"
                    />
                  </FormField>
                  <FormField label="Địa chỉ Công ty" className="md:col-span-2">
                    <Input
                      type="text"
                      value={settingsData.company_address}
                      onChange={(e) => handleSettingsChange('company_address', e.target.value)}
                      disabled={superAdminOnly}
                      className={ADMIN_INPUT}
                      placeholder="Số 11 Sư Vạn Hạnh, Quận 10, TP. HCM..."
                    />
                  </FormField>
                  <FormField
                    label="Tên địa điểm trên bản đồ"
                    helper="Chỉ dùng khi ô Link Google Maps để trống hoặc không đọc được. Ví dụ: Vạn Hạnh Mall."
                  >
                    <Input
                      type="text"
                      value={settingsData.map_query}
                      onChange={(e) => handleSettingsChange('map_query', e.target.value)}
                      className={ADMIN_INPUT}
                      placeholder="Ví dụ: Vạn Hạnh Mall hoặc Tên rạp..."
                    />
                  </FormField>
                  <FormField label="Link Google Maps">
                    <div className="flex items-center gap-2">
                      <Input
                        type="text"
                        value={settingsData.map_coords}
                        onChange={(e) => handleSettingsChange('map_coords', e.target.value)}
                        className={`${ADMIN_INPUT} flex-1`}
                        placeholder="Dán link Google Maps từ trình duyệt..."
                      />
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <HelpCircle
                              className="h-4 w-4 shrink-0 cursor-help text-slate-400 transition-colors hover:text-cyan-500"
                              aria-label="Cách lấy link Google Maps"
                            />
                          </TooltipTrigger>
                          <TooltipContent
                            side="top"
                            className="max-w-[250px] rounded-xl border-slate-700 bg-slate-800 p-3 text-white shadow-xl"
                          >
                            <div className="space-y-2 text-xs">
                              <p className="font-bold text-cyan-400">Cách lấy link chính xác nhất:</p>
                              <ul className="list-disc space-y-1 pl-4 text-slate-200">
                                <li>Truy cập Google Maps và tìm rạp của bạn.</li>
                                <li>
                                  Sao chép <span className="font-medium text-white">toàn bộ đường dẫn (URL)</span> trên thanh
                                  địa chỉ trình duyệt.
                                </li>
                                <li>Hệ thống sẽ dùng URL này để hiển thị bản đồ ở chân trang.</li>
                              </ul>
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                  </FormField>
                  <FormField label="Hiển thị nút nổi hỗ trợ trên Website" className="md:col-span-2">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                          <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-600 text-white">
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="m3 21 1.9-5.7a8.5 8.5 11 1 1 3.8 3.8z" />
                            </svg>
                          </div>
                          Nút chat Zalo
                        </span>
                        <Switch
                          checked={settingsData.show_zalo_button}
                          aria-label="Hiện nút chat Zalo"
                          onCheckedChange={(checked) => handleSettingsChange('show_zalo_button', checked)}
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                        <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                          <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500 text-white">
                            <Phone className="h-3.5 w-3.5" />
                          </div>
                          Nút gọi điện
                        </span>
                        <Switch
                          checked={settingsData.show_phone_button}
                          aria-label="Hiện nút gọi điện"
                          onCheckedChange={(checked) => handleSettingsChange('show_phone_button', checked)}
                        />
                      </div>
                    </div>
                  </FormField>
                </div>
              </FormSection>
            </BranchFormPanel>

            {/* SECTION 3: TICKET & PAYMENT CONFIG */}
            <BranchFormPanel section="payment" activeSection={activeSection}>
              <FormSection
                title="Cấu hình vé & thanh toán"
                icon={<CreditCard className="h-4 w-4 text-purple-600" />}
                action={pullButton('payment')}
              >
                <fieldset disabled={superAdminOnly} className="grid grid-cols-1 gap-4 disabled:opacity-60 md:grid-cols-2">
                  <FormField
                    label="Thời hạn sử dụng vé (ngày)"
                    helper="Số ngày vé có hiệu lực sau khi thanh toán"
                    error={expiryError}
                    className="md:col-span-2"
                  >
                    <IntegerInput
                      label="Thời hạn sử dụng vé"
                      fallback={10}
                      min={1}
                      max={365}
                      value={settingsData.ticket_expiry_days}
                      onValueChange={(days) => handleSettingsChange('ticket_expiry_days', days)}
                      suffix="ngày"
                      className="md:max-w-xs"
                      placeholder="10"
                    />
                  </FormField>
                  <FormField label="Tên ngân hàng">
                    <Input
                      type="text"
                      value={settingsData.payment_config?.bank_name || ''}
                      onChange={(e) =>
                        handleSettingsChange('payment_config', {
                          ...settingsData.payment_config,
                          bank_name: e.target.value
                        })
                      }
                      className={ADMIN_INPUT}
                      placeholder="MB Bank, Vietcombank..."
                    />
                  </FormField>
                  <FormField label="Mã ngân hàng" helper="Để trống thì hệ thống tự lấy mã theo tên ngân hàng.">
                    <Input
                      type="text"
                      value={settingsData.payment_config?.bank_code || ''}
                      onChange={(e) =>
                        handleSettingsChange('payment_config', {
                          ...settingsData.payment_config,
                          bank_code: e.target.value
                        })
                      }
                      className={ADMIN_INPUT}
                      placeholder="MB, VCB, BIDV... (tùy chọn)"
                    />
                  </FormField>
                  <FormField label="Số tài khoản">
                    <Input
                      type="text"
                      value={settingsData.payment_config?.account_number || ''}
                      onChange={(e) =>
                        handleSettingsChange('payment_config', {
                          ...settingsData.payment_config,
                          account_number: e.target.value
                        })
                      }
                      className={`${ADMIN_INPUT} ${CODE_TEXT}`}
                      placeholder="0123456789"
                    />
                  </FormField>
                  <FormField label="Chủ tài khoản">
                    <Input
                      type="text"
                      value={settingsData.payment_config?.account_name || ''}
                      onChange={(e) =>
                        handleSettingsChange('payment_config', {
                          ...settingsData.payment_config,
                          account_name: e.target.value
                        })
                      }
                      className={ADMIN_INPUT}
                      placeholder="NGUYEN VAN A"
                    />
                  </FormField>
                </fieldset>
              </FormSection>
            </BranchFormPanel>

            {/* SECTION 4: LEGAL INFO */}
            <BranchFormPanel section="legal" activeSection={activeSection}>
              <FormSection
                title="Thông tin pháp lý"
                icon={<Building2 className="h-4 w-4 text-purple-600" />}
                action={pullButton('legal')}
              >
                <fieldset disabled={superAdminOnly} className="disabled:opacity-60">
                <div className="mb-3 flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addExtraInfo}
                    className="h-8 rounded-xl border-purple-200 text-xs font-semibold text-purple-600 hover:bg-purple-50"
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" /> Thêm thông tin
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-4 lg:grid-cols-2">
                  {settingsData.extra_info?.map((info: any, idx: number) => (
                    <div
                      key={idx}
                      className="group flex items-center gap-3 animate-in fade-in slide-in-from-top-1 duration-200"
                    >
                      <div className="flex-1">
                        <Input
                          type="text"
                          placeholder="Nhãn (Ví dụ: Người đại diện)"
                          aria-label="Nhãn thông tin pháp lý"
                          value={info.label}
                          onChange={(e) => updateExtraInfo(idx, 'label', e.target.value)}
                          className={`${ADMIN_INPUT} bg-white`}
                        />
                      </div>
                      <div className="flex-[1.5]">
                        <Input
                          type="text"
                          placeholder="Giá trị..."
                          aria-label="Giá trị thông tin pháp lý"
                          value={info.value}
                          onChange={(e) => updateExtraInfo(idx, 'value', e.target.value)}
                          className={`${ADMIN_INPUT} bg-white`}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeExtraInfo(idx)}
                        aria-label="Xóa dòng thông tin pháp lý"
                        className="h-10 w-10 shrink-0 rounded-xl text-slate-300 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  {(!settingsData.extra_info || settingsData.extra_info.length === 0) && (
                    <div className="py-6 text-center lg:col-span-2">
                      <p className="text-sm italic text-slate-400">
                        Chưa có thông tin pháp lý. Bấm nút phía trên để thêm.
                      </p>
                    </div>
                  )}
                </div>
                </fieldset>
              </FormSection>
            </BranchFormPanel>

            {/* SECTION 5: STATUS */}
            <BranchFormPanel section="status" activeSection={activeSection}>
              <FormSection title="Trạng thái" icon={<Info className="h-4 w-4 text-blue-600" />}>
                <fieldset disabled={superAdminOnly} className="flex flex-wrap gap-x-8 gap-y-4 disabled:opacity-60">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      id="is_default"
                      checked={formData.is_default}
                      onChange={(e) => setFormData({ ...formData, is_default: e.target.checked })}
                      disabled={Boolean(data.is_default)}
                      className={`h-5 w-5 rounded-lg border-slate-300 text-blue-600 focus:ring-blue-600/20 ${data.is_default ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                    />
                    <label
                      htmlFor="is_default"
                      className={`text-sm font-semibold ${data.is_default ? 'text-slate-400' : 'cursor-pointer text-slate-700'}`}
                    >
                      Chi nhánh mặc định {data.is_default && '(Đang chọn)'}
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      id="is_open"
                      checked={formData.is_open}
                      onChange={(e) => setFormData({ ...formData, is_open: e.target.checked })}
                      className="h-5 w-5 cursor-pointer rounded-lg border-slate-300 text-green-600 focus:ring-green-500/20"
                    />
                    <label htmlFor="is_open" className="cursor-pointer text-sm font-semibold text-green-700">
                      Đang mở cửa
                    </label>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Info className="h-4 w-4 shrink-0 text-blue-400" />
                    <span>
                      Trạng thái kích hoạt: <b>{formData.is_active ? ADMIN_TEXT.active : ADMIN_TEXT.inactive}</b>. Muốn đổi,
                      dùng công tắc trạng thái ở danh sách chi nhánh.
                    </span>
                  </div>
                </fieldset>
              </FormSection>
            </BranchFormPanel>
          </div>

        </form>
    </AdminDialog>

    {/* Pulling replaces what the section already holds, so it asks first */}
    <ConfirmDialog
      open={pullConfirmSection !== null}
      onOpenChange={(open) => !open && setPullConfirmSection(null)}
      variant="warning"
      title="Lấy dữ liệu từ chi nhánh mặc định"
      description={
        <>
          Mục {pullConfirmSection ? PULL_SECTIONS[pullConfirmSection].label : ''} đang có dữ liệu. Lấy từ chi nhánh mặc định sẽ
          thay toàn bộ mục này. Việc thay chưa được lưu: bạn vẫn sửa lại được, hoặc đóng cửa sổ để bỏ.
        </>
      }
      confirmText="Lấy dữ liệu"
      onConfirm={() => {
        const section = pullConfirmSection;
        setPullConfirmSection(null);
        if (section) void pullFromDefault(section);
      }}
    />
    </>
  );
}
