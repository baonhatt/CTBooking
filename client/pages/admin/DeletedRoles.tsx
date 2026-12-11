import { useCallback, useEffect, useState } from 'react';
import { roleDisplayName } from './roleConstants';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { AdminFilterBar, FilterSearch } from '@/components/admin/common/AdminFilterBar';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_CARD, ADMIN_TABLE_HEAD, ADMIN_TH, ADMIN_COL_TEXT, ADMIN_COL_ACTIONS, loading_count_text } from '@/components/admin/common/adminTokens';
import { useNavigate } from 'react-router-dom';
import { useStaffStore } from '@/store/staffStore';
import { Shield, ArrowLeft } from 'lucide-react';
import { buildUrl } from '@/lib/api/http';
import { useHasStaffPermission, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { formatVnDateTime } from '@/lib/format';

// The deleted roles, with a restore button per row. Same filter bar, sortable titles and pagination as the roles list.

interface Role {
  id: number;
  name: string;
  description?: string;
  deleted_at: string;
  deleted_by_staff_name?: string;
}

// The filters of this list with their "show everything" value; they live in the address bar
const DELETED_ROLE_FILTER_DEFAULTS = {
  q: '',
  // 'deleted_at' (newest deletion first by default) or 'name'
  sort: 'deleted_at',
  dir: 'desc'
};

const SORT_FIRST_DIR: Record<string, SortDir> = { name: 'asc', deleted_at: 'desc' };

export default function DeletedRolesPage() {
  const navigate = useNavigate();
  const hasPermission = useHasStaffPermission();
  // Restoring a role is Super Admin only on the server (the "SA" cell of the role matrix), whatever the role holds
  const canRestore = useIsSuperAdmin() && hasPermission('roles', 'restore');
  const staffStore = useStaffStore();
  const [activeTab, setActiveTab] = useState('deleted-roles');
  const [roles, setRoles] = useState<Role[]>([]);
  const [total, setTotal] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);
  const [roleToRestore, setRoleToRestore] = useState<Role | null>(null);

  const list = useListFilters({ key: 'deleted_roles', defaults: DELETED_ROLE_FILTER_DEFAULTS, remember: ['sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchDeletedRoles = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        search: filters.q,
        // Sorting is done by the server so it covers every page, not just the rows on screen
        sort: filters.sort === 'name' ? 'name' : 'deleted_at',
        dir: filters.dir === 'asc' ? 'asc' : 'desc'
      });
      const response = await fetch(buildUrl(`/api/admin/deleted/roles?${params}`), { credentials: 'include' });
      if (!response.ok) throw new Error('request failed');
      const data = await response.json();
      setRoles(data.items || []);
      setTotal(data.total || 0);
    } catch {
      notify.error('Không thể tải danh sách vai trò đã xóa');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchDeletedRoles();
  }, [fetchDeletedRoles]);

  const handleConfirmRestore = async () => {
    if (!roleToRestore) return;
    setIsRestoring(true);
    try {
      const response = await fetch(buildUrl(`/api/admin/roles/${roleToRestore.id}/restore`), {
        method: 'POST',
        credentials: 'include'
      });
      const data = await response.json();
      if (response.ok) {
        notify.restored('vai trò');
        setRoleToRestore(null);
        fetchDeletedRoles();
      } else {
        notify.error(data.message || 'Không thể khôi phục vai trò');
      }
    } catch (error) {
      notify.error(error);
    } finally {
      setIsRestoring(false);
    }
  };

  const filterCount = filters.q ? 1 : 0;
  const clearFilters = () => setFilter('q', '');
  const sortBy = (column: string) => setFilters(next_sort({ sort: filters.sort, dir: filters.dir as SortDir }, column, SORT_FIRST_DIR[column]));
  const sortState = { sort: filters.sort, dir: filters.dir as SortDir, onSort: sortBy };

  // TABLE
  const renderRoleRow = (role: Role) => (
    <TableRow key={role.id}>
      <TableCell className={`font-medium ${ADMIN_COL_TEXT}`}>
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 shrink-0 text-slate-400" />
          {roleDisplayName(role.name)}
        </div>
      </TableCell>
      <TableCell className={`whitespace-normal text-slate-600 ${ADMIN_COL_TEXT}`}>{role.description || '-'}</TableCell>
      <TableCell className={`text-slate-600 ${ADMIN_COL_TEXT}`}>{role.deleted_by_staff_name || '-'}</TableCell>
      <TableCell className={`whitespace-nowrap text-slate-600 ${ADMIN_COL_TEXT}`}>{formatVnDateTime(role.deleted_at)}</TableCell>
      <TableCell className={ADMIN_COL_ACTIONS}>
        <RowActions>
          <RowActionButton
            action="restore"
            disabled={!canRestore}
            label={canRestore ? `Khôi phục ${roleDisplayName(role.name)}` : 'Bạn không có quyền khôi phục vai trò'}
            onClick={() => setRoleToRestore(role)}
          />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton />;
    if (roles.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có vai trò đã xóa khớp tìm kiếm" action={<ClearFiltersButton onClick={clearFilters} />} />
      ) : (
        <EmptyState title="Chưa có vai trò nào bị xóa" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="hover:bg-transparent">
            <SortableHead label="Tên vai trò" column="name" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Mô tả</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_TEXT}`}>Xóa bởi</TableHead>
            <SortableHead label="Ngày xóa" column="deleted_at" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{roles.map(renderRoleRow)}</TableBody>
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
          title="Vai trò đã xóa"
          description={loading_count_text(
            isLoading,
            total,
            filterCount > 0 ? `${total} vai trò đã xóa khớp bộ lọc` : `Tổng cộng ${total} vai trò đã xóa`
          )}
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/roles')} className="rounded-full" title="Quay lại">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          }
          actions={<RefreshButton onClick={fetchDeletedRoles} loading={isLoading} />}
        />

        <AdminFilterBar summary={loading_count_text(isLoading, total, `${total} vai trò`)} activeCount={filterCount} onClear={clearFilters}>
          <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên vai trò" />
        </AdminFilterBar>

        <div className={`${ADMIN_CARD} overflow-x-auto`}>{renderTable()}</div>

        <AdminPagination
          page={page}
          totalPages={totalPages}
          onPageChange={list.setPage}
          totalLabel={loading_count_text(isLoading, total, `${total} vai trò`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      </div>

      <ConfirmDialog
        open={roleToRestore !== null}
        onOpenChange={(open) => {
          if (!open && !isRestoring) setRoleToRestore(null);
        }}
        variant="restore"
        title="Khôi phục vai trò"
        description={
          <>
            Khôi phục vai trò "<strong>{roleDisplayName(roleToRestore?.name)}</strong>"? Vai trò sẽ trở lại danh sách và giao được cho nhân viên.
          </>
        }
        busy={isRestoring}
        onConfirm={handleConfirmRestore}
      />
    </AdminLayout>
  );
}
