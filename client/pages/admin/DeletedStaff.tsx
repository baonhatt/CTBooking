import { useCallback, useEffect, useRef, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { notify } from '@/components/admin/common/notify';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { AdminFilterBar, FilterSearch } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import {
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_COL_TEXT,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { useNavigate } from 'react-router-dom';
import { useStaffStore } from '@/store/staffStore';
import { ArrowLeft } from 'lucide-react';
import { request } from '@/lib/api/http';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { formatVnDateTime } from '@/lib/format';
import { roleDisplayName } from './roleConstants';

// "Nhân viên đã xóa": the deleted staff of the caller's branches (the server limits them), with "Khôi phục".
// Filters in the address bar (?q=&branch=&sort=&dir=&page=), the same bar and column sorting as the staff list.

interface DeletedStaff {
  id: number;
  email: string;
  fullname: string;
  phone?: string | null;
  deleted_at: string;
  // Stored role names, translated on screen
  roles?: string[];
  deleted_by_staff_name?: string | null;
}

// ==== CONSTANTS ====
const DELETED_STAFF_FILTER_DEFAULTS = {
  q: '',
  // branch id; '' = every branch (of mine)
  branch: '',
  // '' = deleted most recently first
  sort: '',
  dir: 'desc'
};

// Column of the screen -> sort key of the server
const SERVER_SORT: Record<string, string> = { fullname: 'name', deleted_at: 'deleted_at' };
const SORT_FIRST_DIR: Record<string, SortDir> = { fullname: 'asc', deleted_at: 'desc' };

export default function DeletedStaffPage() {
  const navigate = useNavigate();
  const hasPermission = useHasStaffPermission();
  const staffStore = useStaffStore();
  const [activeTab, setActiveTab] = useState('deleted-staff');
  const list = useListFilters({ key: 'deleted_staff', defaults: DELETED_STAFF_FILTER_DEFAULTS, remember: ['branch', 'sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const { branches, loading: branchesLoading, failed: branchesFailed } = useBranchOptions();
  const [staff, setStaff] = useState<DeletedStaff[]>([]);
  const [total, setTotal] = useState(0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [isLoading, setIsLoading] = useState(true);
  const [restoreTarget, setRestoreTarget] = useState<DeletedStaff | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  // Only the answer of the latest request is shown
  const latest_request = useRef(0);
  const canRestore = hasPermission('staff', 'restore');

  // ==== LOAD ====
  const fetchDeletedStaff = useCallback(async () => {
    const request_no = latest_request.current + 1;
    latest_request.current = request_no;
    setIsLoading(true);
    try {
      const sort_column = filters.sort || 'deleted_at';
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        search: filters.q,
        // Sorting is done by the server so it covers every page, not just the rows on screen
        sort: SERVER_SORT[sort_column] || 'deleted_at',
        dir: filters.dir
      });
      if (filters.branch) params.set('branchId', filters.branch);
      const data = await request<{ items: DeletedStaff[]; total: number }>(`/api/admin/deleted/staff?${params}`);
      if (request_no !== latest_request.current) return;
      setStaff(data.items || []);
      setTotal(data.total || 0);
    } catch (error) {
      if (request_no === latest_request.current) notify.error(error, 'Không tải được danh sách nhân viên đã xóa');
    } finally {
      if (request_no === latest_request.current) setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchDeletedStaff();
  }, [fetchDeletedStaff]);

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setIsRestoring(true);
    try {
      await request(`/api/admin/staff/${restoreTarget.id}/restore`, { method: 'POST' });
      notify.restored('nhân viên');
      setRestoreTarget(null);
      fetchDeletedStaff();
    } catch (error) {
      notify.error(error, 'Không khôi phục được nhân viên');
    } finally {
      setIsRestoring(false);
    }
  };

  // Sorting is not a filter: "Bỏ lọc" keeps it
  const filterCount = [filters.q, filters.branch].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', branch: '' });

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort === 'deleted_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  // ==== FILTER BAR ====
  const renderToolbar = () => (
    <AdminFilterBar summary={loading_count_text(isLoading, total, `${total} nhân viên`)} activeCount={filterCount} onClear={clear_filters}>
      <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên, email hoặc số điện thoại" />
      <BranchFilterSelect
        value={filters.branch}
        onChange={(value) => setFilter('branch', value)}
        branches={branches}
        loading={branchesLoading}
        failed={branchesFailed}
      />
    </AdminFilterBar>
  );

  // ==== TABLE ====
  const renderRow = (row: DeletedStaff) => {
    const roleNames = (row.roles || []).map(roleDisplayName).join(', ');
    return (
      <TableRow key={row.id}>
        <TableCell className={ADMIN_COL_TEXT}>
          <div className="max-w-[220px] truncate text-[13px] font-medium text-slate-900" title={row.fullname}>
            {row.fullname}
          </div>
          <div className="max-w-[220px] truncate text-xs text-slate-500" title={row.email}>
            {row.email}
          </div>
        </TableCell>
        <TableCell className={`whitespace-nowrap tabular-nums ${ADMIN_COL_TEXT}`}>{row.phone || '-'}</TableCell>
        <TableCell className={ADMIN_COL_TEXT}>
          <span className="line-clamp-2 block max-w-[200px] whitespace-normal leading-snug" title={roleNames}>
            {roleNames || '-'}
          </span>
        </TableCell>
        <TableCell className={`text-slate-600 ${ADMIN_COL_TEXT}`}>{row.deleted_by_staff_name || '-'}</TableCell>
        <TableCell className={`whitespace-nowrap ${ADMIN_COL_TEXT}`}>{formatVnDateTime(row.deleted_at)}</TableCell>
        <TableCell className={ADMIN_COL_ACTIONS}>
          <RowActions>
            <RowActionButton
              action="restore"
              label={canRestore ? `Khôi phục ${row.fullname}` : 'Khôi phục: bạn chưa có quyền này'}
              disabled={!canRestore}
              onClick={() => setRestoreTarget(row)}
            />
          </RowActions>
        </TableCell>
      </TableRow>
    );
  };

  const renderTable = () => {
    if (isLoading && staff.length === 0) return <TableSkeleton />;
    if (staff.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có nhân viên đã xóa khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có nhân viên nào bị xóa" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="hover:bg-transparent">
            <SortableHead label="Nhân viên" column="fullname" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>SĐT</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Vai trò</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Xóa bởi</TableHead>
            <SortableHead label="Ngày xóa" column="deleted_at" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className={isLoading ? 'opacity-60 transition-opacity' : undefined}>{staff.map(renderRow)}</TableBody>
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
          title="Nhân viên đã xóa"
          description={loading_count_text(
            isLoading,
            total,
            filterCount > 0 ? `${total} nhân viên đã xóa khớp bộ lọc` : `Tổng cộng ${total} nhân viên đã xóa`
          )}
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/staff')} className="rounded-full" title="Quay lại Tài khoản nhân viên">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={<RefreshButton onClick={fetchDeletedStaff} loading={isLoading} />}
        />

        {renderToolbar()}

        <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

        <AdminPagination
          page={page}
          totalPages={totalPages}
          onPageChange={list.setPage}
          totalLabel={loading_count_text(isLoading, total, `${total} nhân viên`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      </div>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open && !isRestoring) setRestoreTarget(null);
        }}
        variant="restore"
        title="Khôi phục nhân viên"
        description={
          <>
            Khôi phục nhân viên <strong>{restoreTarget?.fullname}</strong> ({restoreTarget?.email})? Tài khoản hoạt động trở lại, giữ vai trò và
            chi nhánh như trước khi xóa.
          </>
        }
        busy={isRestoring}
        onConfirm={handleConfirmRestore}
      />
    </AdminLayout>
  );
}
