import React, { useCallback, useEffect, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import TicketsContent from '@/components/admin/content/TicketsContent';
import { getTickets, deleteTicketApi, getTicketById, exportTicketPackages } from '@/lib/api';
import { useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useListFilters } from '@/components/admin/common/useListFilters';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import { vn_today_iso } from '@/components/admin/common/AdminFilterBar';
import type { HiddenAtBranch, TicketListFilters } from '@/lib/api/tickets';
import { exportToCSV, formatExportDateTime, type ExportColumn } from '@/lib/exportUtils';
import { useStaffStore } from '@/store/staffStore';
import { useNavigate } from 'react-router-dom';
import { notify } from '@/components/admin/common/notify';
import { ConfirmDeleteDialog } from '@/components/admin/dialogs/ConfirmDeleteDialog';
import { branch_scope_of, default_branch_scope, listed_branches_scope } from '@/lib/branch-scope';

interface TicketPackage {
  id: number;
  name: string;
  code?: string;
  description?: string;
  price: number;
  features?: string[];
  type?: string;
  movie_scope?: 'selected' | 'all_at_branch';
  movie_ids?: number[];
  movies?: any[];
  is_member_only?: boolean;
  is_active?: boolean;
  display_order?: number;
  all_branches?: boolean;
  branch_ids?: number[];
  branch_name?: string;
  cover_image?: string;
  duration_min?: number;
  vr_genre?: string;
  min_players?: number;
  max_players?: number;
  updated_at?: string;
  created_at?: string;
  hidden_at_branches?: HiddenAtBranch[];
}

// The filters of the ticket package list, with their "show everything" value. They live in the address bar, so the
// movie detail can open this list on one movie (/tickets?movie=12).
export const TICKET_FILTER_DEFAULTS = {
  q: '',
  // '' / 'movie' / 'vr'
  type: '',
  // Branch id as text; '' = every branch (of mine, for branch staff: the server limits the rows)
  branch: '',
  // Movie id as text: only the packages that sell this movie
  movie: '',
  // '' (Đang bán, the list opens on it) / 'inactive' (Ngừng bán) / 'all' (Mọi trạng thái). 'active' = '' (older links)
  status: '',
  // "Hiển thị": '' (Mọi gói) / 'member' (Chỉ thành viên) / 'hidden' (Bị ẩn ở chi nhánh: no movie of it shown there)
  show: '',
  // Column title clicked last; '' = the order customers see (display order, then price)
  sort: '',
  dir: 'asc'
};
export type TicketFilters = typeof TICKET_FILTER_DEFAULTS;

// The filters as the API reads them; the list and the price list export send the same ones
function ticket_api_filters(filters: TicketFilters): TicketListFilters {
  return {
    q: filters.q,
    type: filters.type === 'movie' || filters.type === 'vr' ? filters.type : 'all',
    status: filters.status === 'inactive' || filters.status === 'all' ? filters.status : 'active',
    branch_id: filters.branch ? Number(filters.branch) : null,
    // A VR package sells no movie: the movie filter only applies to movie packages
    movie_id: filters.movie && filters.type !== 'vr' ? Number(filters.movie) : null,
    member_only: filters.show === 'member',
    hidden: filters.show === 'hidden',
    sort: filters.sort || undefined,
    dir: filters.sort ? filters.dir : undefined
  };
}

// ==== PRICE LIST EXPORT ("Xuất bảng giá") ====
// The CSV columns, in Vietnamese, read from the export rows (branch_names and movie_titles come from the server)
const PRICE_LIST_COLUMNS: ExportColumn[] = [
  { header: 'Mã gói', formatter: (row) => row.code || '' },
  { header: 'Tên gói', formatter: (row) => row.name || '' },
  { header: 'Loại', formatter: (row) => (row.type === 'vr' ? 'Gói VR' : 'Vé phim') },
  { header: 'Phim', formatter: price_list_movies },
  // A plain number, so Excel can sort and add it up
  { header: 'Giá niêm yết', formatter: (row) => Number(row.price) || 0 },
  { header: 'Chi nhánh', formatter: price_list_branches },
  { header: 'Trạng thái', formatter: (row) => (row.is_active ? 'Đang bán' : 'Ngừng bán') },
  { header: 'Chỉ thành viên', formatter: (row) => (row.is_member_only ? 'Có' : 'Không') },
  { header: 'Cập nhật', formatter: (row) => formatExportDateTime(row.updated_at) }
];

function price_list_movies(row: any): string {
  if (row.type === 'vr') return '';
  if (row.movie_scope === 'all_at_branch') return 'Mọi phim ở chi nhánh';
  const titles: string[] = Array.isArray(row.movie_titles) ? row.movie_titles : [];
  return titles.length > 0 ? titles.join('; ') : 'Chưa chọn phim';
}

function price_list_branches(row: any): string {
  if (row.all_branches) return 'Tất cả chi nhánh';
  const names: string[] = Array.isArray(row.branch_names) ? row.branch_names : [];
  return names.length > 0 ? names.join('; ') : 'Chưa gắn chi nhánh';
}

// One row of the API list, in the shape the table and the form use
const map_ticket_row = (t: any): TicketPackage => ({
  id: t.id,
  name: t.name,
  code: t.code || undefined,
  description: t.description || undefined,
  price: Number(t.price),
  features: Array.isArray(t.features) ? t.features : [],
  movie_scope: t.movie_scope === 'all_at_branch' ? 'all_at_branch' : 'selected',
  movie_ids: Array.isArray(t.movie_ids) ? t.movie_ids.map(Number) : [],
  movies: Array.isArray(t.movies) ? t.movies : [],
  type: t.type || undefined,
  is_member_only: !!t.is_member_only,
  is_active: t.is_active ?? true,
  display_order: t.display_order ?? 0,
  ...branch_scope_of(t),
  cover_image: t.cover_image || undefined,
  duration_min: t.duration_min !== null && t.duration_min !== undefined ? Number(t.duration_min) : undefined,
  vr_genre: t.vr_genre || undefined,
  min_players: t.min_players !== null && t.min_players !== undefined ? Number(t.min_players) : undefined,
  max_players: t.max_players !== null && t.max_players !== undefined ? Number(t.max_players) : undefined,
  updated_at: t.updated_at ? new Date(t.updated_at).toISOString() : undefined,
  created_at: t.created_at ? new Date(t.created_at).toISOString() : undefined,
  hidden_at_branches: Array.isArray(t.hidden_at_branches) ? t.hidden_at_branches : []
});

export default function TicketsPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const staffBranchIds = useStaffStore((state) => state.branchIds);
  const isSuperAdmin = useIsSuperAdmin();
  const clearStaff = useStaffStore((state) => state.clearStaff);

  const [activeTab, setActiveTab] = useState('tickets');
  const [tickets, setTickets] = useState<TicketPackage[]>([]);
  const [total, setTotal] = useState(0);
  const list = useListFilters({ key: 'tickets', defaults: TICKET_FILTER_DEFAULTS, remember: ['type', 'branch', 'status', 'show', 'sort', 'dir'] });
  const { filters, page, pageSize, setFilter } = list;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const branchOptions = useBranchOptions();

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editData, setEditData] = useState<any>(null);
  // True from the start: the list is fetched on mount, so the first paint shows the skeleton, not "Chưa có ..."
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [ticketToDelete, setTicketToDelete] = useState<any>(null);
  const [isCodeEditable, setIsCodeEditable] = useState(false);

  const generateCode = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  // A remembered branch the staff member no longer has would show an empty list with a select that looks unset
  useEffect(() => {
    if (branchOptions.loading || branchOptions.failed || !filters.branch) return;
    if (!branchOptions.branches.some((branch) => String(branch.id) === filters.branch)) setFilter('branch', '');
  }, [branchOptions.loading, branchOptions.failed, branchOptions.branches, filters.branch, setFilter]);

  const handleRefresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const { items, total } = await getTickets({ page, pageSize, ...ticket_api_filters(filters) });
      setTickets(items.map(map_ticket_row));
      setTotal(Number(total || 0));
    } catch (error: any) {
      // Show the reason instead of leaving the previous list as if nothing happened
      notify.error(error, 'Không tải được danh sách gói vé');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, filters]);

  useEffect(() => {
    handleRefresh();
  }, [handleRefresh]);

  // Every package matching the filters (all pages) as a CSV; the server cuts the list at its limit and says so
  const [isExporting, setIsExporting] = useState(false);
  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await exportTicketPackages(ticket_api_filters(filters));
      const items = res?.items || [];
      if (items.length === 0) {
        notify.error('Không có gói nào khớp bộ lọc');
        return;
      }
      exportToCSV(`bang_gia_goi_ve_${vn_today_iso()}`, PRICE_LIST_COLUMNS, items);
      if (res.truncated) {
        notify.warning(`Chỉ xuất ${items.length} trong ${res.total} gói`, 'Hãy thu hẹp bộ lọc rồi xuất lại phần còn lại.');
      } else {
        notify.success(`Đã xuất bảng giá ${items.length} gói ra file CSV`);
      }
    } catch (err: any) {
      notify.error(err, 'Không xuất được bảng giá');
    } finally {
      setIsExporting(false);
    }
  };

  const openCreate = () => {
    const defaultType = filters.type === 'vr' ? 'vr' : 'movie';
    // A branch staff member starts with their own branch(es); a Super Admin with the list of every branch (never "all")
    const defaultScope = isSuperAdmin ? listed_branches_scope(branchOptions.branches) : default_branch_scope(false, staffBranchIds);
    setEditData({
      id: 0,
      name: '',
      code: generateCode(),
      // Empty, not 0: the box shows its example and the required check asks for a price
      price: undefined,
      is_active: true,
      features: [],
      type: defaultType,
      ...defaultScope,
      // A new movie package offers every movie shown at the order's branch until movies are chosen
      movie_scope: 'all_at_branch',
      movie_ids: []
    });
    setIsCodeEditable(false);
    setIsEditOpen(true);
  };

  // A copy keeps the type (it cannot change) and gets its own code; " (bản sao)" keeps two packages from sharing a name
  const handleClone = (data: any) => {
    setEditData({
      ...data,
      id: 0,
      code: generateCode(),
      name: `${data.name} (bản sao)`,
      clone_source_id: data.id,
      clone_source_name: data.name
    });
    setIsCodeEditable(false);
    setIsEditOpen(true);
  };

  // Orders that use the package being deleted (null while loading). The server refuses to delete a package that has
  // orders, so the dialog says so up front instead of failing after the click.
  const [ticketBookingCount, setTicketBookingCount] = useState<number | null>(null);

  const handleDelete = (ticket: any) => {
    setTicketToDelete(ticket);
    setTicketBookingCount(null);
    setIsDeleteDialogOpen(true);
    getTicketById(ticket.id)
      .then((response: any) => {
        const detail = response?.item ?? response;
        setTicketBookingCount(Number(detail?.booking_count ?? 0));
      })
      .catch(() => setTicketBookingCount(0));
  };

  const confirmDelete = async () => {
    if (!ticketToDelete) return;
    try {
      await deleteTicketApi(ticketToDelete.id);
      notify.deleted('gói vé');
      setIsDeleteDialogOpen(false);
      setTicketToDelete(null);
      handleRefresh();
    } catch (err: any) {
      notify.error(err, 'Không xóa được gói vé');
    }
  };

  const openEdit = (data: any) => {
    setEditData({ ...data });
    setIsCodeEditable(false);
    setIsEditOpen(true);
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
      <TicketsContent
        data={tickets}
        total={total}
        totalPages={totalPages}
        list={list}
        branchFilter={branchOptions}
        onCreate={openCreate}
        onEdit={(data) => openEdit(data)}
        onClone={(data) => handleClone(data)}
        isEditOpen={isEditOpen}
        setIsEditOpen={setIsEditOpen}
        editData={editData}
        setEditData={setEditData}
        onRefresh={handleRefresh}
        isLoading={isLoading}
        onExport={handleExport}
        isExporting={isExporting}
        onDelete={handleDelete}
        isCodeEditable={isCodeEditable}
        setIsCodeEditable={setIsCodeEditable}
      />
      <ConfirmDeleteDialog
        isOpen={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        description={
          <span className="block space-y-2">
            <span className="block">Bạn có chắc chắn muốn xóa gói vé "{ticketToDelete?.name}"?</span>
            {ticketBookingCount === null && (
              <span className="block text-slate-400">Đang kiểm tra số đơn đang dùng gói này...</span>
            )}
            {ticketBookingCount !== null && ticketBookingCount > 0 && (
              <span className="block rounded-lg border border-red-200 bg-red-50 p-3 font-medium text-red-700">
                Gói này đang có {ticketBookingCount} đơn đặt nên không xóa được. Hãy chuyển gói sang "Ngừng hoạt động" để
                khách không mua được nữa.
              </span>
            )}
            {ticketBookingCount === 0 && (
              <span className="block">
                Gói chưa có đơn nào. Sau khi xóa, gói nằm trong danh sách đã xóa và có thể khôi phục.
              </span>
            )}
          </span>
        }
        confirmDisabled={ticketBookingCount === null || ticketBookingCount > 0}
        onConfirm={confirmDelete}
      />
    </AdminLayout>
  );
}
