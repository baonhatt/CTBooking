import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Upload
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { RowActionButton } from '@/components/admin/common/RowActionButton';
import { StatusBadge } from '@/components/admin/common/StatusBadge';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { EmptyState, InlineLoading } from '@/components/admin/common/EmptyState';
import { ClearFiltersButton } from '@/components/admin/common/ClearFiltersButton';
import { notify } from '@/components/admin/common/notify';
import { VnTimeInput } from '@/components/admin/common/VnDateTimeInput';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_CARD, ADMIN_INPUT, ADMIN_TEXT } from '@/components/admin/common/adminTokens';
import { AdminFilterBar, FilterGroup, FilterSearch, FilterSegment } from '@/components/admin/common/AdminFilterBar';
import { RefreshButton } from '@/components/admin/common/RefreshButton';
import type { ListFilters } from '@/components/admin/common/useListFilters';
import type { ShowtimeFilters } from '@/pages/admin/Showtimes';
import { useStaffPermissions, useIsSuperAdmin } from '@/hooks/useStaffPermission';
import { getAllMoviesForPicker } from '@/lib/api/movies';
import {
  copyShowtimesApi,
  createShowtimeApi,
  deleteShowtimeApi,
  replaceShowtimesApi,
  updateShowtimeApi,
  type ShowtimeItem
} from '@/lib/api/showtimes';
import { formatVnDateTime } from '@/lib/format';
import { formatDurationClock, formatDurationMinutes } from '@shared/duration';
import { fold_search_text, text_matches } from '@/lib/search-text';
import { buildImportPreview, type ImportPreview, type MovieChoice } from '@/lib/showtime-import';
import { downloadScheduleWorkbook, readScheduleWorkbook } from '@/lib/showtimes-excel';
import ShowtimeImportDialog from './ShowtimeImportDialog';

// loading: waiting for the branch list; ready: loaded (the list may be empty); error: the branch list failed to load
export type BranchesStatus = 'loading' | 'ready' | 'error';

type MoviesStatus = 'loading' | 'ready' | 'error';

type FormField = 'movie_id' | 'start_time' | 'end_time';

const FORM_FIELD_IDS: Record<FormField, string> = {
  movie_id: 'fmi_showtime_movie',
  start_time: 'fmi_showtime_start',
  end_time: 'fmi_showtime_end'
};

function addMinutesToTime(value: string, minutes: number): string | null {
  if (!/^\d{2}:\d{2}$/.test(value) || !Number.isFinite(minutes)) return null;
  const [hours, mins] = value.split(':').map(Number);
  const total = hours * 60 + mins + Math.round(minutes);
  if (total < 0 || total >= 24 * 60) return null;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

// A length in a small space: "4p32" for 4 min 32 s, "30p" for whole minutes ("4p32 / 30p" on a slot card)
function formatDurationShort(minutes: number | null | undefined): string {
  const clock = formatDurationClock(minutes);
  if (!clock) return '';
  const [wholeMinutes, seconds] = clock.split(':');
  return seconds === '00' ? `${wholeMinutes}p` : `${wholeMinutes}p${seconds}`;
}

// Minutes since midnight, for comparing two times of the same day
function toMinutes(value: string): number {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
}

// What the branch list filter needs to know about one branch's schedule
type BranchScheduleState = {
  empty: boolean;
  deletedMovieSlots: number;
  inactiveMovieSlots: number;
};

// The "Trạng thái lịch" choice a branch matches ('' matches every branch)
function branch_matches_state(state: BranchScheduleState, choice: string): boolean {
  if (choice === 'empty') return state.empty;
  if (choice === 'deleted_movie') return state.deletedMovieSlots > 0;
  if (choice === 'inactive_movie') return state.inactiveMovieSlots > 0;
  return true;
}

// FieldError: red text under a form field
function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs text-red-600">
      {message}
    </p>
  );
}

interface Props {
  branches: any[];
  branchesStatus: BranchesStatus;
  schedules: Record<number, ShowtimeItem[]>;
  failedBranchIds: number[];
  isLoading: boolean;
  // Search and schedule-state filter of the branch list, kept in the address bar
  list: ListFilters<ShowtimeFilters>;
  onRefresh: () => Promise<void>;
  onRetryBranches: () => Promise<void>;
  onRefreshBranch: (branchId: number) => Promise<void>;
}

export default function ShowtimesContent({
  branches,
  branchesStatus,
  schedules,
  failedBranchIds,
  isLoading,
  list,
  onRefresh,
  onRetryBranches,
  onRefreshBranch
}: Props) {
  const permissions = useStaffPermissions();
  const isSuperAdmin = useIsSuperAdmin();
  const hasPermission = (module: string, action: string) => {
    if (isSuperAdmin) return true;
    return permissions.some((p) => p.module === module && p.action === action);
  };

  const [editorBranch, setEditorBranch] = useState<any | null>(null);
  const [movies, setMovies] = useState<any[]>([]);
  const [moviesStatus, setMoviesStatus] = useState<MoviesStatus>('loading');
  const [moviesReloadKey, setMoviesReloadKey] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [editing, setEditing] = useState<ShowtimeItem | null>(null);
  const [form, setForm] = useState({ movie_id: 0, start_time: '', end_time: '' });
  const [formErrors, setFormErrors] = useState<Partial<Record<FormField, string>>>({});
  const [copyFromBranchId, setCopyFromBranchId] = useState<number | ''>('');
  const [isCopyConfirmOpen, setIsCopyConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ShowtimeItem | null>(null);
  const [slotSearch, setSlotSearch] = useState('');
  const [isCopyOpen, setIsCopyOpen] = useState(false);
  // Excel: reading or writing a file, and the preview of the file picked for the import
  const [isExcelBusy, setIsExcelBusy] = useState(false);
  const [importState, setImportState] = useState<{ fileName: string; preview: ImportPreview; otherBranchName: string | null } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const items = editorBranch ? schedules[editorBranch.id] || [] : [];
  const lastSlot = items[items.length - 1];

  useEffect(() => {
    if (!editorBranch?.id) {
      setMovies([]);
      // The next open starts as loading, not as "Chi nhánh này chưa có phim đang hoạt động."
      setMoviesStatus('loading');
      return;
    }
    let cancelled = false;
    setMoviesStatus('loading');
    (async () => {
      try {
        // Every active movie of the branch, page after page, so the select is never cut off
        const { items: movieItems } = await getAllMoviesForPicker({
          status: 'active',
          branch_id: editorBranch.id
        });
        if (cancelled) return;
        setMovies(movieItems || []);
        setMoviesStatus('ready');
      } catch {
        if (cancelled) return;
        setMovies([]);
        setMoviesStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editorBranch?.id, moviesReloadKey]);

  // The movie options: active movies of the branch, plus the movie of the slot being edited when it is not among them
  // (a movie that was hidden or deleted), so the select never shows empty for an existing slot.
  const movieOptions = useMemo(() => {
    const options: Array<{ id: number; title: string; duration_min?: number; label_note?: string }> = movies.map((movie) => ({
      id: movie.id,
      title: movie.title,
      duration_min: movie.duration_min
    }));
    if (form.movie_id && !options.some((option) => option.id === form.movie_id)) {
      const slotOfMovie = items.find((slot) => slot.movie_id === form.movie_id);
      options.push({
        id: form.movie_id,
        title: slotOfMovie?.movie_title || 'Phim của suất này',
        duration_min: slotOfMovie?.movie_duration_min,
        // While the list loads the movie is not known to be missing yet: plain title, no "không còn" note
        label_note: slotOfMovie?.movie_deleted
          ? 'phim đã xóa'
          : moviesStatus === 'loading'
            ? undefined
            : 'không còn trong danh sách đang chiếu'
      });
    }
    return options;
  }, [movies, moviesStatus, form.movie_id, items]);

  const selectedMovie = useMemo(() => movieOptions.find((m) => m.id === form.movie_id), [movieOptions, form.movie_id]);

  const applyEndFromDuration = (start: string, durationMin?: number) => {
    if (!start || !durationMin || durationMin <= 0) return '';
    return addMinutesToTime(start, durationMin) || '';
  };

  const resetForm = (next = false) => {
    const start =
      next && lastSlot?.end_time ? lastSlot.end_time : items.length === 0 ? '10:00' : lastSlot?.end_time || '10:00';
    setEditing(null);
    setFormErrors({});
    setForm({ movie_id: 0, start_time: start, end_time: '' });
  };

  const openEditor = (branch: any) => {
    // The movie list of this branch is fetched on open: loading from the first frame, never the "no movie" text
    if (branch?.id !== editorBranch?.id) setMoviesStatus('loading');
    setEditorBranch(branch);
    setEditing(null);
    setFormErrors({});
    setCopyFromBranchId('');
    setSlotSearch('');
    setIsCopyOpen(false);
    const slots = schedules[branch.id] || [];
    const last = slots[slots.length - 1];
    setForm({ movie_id: 0, start_time: last?.end_time || '10:00', end_time: '' });
  };

  const closeEditor = () => {
    setEditorBranch(null);
    setEditing(null);
    setDeleteTarget(null);
    setCopyFromBranchId('');
    setSlotSearch('');
    setIsCopyOpen(false);
    setFormErrors({});
    setImportState(null);
  };

  const isDirty = useMemo(() => {
    if (!editorBranch) return false;
    if (editing) {
      return (
        form.movie_id !== editing.movie_id ||
        form.start_time !== editing.start_time ||
        form.end_time !== editing.end_time
      );
    }
    return form.movie_id !== 0 || form.end_time !== '';
  }, [editorBranch, editing, form]);

  const clearFormError = (field: FormField) => {
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleMovieChange = (movieId: number) => {
    const movie = movieOptions.find((m) => m.id === movieId);
    clearFormError('movie_id');
    setForm((prev) => ({
      ...prev,
      movie_id: movieId,
      end_time: applyEndFromDuration(prev.start_time, movie?.duration_min)
    }));
  };

  const handleStartChange = (start: string) => {
    clearFormError('start_time');
    setForm((prev) => ({
      ...prev,
      start_time: start,
      end_time: applyEndFromDuration(start, selectedMovie?.duration_min) || prev.end_time
    }));
  };

  // What is wrong with the slot being typed, before it is sent: a time that ends before it starts, a slot that runs
  // past midnight (the schedule is one day only) and a clash with another slot of the same branch.
  const slotProblem = useMemo(() => {
    if (!form.start_time) return null;
    const duration = selectedMovie?.duration_min;
    if (!form.end_time && duration && addMinutesToTime(form.start_time, duration) === null) {
      return {
        blocking: false,
        message: `Phim dài ${formatDurationMinutes(duration)}, bắt đầu ${form.start_time} sẽ kết thúc sau nửa đêm. Lịch chỉ gồm các suất trong cùng một ngày: chọn giờ bắt đầu sớm hơn hoặc nhập giờ kết thúc thủ công (tối đa 23:59).`
      };
    }
    if (!form.end_time) return null;
    if (toMinutes(form.end_time) <= toMinutes(form.start_time)) {
      return { blocking: true, message: 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày (không hỗ trợ suất qua nửa đêm).' };
    }
    const clash = items.find(
      (slot) =>
        slot.id !== editing?.id &&
        toMinutes(slot.start_time) < toMinutes(form.end_time) &&
        toMinutes(slot.end_time) > toMinutes(form.start_time)
    );
    if (clash) {
      return {
        blocking: true,
        message: `Trùng giờ với suất ${clash.start_time} – ${clash.end_time}${clash.movie_title ? ` (${clash.movie_title})` : ''}.`
      };
    }
    return null;
  }, [form.start_time, form.end_time, selectedMovie, items, editing]);

  // Shows the errors under their fields and puts the cursor on the first one
  const showFormErrors = (errors: Partial<Record<FormField, string>>) => {
    setFormErrors(errors);
    const firstField = (['movie_id', 'start_time', 'end_time'] as FormField[]).find((field) => errors[field]);
    if (firstField) document.getElementById(FORM_FIELD_IDS[firstField])?.focus();
  };

  const handleSave = async () => {
    if (!editorBranch) return;
    const errors: Partial<Record<FormField, string>> = {};
    if (!form.movie_id) errors.movie_id = 'Chọn phim';
    if (!form.start_time) errors.start_time = 'Nhập giờ bắt đầu';
    if (!form.end_time) errors.end_time = 'Nhập giờ kết thúc';
    if (Object.keys(errors).length > 0) {
      showFormErrors(errors);
      return;
    }
    setIsSaving(true);
    try {
      if (editing) {
        await updateShowtimeApi(editing.id, form);
        notify.success('Đã cập nhật suất chiếu');
      } else {
        await createShowtimeApi({ branch_id: editorBranch.id, ...form });
        notify.success('Đã thêm suất chiếu');
      }
      await onRefreshBranch(editorBranch.id);
      const end = form.end_time;
      setEditing(null);
      setFormErrors({});
      setForm({ movie_id: 0, start_time: end, end_time: '' });
    } catch (err: any) {
      notify.error(err, 'Không lưu được suất chiếu');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !editorBranch) return;
    setIsSaving(true);
    try {
      await deleteShowtimeApi(deleteTarget.id);
      notify.success('Đã xóa suất chiếu');
      setDeleteTarget(null);
      await onRefreshBranch(editorBranch.id);
    } catch (err: any) {
      notify.error(err, 'Không xóa được suất chiếu');
    } finally {
      setIsSaving(false);
    }
  };

  // The button opens a confirmation first: copying replaces the schedule of this branch
  const askCopyConfirmation = () => {
    if (!editorBranch || !copyFromBranchId) {
      notify.error('Chọn chi nhánh nguồn');
      return;
    }
    setIsCopyConfirmOpen(true);
  };

  const handleCopy = async () => {
    if (!editorBranch || !copyFromBranchId || isSaving) return;
    setIsCopyConfirmOpen(false);
    setIsSaving(true);
    try {
      const r = await copyShowtimesApi({
        from_branch_id: Number(copyFromBranchId),
        to_branch_id: editorBranch.id
      });
      notify.success(
        `Đã sao chép ${r.copied ?? 0} suất chiếu`,
        r.skipped ? `Bỏ qua ${r.skipped} suất vì phim không chiếu ở chi nhánh này` : undefined
      );
      setCopyFromBranchId('');
      await onRefreshBranch(editorBranch.id);
    } catch (err: any) {
      notify.error(err, 'Không sao chép được lịch chiếu');
    } finally {
      setIsSaving(false);
    }
  };

  // EXCEL: export the schedule, read a file back, show the preview, replace the schedule
  // The movies a slot of the file may use: the branch's active movies, plus the movies already in its schedule (a movie
  // turned off keeps its slots, like when one slot is edited). Deleted movies are left out.
  const movieChoices = useMemo<MovieChoice[]>(() => {
    const choices: MovieChoice[] = movies.map((movie) => ({ id: movie.id, title: movie.title, duration_min: movie.duration_min }));
    for (const slot of items) {
      if (slot.movie_deleted || !slot.movie_title || choices.some((choice) => choice.id === slot.movie_id)) continue;
      choices.push({ id: slot.movie_id, title: slot.movie_title, duration_min: slot.movie_duration_min });
    }
    return choices;
  }, [movies, items]);

  const handleExport = async () => {
    if (!editorBranch || isExcelBusy) return;
    setIsExcelBusy(true);
    try {
      await downloadScheduleWorkbook(editorBranch, items, movieChoices);
    } catch (err: any) {
      notify.error(err, 'Không xuất được file Excel');
    } finally {
      setIsExcelBusy(false);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file can be picked again after it was fixed
    event.target.value = '';
    if (!file || !editorBranch) return;
    setIsExcelBusy(true);
    try {
      const scheduleFile = await readScheduleWorkbook(file);
      const otherBranchId = scheduleFile.branch_id && scheduleFile.branch_id !== editorBranch.id ? scheduleFile.branch_id : null;
      setImportState({
        fileName: file.name,
        preview: buildImportPreview(scheduleFile.rows, movieChoices, items),
        otherBranchName: otherBranchId ? branches.find((branch) => branch.id === otherBranchId)?.name || `#${otherBranchId}` : null
      });
    } catch (err: any) {
      notify.error(err, 'Không đọc được file Excel');
    } finally {
      setIsExcelBusy(false);
    }
  };

  const handleImportConfirm = async () => {
    if (!editorBranch || !importState || isSaving) return;
    setIsSaving(true);
    try {
      const r = await replaceShowtimesApi({ branch_id: editorBranch.id, slots: importState.preview.slots });
      notify.success(`Đã nhập ${r.imported ?? 0} suất chiếu`, r.replaced ? `Thay ${r.replaced} suất cũ` : undefined);
      setImportState(null);
      await onRefreshBranch(editorBranch.id);
    } catch (err: any) {
      notify.error(err, 'Không lưu được lịch chiếu');
    } finally {
      setIsSaving(false);
    }
  };

  const openEdit = (slot: ShowtimeItem) => {
    setEditing(slot);
    setFormErrors({});
    setForm({
      movie_id: slot.movie_id,
      start_time: slot.start_time,
      end_time: slot.end_time
    });
    // The form sits beside the grid from lg and above it on a phone: the cursor in its first field brings it into view there.
    // After the render, since staff who may edit but not add only get the form once a slot is being edited.
    window.setTimeout(() => document.getElementById(FORM_FIELD_IDS.movie_id)?.focus(), 0);
  };

  // The slot cards: each slot with the free minutes before it (a gap in the day), then the movie search
  const slotCards = useMemo(() => {
    return items
      .map((slot, slotIndex) => ({
        slot,
        gapBefore: slotIndex > 0 ? minutesBetween(items[slotIndex - 1].end_time, slot.start_time) : 0
      }))
      .filter(({ slot }) => text_matches(slotSearch, slot.movie_title));
  }, [items, slotSearch]);

  // One slot of the grid: times, movie, "movie length / slot length", Sửa / Xóa. The buttons show on hover or keyboard
  // focus (always on a touch screen, and on the slot being edited); they stay in the tab order the whole time.
  const renderSlotCard = ({ slot, gapBefore }: { slot: ShowtimeItem; gapBefore: number }) => {
    const isEditingSlot = editing?.id === slot.id;
    const slotMinutes = minutesBetween(slot.start_time, slot.end_time);
    const movieLength = formatDurationShort(slot.movie_duration_min);
    return (
      <li
        key={slot.id}
        id={`showtime_row_${slot.id}`}
        title={slot.updated_at ? `Cập nhật lần cuối: ${formatVnDateTime(slot.updated_at)}` : undefined}
        className={`group min-w-0 rounded-lg border px-2.5 py-2 transition-colors ${
          isEditingSlot ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-200' : 'border-slate-200 bg-white hover:border-blue-200'
        }`}
      >
        <div className="text-sm font-black tabular-nums text-blue-700">
          {slot.start_time}–{slot.end_time}
        </div>
        <div className="truncate text-[13px] font-semibold text-slate-800" title={slot.movie_title || undefined}>
          {slot.movie_title || 'Phim không xác định'}
        </div>
        <div className="flex items-center justify-between gap-1">
          <span
            className="text-[11px] tabular-nums text-slate-400"
            title={
              movieLength
                ? `Phim dài ${formatDurationMinutes(slot.movie_duration_min)}, suất dài ${slotMinutes} phút`
                : `Suất dài ${slotMinutes} phút`
            }
          >
            {movieLength ? `${movieLength} / ${slotMinutes}p` : `${slotMinutes}p`}
          </span>
          <div
            className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
              isEditingSlot
                ? 'opacity-100'
                : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100'
            }`}
          >
            {hasPermission('showtimes', 'edit') && (
              <RowActionButton
                action="edit"
                label={`Sửa suất ${slot.start_time} – ${slot.end_time}`}
                onClick={() => openEdit(slot)}
                className="h-6 w-6"
              />
            )}
            {hasPermission('showtimes', 'delete') && (
              <RowActionButton
                action="delete"
                label={`Xóa suất ${slot.start_time} – ${slot.end_time}`}
                onClick={() => setDeleteTarget(slot)}
                className="h-6 w-6"
              />
            )}
          </div>
        </div>
        {slot.movie_deleted && <div className="text-[11px] font-medium text-red-600">Phim đã xóa</div>}
        {slot.movie_inactive && (
          <div className="text-[11px] font-medium text-amber-600" title="Phim đang ngừng hoạt động: khách không thấy suất này trên website">
            Phim ngừng hoạt động
          </div>
        )}
        {gapBefore > 0 && <div className="text-[11px] font-medium text-amber-600">Trống {gapBefore} phút trước suất</div>}
      </li>
    );
  };

  const canShowForm = hasPermission('showtimes', 'create') || (!!editing && hasPermission('showtimes', 'edit'));
  const canCopy = hasPermission('showtimes', 'create') && hasPermission('showtimes', 'delete') && branches.length > 1;
  // Export for everyone who sees the schedule; the import replaces it, so it needs the rights of the copy
  const canImport = hasPermission('showtimes', 'create') && hasPermission('showtimes', 'delete');
  const hasRightPanel = true;

  // BRANCH LIST FILTER: search (branch or movie) and the schedule state, worked out here from the loaded schedules
  const { filters, setFilter, setFilters } = list;
  const searchText = fold_search_text(filters.q.trim());

  const scheduleStateOf = (branch: any): BranchScheduleState => {
    const slots = schedules[branch.id] || [];
    return {
      // A schedule that failed to load is not "no schedule yet"
      empty: slots.length === 0 && !failedBranchIds.includes(branch.id),
      deletedMovieSlots: slots.filter((slot) => slot.movie_deleted).length,
      inactiveMovieSlots: slots.filter((slot) => slot.movie_inactive).length
    };
  };

  // The movies of the branch whose title matches the search ("Chi nhánh nào đang chiếu phim X")
  const matchedMoviesOf = (branch: any): string[] => {
    if (!searchText) return [];
    const titles = (schedules[branch.id] || [])
      .map((slot) => slot.movie_title || '')
      .filter((title) => title && fold_search_text(title).includes(searchText));
    return [...new Set(titles)];
  };

  const branchMatchesSearch = (branch: any) => {
    if (!searchText) return true;
    const branchText = fold_search_text([branch.name, branch.address, branch.code].filter(Boolean).join(' '));
    return branchText.includes(searchText) || matchedMoviesOf(branch).length > 0;
  };

  const searchedBranches = branches.filter(branchMatchesSearch);
  const stateCounts = {
    empty: searchedBranches.filter((branch) => scheduleStateOf(branch).empty).length,
    deleted_movie: searchedBranches.filter((branch) => scheduleStateOf(branch).deletedMovieSlots > 0).length,
    inactive_movie: searchedBranches.filter((branch) => scheduleStateOf(branch).inactiveMovieSlots > 0).length
  };
  const visibleBranches = searchedBranches.filter((branch) => branch_matches_state(scheduleStateOf(branch), filters.state));
  const filterCount = [filters.q, filters.state].filter(Boolean).length;
  const clear_filters = () => setFilters({ q: '', state: '' });

  const stateOptions = [
    { value: '', label: 'Tất cả' },
    { value: 'empty', label: 'Chưa có lịch', count: stateCounts.empty },
    { value: 'deleted_movie', label: 'Có phim đã xóa', count: stateCounts.deleted_movie },
    { value: 'inactive_movie', label: 'Có phim ngừng hoạt động', count: stateCounts.inactive_movie }
  ];

  const renderToolbar = () => (
    <AdminFilterBar
      summary={filterCount > 0 ? `${visibleBranches.length} / ${branches.length} chi nhánh` : undefined}
      activeCount={filterCount}
      onClear={clear_filters}
    >
      <FilterGroup>
        <FilterSearch value={filters.q} onSearch={(text) => setFilter('q', text)} placeholder="Chi nhánh hoặc phim" />
        {/* Four pills are wider than a phone: they scroll sideways there instead of pushing the page wider */}
        <div className="max-w-full overflow-x-auto">
          <FilterSegment label="Trạng thái lịch" value={filters.state} onChange={(value) => setFilter('state', value)} options={stateOptions} />
        </div>
      </FilterGroup>
    </AdminFilterBar>
  );

  // BRANCH LIST
  const renderBranchRow = (branch: any) => {
    const slots = schedules[branch.id] || [];
    const scheduleState = scheduleStateOf(branch);
    const matchedMovies = matchedMoviesOf(branch);
    const hasLoadFailed = failedBranchIds.includes(branch.id);
    const opensAt = slots[0]?.start_time;
    const closesAt = slots[slots.length - 1]?.end_time;
    // A failed load or an empty schedule shows a badge instead of the hours
    const stateBadge = hasLoadFailed ? (
      <StatusBadge tone="danger">Lỗi tải</StatusBadge>
    ) : slots.length === 0 ? (
      <StatusBadge tone="warning">Chưa có lịch</StatusBadge>
    ) : null;
    return (
      <div key={branch.id} className="flex items-center hover:bg-slate-50/90 transition-colors">
        <button
          type="button"
          onClick={() => openEditor(branch)}
          aria-label={`Mở lịch chiếu chi nhánh ${branch.name}`}
          className="flex-1 min-w-0 flex items-center gap-4 px-5 py-4 text-left"
        >
          <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            {/* The name may take two lines: on a phone one line cut it to "HCM | CN ..." */}
            <div className="flex items-start gap-2">
              <span className="line-clamp-2 break-words font-semibold leading-snug text-slate-800" title={branch.name}>
                {branch.name}
              </span>
              {branch.is_active === false && <StatusBadge status="inactive" className="shrink-0" />}
            </div>
            <div className="text-xs text-slate-400 mt-0.5 truncate" title={branch.address || undefined}>
              {branch.address || branch.code || 'Chi nhánh'}
            </div>
            {/* The search found this branch by a movie: say which */}
            {matchedMovies.length > 0 && (
              <div className="mt-0.5 truncate text-xs text-blue-700" title={matchedMovies.join(', ')}>
                Có suất: {matchedMovies.join(', ')}
              </div>
            )}
            {(scheduleState.deletedMovieSlots > 0 || scheduleState.inactiveMovieSlots > 0) && (
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] font-medium">
                {scheduleState.deletedMovieSlots > 0 && (
                  <span className="text-red-600">{scheduleState.deletedMovieSlots} suất của phim đã xóa</span>
                )}
                {scheduleState.inactiveMovieSlots > 0 && (
                  <span className="text-amber-600">{scheduleState.inactiveMovieSlots} suất của phim ngừng hoạt động</span>
                )}
              </div>
            )}
            {/* On a phone the hours and slot count go under the name, so the name keeps the row's width */}
            <div className="mt-1 sm:hidden">
              {stateBadge ?? (
                <span className="text-xs tabular-nums">
                  <span className="font-bold text-blue-700">
                    {opensAt} – {closesAt}
                  </span>
                  <span className="text-slate-400"> · {slots.length} suất</span>
                </span>
              )}
            </div>
          </div>
          <div className="hidden shrink-0 text-right sm:block">
            {stateBadge ?? (
              <>
                <div className="text-sm font-bold tabular-nums text-blue-700">
                  {opensAt} – {closesAt}
                </div>
                <div className="text-[11px] text-slate-400">{slots.length} suất</div>
              </>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
        </button>
        {hasLoadFailed && (
          <Button variant="outline" onClick={() => onRefreshBranch(branch.id)} className={`${ADMIN_BTN_OUTLINE} mr-4 shrink-0`}>
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Thử lại
          </Button>
        )}
      </div>
    );
  };

  const renderBranchList = () => {
    if (branchesStatus === 'loading' || (branchesStatus === 'ready' && isLoading && Object.keys(schedules).length === 0)) {
      return (
        <InlineLoading text="Đang tải danh sách chi nhánh và lịch chiếu..." />
      );
    }
    if (branchesStatus === 'error') {
      return (
        <EmptyState
          icon={<AlertTriangle className="h-6 w-6 text-red-400" />}
          title="Không tải được danh sách chi nhánh"
          description="Kiểm tra kết nối rồi thử lại."
          action={
            <Button variant="outline" onClick={onRetryBranches} className={`${ADMIN_BTN_OUTLINE} mt-2`}>
              <RefreshCw className="mr-1 h-4 w-4" />
              Thử lại
            </Button>
          }
        />
      );
    }
    if (branches.length === 0) {
      return (
        <EmptyState
          icon={<MapPin className="h-6 w-6" />}
          title="Chưa có chi nhánh nào để đặt lịch chiếu"
          description="Tài khoản này chưa được gán chi nhánh. Hãy nhờ quản lý hoặc siêu quản trị gán chi nhánh."
        />
      );
    }
    if (visibleBranches.length === 0) {
      return (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="Không có chi nhánh khớp bộ lọc"
          action={<ClearFiltersButton onClick={clear_filters} />}
        />
      );
    }
    return <div className="divide-y divide-slate-100">{visibleBranches.map(renderBranchRow)}</div>;
  };

  // The note under the movie select: loading, load failure or no movie
  const renderMoviesNote = () => {
    if (moviesStatus === 'loading') return <p className="text-xs text-slate-400">Đang tải danh sách phim...</p>;
    if (moviesStatus === 'error') {
      return (
        <p className="text-xs text-red-600">
          Không tải được danh sách phim.{' '}
          <button type="button" onClick={() => setMoviesReloadKey((key) => key + 1)} className="underline">
            Thử lại
          </button>
        </p>
      );
    }
    if (movies.length === 0) return <p className="text-xs text-amber-600">Chi nhánh này chưa có phim đang hoạt động.</p>;
    return null;
  };

  const copySourceSlots = copyFromBranchId ? schedules[Number(copyFromBranchId)] || [] : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Lịch chiếu phim"
        description="Chọn chi nhánh để xếp lịch chiếu. Lịch này giống nhau mọi ngày, mỗi suất chiếu một phim. Lịch chỉ để khách xem giờ chiếu; khách không đặt vé theo suất."
        actions={<RefreshButton onClick={onRefresh} loading={isLoading} />}
      />

      {branchesStatus === 'ready' && branches.length > 0 && renderToolbar()}

      <div className={`${ADMIN_CARD} overflow-hidden`}>{renderBranchList()}</div>

      <AdminDialog
        open={!!editorBranch}
        onClose={closeEditor}
        mode="form"
        dirty={isDirty}
        busy={isSaving}
        size="xl"
        icon={<CalendarClock className="h-5 w-5" />}
        title={`Lịch chiếu · ${editorBranch?.name ?? ''}`}
        subtitle="Thêm lần lượt các suất trong ngày. Suất mới sẽ tự điền giờ bắt đầu bằng giờ kết thúc suất trước."
        footer={<AdminDialogFooter onCancel={closeEditor} cancelText={ADMIN_TEXT.close} busy={isSaving} />}
      >
        {/* Below lg: form first, then the slot grid. From lg: the grid on the left, the form panel (320px, sticky) on the
            right. The modal body is the only scroll area; the grid has no scroll of its own. */}
        <div className={`grid grid-cols-1 gap-4 ${hasRightPanel ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
          {/* LEFT: THE SLOTS OF THE DAY */}
          <div className="order-2 min-w-0 lg:order-1">
            <div className={`${ADMIN_CARD} overflow-hidden`}>
              {editorBranch && failedBranchIds.includes(editorBranch.id) ? (
                <EmptyState
                  icon={<AlertTriangle className="h-6 w-6 text-red-400" />}
                  title="Không tải được lịch chiếu của chi nhánh này"
                  description="Danh sách bên dưới có thể chưa đầy đủ."
                  action={
                    <Button variant="outline" onClick={() => onRefreshBranch(editorBranch.id)} className={`${ADMIN_BTN_OUTLINE} mt-2`}>
                      <RefreshCw className="mr-1 h-4 w-4" />
                      Thử lại
                    </Button>
                  }
                />
              ) : items.length === 0 ? (
                <EmptyState
                  icon={<CalendarClock className="h-6 w-6" />}
                  title="Chưa có suất chiếu nào"
                  description="Thêm suất bằng biểu mẫu, sao chép lịch từ chi nhánh khác hoặc nhập từ file Excel."
                />
              ) : (
                <div>
                  {/* Grid header: title, count badge, time range summary, search */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 bg-slate-50 px-4 py-3">
                    <p className="text-sm font-semibold text-slate-700">Các suất trong ngày</p>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-blue-700">
                      {items.length} suất
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {items[0].start_time} – {items[items.length - 1].end_time}
                    </span>
                    <div className="relative w-full sm:ml-auto sm:w-56">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="fmi_showtime_search"
                        type="search"
                        value={slotSearch}
                        onChange={(e) => setSlotSearch(e.target.value)}
                        placeholder="Tìm theo tên phim..."
                        aria-label="Tìm suất theo tên phim"
                        className={`${ADMIN_INPUT} h-9 pl-9`}
                      />
                    </div>
                  </div>
                  {slotCards.length === 0 ? (
                    <EmptyState
                      icon={<Search className="h-6 w-6" />}
                      title="Không có suất khớp tìm kiếm"
                      action={<ClearFiltersButton onClick={() => setSlotSearch('')} />}
                    />
                  ) : (
                    <ul aria-label="Các suất trong ngày" className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 xl:grid-cols-4">
                      {slotCards.map(renderSlotCard)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: ADD / EDIT FORM + COPY (sticky on lg+) */}
          {hasRightPanel && (
            <div className="order-1 space-y-3 lg:sticky lg:top-0 lg:order-2 lg:self-start">
              {/* Staff who can edit but not create still need the form while editing a slot */}
              {canShowForm && (
                <div
                  className={`space-y-3 rounded-xl border bg-white p-4 ${
                    editing ? 'border-blue-300 ring-1 ring-blue-200' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-700">{editing ? 'Sửa suất' : 'Thêm suất'}</p>
                    {editing && (
                      <button
                        type="button"
                        onClick={() => resetForm(true)}
                        className="text-xs text-slate-500 hover:text-slate-700"
                      >
                        Hủy sửa
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2 space-y-1.5">
                      <Label htmlFor={FORM_FIELD_IDS.movie_id}>
                        Phim <span className="text-red-500">*</span>
                      </Label>
                      <select
                        id={FORM_FIELD_IDS.movie_id}
                        aria-required="true"
                        aria-invalid={!!formErrors.movie_id}
                        value={form.movie_id || ''}
                        onChange={(e) => handleMovieChange(Number(e.target.value))}
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                      >
                        <option value="">Chọn phim</option>
                        {movieOptions.map((movie) => (
                          <option key={movie.id} value={movie.id}>
                            {movie.title}
                            {formatDurationMinutes(movie.duration_min) ? ` (${formatDurationMinutes(movie.duration_min)})` : ''}
                            {movie.label_note ? ` - ${movie.label_note}` : ''}
                          </option>
                        ))}
                      </select>
                      <FieldError message={formErrors.movie_id} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={FORM_FIELD_IDS.start_time}>
                        Giờ bắt đầu <span className="text-red-500">*</span>
                      </Label>
                      <VnTimeInput
                        id={FORM_FIELD_IDS.start_time}
                        aria-required
                        aria-invalid={!!formErrors.start_time}
                        value={form.start_time}
                        onChange={handleStartChange}
                        inputClassName={ADMIN_INPUT}
                      />
                      <FieldError message={formErrors.start_time} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={FORM_FIELD_IDS.end_time}>
                        Giờ kết thúc <span className="text-red-500">*</span>
                      </Label>
                      <VnTimeInput
                        id={FORM_FIELD_IDS.end_time}
                        aria-required
                        aria-invalid={!!formErrors.end_time}
                        value={form.end_time}
                        onChange={(value) => {
                          clearFormError('end_time');
                          setForm((prev) => ({ ...prev, end_time: value }));
                        }}
                        inputClassName={ADMIN_INPUT}
                      />
                      <FieldError message={formErrors.end_time} />
                    </div>
                  </div>
                  {renderMoviesNote()}
                  <p className="text-xs text-slate-400">
                    Giờ kết thúc tự điền theo thời lượng phim
                    {formatDurationMinutes(selectedMovie?.duration_min) ? ` (${formatDurationMinutes(selectedMovie?.duration_min)})` : ''}, vẫn sửa được.
                  </p>
                  {slotProblem && (
                    <p
                      role="alert"
                      className={`flex items-start gap-1.5 text-xs rounded-lg border px-3 py-2 ${
                        slotProblem.blocking
                          ? 'text-red-700 bg-red-50 border-red-100'
                          : 'text-amber-700 bg-amber-50 border-amber-100'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      {slotProblem.message}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={handleSave}
                      disabled={isSaving || !!slotProblem?.blocking}
                      className={ADMIN_BTN_PRIMARY}
                    >
                      <Plus className="w-4 h-4 mr-1" />
                      {isSaving ? 'Đang lưu...' : editing ? 'Lưu suất' : 'Thêm suất'}
                    </Button>
                    {!editing && items.length > 0 && (
                      <Button variant="outline" onClick={() => resetForm(true)} className={ADMIN_BTN_OUTLINE}>
                        Thêm suất tiếp theo (tự điền giờ)
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {canCopy && (
                <div className="space-y-3">
                  <Button
                    variant="outline"
                    onClick={() => setIsCopyOpen((open) => !open)}
                    aria-expanded={isCopyOpen}
                    aria-controls="div_showtime_copy"
                    className={`${ADMIN_BTN_OUTLINE} w-full justify-center`}
                  >
                    <Copy className="w-4 h-4 mr-1.5" />
                    Sao chép lịch từ chi nhánh khác
                    <ChevronDown className={`ml-1.5 h-4 w-4 transition-transform ${isCopyOpen ? 'rotate-180' : ''}`} />
                  </Button>
                  {isCopyOpen && (
                    <div id="div_showtime_copy" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="fmi_showtime_copy_from">Sao chép lịch từ chi nhánh khác</Label>
                        <select
                          id="fmi_showtime_copy_from"
                          value={copyFromBranchId}
                          onChange={(e) => setCopyFromBranchId(e.target.value ? Number(e.target.value) : '')}
                          className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
                        >
                          <option value="">Chọn chi nhánh nguồn</option>
                          {branches
                            .filter((b) => b.id !== editorBranch?.id)
                            .map((branch) => (
                              <option key={branch.id} value={branch.id}>
                                {branch.name}
                                {branch.is_active === false ? ' (ngừng hoạt động)' : ''}
                                {(schedules[branch.id] || []).length ? ` (${schedules[branch.id].length} suất)` : ''}
                              </option>
                            ))}
                        </select>
                      </div>
                      <Button
                        variant="outline"
                        onClick={askCopyConfirmation}
                        disabled={isSaving || !copyFromBranchId}
                        className={`${ADMIN_BTN_OUTLINE} w-full justify-center`}
                      >
                        <Copy className="w-4 h-4 mr-1" />
                        Sao chép vào {editorBranch?.name}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* EXCEL: export, edit many slots in Excel, import back (preview first) */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  Sửa nhiều suất bằng Excel
                </p>
                <p className="text-xs text-slate-500">
                  Xuất lịch ra file, sửa trong Excel rồi nhập lại. Có bước xem trước; lịch chỉ thay khi bấm lưu.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    onClick={handleExport}
                    disabled={isExcelBusy || moviesStatus !== 'ready'}
                    className={`${ADMIN_BTN_OUTLINE} justify-center px-2`}
                  >
                    <Download className="mr-1.5 h-4 w-4" />
                    Xuất Excel
                  </Button>
                  {canImport && (
                    <Button
                      variant="outline"
                      onClick={() => importInputRef.current?.click()}
                      disabled={isExcelBusy || isSaving || moviesStatus !== 'ready'}
                      className={`${ADMIN_BTN_OUTLINE} justify-center px-2`}
                    >
                      <Upload className="mr-1.5 h-4 w-4" />
                      Nhập từ Excel
                    </Button>
                  )}
                </div>
                {isExcelBusy && <p className="text-xs text-slate-400">Đang xử lý file...</p>}
                <input
                  ref={importInputRef}
                  id="fmi_showtime_import_file"
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={handleImportFile}
                />
              </div>
            </div>
          )}
        </div>
      </AdminDialog>

      <ShowtimeImportDialog
        open={!!importState}
        branchName={editorBranch?.name ?? ''}
        fileName={importState?.fileName ?? ''}
        otherBranchName={importState?.otherBranchName}
        preview={importState?.preview ?? null}
        busy={isSaving}
        onClose={() => setImportState(null)}
        onPickAnother={() => importInputRef.current?.click()}
        onConfirm={handleImportConfirm}
      />

      <ConfirmDialog
        open={isCopyConfirmOpen}
        onOpenChange={setIsCopyConfirmOpen}
        variant="danger"
        title="Sao chép lịch chiếu"
        description={
          <>
            <span className="block">
              Lịch hiện tại của {editorBranch?.name} ({items.length} suất) sẽ bị <strong>xóa</strong> và thay bằng lịch của chi nhánh nguồn
              ({copySourceSlots.length} suất). Không hoàn tác được.
            </span>
            {items.length > 0 && (
              <span className="block mt-2 max-h-40 overflow-y-auto rounded-lg border border-red-100 bg-red-50/60 px-3 py-2 text-xs text-red-800">
                {items.map((slot) => (
                  <span key={slot.id} className="block truncate">
                    {slot.start_time} – {slot.end_time}
                    {slot.movie_title ? ` · ${slot.movie_title}` : ''}
                  </span>
                ))}
              </span>
            )}
            <span className="block mt-2">Tiếp tục?</span>
          </>
        }
        onConfirm={handleCopy}
        busy={isSaving}
        confirmText="Xóa và sao chép"
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        variant="danger"
        title="Xóa suất chiếu"
        description={
          <>
            Xóa suất {deleteTarget?.start_time} – {deleteTarget?.end_time}
            {deleteTarget?.movie_title ? ` (${deleteTarget.movie_title})` : ''}? Không hoàn tác được.
          </>
        }
        onConfirm={handleDelete}
        busy={isSaving}
        confirmText="Xóa suất"
      />
    </div>
  );
}
