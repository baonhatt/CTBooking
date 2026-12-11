import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getMoviesAdmin, updateMovieStatus, deleteMovieApi } from '@/lib/api';
import AdminLayout from '@/admin/layouts/AdminLayout';
import MoviesContent from '@/components/admin/content/MoviesContent';
import { useStaffBranchIds } from '@/hooks/useStaffPermission';
import { MovieEditModal } from '@/components/admin/dialogs/MovieEditModal';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { notify } from '@/components/admin/common/notify';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { branch_scope_of, listed_branches_scope, type BranchScope } from '@/lib/branch-scope';

// The filters of the movie list, with their "show everything" value. They live in the address bar.
export const MOVIE_FILTER_DEFAULTS = {
  q: '',
  // Branch id as text; '' = every branch (of mine, for branch staff: the server limits the rows)
  branch: '',
  // '' / 'active' / 'inactive'
  status: '',
  // '' / 'none' (no package sells the movie) / 'some'
  packages: '',
  // Column title clicked last; '' = last updated first
  sort: '',
  dir: 'desc'
};
export type MovieFilters = typeof MOVIE_FILTER_DEFAULTS;

// One row of the API list, in the shape the table uses
const map_movie_row = (movie: any) => ({
  id: String(movie.id),
  title: movie.title,
  duration: movie?.duration_min ? `${Number(movie.duration_min)}` : '',
  genres: Array.isArray(movie.genres) ? movie.genres : [],
  posterUrl: movie.cover_image || '',
  release_date: movie.release_date ? new Date(movie.release_date).toISOString() : null,
  updated_at: movie.updated_at ? new Date(movie.updated_at).toISOString() : null,
  rating: movie.rating ?? null,
  is_active: Boolean(movie.is_active),
  // "Gói đang bán" column
  package_count: Number(movie.package_count ?? 0),
  ...branch_scope_of(movie)
});

export default function MoviesPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const staffBranchIds = useStaffBranchIds();
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const [activeTab, setActiveTab] = useState('movies');

  const list = useListFilters({ key: 'movies', defaults: MOVIE_FILTER_DEFAULTS, remember: ['branch', 'status', 'packages', 'sort', 'dir'] });
  const { filters, page, pageSize, setFilter } = list;
  const branchOptions = useBranchOptions();

  const [movies, setMovies] = useState<any[]>([]);
  const [totalMovies, setTotalMovies] = useState(0);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>({});
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [movieToDelete, setMovieToDelete] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // A remembered branch the staff member no longer has would show an empty list with a select that looks unset
  useEffect(() => {
    if (branchOptions.loading || branchOptions.failed || !filters.branch) return;
    if (!branchOptions.branches.some((branch) => String(branch.id) === filters.branch)) setFilter('branch', '');
  }, [branchOptions.loading, branchOptions.failed, branchOptions.branches, filters.branch, setFilter]);

  const loadMovies = useCallback(async () => {
    setIsLoading(true);
    try {
      const { items, total } = await getMoviesAdmin({
        page,
        pageSize,
        q: filters.q,
        sort: (filters.sort || 'updated_at') as any,
        dir: filters.dir === 'asc' ? 'asc' : 'desc',
        status: filters.status === 'active' || filters.status === 'inactive' ? filters.status : 'all',
        packages: filters.packages === 'none' || filters.packages === 'some' ? filters.packages : 'all',
        branch_id: filters.branch ? Number(filters.branch) : null
      });
      setMovies(items.map(map_movie_row));
      setTotalMovies(Number(total || 0));
    } catch (error: any) {
      notify.error(error, 'Không tải được danh sách phim');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    loadMovies();
  }, [loadMovies]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(totalMovies / pageSize)), [totalMovies, pageSize]);

  const handleOpenEdit = (_type: 'movie', data: any) => {
    setEditData(data);
    setIsDetailsOpen(false);
    setIsEditOpen(true);
  };

  const handleOpenCreate = () => {
    // The branch being viewed, else the staff member's own branches, else (Super Admin) every branch
    const defaultScope: BranchScope = filters.branch
      ? { all_branches: false, branch_ids: [Number(filters.branch)] }
      : staffBranchIds && staffBranchIds.length > 0
        ? { all_branches: false, branch_ids: [...staffBranchIds] }
        : staff?.isSuperAdmin
          ? listed_branches_scope(branchOptions.branches)
          : { all_branches: false, branch_ids: [] };

    setEditData({
      id: '',
      title: '',
      genres: [],
      duration: '',
      posterUrl: '',
      status: 'active',
      price: 0,
      ...defaultScope
    });
    setIsEditOpen(true);
  };

  // The list reloads after the change, so a "Đang hoạt động" filter drops the movie that was just turned off
  const handleToggleStatus = async (id: string | number, currentStatus: boolean) => {
    try {
      const newStatus = !currentStatus;
      const response = await updateMovieStatus(Number(id), newStatus);
      if (response.status == 'success') notify.success(newStatus ? 'Đã kích hoạt phim' : 'Đã ngừng hoạt động phim', response.message);
      else notify.error(response.message || 'Cập nhật trạng thái thất bại');
      loadMovies();
    } catch (e: any) {
      notify.error(e);
    }
  };

  const handleDelete = (id: number) => {
    setMovieToDelete(id);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!movieToDelete) return;
    setIsDeleting(true);
    try {
      await deleteMovieApi(movieToDelete);
      notify.deleted('phim');
      setDeleteDialogOpen(false);
      loadMovies();
    } catch (e: any) {
      notify.error(e);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  return (
    <AdminLayout
      active={activeTab as any}
      setActive={setActiveTab as any}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
    >
      <MoviesContent
        data={movies}
        total={totalMovies}
        totalPages={totalPages}
        list={list}
        branchOptions={branchOptions}
        onToggleStatus={handleToggleStatus}
        onEdit={handleOpenEdit}
        onCreate={handleOpenCreate}
        onRefresh={loadMovies}
        isLoading={isLoading}
        isDetailsOpen={isDetailsOpen}
        setIsDetailsOpen={setIsDetailsOpen}
        selectedMovieId={selectedMovieId}
        setSelectedMovieId={setSelectedMovieId}
        onDelete={handleDelete}
      />
      <MovieEditModal
        isEditOpen={isEditOpen}
        setIsEditOpen={setIsEditOpen}
        editData={editData}
        setEditData={setEditData}
        branchesProp={branchOptions.branches}
        onRefresh={loadMovies}
      />
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => !isDeleting && setDeleteDialogOpen(open)}
        variant="danger"
        title="Xác nhận xóa phim"
        description="Bạn có chắc chắn muốn xóa phim này? Phim sẽ được chuyển vào danh sách phim đã xóa."
        busy={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </AdminLayout>
  );
}
