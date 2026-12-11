import React, { useEffect, useState } from 'react';
import { Check, Download, History, Loader2, Pencil, Trash2, Ticket as TicketIcon, Plus, Gamepad2, Film, ListOrdered } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { vi } from 'date-fns/locale';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { BranchIdsBadge } from '@/components/admin/BranchIdsBadge';
import { branch_scope_label, branch_scope_of, branch_scope_payload, branch_scope_status, staff_may_modify_scope } from '@/lib/branch-scope';
import { splitBranchName } from '@/components/admin/BranchName';
import { HiddenBranchesLabel } from './PackageHiddenBranches';
import { use_branch_names, with_branch_names } from '@/lib/branch-names';
import { PackageTypeTitle, TicketPackageForm, TICKET_FIELD_ORDER, cover_file_error } from './TicketPackageForm';
import { chip_list_of } from '@/components/admin/common/ChipInput';
import { focus_first_field_error } from '@/components/admin/common/focusFieldError';
import type { HiddenAtBranch } from '@/lib/api/tickets';
import { Link } from 'react-router-dom';
import { createTicketApi, updateTicketApi, getAdminBranchOptions, toggleTicketStatusApi, getTicketById } from '@/lib/api';
import { getAllMoviesForPicker } from '@/lib/api/movies';
import { uploadDirectToCloudinary } from '@/lib/api/uploads';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { useStaffStore } from '@/store/staffStore';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton, RowActions } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { AdminPagination } from '@/components/admin/common/AdminPagination';
import { EmptyState, TableSkeleton } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { notify } from '@/components/admin/common/notify';
import { CodeText } from '@/components/admin/common/CodeText';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSegment, FilterSelect } from '@/components/admin/common/AdminFilterBar';
import { BranchFilterSelect, type BranchOption } from '@/components/admin/common/BranchFilterSelect';
import { SortableHead, next_sort, type SortDir } from '@/components/admin/common/SortableHead';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import type { TicketFilters } from '@/pages/admin/Tickets';
import {
  ADMIN_BTN_OUTLINE,
  ADMIN_BTN_PRIMARY,
  ADMIN_CARD,
  ADMIN_TABLE_HEAD,
  ADMIN_TEXT,
  ADMIN_TH,
  ADMIN_COL_TEXT,
  ADMIN_COL_NUM,
  ADMIN_COL_CHIP,
  ADMIN_COL_ACTIONS,
  loading_count_text
} from '@/components/admin/common/adminTokens';
import { EMPTY_VALUE, formatVnDateTime, formatVnd } from '@/lib/format';
import { formatDurationMinutes } from '@shared/duration';

// Empty input -> no value (so "blank" is not saved as 0)
function parse_optional_number(value: unknown): number | undefined {
  if (value === '' || value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

// Optional number as number or null, so "" / undefined / null all compare equal
function optional_number_or_null(value: unknown): number | null {
  const parsed = parse_optional_number(value);
  return parsed === undefined ? null : parsed;
}

// Id list as a sorted copy (order does not matter)
function sorted_id_list(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => Number(id)).sort((a, b) => a - b);
}

// 'all_at_branch' = every movie shown at the order's branch; 'selected' = only the movies in movie_ids
type MovieScope = 'selected' | 'all_at_branch';

function movie_scope_of(form: any): MovieScope {
  return form?.movie_scope === 'all_at_branch' ? 'all_at_branch' : 'selected';
}

// Every editable field of the ticket form in a fixed shape, so two states can be compared by content
function ticket_form_snapshot(form: any): string {
  const source = form || {};
  const features_text = Array.isArray(source.features) ? source.features.join(', ') : source.features || '';
  return JSON.stringify({
    name: source.name || '',
    code: source.code || '',
    type: source.type || 'movie',
    price: optional_number_or_null(source.price),
    description: source.description || '',
    features: features_text,
    duration_min: optional_number_or_null(source.duration_min),
    vr_genre: source.vr_genre || '',
    cover_image: source.cover_image || '',
    min_players: optional_number_or_null(source.min_players),
    max_players: optional_number_or_null(source.max_players),
    movie_scope: movie_scope_of(source),
    movie_ids: sorted_id_list(source.movie_ids),
    all_branches: !!source.all_branches,
    branch_ids: sorted_id_list(source.branch_ids),
    display_order: Number(source.display_order ?? 0),
    is_member_only: !!source.is_member_only,
    is_active: source.is_active !== undefined ? !!source.is_active : true
  });
}

/**
 * "1-4 người", "Tối đa 2 người", "Từ 2 người", "2 người"; EMPTY_VALUE when neither bound is set (the form leaves
 * both fields empty then, so the detail and the form say the same thing).
 */
function players_label(min_players?: number | null, max_players?: number | null): string {
  const has_min = min_players !== null && min_players !== undefined;
  const has_max = max_players !== null && max_players !== undefined;
  if (has_min && has_max) return min_players === max_players ? `${min_players} người` : `${min_players}-${max_players} người`;
  if (has_max) return `Tối đa ${max_players} người`;
  if (has_min) return `Từ ${min_players} người`;
  return EMPTY_VALUE;
}

// Title of the package form: create (type chosen next to it), clone of a package, or edit
function ticket_form_title(form: any): string {
  const isVr = form?.type === 'vr';
  if (form?.id) return isVr ? 'Chỉnh sửa gói trải nghiệm VR' : 'Chỉnh sửa gói vé phim';
  if (form?.clone_source_id) return isVr ? 'Nhân bản gói trải nghiệm VR' : 'Nhân bản gói vé phim';
  return 'Thêm gói mới';
}

// ==== FILTER CHOICES ====
const TYPE_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'movie', label: 'Gói vé phim', icon: Film },
  { value: 'vr', label: 'Gói VR', icon: Gamepad2 }
];

// The list opens on the packages on sale (''), as before the filter bar; the turned-off ones are one choice away
const STATUS_OPTIONS = [
  { value: '', label: 'Đang bán' },
  { value: 'inactive', label: 'Ngừng bán' },
  { value: 'all', label: 'Mọi trạng thái' }
];

// "Hiển thị": who may buy the package, or where customers can't see it (a movie package on sale with no movie shown at
// a branch). The select shows no label, so each option says what it means.
const SHOW_OPTIONS = [
  { value: '', label: 'Mọi gói (ai cũng mua được & chỉ thành viên)' },
  { value: 'member', label: 'Gói chỉ cho thành viên' },
  { value: 'hidden', label: 'Bị ẩn vì chi nhánh thiếu phim' }
];

// The first click on the price or the update time shows the largest / newest first
const SORT_FIRST_DIR: Record<string, SortDir> = {
  name: 'asc',
  type: 'asc',
  price: 'desc',
  updated_at: 'desc'
};

// The count under the page title. The list opens on "Đang bán" (status ''), which is not counted as a filter, so the
// plain count says "đang bán": "Tổng cộng" only when every status is shown and nothing else is chosen
function package_count_text(total: number, filters: { status: string; q: string; type: string; branch: string; movie: string; show: string }, isFiltered: boolean) {
  const onlyStatus = !filters.q && !filters.type && !filters.branch && !filters.movie && !filters.show;
  if (onlyStatus && filters.status === 'all') return `Tổng cộng ${total} gói`;
  if (onlyStatus && filters.status === 'inactive') return `${total} gói ngừng bán`;
  if (isFiltered) return `${total} gói khớp bộ lọc`;
  return `${total} gói đang bán`;
}

// One movie of the "Phim" filter
type MovieOption = { id: number; title: string; is_active: boolean };

// Every movie (active or not) for the "Phim" filter, loaded once; [] while loading or after a failure
function use_movie_filter_options() {
  const [movies, set_movies] = useState<MovieOption[]>([]);
  const [loading, set_loading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    getAllMoviesForPicker({ status: 'all' })
      .then(({ items }) => {
        if (!cancelled)
          set_movies(
            (items || []).map((movie: any) => ({ id: Number(movie.id), title: String(movie.title), is_active: movie.is_active !== false && movie.is_active !== 0 }))
          );
      })
      .catch(() => {
        if (!cancelled) set_movies([]);
      })
      .finally(() => {
        if (!cancelled) set_loading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { movies, loading };
}

interface TicketPackage {
  id: number;
  name: string;
  code?: string;
  description?: string;
  price: number;
  features?: string[];
  movie_scope?: MovieScope;
  movie_ids?: number[];
  type?: string;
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
  created_by_staff_name?: string;
  updated_by_staff_name?: string;
  // The selected movies with their titles (only the detail API returns this)
  movies?: Array<{ id: number; title: string }>;
  // Active branches where this movie package is offered but none of its movies is shown (customers don't see it there)
  hidden_at_branches?: HiddenAtBranch[];
}

interface Props {
  data: TicketPackage[];
  // The real number of packages matching the filters (every page)
  total: number;
  totalPages: number;
  // Filters, page and page size, kept in the address bar
  list: ListFilters<TicketFilters>;
  // The branches of the branch filter (useBranchOptions)
  branchFilter: { branches: BranchOption[]; loading: boolean; failed: boolean };
  onCreate: () => void;
  onEdit: (data: TicketPackage) => void;
  onClone?: (data: TicketPackage) => void;
  isEditOpen: boolean;
  setIsEditOpen: (open: boolean) => void;
  editData: any;
  setEditData: (data: any) => void;
  onRefresh: () => Promise<void>;
  isLoading?: boolean;
  // "Xuất bảng giá": every package matching the filters as a CSV
  onExport?: () => void;
  isExporting?: boolean;
  onDelete?: (ticket: TicketPackage) => void;
  isCodeEditable?: boolean;
  setIsCodeEditable?: (editable: boolean) => void;
}

export default function TicketsContent(props: Props) {
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();
  const staffBranchIds = useStaffStore((state) => state.branchIds);

  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  // A staff member edits a package when every branch of it is one of theirs; an "all branches" package only a Super Admin
  const canModifyTicket = (t: TicketPackage) => isSuperAdmin || staff_may_modify_scope(branch_scope_of(t), staffBranchIds);

  const {
    data,
    total,
    totalPages,
    list,
    branchFilter,
    onCreate,
    onEdit,
    onClone,
    isEditOpen,
    setIsEditOpen,
    editData,
    setEditData,
    onRefresh,
    isLoading = false,
    onExport,
    isExporting = false,
    onDelete,
    isCodeEditable = false,
    setIsCodeEditable = () => {}
  } = props;
  const branches = branchFilter.branches;
  const { filters, setFilter, setFilters } = list;
  const movieFilter = use_movie_filter_options();

  // FILTERS. Sorting is not a filter: "Bỏ lọc" keeps it
  // 'active' (older links and remembered filters) is the same as '' (Đang bán)
  const statusValue = filters.status === 'active' ? '' : filters.status;
  const filterCount = [filters.q, filters.type, filters.branch, filters.movie, statusValue, filters.show].filter(Boolean).length;
  const isFiltered = filterCount > 0;
  const clear_filters = () => setFilters({ q: '', type: '', branch: '', movie: '', status: '', show: '' });

  // A VR package sells no movie and is never hidden for lack of one: choosing "Gói VR" drops those two filters,
  // and choosing the hidden filter leaves "Gói VR".
  // The hidden filter only counts packages on sale (a stopped package is hidden because it is stopped): picking it puts
  // "Trạng thái" back on "Đang bán", and picking "Ngừng bán" / "Mọi trạng thái" afterwards drops it.
  const set_type = (value: string) =>
    setFilters({
      type: value,
      movie: value === 'vr' ? '' : filters.movie,
      show: value === 'vr' && filters.show === 'hidden' ? '' : filters.show
    });
  const set_show = (value: string) =>
    setFilters({
      show: value,
      type: value === 'hidden' && filters.type === 'vr' ? '' : filters.type,
      status: value === 'hidden' ? '' : filters.status
    });
  const set_status = (value: string) =>
    setFilters({ status: value, show: value && filters.show === 'hidden' ? '' : filters.show });

  // No column clicked: the order customers see. The first click on a column sorts by it; "Như khách thấy" goes back.
  const sort_by = (column: string) => {
    const current = { sort: filters.sort, dir: (filters.dir as SortDir) || 'asc' };
    const next = next_sort(current, column, SORT_FIRST_DIR[column] || 'asc');
    setFilters({ sort: next.sort, dir: next.dir });
  };
  const sortState = { sort: filters.sort, dir: (filters.dir as SortDir) || 'asc', onSort: sort_by };

  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [branchOptions, setBranchOptions] = useState<any[]>([]);
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false);
  // Asks before the edit form is cancelled while it has unsaved changes
  const [askDiscardEdit, setAskDiscardEdit] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<TicketPackage | null>(null);
  const [toggleDialogOpen, setToggleDialogOpen] = useState(false);
  const [ticketToToggle, setTicketToToggle] = useState<{ id: number; currentStatus: boolean } | null>(null);
  const [isTogglingStatus, setIsTogglingStatus] = useState(false);
  const [confirmSaveData, setConfirmSaveData] = useState<{ payload: any; changes: string[] } | null>(null);
  const [ticketErrors, setTicketErrors] = useState<Record<string, string>>({});
  const [detailLoadError, setDetailLoadError] = useState(false);
  // The detail request (creator, editor, movie titles) is still running
  const [detailLoading, setDetailLoading] = useState(false);
  // Package id of the latest detail request, so an older reply does not end the loading state
  const detailRequestIdRef = React.useRef<number | null>(null);
  // The form as it was when the dialog opened; null while the dialog is closed
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string | null>(null);

  const clearTicketError = (field: string) => {
    setTicketErrors((previous) => (previous[field] ? { ...previous, [field]: '' } : previous));
  };

  // Dirty = any editable field differs from the snapshot taken when the form opened (null until then)
  const isDirty = React.useMemo(() => {
    if (!isEditOpen || !editData || initialFormSnapshot === null) return false;
    return ticket_form_snapshot(editData) !== initialFormSnapshot;
  }, [isEditOpen, editData, initialFormSnapshot]);

  // Called by AdminDialog after the unsaved-changes prompt (if any) was accepted
  const close_edit_dialog = () => {
    setAskDiscardEdit(false);
    setIsEditOpen(false);
    setEditData({});
  };

  // The footer "Hủy" button: ask first when the form has unsaved changes
  const request_close_edit = () => {
    if (isDirty) {
      setAskDiscardEdit(true);
      return;
    }
    close_edit_dialog();
  };

  // When the form opens: remember it as it is (for the unsaved-changes prompt) and load the branches.
  // The movie picker of the form loads its own movies.
  // Each opening gets a fresh form (no URL box or movie search left over from the last one)
  const [formOpenCount, setFormOpenCount] = useState(0);
  React.useEffect(() => {
    if (!isEditOpen) {
      setTicketErrors({});
      setInitialFormSnapshot(null);
      return;
    }
    setFormOpenCount((count) => count + 1);
    // The form data is already complete when the dialog opens (the page sets it before opening)
    setInitialFormSnapshot(ticket_form_snapshot(editData));
    getAdminBranchOptions({ includeInactive: true }).then((res) => {
      setBranchOptions(res.items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditOpen]);

  // What is wrong with the form, field by field (empty when it can be saved)
  const collect_ticket_errors = () => {
    const errors: Record<string, string> = {};
    const isVr = editData?.type === 'vr';
    if (!editData?.name?.trim()) errors.name = 'Vui lòng nhập tên gói';
    if (editData?.price === undefined || editData?.price === null || editData?.price === '') {
      errors.price = 'Vui lòng nhập giá';
    } else if (Number.isNaN(Number(editData.price)) || Number(editData.price) <= 0) {
      // Same rule as the server: a package of 0đ could not be booked
      errors.price = 'Giá niêm yết của gói phải lớn hơn 0 đ';
    }
    const displayOrder = parse_optional_number(editData?.display_order);
    if (displayOrder !== undefined && (displayOrder < 0 || !Number.isInteger(displayOrder))) {
      errors.display_order = 'Thứ tự phải là số nguyên từ 0 trở lên';
    }
    const packageBranches = branch_scope_of(editData);
    if (!isSuperAdmin && (packageBranches.all_branches || packageBranches.branch_ids.length === 0)) {
      errors.branch_ids = 'Vui lòng chọn ít nhất một chi nhánh bạn phụ trách';
    }
    if (!isVr) {
      if (movie_scope_of(editData) === 'selected' && sorted_id_list(editData?.movie_ids).length === 0) {
        errors.movie_ids = 'Vui lòng chọn ít nhất một phim hoặc "Mọi phim ở chi nhánh"';
      }
    }
    if (isVr) {
      const duration = parse_optional_number(editData?.duration_min);
      if (duration !== undefined && duration <= 0) errors.duration_min = 'Thời lượng phải lớn hơn 0 phút';
      const minPlayers = parse_optional_number(editData?.min_players);
      const maxPlayers = parse_optional_number(editData?.max_players);
      if (minPlayers !== undefined && minPlayers < 1) errors.min_players = 'Tối thiểu 1 người chơi';
      if (maxPlayers !== undefined && maxPlayers < 1) errors.max_players = 'Tối thiểu 1 người chơi';
      if (minPlayers !== undefined && maxPlayers !== undefined && minPlayers > maxPlayers) {
        errors.max_players = 'Số người tối đa phải lớn hơn hoặc bằng số người tối thiểu';
      }
      const coverError = cover_file_error(editData?.cover_file);
      if (coverError) errors.cover_image = coverError;
    }
    return errors;
  };

  // The popup closes only after the API call succeeded
  const handleToggleStatus = async (id: number, currentStatus: boolean) => {
    try {
      setIsTogglingStatus(true);
      await toggleTicketStatusApi(id);
      notify.success(currentStatus ? 'Đã ngừng hoạt động gói vé' : 'Đã kích hoạt gói vé');
      setToggleDialogOpen(false);
      // Reload the list
      await onRefresh();
    } catch (err: any) {
      notify.error(err, 'Không đổi được trạng thái gói vé');
    } finally {
      setIsTogglingStatus(false);
    }
  };

  // Validate, then save (a price change on an existing package asks for confirmation first).
  // A wrong field is brought into view with the cursor in it, the message stays under the field.
  const handleSubmitTicket = async () => {
    if (isUploadingImage || isSaving) return;
    const errors = collect_ticket_errors();
    setTicketErrors(errors);
    if (Object.keys(errors).length > 0) {
      focus_first_field_error(errors, TICKET_FIELD_ORDER);
      return;
    }
    const isVr = editData.type === 'vr';
    const movieScope: MovieScope = isVr ? 'selected' : movie_scope_of(editData);
    // Empty optional fields are sent as null, so clearing a field on edit clears it on the server
    // (undefined would be left out of the JSON and the old value kept)
    const payload = {
      name: editData.name.trim(),
      code: editData.code?.trim() || null,
      description: editData.description?.trim() || null,
      price: Number(editData.price || 0),
      features: chip_list_of(editData.features),
      type: editData.type || 'movie',
      // VR packages have no movies; "every movie at the branch" sends no list
      movie_scope: movieScope,
      movie_ids: isVr || movieScope === 'all_at_branch' ? [] : sorted_id_list(editData.movie_ids),
      is_member_only: !!editData.is_member_only,
      is_active: editData.is_active !== undefined ? !!editData.is_active : true,
      display_order: editData.display_order ? Number(editData.display_order) : 0,
      ...branch_scope_payload(branch_scope_of(editData)),
      // A chosen file is uploaded by save_ticket; until then cover_image is only its preview
      cover_image: editData.cover_file ? null : editData.cover_image?.trim() || null,
      duration_min: optional_number_or_null(editData.duration_min),
      vr_genre: editData.vr_genre?.trim() || null,
      min_players: optional_number_or_null(editData.min_players),
      max_players: optional_number_or_null(editData.max_players)
    };

    if (editData?.id) {
      const originalItem = data.find((t) => t.id === editData.id);
      if (originalItem && Number(originalItem.price) !== Number(payload.price)) {
        setConfirmSaveData({
          payload,
          changes: [`Giá niêm yết gói: ${formatVnd(originalItem.price)} → ${formatVnd(payload.price)}`]
        });
        return;
      }
    }
    await save_ticket(payload);
  };

  // Uploads a chosen cover (only now, so a cancelled form leaves no image behind), then creates or updates
  const save_ticket = async (payload: any) => {
    setIsSaving(true);
    try {
      let toSave = payload;
      if (editData?.cover_file) {
        setIsUploadingImage(true);
        try {
          const uploaded = await uploadDirectToCloudinary(editData.cover_file as File, 'vr_packages');
          toSave = { ...payload, cover_image: uploaded.url };
        } finally {
          setIsUploadingImage(false);
        }
      }
      if (editData?.id) {
        await updateTicketApi(Number(editData.id), toSave);
      } else {
        await createTicketApi(toSave);
      }
      await onRefresh();
      if (editData?.id) notify.saved('gói vé');
      else notify.created('gói vé');
      setConfirmSaveData(null);
      setIsEditOpen(false);
    } catch (err: any) {
      notify.error(err, 'Không lưu được gói vé');
    } finally {
      setIsSaving(false);
    }
  };

  // Open the detail dialog and load what the list does not carry (creator, editor, movie titles)
  const open_detail = (ticket: TicketPackage) => {
    setSelectedTicket(ticket);
    setIsDetailDialogOpen(true);
    setDetailLoadError(false);
    setDetailLoading(true);
    detailRequestIdRef.current = ticket.id;
    // The API returns the package itself (older code expected it inside "item").
    getTicketById(ticket.id)
      .then((res: any) => {
        const detail = res?.item ?? res;
        if (!detail) return;
        setSelectedTicket((current) =>
          current && current.id === ticket.id
            ? {
                ...current,
                created_at: detail.created_at ?? current.created_at,
                movies: Array.isArray(detail.movies) ? detail.movies : [],
                created_by_staff_name: detail.created_by_staff_name ?? undefined,
                updated_by_staff_name: detail.updated_by_staff_name ?? undefined
              }
            : current
        );
      })
      .catch(() => setDetailLoadError(true))
      .finally(() => {
        // A later open (another package) keeps its own loading state
        if (detailRequestIdRef.current === ticket.id) setDetailLoading(false);
      });
  };

  // TOOLBAR: search, type, "Hiển thị" | branch, movie, status (each group stays on one line when the bar wraps).
  // "Hiển thị" sits in the first group so the second one keeps room for "N kết quả · Như khách thấy · Bỏ lọc" at 1366.
  const renderMovieFilter = () => {
    if (filters.type === 'vr') return null;
    const options = [
      { value: '', label: movieFilter.loading ? 'Đang tải phim…' : 'Mọi phim' },
      // A stopped movie still sells nothing to customers: marked, so staff do not take it for one on show
      ...movieFilter.movies.map((movie) => ({ value: String(movie.id), label: movie.is_active ? movie.title : `${movie.title} (ngừng hoạt động)` }))
    ];
    // A movie from the address that is not in the list (deleted, or still loading) still shows as chosen
    if (filters.movie && !options.some((option) => option.value === filters.movie)) {
      options.push({ value: filters.movie, label: movieFilter.loading ? 'Đang tải phim…' : 'Phim đã chọn (không còn trong danh sách)' });
    }
    return (
      <FilterSelect label="Phim" value={filters.movie} onChange={(value) => setFilter('movie', value)} options={options} widthClass="w-48" />
    );
  };

  const renderSortSummary = () =>
    filters.sort ? (
      <button
        type="button"
        onClick={() => setFilters({ sort: '', dir: 'asc' })}
        title="Bỏ sắp xếp theo cột, xếp lại theo thứ tự khách thấy trên website"
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-blue-700 hover:bg-blue-50"
      >
        <ListOrdered className="h-4 w-4" />
        Như khách thấy
      </button>
    ) : undefined;

  // "Xuất bảng giá": locked while the list loads or exports, or when no package matches. The reason is on the wrapper,
  // because a disabled button gets no hover and would show no tooltip.
  const renderExportButton = () => {
    const lockReason = isExporting
      ? 'Đang xuất bảng giá…'
      : isLoading
        ? 'Đang tải danh sách gói, chờ một chút rồi xuất'
        : total === 0
          ? 'Không có gói nào khớp bộ lọc để xuất'
          : '';
    return (
      <span className="inline-flex" title={lockReason || `Xuất ${total} gói khớp bộ lọc ra file CSV (mở bằng Excel)`}>
        <button
          type="button"
          onClick={onExport}
          disabled={Boolean(lockReason)}
          className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2 disabled:pointer-events-none disabled:opacity-50`}
        >
          {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          <span>Xuất bảng giá</span>
        </button>
      </span>
    );
  };

  const renderToolbar = () => (
    <AdminFilterBar
      summary={
        isFiltered || filters.sort ? (
          <span className="inline-flex items-center gap-2">
            {isFiltered && <span>{loading_count_text(isLoading, total, `${total} kết quả`)}</span>}
            {renderSortSummary()}
          </span>
        ) : undefined
      }
      activeCount={filterCount}
      onClear={clear_filters}
    >
      <FilterGroup>
        <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Tên hoặc mã gói" />
        <FilterSegment label="Loại gói" value={filters.type} onChange={set_type} options={TYPE_OPTIONS} />
        <FilterSelect label="Hiển thị" value={filters.show} onChange={set_show} options={SHOW_OPTIONS} widthClass="w-52" />
      </FilterGroup>
      <FilterGroup>
        <BranchFilterSelect
          value={filters.branch}
          onChange={(value) => setFilter('branch', value)}
          branches={branches}
          loading={branchFilter.loading}
          failed={branchFilter.failed}
        />
        {renderMovieFilter()}
        <FilterSelect
          label="Trạng thái"
          value={statusValue}
          onChange={set_status}
          options={STATUS_OPTIONS}
          widthClass="w-40"
        />
      </FilterGroup>
    </AdminFilterBar>
  );

  return (
    <div className="space-y-4">
      {/* PAGE HEADER: Làm mới, Xuất bảng giá, Gói đã xóa, Thêm gói */}
      <PageHeader
        title="Gói vé & bảng giá"
        description={loading_count_text(isLoading, total, package_count_text(total, filters, isFiltered))}
        actions={
          <>
            <RefreshButton onClick={onRefresh} loading={isLoading} />
            {onExport && renderExportButton()}
            {hasPermission('tickets', 'view_deleted') && (
              <Link to="/deleted/tickets" className={`${ADMIN_BTN_OUTLINE} inline-flex items-center gap-2`}>
                <Trash2 className="h-4 w-4" />
                Gói đã xóa
              </Link>
            )}
            {hasPermission('tickets', 'create') && (
              <Button onClick={onCreate} className={`${ADMIN_BTN_PRIMARY} gap-2`}>
                <Plus className="h-4 w-4" /> Thêm gói
              </Button>
            )}
          </>
        }
      />

      {renderToolbar()}

      {/* TICKET TABLE */}
      <div className={`${ADMIN_CARD} overflow-hidden`}>
        <Table className="[&_td]:px-3 [&_th]:px-3">
          <TableHeader className={ADMIN_TABLE_HEAD}>
            <TableRow className="border-none hover:bg-transparent">
              <SortableHead label="Tên gói / Dịch vụ" column="name" {...sortState} />
              <SortableHead label="Phân loại" column="type" {...sortState} />
              <SortableHead label="Giá niêm yết" column="price" align={ADMIN_COL_NUM} {...sortState} />
              {/* No "Thứ tự" column: no column clicked = the display order customers see ("Như khách thấy") */}
              <SortableHead label="Cập nhật" column="updated_at" {...sortState} />
              <TableHead className={`${ADMIN_TH} min-w-[120px] py-3 ${ADMIN_COL_TEXT}`}>Chi nhánh</TableHead>
              <TableHead className={`${ADMIN_TH} py-3 ${ADMIN_COL_CHIP}`}>Trạng thái</TableHead>
              <TableHead className={`${ADMIN_TH} py-3 pr-4 ${ADMIN_COL_ACTIONS}`}>{ADMIN_TEXT.actionColumn}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="p-0">
                  <TableSkeleton rows={5} />
                </TableCell>
              </TableRow>
            ) : data.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7} className="p-0">
                  {isFiltered && filters.show === 'hidden' ? (
                    <EmptyState
                      title="Không có gói nào bị ẩn vì thiếu phim"
                      description="Mọi gói vé phim đang bán đều có ít nhất 1 phim chiếu ở từng chi nhánh bán gói."
                      action={<ClearFiltersButton onClick={clear_filters} />}
                    />
                  ) : isFiltered ? (
                    <EmptyState title="Không có gói vé khớp bộ lọc" action={<ClearFiltersButton onClick={clear_filters} />} />
                  ) : (
                    <EmptyState
                      title="Chưa có gói vé nào"
                      description={hasPermission('tickets', 'create') ? 'Bấm "Thêm gói" để tạo gói vé đầu tiên' : undefined}
                    />
                  )}
                </TableCell>
              </TableRow>
            ) : (
              data.map((t) => {
                const isVR = t.type === 'vr';
                const can_modify = canModifyTicket(t);
                const can_create = hasPermission('tickets', 'create');
                const can_edit = hasPermission('tickets', 'edit');
                const can_delete = hasPermission('tickets', 'delete');
                const no_permission_text =
                  'Chỉ siêu quản trị sửa được gói này (gói dùng cho tất cả chi nhánh hoặc có chi nhánh bạn không phụ trách)';
                return (
                  <TableRow key={t.id} className="group h-[52px] border-b border-slate-200 transition-colors hover:bg-slate-50">
                    <TableCell className={`py-3 ${ADMIN_COL_TEXT}`}>
                      <div className="flex items-center gap-3">
                        {isVR ? (
                          t.cover_image ? (
                            <img
                              src={t.cover_image}
                              alt={t.name}
                              className="h-10 w-10 shrink-0 rounded-lg border border-purple-200 object-cover shadow-sm"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-purple-200 bg-purple-50 text-purple-600 shadow-sm">
                              <Gamepad2 className="h-5 w-5" />
                            </div>
                          )
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600 shadow-sm">
                            <Film className="h-5 w-5" />
                          </div>
                        )}
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="line-clamp-2 max-w-[240px] whitespace-normal break-words font-bold leading-snug text-slate-900 2xl:max-w-[320px]" title={t.name}>
                            {t.name}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] text-slate-400">Mã: {t.code || EMPTY_VALUE}</span>
                            {isVR && t.vr_genre && (
                              <span className="rounded bg-purple-50 px-1.5 py-0.5 text-[11px] font-medium text-purple-600">
                                {t.vr_genre}
                              </span>
                            )}
                            {t.is_member_only && (
                              <span className="whitespace-nowrap rounded bg-amber-50 px-1.5 text-[11px] font-medium text-amber-700">
                                Chỉ thành viên
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>
                      {isVR ? (
                        <Badge
                          variant="outline"
                          className="flex w-fit items-center gap-1 whitespace-nowrap border-purple-200 bg-purple-50 text-[11px] font-bold text-purple-700"
                        >
                          <Gamepad2 className="h-3 w-3 text-purple-600" />
                          Gói VR {formatDurationMinutes(t.duration_min) ? `• ${formatDurationMinutes(t.duration_min)}` : ''}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="flex w-fit items-center gap-1 whitespace-nowrap border-blue-200 bg-blue-50 text-[11px] font-bold text-blue-700"
                        >
                          <Film className="h-3 w-3 text-blue-600" />
                          Vé phim{' '}
                          {t.movie_scope === 'all_at_branch'
                            ? '• mọi phim'
                            : t.movie_ids && t.movie_ids.length > 0
                              ? `• ${t.movie_ids.length} phim`
                              : ''}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className={`whitespace-nowrap font-black text-slate-700 ${ADMIN_COL_NUM}`}>{formatVnd(t.price)}</TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>
                      <div className="flex flex-col text-[11px]">
                        <span className="flex items-center gap-1 font-bold text-slate-600">
                          <History size={10} className="text-slate-400" />
                          {formatVnDateTime(t.updated_at)}
                        </span>
                        <span className="cursor-help italic text-slate-400" title={formatVnDateTime(t.updated_at)}>
                          {t.updated_at ? formatDistanceToNow(new Date(t.updated_at), { addSuffix: true, locale: vi }) : ''}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className={ADMIN_COL_TEXT}>
                      <div className="flex flex-col">
                        <BranchIdsBadge all_branches={t.all_branches} branch_ids={t.branch_ids} branches={branches || []} />
                        {!isVR && <HiddenBranchesLabel branches={t.hidden_at_branches} />}
                      </div>
                    </TableCell>
                    <TableCell className={ADMIN_COL_CHIP}>
                      {hasPermission('tickets', 'toggle_status') && can_modify ? (
                        <Switch
                          checked={t.is_active}
                          aria-label={`Đổi trạng thái gói ${t.name}`}
                          className="cursor-pointer border-2 border-transparent opacity-100 shadow-none transition-all data-[state=checked]:bg-emerald-500 data-[state=unchecked]:bg-gray-300"
                          onClick={(e) => {
                            e.preventDefault();
                            setTicketToToggle({ id: t.id, currentStatus: !!t.is_active });
                            setToggleDialogOpen(true);
                          }}
                        />
                      ) : (
                        <span
                          title={
                            !hasPermission('tickets', 'toggle_status')
                              ? 'Bạn không có quyền đổi trạng thái gói vé'
                              : no_permission_text
                          }
                        >
                          <StatusBadge status={t.is_active ? 'active' : 'inactive'} />
                        </span>
                      )}
                    </TableCell>
                    {/* Row buttons are always shown; locked with the reason when the staff member may not use them */}
                    <TableCell className={`pr-4 ${ADMIN_COL_ACTIONS}`}>
                      <RowActions>
                        <RowActionButton action="view" label={`Xem chi tiết gói ${t.name}`} onClick={() => open_detail(t)} />
                        {onClone && (
                          <RowActionButton
                            action="copy"
                            label={can_create ? `Nhân bản gói ${t.name}` : 'Bạn không có quyền thêm gói vé'}
                            disabled={!can_create}
                            onClick={() => can_create && onClone({ ...t })}
                          />
                        )}
                        <RowActionButton
                          action="edit"
                          label={!can_edit ? 'Bạn không có quyền sửa gói vé' : can_modify ? `Chỉnh sửa gói ${t.name}` : no_permission_text}
                          disabled={!can_edit || !can_modify}
                          onClick={() => can_edit && can_modify && onEdit(t)}
                        />
                        {onDelete && (
                          <RowActionButton
                            action="delete"
                            label={!can_delete ? 'Bạn không có quyền xóa gói vé' : can_modify ? `Xóa gói ${t.name}` : no_permission_text}
                            disabled={!can_delete || !can_modify}
                            onClick={() => can_delete && can_modify && onDelete(t)}
                          />
                        )}
                      </RowActions>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        <div className="border-t border-slate-200 px-4">
          <AdminPagination
            page={list.page}
            totalPages={totalPages}
            onPageChange={list.setPage}
            totalLabel={loading_count_text(isLoading, total, `${total} gói`)}
            pageSize={list.pageSize}
            onPageSizeChange={list.setPageSize}
          />
        </div>
      </div>

      {/* CREATE / EDIT / CLONE DIALOG: the type sits next to the title, the fields are laid out by TicketPackageForm */}
      <AdminDialog
        open={isEditOpen}
        onClose={close_edit_dialog}
        mode="form"
        size="xl"
        dirty={isDirty}
        busy={isSaving}
        icon={editData?.type === 'vr' ? <Gamepad2 className="h-5 w-5" /> : <TicketIcon className="h-5 w-5" />}
        title={ticket_form_title(editData)}
        titleExtra={
          <PackageTypeTitle
            editData={editData}
            setEditData={setEditData}
            canChangeType={!editData?.id && !editData?.clone_source_id}
          />
        }
        subtitle={editData?.clone_source_name ? `Từ gói ${editData.clone_source_name}` : undefined}
        footer={
          <AdminDialogFooter
            onCancel={request_close_edit}
            onSubmit={handleSubmitTicket}
            submitText={isUploadingImage ? 'Đang tải ảnh lên...' : editData?.id ? ADMIN_TEXT.save : ADMIN_TEXT.create}
            busy={isSaving}
            submitDisabled={isUploadingImage}
          />
        }
      >
        <TicketPackageForm
          key={formOpenCount}
          editData={editData}
          setEditData={setEditData}
          errors={ticketErrors}
          clearError={clearTicketError}
          isCodeEditable={isCodeEditable}
          setIsCodeEditable={setIsCodeEditable}
          branchOptions={branchOptions}
          branchRequired={!isSuperAdmin}
          isOpen={isEditOpen}
        />
      </AdminDialog>

      {/* UNSAVED CHANGES (footer Hủy button) */}
      <ConfirmDialog
        open={askDiscardEdit}
        onOpenChange={setAskDiscardEdit}
        variant="warning"
        title="Thay đổi chưa được lưu"
        description="Bạn đang có thay đổi chưa lưu. Nếu thoát bây giờ, nội dung vừa nhập sẽ bị mất."
        confirmText="Thoát, bỏ thay đổi"
        cancelText="Tiếp tục chỉnh sửa"
        onConfirm={close_edit_dialog}
      />

      {/* DETAIL DIALOG: package name, code and status in the header; the body is PackageDetailBody (end of this file) */}
      <AdminDialog
        open={isDetailDialogOpen}
        onClose={() => setIsDetailDialogOpen(false)}
        mode="view"
        size="lg"
        icon={selectedTicket?.type === 'vr' ? <Gamepad2 className="h-5 w-5" /> : <TicketIcon className="h-5 w-5" />}
        title={selectedTicket?.name || (selectedTicket?.type === 'vr' ? 'Chi tiết gói trải nghiệm VR' : 'Chi tiết gói vé phim')}
        titleExtra={selectedTicket ? <PackageDetailTitleExtra ticket={selectedTicket} /> : undefined}
        subtitle={selectedTicket ? package_detail_subtitle(selectedTicket) : undefined}
        footer={
          <>
            <Button variant="outline" onClick={() => setIsDetailDialogOpen(false)} className={ADMIN_BTN_OUTLINE}>
              {ADMIN_TEXT.close}
            </Button>
            {selectedTicket && hasPermission('tickets', 'edit') && canModifyTicket(selectedTicket) && (
              <Button
                onClick={() => {
                  setIsDetailDialogOpen(false);
                  onEdit(selectedTicket);
                }}
                className={`${ADMIN_BTN_PRIMARY} gap-2`}
              >
                <Pencil className="h-4 w-4" /> {ADMIN_TEXT.edit}
              </Button>
            )}
          </>
        }
      >
        {selectedTicket && (
          <PackageDetailBody ticket={selectedTicket} branches={branches || []} loadError={detailLoadError} loading={detailLoading} />
        )}
      </AdminDialog>

      {/* TOGGLE STATUS CONFIRM */}
      <ConfirmDialog
        open={toggleDialogOpen}
        onOpenChange={setToggleDialogOpen}
        variant={ticketToToggle?.currentStatus ? 'warning' : 'info'}
        title="Xác nhận thay đổi trạng thái"
        description={
          ticketToToggle?.currentStatus ? (
            <span>
              Bạn có chắc muốn <strong>ngừng hoạt động</strong> gói này? Khách sẽ không thấy gói này trên website.
            </span>
          ) : (
            <span>
              Bạn có chắc muốn <strong>kích hoạt</strong> gói này để khách đặt được không?
            </span>
          )
        }
        confirmText={ticketToToggle?.currentStatus ? 'Ngừng hoạt động' : 'Kích hoạt'}
        busy={isTogglingStatus}
        onConfirm={() => {
          if (ticketToToggle) handleToggleStatus(ticketToToggle.id, ticketToToggle.currentStatus);
        }}
      />

      {/* CONFIRM PRICE CHANGE */}
      <ConfirmDialog
        open={!!confirmSaveData}
        onOpenChange={(open) => !open && setConfirmSaveData(null)}
        variant="warning"
        title="Xác nhận thay đổi giá gói vé"
        description={
          <span className="block space-y-3">
            <span className="block">
              Bạn đang đổi giá niêm yết của gói <strong>{editData?.name}</strong>:
            </span>
            <span className="block space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              {confirmSaveData?.changes.map((change) => (
                <span key={change} className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{change}</span>
                </span>
              ))}
            </span>
            <span className="block text-xs italic text-slate-500">
              Giá mới áp dụng ngay cho các đơn đặt sau khi lưu.
            </span>
          </span>
        }
        confirmText="Lưu"
        busy={isSaving}
        onConfirm={async () => {
          if (!confirmSaveData) return;
          await save_ticket(confirmSaveData.payload);
        }}
      />
    </div>
  );
}

/* ================================================================================================================
 * PACKAGE DETAIL (read-only dialog)
 *
 * In this section, in order:
 *   package_type_label / audience_label / sale_status_label - the words the detail uses for type, audience and status
 *   package_detail_subtitle  - "Vé phim · Mọi khách hàng" under the title
 *   PackageDetailTitleExtra  - code chip + status chip next to the title
 *   PackageDetailBody        - the whole body: stat cards, info card + movies (or VR) card, system info
 *   DetailStatCards          - the 4 cards on top (price, branch, movies or duration, display)
 *   PackageInfoCard          - type, audience, features, description (and the cover of a movie package)
 *   PackageMoviesCard        - one compact row per movie, or one line for "every movie at the branch"
 *   VrExperienceCard         - cover, genre and players of a VR package
 *   SystemInfoBox            - created / edited at and by
 * ================================================================================================================ */

// Section title inside the detail cards (same look as "Chi tiết phim")
const DETAIL_SECTION_TITLE = 'text-[11px] font-bold uppercase tracking-wider text-slate-500';

function package_type_label(type?: string): string {
  return type === 'vr' ? 'Trải nghiệm VR' : 'Vé phim';
}

function audience_label(is_member_only?: boolean): string {
  return is_member_only ? 'Chỉ thành viên' : 'Mọi khách hàng';
}

// What a customer sees: an active package is on sale, a turned-off one is hidden
function sale_status_label(is_active?: boolean): string {
  return is_active ? 'Đang bán' : 'Ẩn';
}

function package_detail_subtitle(ticket: TicketPackage): string {
  return `${package_type_label(ticket.type)} · ${audience_label(ticket.is_member_only)}`;
}

function PackageDetailTitleExtra({ ticket }: { ticket: TicketPackage }) {
  return (
    <>
      {ticket.code && (
        <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-xs text-violet-700">
          <CodeText>{ticket.code}</CodeText>
        </span>
      )}
      <StatusBadge tone={ticket.is_active ? 'success' : 'neutral'}>{sale_status_label(ticket.is_active)}</StatusBadge>
    </>
  );
}

type PackageDetailBodyProps = {
  ticket: TicketPackage;
  branches: { id: number; name: string }[];
  // The detail request failed: creator, editor and movie titles are missing
  loadError: boolean;
  // The detail request is still running: creator and editor show a placeholder
  loading: boolean;
};

function PackageDetailBody({ ticket, branches, loadError, loading }: PackageDetailBodyProps) {
  const isVr = ticket.type === 'vr';
  return (
    <div className="space-y-4">
      {loadError && (
        <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-600">
          Không tải được người tạo, người sửa và danh sách phim của gói. Đóng và mở lại để thử lại.
        </div>
      )}
      <DetailStatCards ticket={ticket} branches={branches} />
      {/* items-start: the info card is only as tall as its content, never stretched to the movie list */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <PackageInfoCard ticket={ticket} />
        {isVr ? <VrExperienceCard ticket={ticket} /> : <PackageMoviesCard ticket={ticket} loadError={loadError} />}
      </div>
      <SystemInfoBox ticket={ticket} loading={loading} />
    </div>
  );
}

/* ---------- Stat cards ---------- */

type DetailStatCardProps = {
  label: string;
  // Small grey line under the value
  hint?: React.ReactNode;
  // Colour of the value (green price, slate when empty...)
  valueClassName?: string;
  children: React.ReactNode;
};

function DetailStatCard({ label, hint, valueClassName = 'text-slate-800', children }: DetailStatCardProps) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="mb-1 text-[11px] font-black uppercase text-slate-400">{label}</p>
      <div className={`min-w-0 text-lg font-bold leading-snug ${valueClassName}`}>{children}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

function DetailStatCards({ ticket, branches }: { ticket: TicketPackage; branches: { id: number; name: string }[] }) {
  const isVr = ticket.type === 'vr';
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <DetailStatCard label="Giá" valueClassName="text-emerald-600" hint="Giá niêm yết">
        {formatVnd(ticket.price)}
      </DetailStatCard>
      <BranchStatCard ticket={ticket} branches={branches} />
      {isVr ? <VrDurationStatCard ticket={ticket} /> : <MovieCountStatCard ticket={ticket} />}
      <DetailStatCard
        label="Hiển thị"
        valueClassName={ticket.is_active ? 'text-emerald-600' : 'text-slate-400'}
        hint={
          ticket.display_order === null || ticket.display_order === undefined
            ? 'Chưa đặt thứ tự'
            : `Thứ tự ${ticket.display_order} trên trang khách`
        }
      >
        {sale_status_label(ticket.is_active)}
      </DetailStatCard>
    </div>
  );
}

// One branch: region chip + name. Several: "N chi nhánh" with the names under it. All / none: the scope label.
function BranchStatCard({ ticket, branches: given_branches }: { ticket: TicketPackage; branches: { id: number; name: string }[] }) {
  // Branches the staff member does not manage are named too, not "#3"
  const branches = with_branch_names(given_branches, use_branch_names());
  const scope = branch_scope_of(ticket);
  const status = branch_scope_status(scope);
  const label = branch_scope_label(scope, branches);
  const hiddenLabel = ticket.type !== 'vr' ? <HiddenBranchesLabel branches={ticket.hidden_at_branches} /> : null;

  if (status !== 'specific') {
    return (
      <DetailStatCard label="Chi nhánh" valueClassName={status === 'none' ? 'text-amber-600' : 'text-slate-800'} hint={hiddenLabel}>
        {label}
      </DetailStatCard>
    );
  }

  if (scope.branch_ids.length === 1) {
    const { region, place } = splitBranchName(label);
    return (
      <DetailStatCard label="Chi nhánh" hint={hiddenLabel}>
        <span className="flex min-w-0 items-center gap-2" title={label}>
          {region && (
            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 text-[11px] font-bold uppercase leading-5 text-slate-500">
              {region}
            </span>
          )}
          <span className="line-clamp-2 text-base leading-snug">{place}</span>
        </span>
      </DetailStatCard>
    );
  }

  return (
    <DetailStatCard
      label="Chi nhánh"
      hint={
        <>
          <span className="line-clamp-2" title={label}>
            {label}
          </span>
          {hiddenLabel}
        </>
      }
    >
      {scope.branch_ids.length} chi nhánh
    </DetailStatCard>
  );
}

function MovieCountStatCard({ ticket }: { ticket: TicketPackage }) {
  if (ticket.movie_scope === 'all_at_branch') {
    return (
      <DetailStatCard label="Phim áp dụng" hint="ở chi nhánh bán gói">
        Mọi phim
      </DetailStatCard>
    );
  }
  const movieCount = ticket.movies?.length ?? ticket.movie_ids?.length ?? 0;
  return (
    <DetailStatCard
      label="Phim áp dụng"
      valueClassName={movieCount > 0 ? 'text-slate-800' : 'text-slate-400'}
      hint={movieCount > 0 ? 'chọn riêng' : undefined}
    >
      {movieCount > 0 ? `${movieCount} phim` : 'Chưa chọn phim'}
    </DetailStatCard>
  );
}

// VR packages have no movies: the third card shows the length of one session and the number of players
function VrDurationStatCard({ ticket }: { ticket: TicketPackage }) {
  const duration = formatDurationMinutes(ticket.duration_min);
  return (
    <DetailStatCard
      label="Thời lượng"
      valueClassName={duration ? 'text-purple-700' : 'text-slate-400'}
      hint={players_label(ticket.min_players, ticket.max_players)}
    >
      {duration || EMPTY_VALUE}
    </DetailStatCard>
  );
}

/* ---------- Info card (left) ---------- */

// One "label left, value right" row of the info card
function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 text-right font-medium text-slate-800">{children}</span>
    </div>
  );
}

function FeatureList({ features }: { features?: string[] }) {
  if (!features || features.length === 0) return <span className="font-normal text-slate-400">Không có</span>;
  return (
    <span className="flex flex-wrap justify-end gap-1.5">
      {features.map((feature, index) => (
        <span
          key={`${index}-${feature}`}
          className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-700"
        >
          <Check className="mr-1 h-3 w-3 text-emerald-600" />
          {feature}
        </span>
      ))}
    </span>
  );
}

function PackageInfoCard({ ticket }: { ticket: TicketPackage }) {
  // A VR package shows its cover in the VR card on the right
  const showCover = ticket.type !== 'vr' && !!ticket.cover_image;
  return (
    <section className={`${ADMIN_CARD} p-4`}>
      <h3 className={`mb-2 ${DETAIL_SECTION_TITLE}`}>Thông tin gói</h3>
      <InfoRow label="Loại">{package_type_label(ticket.type)}</InfoRow>
      <InfoRow label="Đối tượng">
        <span className={ticket.is_member_only ? 'text-amber-700' : undefined}>{audience_label(ticket.is_member_only)}</span>
      </InfoRow>
      <InfoRow label="Tính năng">
        <FeatureList features={ticket.features} />
      </InfoRow>
      <div className="mt-2 border-t border-slate-100 pt-3">
        <p className="mb-1 text-xs font-semibold text-slate-500">Mô tả</p>
        {ticket.description ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{ticket.description}</p>
        ) : (
          <p className="text-sm italic text-slate-400">Chưa có mô tả.</p>
        )}
      </div>
      {showCover && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-semibold text-slate-500">Ảnh bìa</p>
          <img src={ticket.cover_image} alt={ticket.name} className="h-32 w-full rounded-lg border border-slate-200 object-cover" />
        </div>
      )}
    </section>
  );
}

/* ---------- Movies card (right, movie packages) ---------- */

function PackageMoviesCard({ ticket, loadError }: { ticket: TicketPackage; loadError: boolean }) {
  const coversAllMovies = ticket.movie_scope === 'all_at_branch';
  const movies = ticket.movies;
  const movieIdCount = ticket.movie_ids?.length ?? 0;
  return (
    <section className={`${ADMIN_CARD} p-4`}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className={DETAIL_SECTION_TITLE}>Phim áp dụng</h3>
        {!coversAllMovies && movies && movies.length > 0 && (
          <span className="rounded-full bg-slate-100 px-2 text-[11px] font-semibold leading-5 text-slate-600">{movies.length}</span>
        )}
      </div>
      {coversAllMovies ? (
        <p className="pt-1 text-sm text-slate-600">
          Gói dùng được cho mọi phim đang chiếu ở chi nhánh đã chọn, gồm cả phim thêm sau này.
        </p>
      ) : movies && movies.length > 0 ? (
        <ul className="divide-y divide-slate-100">
          {movies.map((movie) => (
            <li key={movie.id} className="flex items-center gap-2.5 py-1.5">
              {/* The detail API sends only the titles, so a film icon marks each row */}
              <Film className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="min-w-0 truncate text-sm text-slate-700" title={movie.title}>
                {movie.title}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pt-1 text-sm text-slate-400">
          {movieIdCount === 0
            ? 'Chưa chọn phim nào.'
            : loadError
              ? `${movieIdCount} phim (không tải được tên phim)`
              : `${movieIdCount} phim (đang tải tên phim)`}
        </p>
      )}
    </section>
  );
}

/* ---------- VR card (right, VR packages) ---------- */

function VrExperienceCard({ ticket }: { ticket: TicketPackage }) {
  return (
    <section className={`${ADMIN_CARD} p-4`}>
      <h3 className={`mb-2 ${DETAIL_SECTION_TITLE}`}>Trải nghiệm VR</h3>
      {ticket.cover_image ? (
        <img src={ticket.cover_image} alt={ticket.name} className="mb-2 h-40 w-full rounded-lg border border-slate-200 object-cover" />
      ) : (
        <div className="mb-2 flex h-24 items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">
          Chưa có ảnh bìa
        </div>
      )}
      <InfoRow label="Thể loại">
        {ticket.vr_genre || <span className="font-normal text-slate-400">{EMPTY_VALUE}</span>}
      </InfoRow>
      <InfoRow label="Số người chơi">{players_label(ticket.min_players, ticket.max_players)}</InfoRow>
    </section>
  );
}

/* ---------- System info (bottom) ---------- */

function SystemInfoCell({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <div className="truncate text-sm font-semibold text-slate-700">{value}</div>
    </div>
  );
}

function SystemInfoBox({ ticket, loading }: { ticket: TicketPackage; loading: boolean }) {
  // Creator and editor come from the detail request; a placeholder stands in until it returns
  const staff_name = (name?: string | null) => (loading ? <Skeleton className="mt-1 h-4 w-24" /> : name || EMPTY_VALUE);
  return (
    <section>
      <h3 className={`mb-2 ${DETAIL_SECTION_TITLE}`}>Thông tin hệ thống</h3>
      <div className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 md:grid-cols-4">
        <SystemInfoCell label="Tạo lúc" value={formatVnDateTime(ticket.created_at)} />
        <SystemInfoCell label="Người tạo" value={staff_name(ticket.created_by_staff_name)} />
        <SystemInfoCell label="Sửa lần cuối" value={formatVnDateTime(ticket.updated_at)} />
        <SystemInfoCell label="Người sửa" value={staff_name(ticket.updated_by_staff_name)} />
      </div>
    </section>
  );
}
