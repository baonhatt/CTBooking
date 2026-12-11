import React, { useCallback, useEffect, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { AdminFilterBar, FilterGroup, FilterSearch } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_CARD, ADMIN_TABLE_HEAD, ADMIN_TH, ADMIN_COL_TEXT, ADMIN_COL_NUM, ADMIN_COL_ACTIONS, ADMIN_TEXT, loading_count_text } from '@/components/admin/common/adminTokens';
import { useNavigate } from 'react-router-dom';
import { formatVnDateTime, formatVnd } from '@/lib/format';
import { useStaffStore } from '@/store/staffStore';
import { Ticket as TicketIcon, ArrowLeft } from 'lucide-react';
import { getDeletedTickets, restoreTicketApi } from '@/lib/api/tickets';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';

// The deleted ticket packages ("Gói vé đã xóa"): search by name or code, branch, sort by name or deletion time, restore.
// Filters, page and page size live in the address bar (useListFilters), like the package list.

interface TicketPackage {
  id: number;
  name: string;
  code?: string;
  price: string;
  type?: string;
  is_member_only: boolean;
  deleted_at: string;
  branch_name?: string;
  deleted_by_staff_name?: string;
}

const DELETED_TICKET_FILTER_DEFAULTS = {
  q: '',
  branch: '',
  // 'name' / '' (= deletion time)
  sort: '',
  dir: 'desc'
};

export default function DeletedTicketsPage() {
  const navigate = useNavigate();
  const staffStore = useStaffStore();
  const hasPermission = useHasStaffPermission();
  const canRestore = hasPermission('tickets', 'restore');
  const [activeTab, setActiveTab] = useState('deleted-tickets');
  const [tickets, setTickets] = useState<TicketPackage[]>([]);
  const [total, setTotal] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [ticketToRestore, setTicketToRestore] = useState<number | null>(null);

  const list = useListFilters({ key: 'deleted_tickets', defaults: DELETED_TICKET_FILTER_DEFAULTS, remember: ['branch', 'sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const branchOptions = useBranchOptions();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchDeletedTickets = useCallback(async () => {
    setIsLoading(true);
    try {
      // Sorting is done by the server so it covers every page, not just the rows on screen
      const data = await getDeletedTickets({
        page,
        pageSize,
        search: filters.q,
        branch_id: filters.branch ? Number(filters.branch) : null,
        sort: filters.sort === 'name' ? 'name' : 'deleted_at',
        dir: filters.dir === 'asc' ? 'asc' : 'desc'
      });
      setTickets(data.items || []);
      setTotal(Number(data.total || 0));
    } catch (error) {
      notify.error(error, 'Không thể tải danh sách gói vé đã xóa');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchDeletedTickets();
  }, [fetchDeletedTickets]);

  const filterCount = [filters.q, filters.branch].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', branch: '' });

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, column === 'name' ? 'asc' : 'desc');
    setFilters({ sort: next.sort === 'deleted_at' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  const handleRestore = (id: number) => {
    setTicketToRestore(id);
    setRestoreDialogOpen(true);
  };

  const handleConfirmRestore = async () => {
    if (!ticketToRestore) return;
    setIsRestoring(true);
    try {
      await restoreTicketApi(ticketToRestore);
      notify.restored('gói vé');
      setRestoreDialogOpen(false);
      fetchDeletedTickets();
    } catch (error) {
      notify.error(error, 'Không thể khôi phục gói vé');
    } finally {
      setIsRestoring(false);
    }
  };

  const renderRow = (t: TicketPackage) => (
    <TableRow key={t.id}>
      {/* The type, code and members-only flag sit under the name (three columns of their own were too
          wide for a 1366 px screen) */}
      <TableCell className="font-medium">
        <div className="flex items-center gap-2">
          <TicketIcon className="h-4 w-4 shrink-0 text-gray-500" />
          <span className="max-w-[200px] truncate" title={t.name}>
            {t.name}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-1.5 pl-6 text-[11px] font-normal text-slate-500">
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
            {t.type === 'vr' ? 'Gói VR' : t.type === 'movie' ? 'Vé Phim' : t.type || '-'}
          </Badge>
          {t.code && (
            <span className="max-w-[110px] truncate" title={t.code}>
              {t.code}
            </span>
          )}
          {t.is_member_only && (
            <Badge variant="default" className="px-1.5 py-0 text-[11px]">
              Hội viên
            </Badge>
          )}
        </div>
      </TableCell>
      <TableCell className={ADMIN_COL_NUM}>{formatVnd(t.price)}</TableCell>
      {/* Limits sit on the text, not on the cell: a table cell grows to fit text that does not wrap */}
      <TableCell className="whitespace-normal">
        <span className="line-clamp-2 min-w-[140px] max-w-[220px] break-words text-xs leading-snug" title={t.branch_name || ''}>
          {t.branch_name || '-'}
        </span>
      </TableCell>
      <TableCell className="text-gray-600">
        <span className="block max-w-[140px] truncate" title={t.deleted_by_staff_name || ''}>
          {t.deleted_by_staff_name || '-'}
        </span>
      </TableCell>
      <TableCell>{formatVnDateTime(t.deleted_at)}</TableCell>
      <TableCell className={ADMIN_COL_ACTIONS}>
        <RowActions>
          <RowActionButton
            action="restore"
            disabled={!canRestore}
            label={canRestore ? `Khôi phục gói ${t.name}` : 'Bạn không có quyền khôi phục gói vé'}
            onClick={() => canRestore && handleRestore(t.id)}
          />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton />;
    if (tickets.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có gói vé đã xóa khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có gói vé nào bị xóa" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow>
            <SortableHead label="Tên gói vé" column="name" {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_NUM}`}>Giá</TableHead>
            <TableHead className={ADMIN_TH}>Chi nhánh</TableHead>
            <TableHead className={ADMIN_TH}>Xóa bởi</TableHead>
            <SortableHead label="Ngày xóa" column="deleted_at" align={ADMIN_COL_TEXT} {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{tickets.map(renderRow)}</TableBody>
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
          title="Gói vé đã xóa"
          description={loading_count_text(isLoading, total, filterCount > 0 ? `${total} gói khớp bộ lọc` : `Tổng cộng ${total} gói vé đã xóa`)}
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/tickets')} className="rounded-full" title="Quay lại danh sách gói vé" aria-label="Quay lại danh sách gói vé">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={<RefreshButton onClick={fetchDeletedTickets} loading={isLoading} />}
        />

        <AdminFilterBar activeCount={filterCount} onClear={clear_filters}>
          <FilterGroup>
            <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên hoặc mã gói" />
            <BranchFilterSelect
              value={filters.branch}
              onChange={(value) => setFilter('branch', value)}
              branches={branchOptions.branches}
              loading={branchOptions.loading}
              failed={branchOptions.failed}
            />
          </FilterGroup>
        </AdminFilterBar>

        <div className={`${ADMIN_CARD} overflow-hidden`}>{renderTable()}</div>

        <AdminPagination
          page={page}
          totalPages={totalPages}
          onPageChange={list.setPage}
          totalLabel={loading_count_text(isLoading, total, `${total} gói vé`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      </div>

      <ConfirmDialog
        open={restoreDialogOpen}
        onOpenChange={setRestoreDialogOpen}
        variant="restore"
        title="Khôi phục gói vé"
        description="Bạn có chắc chắn muốn khôi phục gói vé này?"
        busy={isRestoring}
        onConfirm={handleConfirmRestore}
      />
    </AdminLayout>
  );
}
