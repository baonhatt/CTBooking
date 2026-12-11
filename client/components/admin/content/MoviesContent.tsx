import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { BranchIdsBadge } from '@/components/admin/BranchIdsBadge';
import { short_branch_name } from '@/components/admin/BranchTag';
import { Switch } from '@/components/ui/switch';
import {
  Pencil,
  Clock,
  Star,
  FilterX,
  Plus,
  History,
  Trash2,
  FileText,
  Image,
  Calendar,
  Ticket,
  AlertCircle
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { vi } from 'date-fns/locale';
import { getMovieById } from '@/lib/api';
import { activeStatusLabel, formatVnd, formatVnDate, formatVnDateTime } from '@/lib/format';
import { AdminDialog } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton, InlineLoading } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, type BranchOption } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import type { MovieFilters } from '@/pages/admin/Movies';
import {
  ADMIN_BTN_PRIMARY,
  ADMIN_BTN_OUTLINE,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TH,
  ADMIN_TEXT,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { optimizeCloudinaryUrl } from '@/lib/utils';
import { formatDurationMinutes } from '@shared/duration';

import { useStaffPermissions, useIsSuperAdmin, useStaffBranchIds } from '@/hooks/useStaffPermission';
import { branch_scope_of } from '@/lib/branch-scope';

interface MovieData {
  id: string | number;
  title: string;
  duration: string;
  genres: string[];
  posterUrl: string;
  release_date: string | null;
  rating: number | null;
  updated_at: string;
  is_active?: boolean;
  cover_image?: string;
  created_by_staff_name?: string;
  updated_by_staff_name?: string;
  all_branches?: boolean;
  branch_ids?: number[];
  /** How many active packages sell this movie (same rule as the detail's package list) */
  package_count?: number;
}

/** One branch of the movie and the packages that sell it there (detail dialog) */
type BranchPackages = { branch_id: number; label: string; packages: any[] };

// The movie's packages grouped by the movie's branches, in the branch list order. A package for several branches is
// listed under each of them; a branch with no package still shows, so staff see it sells nothing there yet.
function packages_by_branch(movie: any, branches: { id: number; name: string }[]): BranchPackages[] {
  const movie_scope = branch_scope_of(movie);
  const packages: any[] = Array.isArray(movie?.applicable_packages) ? movie.applicable_packages : [];
  const movie_branches = movie_scope.all_branches
    ? branches
    : branches.filter((branch) => movie_scope.branch_ids.includes(Number(branch.id)));
  return movie_branches.map((branch) => {
    const region = branch.name.includes('|') ? branch.name.split('|')[0].trim() : '';
    return {
      branch_id: Number(branch.id),
      label: region ? `${region} · ${short_branch_name(branch.name)}` : short_branch_name(branch.name),
      packages: packages.filter((pkg) => {
        const scope = branch_scope_of(pkg);
        return scope.all_branches || scope.branch_ids.includes(Number(branch.id));
      })
    };
  });
}

// ==== FILTER CHOICES ====
const STATUS_OPTIONS = [
  { value: '', label: 'Mọi trạng thái' },
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'inactive', label: 'Ngừng hoạt động' }
];

const PACKAGE_OPTIONS = [
  { value: '', label: 'Mọi tình trạng gói' },
  { value: 'none', label: 'Chưa có gói đang bán' },
  { value: 'some', label: 'Có gói đang bán' }
];

// The first click on a number or date column shows the largest / newest first
const SORT_FIRST_DIR: Record<string, SortDir> = {
  title: 'asc',
  rating: 'desc',
  release_date: 'desc',
  updated_at: 'desc'
};

// Shown on the row buttons and switch of a movie a branch staff member may not change
const MOVIE_LOCKED_TEXT =
  'Chỉ siêu quản trị sửa được phim này (phim dùng cho tất cả chi nhánh, chưa gắn chi nhánh, hoặc có chi nhánh bạn không phụ trách)';

interface Props {
  data: MovieData[];
  // The real number of movies matching the filters (every page)
  total: number;
  totalPages: number;
  // Filters, page and page size, kept in the address bar
  list: ListFilters<MovieFilters>;
  branchOptions: { branches: BranchOption[]; loading: boolean; failed: boolean };
  onToggleStatus: (id: string | number, currentStatus: boolean) => void;
  onEdit: (type: 'movie', data: any) => void;
  onCreate: () => void;
  onRefresh: () => void;
  isLoading?: boolean;
  isDetailsOpen: boolean;
  setIsDetailsOpen: (v: boolean) => void;
  selectedMovieId: number | null;
  setSelectedMovieId: (id: number | null) => void;
  onDelete?: (id: number) => void;
}

export default function MoviesContent({
  data,
  total,
  totalPages,
  list,
  branchOptions,
  onToggleStatus,
  onEdit,
  onCreate,
  onRefresh,
  isLoading = false,
  isDetailsOpen = false,
  setIsDetailsOpen = () => {},
  selectedMovieId = null,
  setSelectedMovieId = () => {},
  onDelete
}: Props) {
  const navigate = useNavigate();
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();
  const staffBranchIds = useStaffBranchIds();
  const branches = branchOptions.branches;
  const { filters, setFilter, setFilters } = list;

  const canModifyMovie = (movie: any) => {
    if (isSuperAdmin) return true;
    if (!staffBranchIds.length) return false;
    const scope = branch_scope_of(movie);
    if (scope.all_branches) return false; // Global records cannot be modified by branch staff
    if (scope.branch_ids.length === 0) return false;
    return scope.branch_ids.every((id: number) => staffBranchIds.includes(id));
  };

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  const [movieDetails, setMovieDetails] = useState<any>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  // Bumped by the retry button to load the detail again
  const [detailsReloadKey, setDetailsReloadKey] = useState(0);
  // The movie whose active switch was clicked, waiting for the user to confirm
  const [statusTarget, setStatusTarget] = useState<{ movie: MovieData; isActive: boolean } | null>(null);

  const openEditFromDetails = () => {
    if (!movieDetails) return;
    onEdit('movie', {
      id: movieDetails.id,
      title: movieDetails.title,
      description: movieDetails.description,
      genres: movieDetails.genres,
      rating: movieDetails.rating,
      duration: movieDetails.duration_min,
      posterUrl: movieDetails.cover_image,
      is_active: movieDetails.is_active,
      release_date: movieDetails.release_date,
      // Without the branches the form would save this movie with the wrong branches
      ...branch_scope_of(movieDetails)
    });
  };

  useEffect(() => {
    if (isDetailsOpen && selectedMovieId) {
      (async () => {
        try {
          setIsLoadingDetails(true);
          setDetailsError('');
          const details = await getMovieById(selectedMovieId);
          setMovieDetails(details);
        } catch (err: any) {
          console.error('Lỗi load chi tiết:', err);
          setMovieDetails(null);
          setDetailsError(err?.message || 'Không tải được chi tiết phim');
        } finally {
          setIsLoadingDetails(false);
        }
      })();
    } else {
      setMovieDetails(null);
      setDetailsError('');
    }
  }, [isDetailsOpen, selectedMovieId, detailsReloadKey]);

  // FILTERS. Sorting is not a filter: "Bỏ lọc" keeps it
  const filterValues = [filters.q, filters.branch, filters.status, filters.packages];
  const filterCount = filterValues.filter(Boolean).length;
  const isFiltered = filterCount > 0;
  const clear_filters = () => setFilters({ q: '', branch: '', status: '', packages: '' });

  const sort_by = (column: string) => {
    const current = { sort: filters.sort || 'updated_at', dir: (filters.dir as SortDir) || 'desc' };
    const next = next_sort(current, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort === 'updated_at' && next.dir === 'desc' ? '' : next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort || 'updated_at', dir: (filters.dir as SortDir) || 'desc', onSort: sort_by };

  // PAGE BUTTONS: Làm mới, Phim đã xóa, Thêm phim
  const renderPageActions = () => (
    <>
      <RefreshButton onClick={onRefresh} loading={isLoading} />
      {hasPermission('movies', 'view_deleted') && (
        <Link to="/deleted/movies" className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}>
          <Trash2 className="h-4 w-4" />
          Phim đã xóa
        </Link>
      )}
      {hasPermission('movies', 'create') && (
        <Button onClick={onCreate} className={`${ADMIN_BTN_PRIMARY} gap-2`}>
          <Plus className="h-4 w-4" /> Thêm phim
        </Button>
      )}
    </>
  );

  // TOOLBAR: search | branch, status, packages (each group stays on one line when the bar wraps)
  const renderToolbar = () => (
    <AdminFilterBar
      summary={isFiltered ? loading_count_text(isLoading, total, `${total} kết quả`) : undefined}
      activeCount={filterCount}
      onClear={clear_filters}
    >
      <FilterGroup>
        <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên phim" />
      </FilterGroup>
      <FilterGroup>
        <BranchFilterSelect
          value={filters.branch}
          onChange={(value) => setFilter('branch', value)}
          branches={branches}
          loading={branchOptions.loading}
          failed={branchOptions.failed}
        />
        <FilterSelect
          label="Trạng thái"
          value={filters.status}
          onChange={(value) => setFilter('status', value)}
          options={STATUS_OPTIONS}
          widthClass="w-40"
        />
        <FilterSelect
          label="Gói đang bán"
          value={filters.packages}
          onChange={(value) => setFilter('packages', value)}
          options={PACKAGE_OPTIONS}
          widthClass="w-40"
        />
      </FilterGroup>
    </AdminFilterBar>
  );

  // STATUS CELL: the switch for those who may turn the movie on or off, otherwise the label (never both)
  const renderStatusCell = (movie: MovieData, isActive: boolean, canEditThisMovie: boolean) => {
    if (hasPermission('movies', 'toggle_status') && canEditThisMovie) {
      return (
        <Switch
          checked={isActive}
          onCheckedChange={() => setStatusTarget({ movie, isActive })}
          aria-label={`${isActive ? 'Đang hoạt động' : 'Ngừng hoạt động'}: đổi trạng thái phim ${movie.title}`}
          title={isActive ? 'Đang hoạt động, bấm để ngừng' : 'Ngừng hoạt động, bấm để kích hoạt'}
          className="cursor-pointer border-2 border-transparent transition-all"
          style={{ opacity: 1, backgroundColor: isActive ? '#10b981' : '#d1d5db', boxShadow: 'none' }}
        />
      );
    }
    const reason = hasPermission('movies', 'toggle_status') ? MOVIE_LOCKED_TEXT : 'Bạn không có quyền đổi trạng thái phim';
    return (
      <span title={reason}>
        <StatusBadge status={isActive ? 'active' : 'inactive'} />
      </span>
    );
  };

  // ROW BUTTONS: always shown; locked with the reason when the staff member may not use them
  const renderRowActions = (movie: MovieData, canEditThisMovie: boolean) => {
    const canEdit = hasPermission('movies', 'edit');
    const canDelete = Boolean(onDelete) && hasPermission('movies', 'delete');
    return (
      <RowActions>
        <RowActionButton
          action="view"
          label={`Xem chi tiết phim ${movie.title}`}
          onClick={() => {
            // Loading from the first frame, so the dialog body is never blank before the spinner
            setIsLoadingDetails(true);
            setSelectedMovieId(Number(movie.id));
            setIsDetailsOpen(true);
          }}
        />
        <RowActionButton
          action="edit"
          disabled={!canEdit || !canEditThisMovie}
          label={!canEdit ? 'Bạn không có quyền sửa phim' : canEditThisMovie ? `Chỉnh sửa phim ${movie.title}` : MOVIE_LOCKED_TEXT}
          onClick={() => canEdit && canEditThisMovie && onEdit('movie', movie)}
        />
        <RowActionButton
          action="delete"
          disabled={!canDelete || !canEditThisMovie}
          label={!canDelete ? 'Bạn không có quyền xóa phim' : canEditThisMovie ? `Xóa phim ${movie.title}` : MOVIE_LOCKED_TEXT}
          onClick={() => canDelete && canEditThisMovie && onDelete?.(Number(movie.id))}
        />
      </RowActions>
    );
  };

  const renderMovieRow = (movie: MovieData) => {
    const isActive = Boolean(movie.is_active);
    const canEditThisMovie = canModifyMovie(movie);
    return (
      <TableRow key={movie.id} className="group h-[52px] border-b border-slate-200 transition-colors hover:bg-slate-50">
        <TableCell className={ADMIN_COL_TEXT}>
          <div className="flex items-center gap-3 py-2">
            <div className="relative shrink-0 transition-transform group-hover:scale-105">
              <img
                src={optimizeCloudinaryUrl(movie.posterUrl, 200) || 'https://placehold.co/400x600?text=No+Poster'}
                loading="lazy"
                className="h-16 w-12 rounded-lg border border-slate-100 object-cover shadow-sm"
                alt=""
              />
            </div>
            <div className="flex min-w-0 max-w-[260px] flex-col gap-0.5">
              <h4 className="line-clamp-2 font-bold leading-tight text-slate-900" title={movie.title}>
                {movie.title}
              </h4>
              <p className="line-clamp-1 text-[11px] text-slate-500" title={movie.genres.join(' • ')}>
                {movie.genres.length > 0 ? movie.genres.join(' • ') : '-'}
              </p>
              {/* Same wording as the customer site ("8 phút 22 giây"); too long for a badge on the poster */}
              {formatDurationMinutes(movie.duration) && (
                <p className="flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-600">
                  <Clock size={10} className="text-slate-400" /> {formatDurationMinutes(movie.duration)}
                </p>
              )}
            </div>
          </div>
        </TableCell>
        <TableCell className={ADMIN_COL_CHIP}>
          <div className="inline-flex items-center gap-1 rounded-md border border-yellow-100 bg-yellow-50 px-2 py-0.5">
            <Star size={10} className="fill-yellow-500 text-yellow-500" />
            {/* A blank rating is shown as "-", not as 0 */}
            <span className="text-xs font-black text-yellow-700">
              {movie.rating === null || movie.rating === undefined ? '-' : movie.rating}
            </span>
          </div>
        </TableCell>
        <TableCell className={`text-xs text-slate-600 ${ADMIN_COL_TEXT}`}>{formatVnDate(movie.release_date)}</TableCell>
        <TableCell className={`hidden 2xl:table-cell ${ADMIN_COL_TEXT}`}>
          <div className="flex flex-col text-[11px]">
            <span className="flex items-center gap-1 font-medium text-slate-600">
              <History size={10} className="text-slate-400" />
              {formatVnDateTime(movie.updated_at)}
            </span>
            <span className="cursor-help italic text-slate-400" title={formatVnDateTime(movie.updated_at)}>
              {movie.updated_at ? formatDistanceToNow(new Date(movie.updated_at), { addSuffix: true, locale: vi }) : ''}
            </span>
          </div>
        </TableCell>
        <TableCell className={ADMIN_COL_TEXT}>
          <BranchIdsBadge all_branches={movie.all_branches} branch_ids={movie.branch_ids} branches={branches} />
        </TableCell>
        {/* A count, so it sits on the right. No package sells it: customers cannot buy a ticket for this movie yet */}
        <TableCell className={`text-xs ${ADMIN_COL_NUM}`}>
          {movie.package_count ? (
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Ticket size={12} className="text-slate-400" />
              {movie.package_count} gói
            </span>
          ) : (
            <span className="font-medium text-amber-600">Chưa có gói</span>
          )}
        </TableCell>
        <TableCell className={ADMIN_COL_CHIP}>{renderStatusCell(movie, isActive, canEditThisMovie)}</TableCell>
        <TableCell className={`pr-6 ${ADMIN_COL_ACTIONS}`}>{renderRowActions(movie, canEditThisMovie)}</TableCell>
      </TableRow>
    );
  };

  const renderTable = () => {
    if (isLoading) return <TableSkeleton rows={5} />;
    if (data.length === 0) {
      return isFiltered ? (
        <EmptyState
          icon={<FilterX className="h-6 w-6" />}
          title="Không có phim khớp bộ lọc"
          action={<ClearFiltersButton onClick={clear_filters} />}
        />
      ) : (
        <EmptyState title="Chưa có phim nào" />
      );
    }
    return (
      <Table>
        <TableHeader className={ADMIN_TABLE_HEAD}>
          <TableRow className="border-none hover:bg-transparent">
            <SortableHead label="Phim & thể loại" column="title" {...sortState} />
            <SortableHead label="Đánh giá" column="rating" align={ADMIN_COL_CHIP} {...sortState} />
            <SortableHead label="Ngày phát hành" column="release_date" {...sortState} />
            {/* Low priority: hidden below 2xl so the action column always fits next to the open sidebar */}
            <SortableHead label="Cập nhật" column="updated_at" className="hidden 2xl:table-cell" {...sortState} />
            <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_TEXT}`}>Chi nhánh</TableHead>
            <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_NUM}`} title="Số gói vé đang bán phim này">
              Gói đang bán
            </TableHead>
            <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
            <TableHead className={`${ADMIN_TH} py-3 pr-6 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{data.map(renderMovieRow)}</TableBody>
      </Table>
    );
  };

  return (
    <div className="space-y-4 font-sans">
      <PageHeader
        title="Danh sách phim"
        description={loading_count_text(isLoading, total, isFiltered ? `${total} phim khớp bộ lọc` : `Tổng cộng ${total} phim`)}
        actions={renderPageActions()}
      />

      {renderToolbar()}

      {/* TABLE */}
      <div className={`${ADMIN_CARD} overflow-hidden font-sans`}>{renderTable()}</div>

      {/* PAGINATION */}
      <AdminPagination
        page={list.page}
        totalPages={totalPages}
        onPageChange={list.setPage}
        totalLabel={loading_count_text(isLoading, total, `${total} phim`)}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />

      {/* STATUS CONFIRM */}
      <ConfirmDialog
        open={!!statusTarget}
        onOpenChange={(open) => !open && setStatusTarget(null)}
        variant={statusTarget?.isActive ? 'warning' : 'info'}
        title="Xác nhận thay đổi trạng thái"
        description={
          statusTarget?.isActive ? (
            <span>
              Bạn có muốn <strong>ngừng hoạt động</strong> phim này không?
              <br />
              Khách sẽ không thấy phim này trên website.
            </span>
          ) : (
            <span>
              Bạn có muốn <strong>kích hoạt</strong> phim này không?
              <br />
              Khách sẽ thấy phim này trên website.
            </span>
          )
        }
        confirmText={statusTarget?.isActive ? 'Ngừng hoạt động' : 'Kích hoạt'}
        onConfirm={() => {
          if (statusTarget) onToggleStatus(statusTarget.movie.id, statusTarget.isActive);
          setStatusTarget(null);
        }}
      />

      {/* MODAL CHI TIẾT */}
      <AdminDialog
        open={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        mode="view"
        // Wide enough for the figures beside the title and two roomy columns: the detail fits a 1440x900 screen
        size="xl"
        title="Chi tiết phim"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setIsDetailsOpen(false)} className={ADMIN_BTN_OUTLINE}>
              {ADMIN_TEXT.close}
            </Button>
            {movieDetails && hasPermission('movies', 'edit') && canModifyMovie(movieDetails) && (
              <Button type="button" onClick={openEditFromDetails} className={`${ADMIN_BTN_PRIMARY} gap-2`}>
                <Pencil className="h-4 w-4" /> {ADMIN_TEXT.edit}
              </Button>
            )}
          </>
        }
      >
        {isLoadingDetails ? (
          <InlineLoading />
        ) : detailsError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <AlertCircle className="h-8 w-8 text-red-500" />
            <p className="text-sm font-semibold text-slate-700">Không tải được chi tiết phim</p>
            <p className="text-xs text-slate-500">{detailsError}</p>
            <Button onClick={() => setDetailsReloadKey((key) => key + 1)} className={`${ADMIN_BTN_PRIMARY} mt-2`}>
              Thử lại
            </Button>
          </div>
        ) : movieDetails ? (
          <div className="space-y-4">
            {/* Poster, title and genres, with the four figures on the same row from 1024px wide */}
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-4">
                <div className="rounded border border-gray-200 bg-gray-100 p-1">
                  <img
                    src={optimizeCloudinaryUrl(movieDetails.cover_image, 400)}
                    className="h-14 w-10 rounded object-cover"
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = 'https://placehold.co/80x112?text=No+Image';
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold leading-tight tracking-tight text-gray-900">{movieDetails.title}</h2>
                  {/* THỂ LOẠI: Hiển thị rõ ràng dạng Tag - max 4 tags */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {Array.isArray(movieDetails.genres) && movieDetails.genres.length > 0 ? (
                      <>
                        {movieDetails.genres.slice(0, 4).map((genre: string) => (
                          <span
                            key={genre}
                            className="rounded border border-gray-200 bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600"
                          >
                            {genre}
                          </span>
                        ))}
                        {movieDetails.genres.length > 4 && (
                          <span className="rounded border border-gray-300 bg-gray-200 px-2 py-0.5 text-[11px] font-medium text-gray-500">
                            +{movieDetails.genres.length - 4} thể loại khác
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] italic text-gray-500">Chưa có thể loại</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Stats Row - 4 cards, each as wide as its figure (one line, e.g. "Ngừng hoạt động"); the title takes the rest */}
              <div className="flex flex-wrap gap-3 lg:shrink-0 lg:flex-nowrap">
                {[
                  {
                    label: 'Đánh giá',
                    val:
                      movieDetails.rating === null || movieDetails.rating === undefined ? '-' : `${movieDetails.rating}/10`,
                    icon: <Star size={12} />,
                    color: 'text-blue-600'
                  },
                  {
                    label: 'Trạng thái',
                    val: activeStatusLabel(movieDetails.is_active),
                    color: movieDetails.is_active === true ? 'text-emerald-600' : 'text-slate-400'
                  },
                  {
                    label: 'Thời lượng',
                    val: formatDurationMinutes(movieDetails.duration_min) || '-',
                    icon: <Clock size={12} />,
                    color: 'text-slate-700'
                  },
                  {
                    label: 'Ngày phát hành',
                    val: formatVnDate(movieDetails.release_date),
                    icon: <Calendar size={12} />,
                    color: 'text-slate-700'
                  }
                ].map((stat) => (
                  <div key={stat.label} className="min-w-[120px] flex-1 rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:flex-none">
                    <div className="mb-1 flex items-center gap-1.5">
                      <span className="text-slate-400">{stat.icon}</span>
                      <p className="text-[11px] font-black uppercase text-slate-400">{stat.label}</p>
                    </div>
                    <p className={`text-lg font-bold lg:whitespace-nowrap ${stat.color || 'text-slate-700'}`}>{stat.val}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* System info | ticket packages, two equal columns (stacked on a phone). Packages are secondary: grouped by
                branch in small rows, with their own scroll when the list is long */}
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Left: system info, then the description. The package list on the right is the tall one, so the
                  description sits here instead of on a row of its own (the detail fits a 1440x900 screen) */}
              <div className="flex flex-col gap-4">
                {/* Release date is in the stat cards above, so it is not repeated here */}
                <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Thông tin thêm</h3>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
                    <dt className="text-slate-500">Thêm lúc</dt>
                    <dd className="text-right text-slate-700">{formatVnDateTime(movieDetails.created_at)}</dd>
                    <dt className="text-slate-500">Người thêm</dt>
                    <dd className="text-right font-medium text-slate-700">{movieDetails.created_by_staff_name || '-'}</dd>
                    <dt className="text-slate-500">Sửa lần cuối</dt>
                    <dd className="text-right text-slate-700">{formatVnDateTime(movieDetails.updated_at)}</dd>
                    <dt className="text-slate-500">Người sửa cuối</dt>
                    <dd className="text-right font-medium text-slate-700">{movieDetails.updated_by_staff_name || '-'}</dd>
                    {movieDetails.deleted_at && (
                      <>
                        <dt className="text-slate-500">Đã xóa lúc</dt>
                        <dd className="text-right text-red-600">{formatVnDateTime(movieDetails.deleted_at)}</dd>
                      </>
                    )}
                  </dl>
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <p className="mb-2 text-sm text-slate-500">Chi nhánh chiếu</p>
                    <BranchIdsBadge
                      all_branches={movieDetails.all_branches}
                      branch_ids={movieDetails.branch_ids}
                      branches={branches}
                    />
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-200 bg-slate-50 px-4 py-2">
                    <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-slate-500">
                      <FileText size={14} className="text-blue-500" /> Mô tả phim
                    </h3>
                  </div>
                  <div className="line-clamp-6 min-h-[80px] p-5 text-[13px] leading-relaxed text-slate-600">
                    {movieDetails.description || 'Chưa có mô tả nội dung cho phim này.'}
                  </div>
                </section>
              </div>

              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
                  <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-tight text-slate-600">
                    <Ticket size={14} className="text-indigo-500" /> Gói vé áp dụng
                    {Array.isArray(movieDetails.applicable_packages) && movieDetails.applicable_packages.length > 0 && (
                      <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-semibold text-slate-600">
                        {movieDetails.applicable_packages.length}
                      </span>
                    )}
                  </h3>
                  {/* Packages are managed on the ticket packages screen: it opens filtered on this movie */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] text-blue-600 hover:bg-blue-50"
                    onClick={() => navigate(`/tickets?movie=${movieDetails.id}`)}
                  >
                    Sửa ở trang Gói vé
                  </Button>
                </div>
                {Array.isArray(movieDetails.applicable_packages) && movieDetails.applicable_packages.length > 0 ? (
                  <div className="max-h-[300px] overflow-y-auto">
                    {packages_by_branch(movieDetails, branches).map((group) => (
                      <div key={group.branch_id} className="border-b border-slate-100 last:border-b-0">
                        <div className="sticky top-0 flex items-center justify-between bg-white px-4 pb-1 pt-2.5">
                          <span className="text-xs font-semibold text-slate-700">{group.label}</span>
                          <span className="text-[11px] text-slate-400">{group.packages.length} gói</span>
                        </div>
                        {group.packages.length > 0 ? (
                          <ul className="pb-2">
                            {group.packages.map((pkg: any) => (
                              <li key={pkg.id} className="flex items-baseline justify-between gap-3 px-4 py-1 text-xs">
                                <span className="min-w-0 truncate text-slate-600" title={pkg.name}>
                                  {pkg.name}
                                </span>
                                <span className="shrink-0 tabular-nums font-medium text-slate-800">{formatVnd(pkg.price)}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="px-4 pb-2.5 text-xs italic text-slate-400">Chưa có gói nào ở chi nhánh này</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="px-4 py-3 text-xs italic text-slate-400">Chưa có gói vé nào áp dụng cho phim này</p>
                )}
              </section>
            </div>

            {/* Gallery: the extra images of the movie. Only when it has some: the form cannot add them yet (see the note
                below), so an always-empty box only pushed the detail past a 1440x900 screen */}
            {Array.isArray(movieDetails.detail_images) && movieDetails.detail_images.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2">
                  <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-slate-500">
                    {/* TẠM BỎ QUA NHIỀU ẢNH (20261110): hiện mỗi phim chỉ dùng 1 poster (cover_image). Ảnh chi tiết (detail_images) chưa dùng: website khách không hiển thị và form sửa chưa có chỗ thêm/xóa ảnh này. Khi cần thư viện ảnh phim: thêm upload nhiều ảnh vào form sửa (MovieEditModal), hiển thị ở website khách, rồi bỏ ghi chú này. */}
                    <Image size={14} className="text-blue-500" /> Hình ảnh chi tiết
                  </h3>
                </div>
                <div className="flex flex-wrap gap-3 p-4">
                  {movieDetails.detail_images.map((imageUrl: string, index: number) => (
                    <a key={`${imageUrl}-${index}`} href={imageUrl} target="_blank" rel="noreferrer">
                      <img
                        src={optimizeCloudinaryUrl(imageUrl, 300)}
                        alt={`Hình chi tiết ${index + 1}`}
                        loading="lazy"
                        className="h-20 w-32 rounded-lg border border-slate-200 object-cover"
                      />
                    </a>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : null}
      </AdminDialog>
    </div>
  );
}
