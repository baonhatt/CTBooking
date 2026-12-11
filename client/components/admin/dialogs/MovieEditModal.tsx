import React, { useState, useEffect } from 'react';
import { Clapperboard, Plus } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { activeStatusLabel } from '@/lib/format';
import { BranchMultiSelect, branch_tick_all_label } from '@/components/admin/BranchMultiSelect';
import { branch_scope_of, branch_scope_payload } from '@/lib/branch-scope';
import { createMovieApi, updateMovieApi, getMovieById, getAdminBranchOptions } from '@/lib/api';
import { formatToVNDatetimeLocal, vnDatetimeLocalToUTC, cn } from '@/lib/utils';
import { useHasStaffPermission, useIsSuperAdmin, useStaffBranchIds } from '@/hooks/useStaffPermission';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { VnDateTimeInput } from '@/components/admin/common/VnDateTimeInput';
import { ChipInput, chip_list_of } from '@/components/admin/common/ChipInput';
import { SuffixInput } from '@/components/admin/common/SuffixInput';
import { focus_first_field_error } from '@/components/admin/common/focusFieldError';
import { IMAGE_ACCEPT, IMAGE_HINT, image_file_error } from '@/components/admin/common/imageFileRules';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_INPUT, ADMIN_TEXT, ADMIN_TEXTAREA } from '@/components/admin/common/adminTokens';

/*
 * Add / edit a movie. In this file, in order:
 *   - MOVIE_FIELD_ORDER: the fields from top to bottom, for the cursor after a Save with errors
 *   - MovieEditModal: loading, checks, saving, then the layout:
 *       left column  - Poster (2:3, chosen file uploaded at Save) and "Hiển thị" (active switch)
 *       right column - "Thông tin phim" (title; duration | rating | release date; genres as chips; description)
 *                      and "Chi nhánh chiếu" (branches, no "every branch": a branch opened later is ticked by hand)
 */

/** Fields of the form from top to bottom with the id of their control, for focus_first_field_error. */
const MOVIE_FIELD_ORDER: Array<[string, string]> = [
  ['posterFile', 'fmi_movie_poster'],
  ['title', 'fmi_movie_title'],
  ['duration', 'fmi_movie_duration'],
  ['rating', 'fmi_movie_rating'],
  ['branch_ids', 'fmi_movie_branches']
];

// A movie is never saved for "every branch", so a branch opened later has to be ticked here
const BRANCH_LATER_HINT = 'chi nhánh mở sau phải chọn thêm';

/**
 * A movie opened from a list row still needs its detail (the row has no description). Loaded once per opened movie:
 * a blank description is a valid value, so the "detailsLoaded" flag is used instead of testing the description.
 */
function needs_detail(data: any): boolean {
  if (!Number(data?.id) || data.detailsLoaded) return false;
  return !(data.description && data.branch_ids !== undefined);
}

export interface MovieEditModalProps {
  isEditOpen: boolean;
  setIsEditOpen: (open: boolean) => void;
  editData: any;
  // A state setter: also takes an updater function (used when the detail arrives)
  setEditData: React.Dispatch<React.SetStateAction<any>>;
  branchesProp?: any[];
  onRefresh?: () => Promise<void>;
}

export const MovieEditModal: React.FC<MovieEditModalProps> = ({
  isEditOpen,
  setIsEditOpen,
  editData,
  setEditData,
  branchesProp,
  onRefresh
}) => {
  const isSuperAdmin = useIsSuperAdmin();
  const staffBranchIds = useStaffBranchIds();
  const hasPermission = useHasStaffPermission();

  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [branches, setBranches] = useState<any[]>([]);
  // Id of the movie whose detail request failed (its form is no longer shown as loading)
  const [detailFailedId, setDetailFailedId] = useState<string | null>(null);
  // Editing from a list row: the description comes from the detail request, shown as loading until it arrives
  const isDetailLoading = isEditOpen && needs_detail(editData) && detailFailedId !== String(editData.id);

  const availableBranches = React.useMemo(() => {
    if (isSuperAdmin) return branches;
    if (!staffBranchIds || staffBranchIds.length === 0) return branches;
    return branches.filter((b) => staffBranchIds.includes(b.id));
  }, [branches, isSuperAdmin, staffBranchIds]);

  useEffect(() => {
    if (!isEditOpen) {
      setIsDirty(false);
      setFieldErrors({});
    }
  }, [isEditOpen]);

  // Load branches
  useEffect(() => {
    if (isEditOpen && !branchesProp?.length) {
      (async () => {
        try {
          const { items } = await getAdminBranchOptions({ includeInactive: true });
          setBranches(items);
        } catch (error) {
          console.error('Error loading branches:', error);
        }
      })();
    }
  }, [isEditOpen, branchesProp]);

  // Sync branches from prop
  useEffect(() => {
    if (branchesProp && branchesProp.length > 0) {
      setBranches(branchesProp);
    }
  }, [branchesProp]);

  // Load movie specific data
  useEffect(() => {
    const run = async () => {
      if (!isEditOpen || !needs_detail(editData)) return;
      const idNum = Number(editData.id);
      setDetailFailedId(null);
      try {
        const m = await getMovieById(idNum);
        if (!m) throw new Error('Movie detail is empty');
        // Functional update: keeps what was typed while the detail loaded and fills only what the row lacked
        setEditData((current: any) =>
          String(current?.id) !== String(idNum)
            ? current
            : {
                ...current,
                detailsLoaded: true,
                description: current.description ?? (m.description || ''),
                posterUrl: current.posterUrl || m.cover_image || '',
                genresText:
                  current.genresText ??
                  (Array.isArray(current.genres) && current.genres.length
                    ? current.genres.join(', ')
                    : Array.isArray(m.genres)
                      ? m.genres.join(', ')
                      : ''),
                genres:
                  Array.isArray(current.genres) && current.genres.length
                    ? current.genres
                    : Array.isArray(m.genres)
                      ? m.genres
                      : [],
                rating: current.rating ?? m.rating ?? null,
                duration: current.duration !== undefined && current.duration !== null ? current.duration : (m.duration_min ?? ''),
                release_date: current.release_date ?? m.release_date ?? null,
                ...branch_scope_of(current.branch_ids !== undefined || current.all_branches !== undefined ? current : m),
                is_active: current.is_active ?? m.is_active ?? true
              }
        );
      } catch {
        // The form opens anyway (description left as it is) so the movie can still be edited
        setDetailFailedId(String(idNum));
        notify.error('Không tải được mô tả phim');
      }
    };
    run();
    // Keyed on the movie id only: editData changes on every keystroke and must not re-trigger the load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditOpen, editData?.id]);

  // The branches the movie will be saved with. A staff member limited to some branches cannot save a movie for
  // "all branches": that becomes their own branches.
  const branch_scope_to_save = () => {
    const branchScope = branch_scope_of(editData);
    if (isSuperAdmin || !branchScope.all_branches) return branchScope;
    return {
      all_branches: false,
      branch_ids:
        staffBranchIds && staffBranchIds.length > 0
          ? [...staffBranchIds]
          : availableBranches.length > 0
            ? [availableBranches[0].id]
            : []
    };
  };

  const validateField = (field: string, value: any) => {
    let error = '';
    if (field === 'title' && !value?.trim()) error = 'Tên phim không được để trống';
    if (field === 'duration' && (!value || Number(value) <= 0)) error = 'Thời lượng phải lớn hơn 0 phút';
    // A blank rating is allowed (shown as "-" in the list)
    if (field === 'rating' && value !== '' && value !== null && value !== undefined) {
      if (Number.isNaN(Number(value)) || Number(value) < 0 || Number(value) > 10) error = 'Đánh giá phải từ 0 đến 10';
    }
    if (field === 'posterFile') error = image_file_error(value);
    // A Super Admin may save a movie with no branch yet ("chưa gắn chi nhánh"); a staff member must pick one of theirs
    if (field === 'branch_ids' && !isSuperAdmin && value.length === 0) error = 'Chọn ít nhất một chi nhánh bạn phụ trách';

    setFieldErrors((prev) => ({ ...prev, [field]: error }));
    return error;
  };

  // Check every field at Save and show each problem under its field
  const collect_movie_errors = (): Record<string, string> => ({
    posterFile: validateField('posterFile', editData?.posterFile),
    title: validateField('title', editData?.title),
    duration: validateField('duration', editData?.duration),
    rating: validateField('rating', editData?.rating),
    branch_ids: validateField('branch_ids', branch_scope_to_save().branch_ids)
  });

  // Save stays blocked while the poster is too big (the poster is compressed and uploaded when Save is pressed)
  const hasPosterError = Boolean(fieldErrors.posterFile);

  const take_poster = (file: File | undefined) => {
    if (!file) return;
    validateField('posterFile', file);
    if (editData?.posterFile && editData?.posterUrl?.startsWith('blob:')) URL.revokeObjectURL(editData.posterUrl);
    setEditData({ ...editData, posterUrl: URL.createObjectURL(file), posterFile: file });
    setIsDirty(true);
  };
  const clear_poster = () => {
    if (editData?.posterFile && editData?.posterUrl?.startsWith('blob:')) URL.revokeObjectURL(editData.posterUrl);
    setEditData({ ...editData, posterUrl: '', posterFile: undefined });
    setFieldErrors((prev) => ({ ...prev, posterFile: '' }));
    setIsDirty(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    take_poster(e.dataTransfer.files?.[0]);
  };

  const fileToCompressedDataURL = async (
    file: File,
    opts?: { maxW?: number; maxH?: number; quality?: number; type?: string }
  ) => {
    const maxW = opts?.maxW ?? 1280;
    const maxH = opts?.maxH ?? 1280;
    const quality = opts?.quality ?? 0.75;
    const type = opts?.type ?? 'image/webp';
    const blobUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = blobUrl;
    });
    const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL(type, quality);
    URL.revokeObjectURL(blobUrl);
    return dataUrl;
  };

  // Called by AdminDialog after the user agreed to drop unsaved changes (or there were none)
  const handleClose = () => {
    setIsEditOpen(false);
    setIsDirty(false);
  };

  const handleSubmit = async () => {
    // Missing or wrong data: bring the first field with an error into view and put the cursor in it
    if (focus_first_field_error(collect_movie_errors(), MOVIE_FIELD_ORDER)) return;

    try {
      setIsSaving(true);
      let coverBase64: string | undefined = undefined;
      if (editData.posterFile) {
        const posterFile = editData.posterFile as File;
        const quality = posterFile.size > 15_000_000 ? 0.5 : posterFile.size > 8_000_000 ? 0.6 : 0.75;
        coverBase64 = await fileToCompressedDataURL(posterFile, {
          maxW: 1280,
          maxH: 1280,
          quality,
          type: 'image/webp'
        });
      }

      const payload = {
        title: editData.title,
        description: editData.description,
        cover_image: editData.posterUrl,
        cover_image_base64: coverBase64,
        genres: chip_list_of(editData.genres),
        // Blank rating is saved as empty, not as 0
        rating: (editData.rating === null || editData.rating === undefined || editData.rating === ''
          ? null
          : Number(editData.rating)) as any,
        duration_min: Number(editData.duration),
        ...branch_scope_payload(branch_scope_to_save()),
        is_active: editData.is_active !== false,
        release_date: editData.release_date
      };

      if (editData.id) {
        await updateMovieApi(Number(editData.id), payload);
      } else {
        await createMovieApi(payload as any);
      }

      if (onRefresh) await onRefresh();
      if (editData.id) notify.saved('phim');
      else notify.created('phim');
      setIsEditOpen(false);
      setIsDirty(false);
    } catch (err: any) {
      notify.error(err, 'Không lưu được phim');
    } finally {
      setIsSaving(false);
    }
  };

  // ==== LAYOUT ====

  const set_field = (patch: Record<string, any>) => {
    setEditData({ ...editData, ...patch });
    setIsDirty(true);
  };

  const posterSection = (
    <FormSection
      title="Poster"
      action={
        editData?.posterUrl && (
          <button type="button" onClick={clear_poster} className="text-xs font-semibold text-red-600 hover:underline">
            Xóa ảnh
          </button>
        )
      }
    >
      <label
        id="fmi_movie_poster"
        htmlFor="poster-input"
        tabIndex={0}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          // On a phone the poster is kept to 192px wide so the fields are not pushed far down
          'group relative mx-auto block aspect-[2/3] w-full max-w-48 cursor-pointer overflow-hidden rounded-xl border-2 border-dashed bg-slate-50 transition-colors lg:max-w-none',
          isDragging ? 'border-blue-500 bg-blue-50' : fieldErrors.posterFile ? 'border-red-400' : 'border-slate-200 hover:border-blue-300'
        )}
      >
        {editData?.posterUrl ? (
          <>
            <img src={editData.posterUrl} className="h-full w-full object-cover" alt="Xem trước poster" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
              Đổi ảnh
            </span>
          </>
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center text-slate-400">
            <Plus className="h-6 w-6" />
            <span className="text-xs">Kéo thả hoặc bấm để chọn ảnh</span>
          </span>
        )}
        <input
          id="poster-input"
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            take_poster(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      {fieldErrors.posterFile ? (
        <p className="mt-2 text-xs font-medium text-red-600">{fieldErrors.posterFile}</p>
      ) : (
        <p className="mt-2 text-center text-xs text-slate-500">{IMAGE_HINT}</p>
      )}
    </FormSection>
  );

  // Editing: turning the movie on or off is its own right (the server ignores it otherwise)
  const activeLockedReason = editData?.id && !hasPermission('movies', 'toggle_status') ? 'Cần quyền Bật/tắt để đổi trạng thái' : '';
  const displaySection = (
    <FormSection title="Hiển thị">
      <label
        htmlFor="fmi_movie_is_active"
        title={activeLockedReason || undefined}
        className={cn(
          'flex h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3',
          activeLockedReason ? 'cursor-not-allowed bg-slate-50' : 'cursor-pointer'
        )}
      >
        <span className="truncate text-sm text-slate-700">{activeStatusLabel(editData?.is_active !== false)}</span>
        <Switch
          id="fmi_movie_is_active"
          className="shrink-0"
          checked={editData?.is_active !== false}
          aria-label="Trạng thái phim"
          disabled={!!activeLockedReason}
          onCheckedChange={(checked) => set_field({ is_active: checked })}
        />
      </label>
    </FormSection>
  );

  const infoSection = (
    <FormSection title="Thông tin phim">
      <div className="space-y-3">
        <FormField label="Tên phim" htmlFor="fmi_movie_title" required error={fieldErrors.title}>
          <Input
            id="fmi_movie_title"
            placeholder="Ví dụ: Đào, Phở và Piano"
            value={editData?.title || ''}
            onChange={(e) => {
              set_field({ title: e.target.value });
              validateField('title', e.target.value);
            }}
            className={cn(ADMIN_INPUT, fieldErrors.title && 'border-red-500')}
          />
        </FormField>

        {/* Short fields on one row: the date gets more room (its calendar icon sits inside) */}
        <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
          <FormField label="Thời lượng" htmlFor="fmi_movie_duration" required error={fieldErrors.duration} helper="8.5 = 8 phút 30 giây">
            <SuffixInput
              id="fmi_movie_duration"
              type="number"
              min={0}
              step="0.1"
              placeholder="120"
              suffix="phút"
              hasError={!!fieldErrors.duration}
              value={editData?.duration || ''}
              onChange={(e) => {
                set_field({ duration: e.target.value === '' ? '' : Number(e.target.value) });
                validateField('duration', e.target.value);
              }}
            />
          </FormField>

          <FormField label="Đánh giá" htmlFor="fmi_movie_rating" error={fieldErrors.rating}>
            <SuffixInput
              id="fmi_movie_rating"
              type="number"
              min={0}
              max={10}
              step="0.1"
              placeholder="8.5"
              suffix="/ 10"
              suffixWidthClass="pr-14"
              hasError={!!fieldErrors.rating}
              value={editData?.rating ?? ''}
              onChange={(e) => {
                // Blank stays blank (null), it must not turn into 0
                set_field({ rating: e.target.value === '' ? null : Number(e.target.value) });
                validateField('rating', e.target.value);
              }}
            />
          </FormField>

          <FormField label="Ngày phát hành">
            <VnDateTimeInput
              aria-label="Ngày phát hành"
              value={editData?.release_date ? formatToVNDatetimeLocal(editData.release_date) : ''}
              onChange={(value) => set_field({ release_date: value ? vnDatetimeLocalToUTC(value) : undefined })}
              inputClassName={ADMIN_INPUT}
            />
          </FormField>
        </div>

        <FormField label="Thể loại" htmlFor="fmi_movie_genres">
          <ChipInput
            id="fmi_movie_genres"
            ariaLabel="Thể loại"
            placeholder="Gõ rồi Enter hoặc dấu phẩy"
            value={chip_list_of(editData?.genres ?? editData?.genresText)}
            onChange={(next) => set_field({ genres: next, genresText: next.join(', ') })}
          />
        </FormField>

        {/* The character count sits on the label row, not under the box, to keep the form short */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="fmi_movie_description" className="text-sm font-medium text-slate-700">
              Mô tả nội dung
            </Label>
            {isDetailLoading ? (
              <Skeleton className="h-3.5 w-12" />
            ) : (
              <span className="text-xs text-slate-500">{editData?.description?.length || 0} ký tự</span>
            )}
          </div>
          {/* Same height as the 3-row box, so nothing moves when the description arrives */}
          {isDetailLoading ? (
            <Skeleton role="status" aria-label="Đang tải mô tả phim" className="h-[86px] w-full rounded-xl" />
          ) : (
            <textarea
              id="fmi_movie_description"
              rows={3}
              value={editData?.description || ''}
              onChange={(e) => set_field({ description: e.target.value })}
              placeholder="Nhập tóm tắt nội dung phim..."
              className={cn(ADMIN_TEXTAREA, 'max-h-[150px]')}
            />
          )}
        </div>
      </div>
    </FormSection>
  );

  const branchScope = branch_scope_of(editData);
  const chosenIds = branchScope.all_branches ? availableBranches.map((branch) => branch.id) : branchScope.branch_ids;
  const chosenCount = availableBranches.filter((branch) => chosenIds.includes(branch.id)).length;
  const allTicked = availableBranches.length > 0 && chosenCount === availableBranches.length;
  const tick_all_branches = () => {
    set_field({ all_branches: false, branch_ids: allTicked ? [] : availableBranches.map((branch) => branch.id) });
    setFieldErrors((prev) => ({ ...prev, branch_ids: '' }));
  };

  const branchSection = (
    <FormSection
      title={
        <>
          Chi nhánh chiếu
          {!isSuperAdmin && <span className="text-red-500">*</span>}
          {/* The rule sits beside the title on a wide screen (one line less), under the list on a phone */}
          <span className="hidden text-xs font-normal normal-case tracking-normal text-slate-500 sm:inline">· {BRANCH_LATER_HINT}</span>
        </>
      }
      action={
        availableBranches.length > 0 && (
          <span className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">
              Đã chọn {chosenCount}/{availableBranches.length}
            </span>
            {availableBranches.length > 1 && (
              <button type="button" onClick={tick_all_branches} className="font-semibold text-blue-600 hover:underline">
                {branch_tick_all_label(allTicked, availableBranches.length)}
              </button>
            )}
          </span>
        )
      }
    >
      <div id="fmi_movie_branches">
        <BranchMultiSelect
          branches={availableBranches}
          isLoading={availableBranches.length === 0}
          // No "every branch" for a movie: a branch opened later is ticked by hand (03/12)
          allowAll={false}
          columns={2}
          showTickAll={false}
          value={branchScope}
          onChange={(scope) => {
            set_field(scope);
            setFieldErrors((prev) => ({ ...prev, branch_ids: '' }));
          }}
        />
      </div>
      {fieldErrors.branch_ids ? (
        <p className="mt-2 text-xs font-medium text-red-600">{fieldErrors.branch_ids}</p>
      ) : (
        <p className="mt-2 text-xs text-slate-500 sm:hidden">{BRANCH_LATER_HINT}</p>
      )}
    </FormSection>
  );

  return (
    <AdminDialog
      open={isEditOpen}
      onClose={handleClose}
      mode="form"
      size="xl"
      dirty={isDirty}
      busy={isSaving}
      icon={<Clapperboard className="h-5 w-5" />}
      title={editData?.id ? 'Chỉnh sửa thông tin phim' : 'Thêm phim mới'}
      footer={
        <AdminDialogFooter
          onCancel={() => handleClose()}
          onSubmit={handleSubmit}
          submitText={editData?.id ? ADMIN_TEXT.save : ADMIN_TEXT.create}
          busy={isSaving}
          submitDisabled={hasPosterError || isDetailLoading}
        />
      }
    >
      {/* Poster column 280px wide (poster 248 x 372), the rest for the fields */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[17.5rem_minmax(0,1fr)] lg:gap-5">
        <div className="space-y-4">
          {posterSection}
          {displaySection}
        </div>
        <div className="space-y-4">
          {infoSection}
          {branchSection}
        </div>
      </div>
    </AdminDialog>
  );
};
