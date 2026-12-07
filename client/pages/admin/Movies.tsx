import React, { useEffect, useMemo, useState } from 'react';
import { getMoviesAdmin, updateMovieStatus, getAdminBranchOptions, deleteMovieApi } from '@/lib/api';
import AdminLayout from '@/admin/layouts/AdminLayout';
import MoviesContent from '@/components/admin/content/MoviesContent';
import { useStaffPermission, useStaffBranchIds } from '@/hooks/useStaffPermission';
import { MovieEditModal } from '@/components/admin/dialogs/MovieEditModal';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { notify } from '@/components/admin/common/notify';
import { branch_scope_of, listed_branches_scope, type BranchScope } from '@/lib/branch-scope';

export default function MoviesPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const staffBranchIds = useStaffBranchIds();
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const [activeTab, setActiveTab] = useState('movies');

  const getInitialFilters = () => {
    try {
      const raw = localStorage.getItem('admin_movies_filters');
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  };

  const initialFilters = getInitialFilters();

  const [moviesLocal, setMoviesLocal] = useState<any[]>([]);
  const [movieStatus, setMovieStatus] = useState<Record<string, 'active' | 'inactive'>>({});
  const [totalMovies, setTotalMovies] = useState(0);
  const [moviesPage, setMoviesPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState<string>(initialFilters.searchQuery ?? '');
  const [sortKey, setSortKey] = useState<'updated_at' | 'release_date' | 'title' | 'rating'>(
    initialFilters.sortKey ?? 'updated_at'
  );
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialFilters.sortDir ?? 'desc');
  const [selectedBranchId, setSelectedBranchId] = useState<number | 'all' | null>(() => {
    if (initialFilters.branchId !== undefined) return initialFilters.branchId;
    if (staff?.isSuperAdmin) return 'all';
    return null;
  });
  const canViewBranches = useStaffPermission('branches', 'view');
  const [branches, setBranches] = useState<any[]>([]);
  const pageSize = 10;
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editType, setEditType] = useState<'movie' | null>(null);
  const [editData, setEditData] = useState<any>({});
  const [isLoading, setIsLoading] = useState(false);
  const [showActiveOnly, setShowActiveOnly] = useState<boolean>(initialFilters.showActiveOnly ?? false);

  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [movieToDelete, setMovieToDelete] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Load branches accessible by staff (always, not just canViewBranches)
  useEffect(() => {
    (async () => {
      try {
        const { items } = await getAdminBranchOptions({ includeInactive: true });
        setBranches(items || []);

        // If not superadmin, auto-select first branch when no valid branch is set
        if (!staff?.isSuperAdmin && items && items.length > 0) {
          const hasValidSelection =
            selectedBranchId !== null &&
            selectedBranchId !== 'all' &&
            items.some((b: any) => b.id === selectedBranchId);
          if (!hasValidSelection) {
            setSelectedBranchId(items[0].id);
          }
        }
      } catch (error) {
        console.error('Error loading branches:', error);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff]);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      const { items, total } = await getMoviesAdmin({
        page: moviesPage,
        pageSize,
        q: searchQuery,
        sort: sortKey,
        dir: sortDir,
        status: showActiveOnly ? 'active' : 'all',
        branch_id: selectedBranchId
      });
      const mapped = items.map((m: any) => ({
        id: String(m.id),
        title: m.title,
        year: new Date(m.release_date || Date.now()).getFullYear(),
        duration: m?.duration_min ? `${Number(m.duration_min)}` : '',
        genres: Array.isArray(m.genres) ? m.genres : [],
        posterUrl: m.cover_image || '',
        release_date: m.release_date ? new Date(m.release_date).toISOString() : null,
        updated_at: m.updated_at ? new Date(m.updated_at).toISOString() : null,
        rating: m.rating ?? null,
        is_active: m.is_active,
        // "Gói đang bán" column
        package_count: Number(m.package_count ?? 0),
        ...branch_scope_of(m)
      }));
      setMoviesLocal(mapped);
      setTotalMovies(total);
      setMovieStatus((prev) => ({
        ...prev,
        ...Object.fromEntries(items.map((m: any) => [String(m.id), m.is_active ? 'active' : 'inactive']))
      }));
      setIsLoading(false);
    })();
    try {
      const state = { searchQuery, sortKey, sortDir, showActiveOnly, branchId: selectedBranchId };
      localStorage.setItem('admin_movies_filters', JSON.stringify(state));
    } catch {}
  }, [moviesPage, pageSize, searchQuery, sortKey, sortDir, showActiveOnly, selectedBranchId]);

  const moviesTotalPages = useMemo(() => Math.max(1, Math.ceil(totalMovies / pageSize)), [totalMovies]);
  const filteredMovies = useMemo(
    () => (showActiveOnly ? moviesLocal.filter((m) => (movieStatus[m.id] || 'active') === 'active') : moviesLocal),
    [showActiveOnly, moviesLocal, movieStatus]
  );
  // The server already filters "đang chiếu" and counts every page; only movies hidden here since the last load
  // (still in the list, now inactive) are taken off its total
  const displayTotal = useMemo(
    () => Math.max(0, totalMovies - (moviesLocal.length - filteredMovies.length)),
    [moviesLocal, filteredMovies, totalMovies]
  );



  const handleOpenEdit = (_type: 'movie', data: any) => {
    setEditType('movie');
    setEditData(data);
    setIsDetailsOpen(false); // Đóng modal chi tiết nếu đang mở
    setIsEditOpen(true);
  };
  const handleOpenCreate = () => {
    setEditType('movie');
    // The branch being viewed, else the staff member's own branches, else (Super Admin) every branch
    const defaultScope: BranchScope =
      selectedBranchId && selectedBranchId !== 'all'
        ? { all_branches: false, branch_ids: [Number(selectedBranchId)] }
        : staffBranchIds && staffBranchIds.length > 0
          ? { all_branches: false, branch_ids: [...staffBranchIds] }
          : staff?.isSuperAdmin
            ? listed_branches_scope(branches)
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

  const handleViewDetails = (id: number) => {
    setSelectedMovieId(id);
    setIsEditOpen(false);
    setIsDetailsOpen(true);
  };

  const handleRefresh = async () => {
    setIsLoading(true);
    const { items, total } = await getMoviesAdmin({
      page: moviesPage,
      pageSize,
      q: searchQuery,
      sort: sortKey,
      dir: sortDir,
      status: showActiveOnly ? 'active' : 'all',
      branch_id: selectedBranchId
    });
    const mapped = items.map((m: any) => ({
      id: String(m.id),
      title: m.title,
      year: new Date(m.release_date || Date.now()).getFullYear(),
      duration: m?.duration_min ? `${Number(m.duration_min)}` : '',
      genres: Array.isArray(m.genres) ? m.genres : [],
      posterUrl: m.cover_image || '',
      release_date: m.release_date ? new Date(m.release_date).toISOString() : null,
      rating: m.rating ?? null,
      is_active: m.is_active,
      // "Gói đang bán" column
      package_count: Number(m.package_count ?? 0),
      ...branch_scope_of(m),
      updated_at: m.updated_at ? new Date(m.updated_at).toISOString() : null
    }));
    setMoviesLocal(mapped);
    setTotalMovies(total);
    setMovieStatus((prev) => ({
      ...prev,
      ...Object.fromEntries(items.map((m: any) => [String(m.id), m.is_active ? 'active' : 'inactive']))
    }));
    setIsLoading(false);
  };
  // Thêm hàm này vào file cha (MoviesPage.tsx)
  // In client/pages/admin/Movies.tsx

  const handleToggleStatus = async (id: string | number, currentStatus: boolean) => {
    try {
      const newStatus = !currentStatus;
      const response = await updateMovieStatus(Number(id), newStatus);
      setMovieStatus((prev) => ({
        ...prev,
        [String(id)]: newStatus ? 'active' : 'inactive'
      }));

      if (response.status == 'success') notify.success(newStatus ? 'Đã kích hoạt phim' : 'Đã ngừng hoạt động phim', response.message);
      else notify.error(response.message || 'Cập nhật trạng thái thất bại');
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
      handleRefresh();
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
        data={filteredMovies}
        totalPages={moviesTotalPages}
        currentPage={moviesPage}
        setPage={setMoviesPage}
        movieStatus={movieStatus}
        onToggleStatus={handleToggleStatus}
        onEdit={handleOpenEdit}
        onCreate={handleOpenCreate}
        moviesLength={displayTotal}
        onRefresh={handleRefresh}
        searchQuery={searchQuery}
        onSearchChange={(query) => {
          setSearchQuery(query);
          setMoviesPage(1);
        }}
        sortKey={sortKey}
        sortDir={sortDir}
        setSortKey={setSortKey}
        setSortDir={setSortDir}
        isLoading={isLoading}
        showActiveOnly={showActiveOnly}
        setShowActiveOnly={setShowActiveOnly}
        isDetailsOpen={isDetailsOpen}
        setIsDetailsOpen={setIsDetailsOpen}
        selectedMovieId={selectedMovieId}
        setSelectedMovieId={setSelectedMovieId}
        branches={branches}
        selectedBranchId={selectedBranchId}
        setSelectedBranchId={setSelectedBranchId}
        onDelete={handleDelete}
      />
      <MovieEditModal
        isEditOpen={isEditOpen}
        setIsEditOpen={setIsEditOpen}
        editData={editData}
        setEditData={setEditData}
        branchesProp={branches}
        onRefresh={handleRefresh}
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
