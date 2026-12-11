import React, { useCallback, useEffect, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { notify } from '@/components/admin/common/notify';
import { AdminFilterBar, FilterSearch } from '@/components/admin/common/AdminFilterBar';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import {
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { useNavigate } from 'react-router-dom';
import { useStaffStore } from '@/store/staffStore';
import { Building2, ArrowLeft } from 'lucide-react';
import { getDeletedBranchesApi, restoreBranchApi } from '@/lib/api/branches';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { formatVnDateTime } from '@/lib/format';

// Deleted branches (Super Admin only, as the server): search, sort by a column title, restore.
// In this file, in order: the filters, the page (loading, restore), then the parts it draws:
// page buttons, filter bar, table rows, table.

interface Branch {
  id: number;
  name: string;
  code: string;
  address?: string;
  phone?: string;
  email?: string;
  is_default: boolean;
  deleted_at: string;
  deleted_by_staff_name?: string;
}

// LIST FILTERS: in the address bar; the sort comes back next time, the search never
const DELETED_BRANCH_FILTER_DEFAULTS = {
  q: '',
  // 'name' / 'code' / 'deleted_at'; '' = newest deletion first
  sort: '',
  dir: 'desc'
};

// The first click on a text column sorts A-Z; on the date, newest first
const SORT_FIRST_DIR: Record<string, SortDir> = { name: 'asc', code: 'asc', deleted_at: 'desc' };

const NO_RESTORE_RIGHT = 'Bạn không có quyền khôi phục chi nhánh';

export default function DeletedBranchesPage() {
  const navigate = useNavigate();
  const hasPermission = useHasStaffPermission();
  const staffStore = useStaffStore();
  const [activeTab, setActiveTab] = useState('deleted-branches');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [total, setTotal] = useState(0);
  // true at first, so the empty-list message never flashes before the first answer
  const [isLoading, setIsLoading] = useState(true);
  const [branchToRestore, setBranchToRestore] = useState<Branch | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const list = useListFilters({ key: 'deleted_branches', defaults: DELETED_BRANCH_FILTER_DEFAULTS, remember: ['sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const canRestore = hasPermission('branches', 'restore');

  // Sorting is not a filter: "Bỏ lọc" keeps it
  const filterCount = filters.q ? 1 : 0;
  const clear_filters = () => setFilter('q', '');

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort === 'deleted_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  const fetchDeletedBranches = useCallback(async () => {
    setIsLoading(true);
    try {
      // Sorting is done by the server so it covers every page, not just the rows on screen
      const data = await getDeletedBranchesApi({
        page,
        pageSize,
        search: filters.q,
        sort: filters.sort || 'deleted_at',
        dir: (filters.dir as SortDir) || 'desc'
      });
      setBranches(data.items || []);
      setTotal(Number(data.total || 0));
    } catch (error) {
      notify.error(error, 'Không thể tải danh sách chi nhánh đã xóa');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchDeletedBranches();
  }, [fetchDeletedBranches]);

  const handleConfirmRestore = async () => {
    if (!branchToRestore) return;
    setIsRestoring(true);
    try {
      await restoreBranchApi(branchToRestore.id);
      notify.restored('chi nhánh');
      setBranchToRestore(null);
      fetchDeletedBranches();
    } catch (error) {
      notify.error(error, 'Không thể khôi phục chi nhánh');
    } finally {
      setIsRestoring(false);
    }
  };

  // FILTER BAR
  const renderFilterBar = () => (
    <AdminFilterBar summary={loading_count_text(isLoading, total, `${total} chi nhánh`)} activeCount={filterCount} onClear={clear_filters}>
      <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên, mã hoặc địa chỉ chi nhánh" />
    </AdminFilterBar>
  );

  // TABLE
  const renderBranchRow = (branch: Branch) => (
    <TableRow key={branch.id} className="h-[52px]">
      <TableCell className={`whitespace-normal font-medium text-slate-900 ${ADMIN_COL_TEXT}`}>
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="line-clamp-2 min-w-[160px] max-w-[240px] break-words leading-snug" title={branch.name}>
            {branch.name}
          </span>
        </div>
      </TableCell>
      <TableCell className={`text-xs text-slate-500 ${ADMIN_COL_TEXT}`}>{branch.code}</TableCell>
      <TableCell className={`text-sm text-slate-600 ${ADMIN_COL_TEXT}`}>
        {/* The limit is on the text, not on the cell: a table cell grows to fit text that does not wrap */}
        <span className="block max-w-[220px] truncate" title={branch.address || ''}>
          {branch.address || '-'}
        </span>
        {(branch.phone || branch.email) && (
          <span
            className="mt-0.5 block max-w-[220px] truncate text-xs text-slate-500"
            title={[branch.phone, branch.email].filter(Boolean).join(' · ')}
          >
            {[branch.phone, branch.email].filter(Boolean).join(' · ')}
          </span>
        )}
      </TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        {branch.is_default ? (
          <StatusBadge tone="info">Mặc định</StatusBadge>
        ) : (
          <span className="text-sm text-slate-400">-</span>
        )}
      </TableCell>
      <TableCell className={`text-sm text-slate-600 ${ADMIN_COL_TEXT}`}>{branch.deleted_by_staff_name || '-'}</TableCell>
      <TableCell className={`whitespace-nowrap text-xs text-slate-600 ${ADMIN_COL_TEXT}`}>{formatVnDateTime(branch.deleted_at)}</TableCell>
      <TableCell className={ADMIN_COL_ACTIONS}>
        <RowActions>
          <RowActionButton
            action="restore"
            disabled={!canRestore}
            label={canRestore ? `Khôi phục ${branch.name}` : NO_RESTORE_RIGHT}
            onClick={() => setBranchToRestore(branch)}
          />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton />;
    if (branches.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có chi nhánh đã xóa khớp tìm kiếm" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có chi nhánh nào bị xóa" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <SortableHead label="Tên" column="name" {...sortState} />
            <SortableHead label="Mã" column="code" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Địa chỉ & liên hệ</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Mặc định</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Xóa bởi</TableHead>
            <SortableHead label="Ngày xóa" column="deleted_at" {...sortState} />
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
      adminEmailState={staffStore.staff?.email || 'admin@email.com'}
      handleLogout={() => {
        staffStore.clearStaff();
        navigate('/login');
      }}
    >
      <div className="space-y-4">
        <PageHeader
          title="Chi nhánh đã xóa"
          description={loading_count_text(
            isLoading,
            total,
            filterCount > 0 ? `${total} chi nhánh khớp tìm kiếm` : `Tổng cộng ${total} chi nhánh đã xóa`
          )}
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/branches')} className="rounded-full" title="Quay lại">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={<RefreshButton onClick={fetchDeletedBranches} loading={isLoading} />}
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

      <ConfirmDialog
        open={Boolean(branchToRestore)}
        onOpenChange={(open) => {
          if (!open && !isRestoring) setBranchToRestore(null);
        }}
        variant="restore"
        title="Khôi phục chi nhánh"
        description={
          <span>
            Khôi phục chi nhánh <strong>{branchToRestore?.name}</strong>
            {branchToRestore?.code ? ` (mã ${branchToRestore.code})` : ''}? Chi nhánh quay lại danh sách và ở trạng thái hoạt động.
          </span>
        }
        busy={isRestoring}
        onConfirm={handleConfirmRestore}
      />
    </AdminLayout>
  );
}
