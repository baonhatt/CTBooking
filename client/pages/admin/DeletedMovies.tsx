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
import { ADMIN_CARD, ADMIN_TABLE_HEAD, ADMIN_TH, ADMIN_COL_TEXT, ADMIN_COL_CHIP, ADMIN_COL_ACTIONS, ADMIN_TEXT, loading_count_text } from '@/components/admin/common/adminTokens';
import { useNavigate } from 'react-router-dom';
import { formatVnDate, formatVnDateTime } from '@/lib/format';
import { formatDurationMinutes } from '@shared/duration';
import { useStaffStore } from '@/store/staffStore';
import { Image as ImageIcon, ArrowLeft, Star } from 'lucide-react';
import { getDeletedMovies, restoreMovieApi } from '@/lib/api/movies';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';

// The deleted movies ("Phim đã xóa"): search, branch, sort by title or deletion time, restore.
// Filters, page and page size live in the address bar (useListFilters), like the movie list.

interface Movie {
  id: number;
  title: string;
  genres: string[];
  duration_min?: number;
  rating?: number;
  release_date?: string;
  cover_image?: string;
  deleted_at: string;
  deleted_by_staff_name?: string;
}

const DELETED_MOVIE_FILTER_DEFAULTS = {
  q: '',
  branch: '',
  // 'name' / '' (= deletion time)
  sort: '',
  dir: 'desc'
};

export default function DeletedMoviesPage() {
  const navigate = useNavigate();
  const staffStore = useStaffStore();
  const hasPermission = useHasStaffPermission();
  const canRestore = hasPermission('movies', 'restore');
  const [activeTab, setActiveTab] = useState('deleted-movies');
  const [movies, setMovies] = useState<Movie[]>([]);
  const [total, setTotal] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [movieToRestore, setMovieToRestore] = useState<number | null>(null);

  const list = useListFilters({ key: 'deleted_movies', defaults: DELETED_MOVIE_FILTER_DEFAULTS, remember: ['branch', 'sort', 'dir'] });
  const { filters, setFilter, setFilters, page, pageSize } = list;
  const branchOptions = useBranchOptions();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchDeletedMovies = useCallback(async () => {
    setIsLoading(true);
    try {
      // Sorting is done by the server so it covers every page, not just the rows on screen
      const data = await getDeletedMovies({
        page,
        pageSize,
        search: filters.q,
        branch_id: filters.branch ? Number(filters.branch) : null,
        sort: filters.sort === 'name' ? 'name' : 'deleted_at',
        dir: filters.dir === 'asc' ? 'asc' : 'desc'
      });
      setMovies(data.items || []);
      setTotal(Number(data.total || 0));
    } catch (error) {
      notify.error(error, 'Không thể tải danh sách phim đã xóa');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchDeletedMovies();
  }, [fetchDeletedMovies]);

  const filterCount = [filters.q, filters.branch].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', branch: '' });

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, column === 'name' ? 'asc' : 'desc');
    setFilters({ sort: next.sort === 'deleted_at' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'deleted_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  const handleRestore = (id: number) => {
    setMovieToRestore(id);
    setRestoreDialogOpen(true);
  };

  const handleConfirmRestore = async () => {
    if (!movieToRestore) return;
    setIsRestoring(true);
    try {
      await restoreMovieApi(movieToRestore);
      notify.restored('phim');
      setRestoreDialogOpen(false);
      fetchDeletedMovies();
    } catch (error) {
      notify.error(error, 'Không thể khôi phục phim');
    } finally {
      setIsRestoring(false);
    }
  };

  const renderRow = (m: Movie) => (
    <TableRow key={m.id}>
      <TableCell>
        {m.cover_image ? (
          <img src={m.cover_image} alt={m.title} className="h-16 w-12 rounded object-cover" />
        ) : (
          <div className="flex h-16 w-12 items-center justify-center rounded bg-gray-200">
            <ImageIcon className="h-6 w-6 text-gray-400" />
          </div>
        )}
      </TableCell>
      <TableCell className="max-w-[280px] truncate font-medium" title={m.title}>
        {m.title}
      </TableCell>
      <TableCell>
        {m.genres && m.genres.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {m.genres.slice(0, 2).map((genre, position) => (
              <Badge key={position} variant="secondary" className="text-xs">
                {genre}
              </Badge>
            ))}
            {m.genres.length > 2 && (
              <Badge variant="secondary" className="text-xs">
                +{m.genres.length - 2}
              </Badge>
            )}
          </div>
        ) : (
          '-'
        )}
      </TableCell>
      <TableCell>{formatDurationMinutes(m.duration_min) || '-'}</TableCell>
      <TableCell className={ADMIN_COL_CHIP}>
        {m.rating !== null && m.rating !== undefined ? (
          <Badge variant="outline" className="gap-1">
            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
            {m.rating}
          </Badge>
        ) : (
          '-'
        )}
      </TableCell>
      <TableCell>{formatVnDate(m.release_date)}</TableCell>
      <TableCell className="text-gray-600">{m.deleted_by_staff_name || '-'}</TableCell>
      <TableCell>{formatVnDateTime(m.deleted_at)}</TableCell>
      <TableCell className={ADMIN_COL_ACTIONS}>
        <RowActions>
          <RowActionButton
            action="restore"
            disabled={!canRestore}
            label={canRestore ? `Khôi phục phim ${m.title}` : 'Bạn không có quyền khôi phục phim'}
            onClick={() => canRestore && handleRestore(m.id)}
          />
        </RowActions>
      </TableCell>
    </TableRow>
  );

  const renderTable = () => {
    if (isLoading) return <TableSkeleton />;
    if (movies.length === 0) {
      return filterCount > 0 ? (
        <EmptyState title="Không có phim đã xóa khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
      ) : (
        <EmptyState title="Chưa có phim nào bị xóa" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow>
            <TableHead className={ADMIN_TH}>Poster</TableHead>
            <SortableHead label="Tên phim" column="name" {...sortState} />
            <TableHead className={ADMIN_TH}>Thể loại</TableHead>
            <TableHead className={ADMIN_TH}>Thời lượng</TableHead>
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_CHIP}`}>Đánh giá</TableHead>
            <TableHead className={ADMIN_TH}>Ngày phát hành</TableHead>
            <TableHead className={ADMIN_TH}>Xóa bởi</TableHead>
            <SortableHead label="Ngày xóa" column="deleted_at" align={ADMIN_COL_TEXT} {...sortState} />
            <TableHead className={`${ADMIN_TH} ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{movies.map(renderRow)}</TableBody>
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
          title="Phim đã xóa"
          description={loading_count_text(isLoading, total, filterCount > 0 ? `${total} phim khớp bộ lọc` : `Tổng cộng ${total} phim đã xóa`)}
          leading={
            <Button variant="ghost" size="icon" onClick={() => navigate('/movies')} className="rounded-full" title="Quay lại danh sách phim" aria-label="Quay lại danh sách phim">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={<RefreshButton onClick={fetchDeletedMovies} loading={isLoading} />}
        />

        <AdminFilterBar activeCount={filterCount} onClear={clear_filters}>
          <FilterGroup>
            <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên phim" />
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
          totalLabel={loading_count_text(isLoading, total, `${total} phim`)}
          pageSize={pageSize}
          onPageSizeChange={list.setPageSize}
        />
      </div>

      <ConfirmDialog
        open={restoreDialogOpen}
        onOpenChange={setRestoreDialogOpen}
        variant="restore"
        title="Khôi phục phim"
        description="Bạn có chắc chắn muốn khôi phục phim này?"
        busy={isRestoring}
        onConfirm={handleConfirmRestore}
      />
    </AdminLayout>
  );
}
