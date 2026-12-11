import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Film, Gamepad2, Link2, Lock, Pencil, Plus, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { BranchMultiSelect, branch_tick_all_label } from '@/components/admin/BranchMultiSelect';
import { BranchTag, short_branch_name } from '@/components/admin/BranchTag';
import { BranchGroupHeader } from '@/components/admin/BranchGroups';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { ChipInput, chip_list_of } from '@/components/admin/common/ChipInput';
import { SuffixInput } from '@/components/admin/common/SuffixInput';
import { IntegerInput } from '@/components/admin/common/IntegerInput';
import { integer_draft } from '@/lib/integer-input';
import { IMAGE_ACCEPT, IMAGE_HINT, image_file_error } from '@/components/admin/common/imageFileRules';
import { ADMIN_INPUT, ADMIN_TEXTAREA } from '@/components/admin/common/adminTokens';
import { branch_scope_of, type BranchScope } from '@/lib/branch-scope';
import { getAllMoviesForPicker, getMoviesAdmin } from '@/lib/api/movies';
import { getTicketById } from '@/lib/api';
import type { HiddenAtBranch } from '@/lib/api/tickets';
import { use_hidden_branches_preview } from './PackageHiddenBranches';
import {
  auto_tick_message,
  branch_change,
  movie_ids_after_branch_change,
  scoped_movie_of,
  type BranchChange,
  type ScopedMovie
} from './package-movie-autotick';
import { notify } from '@/components/admin/common/notify';
import { useHasStaffPermission } from '@/hooks/useStaffPermission';
import { InlineLoading } from '@/components/admin/common/EmptyState';
import { cn } from '@/lib/utils';

/*
 * The body of the package form (create / edit / clone, movie package and VR package) and the type control of its
 * title. The page (TicketsContent) keeps the data, the checks and the save; this file only lays the fields out.
 *
 * In this file, in order:
 *   constants and small helpers
 *   PackageTypeTitle       - [Vé xem phim | Trải nghiệm VR] when creating; a chip "Gói phim · không đổi loại" otherwise
 *   TicketPackageForm      - movie package: left = info, display; right = branches, then movies
 *                            VR package:    left = info (with the VR row); right = cover, branches, display
 *                            ("Hiển thị" moves right for VR so the form fits a 1440x900 screen)
 *   PackageInfoSection     - name, [price | code], the VR row, description, features
 *   VrSessionRow           - [duration | players from - to | VR genre] of a VR package
 *   PackageDisplaySection  - [order | members only | active]
 *   VrCoverSection         - drop zone of the VR cover (the file is uploaded when the form is saved)
 *   PackageBranchSection   - "Bán ở chi nhánh" with its own "Chọn tất cả" link and the count
 *   use_branch_movie_cache, use_branch_change_with_movies
 *                          - with "Chọn phim", ticking a branch ticks its movies (rule in package-movie-autotick.ts)
 *   PackageMovieSection    - movie scope, chips of the chosen movies, search, list grouped by branch, hidden warning
 *   HiddenBranchesLine     - one line "Gói sẽ bị ẩn ở N chi nhánh · Xem"
 *
 * HOW TO ADD a field: put it in the section it belongs to, give its control an id "fmi_ticket_<field>", add the field to
 * TICKET_FIELD_ORDER (top to bottom) so a Save with an error there brings it into view, and add it to the snapshot and
 * the payload in TicketsContent.
 */

// The chosen movies shown as chips before "+N phim" (the rest open on click)
const VISIBLE_MOVIE_CHIPS = 4;
// Movies asked from the server per search (typing a title finds the others)
const MOVIE_PAGE_SIZE = 100;
// Lowest height of the movie list (about 7 movies: with 2 rows of chips it still fits a 1440x900 screen).
// Above that it takes whatever the right column has left.
const MOVIE_LIST_MIN_HEIGHT = 232;
// While movies are being picked the form is as tall as the dialog allows (dialog at most 90% of the screen, less about
// 190px of dialog header, footer and padding), so the movie list fills the screen instead of the dialog growing
const PICKING_FORM_MIN_HEIGHT_CLASS = 'lg:min-h-[calc(90vh-190px)]';
// Wait after the last key before searching movies
const MOVIE_SEARCH_DEBOUNCE_MS = 300;

/** Fields of the form from top to bottom with the id of their control, for focus_first_field_error. */
export const TICKET_FIELD_ORDER: Array<[string, string]> = [
  ['name', 'fmi_ticket_name'],
  ['price', 'fmi_ticket_price'],
  ['duration_min', 'fmi_ticket_duration_min'],
  ['min_players', 'fmi_ticket_min_players'],
  ['max_players', 'fmi_ticket_max_players'],
  ['display_order', 'fmi_ticket_display_order'],
  ['cover_image', 'fmi_ticket_cover'],
  ['branch_ids', 'fmi_ticket_branches'],
  // The search box of the picker: "Chọn phim" with no movie is the only movie error
  ['movie_ids', 'fmi_ticket_movie_search']
];

type BranchOption = { id: number; name: string };

type FormProps = {
  editData: any;
  setEditData: (data: any) => void;
  errors: Record<string, string>;
  clearError: (field: string) => void;
  isCodeEditable: boolean;
  setIsCodeEditable: (editable: boolean) => void;
  branchOptions: BranchOption[];
  // Only a branch staff member must name a branch; a Super Admin may save a package with none yet
  branchRequired: boolean;
  isOpen: boolean;
};

// The right-column sections also share the movies of each branch, read for the automatic tick
type SectionProps = FormProps & { branchMovies: BranchMovieCache };

function id_list_of(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)));
}

function is_vr_package(editData: any): boolean {
  return editData?.type === 'vr';
}

// The VR cover follows the poster rule (JPG, PNG, WEBP up to 15MB)
export const cover_file_error = image_file_error;

// ==== TITLE ====

/** Next to the dialog title: the type switch when a package is created, a fixed chip when it is edited or cloned. */
export function PackageTypeTitle({
  editData,
  setEditData,
  canChangeType
}: {
  editData: any;
  setEditData: (data: any) => void;
  canChangeType: boolean;
}) {
  const isVr = is_vr_package(editData);
  if (!canChangeType) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
          isVr ? 'border-purple-200 bg-purple-50 text-purple-700' : 'border-blue-200 bg-blue-50 text-blue-700'
        )}
        title="Không đổi được loại gói sau khi tạo. Muốn dùng loại khác, hãy tạo gói mới."
      >
        {isVr ? <Gamepad2 className="h-3.5 w-3.5" /> : <Film className="h-3.5 w-3.5" />}
        {isVr ? 'Gói VR' : 'Gói phim'} · không đổi loại
      </span>
    );
  }
  const option_class = (active: boolean, activeClass: string) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
      active ? activeClass : 'text-slate-600 hover:text-slate-900'
    );
  return (
    <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label="Loại gói">
      <button
        type="button"
        role="radio"
        aria-checked={!isVr}
        onClick={() => setEditData({ ...editData, type: 'movie' })}
        className={option_class(!isVr, 'bg-white text-blue-700 shadow-sm')}
      >
        <Film className="h-3.5 w-3.5" /> Vé xem phim
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={isVr}
        onClick={() => setEditData({ ...editData, type: 'vr' })}
        className={option_class(isVr, 'bg-purple-600 text-white shadow-sm')}
      >
        <Gamepad2 className="h-3.5 w-3.5" /> Trải nghiệm VR
      </button>
    </div>
  );
}

// ==== FORM ====

export function TicketPackageForm(props: FormProps) {
  const isVr = is_vr_package(props.editData);
  // A VR package has its session row on the left and no movie list on the right, so "Hiển thị" moves right:
  // the two columns stay even and the form fits a 1440x900 screen without scrolling
  const isPickingMovies = !isVr && props.editData?.movie_scope !== 'all_at_branch';
  const branchMovies = use_branch_movie_cache(props.isOpen);
  return (
    <div className={cn('grid grid-cols-1 gap-5 lg:grid-cols-2', isPickingMovies && PICKING_FORM_MIN_HEIGHT_CLASS)}>
      <div className="space-y-4">
        <PackageInfoSection {...props} />
        {!isVr && <PackageDisplaySection {...props} />}
      </div>
      {/* A column of its own height: the movie list takes what is left, down to the bottom of the left column */}
      <div className="flex flex-col gap-4">
        {isVr && <VrCoverSection {...props} />}
        <PackageBranchSection {...props} branchMovies={branchMovies} />
        {isVr ? <PackageDisplaySection {...props} /> : <PackageMovieSection {...props} branchMovies={branchMovies} />}
      </div>
    </div>
  );
}

// ==== LEFT COLUMN ====

function PackageInfoSection({ editData, setEditData, errors, clearError, isCodeEditable, setIsCodeEditable }: FormProps) {
  const isVr = is_vr_package(editData);
  const isNew = !editData?.id;
  const priceText =
    editData?.price !== undefined && editData?.price !== null && editData?.price !== ''
      ? Number(editData.price).toLocaleString('vi-VN')
      : '';
  return (
    <FormSection title="Thông tin gói" className="space-y-4">
      <FormField label="Tên gói" htmlFor="fmi_ticket_name" required error={errors.name}>
        <Input
          id="fmi_ticket_name"
          placeholder={isVr ? 'Ví dụ: VR Escape Room Phiêu lưu' : 'Ví dụ: Vé đôi VIP'}
          value={editData?.name || ''}
          onChange={(event) => {
            setEditData({ ...editData, name: event.target.value });
            clearError('name');
          }}
          className={cn(ADMIN_INPUT, errors.name && 'border-red-500')}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Giá niêm yết" htmlFor="fmi_ticket_price" required error={errors.price}>
          <SuffixInput
            id="fmi_ticket_price"
            inputMode="numeric"
            placeholder="150.000"
            value={priceText}
            onChange={(event) => {
              const digits = event.target.value.replace(/[^\d]/g, '');
              // An empty box stays empty, so the required check can catch it
              setEditData({ ...editData, price: digits === '' ? undefined : Number(digits) });
              clearError('price');
            }}
            hasError={!!errors.price}
            className="font-semibold text-slate-800"
            suffix="đ"
          />
        </FormField>
        <FormField label="Mã gói" htmlFor="fmi_ticket_code">
          <SuffixInput
            id="fmi_ticket_code"
            value={editData?.code || ''}
            onChange={(event) => setEditData({ ...editData, code: event.target.value })}
            disabled={!isCodeEditable}
            suffixWidthClass={isNew ? 'pr-24' : 'pr-3'}
            className={cn(!isCodeEditable && 'bg-slate-100 text-slate-600 disabled:opacity-100')}
            title={isNew && !isCodeEditable ? 'Mã tự sinh. Bấm ✎ để tự đặt mã.' : undefined}
            suffix={
              isNew ? (
                <>
                  {!isCodeEditable && <span className="text-xs">tự sinh</span>}
                  <button
                    type="button"
                    onClick={() => setIsCodeEditable(!isCodeEditable)}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                    title={isCodeEditable ? 'Khóa mã' : 'Tự đặt mã'}
                    aria-label={isCodeEditable ? 'Khóa mã gói' : 'Tự đặt mã gói'}
                  >
                    {isCodeEditable ? <Lock className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </button>
                </>
              ) : null
            }
          />
        </FormField>
      </div>

      {isVr && <VrSessionRow editData={editData} setEditData={setEditData} errors={errors} clearError={clearError} />}

      <FormField label="Mô tả tóm tắt" htmlFor="fmi_ticket_description">
        <textarea
          id="fmi_ticket_description"
          rows={3}
          placeholder={isVr ? 'Mô tả không gian và kịch bản trải nghiệm VR...' : 'Vé dành cho khách xem phim...'}
          value={editData?.description || ''}
          onChange={(event) => setEditData({ ...editData, description: event.target.value })}
          className={ADMIN_TEXTAREA}
        />
      </FormField>

      <FormField label="Tính năng nổi bật" htmlFor="fmi_ticket_features">
        <ChipInput
          id="fmi_ticket_features"
          tone={isVr ? 'purple' : 'blue'}
          value={chip_list_of(editData?.features)}
          onChange={(features) => setEditData({ ...editData, features })}
          placeholder={isVr ? 'Ví dụ: Kính Meta Quest 3, gõ rồi Enter' : 'Ví dụ: Ghế VIP, gõ rồi Enter'}
        />
      </FormField>
    </FormSection>
  );
}

/** The numbers of one VR session together: duration, players from-to, genre. */
function VrSessionRow({
  editData,
  setEditData,
  errors,
  clearError
}: Pick<FormProps, 'editData' | 'setEditData' | 'errors' | 'clearError'>) {
  const playersError = errors.min_players || errors.max_players;
  const set_players = (field: 'min_players' | 'max_players', text: string) => {
    const digits = integer_draft(text);
    setEditData({ ...editData, [field]: digits === '' ? undefined : Number(digits) });
    clearError('min_players');
    clearError('max_players');
  };
  const player_box_class =
    'h-8 w-9 min-w-0 rounded-md bg-transparent text-center text-sm tabular-nums outline-none focus:bg-purple-50';
  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl border border-purple-100 bg-purple-50/40 p-3 sm:grid-cols-[1fr_1.1fr_1.2fr]">
      <FormField label="Thời lượng" htmlFor="fmi_ticket_duration_min" error={errors.duration_min}>
        <IntegerInput
          id="fmi_ticket_duration_min"
          label="Thời lượng"
          min={1}
          placeholder="30"
          value={editData?.duration_min ?? null}
          onValueChange={(duration_min) => {
            setEditData({ ...editData, duration_min: duration_min ?? undefined });
            clearError('duration_min');
          }}
          hasError={!!errors.duration_min}
          className="bg-white"
          suffixWidthClass="pr-14"
          suffix="phút"
        />
      </FormField>
      <FormField label="Người chơi" htmlFor="fmi_ticket_min_players" error={playersError}>
        <div
          className={cn(
            'flex h-10 items-center gap-1 rounded-xl border bg-white px-2 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20',
            playersError ? 'border-red-500' : 'border-slate-300'
          )}
        >
          <input
            id="fmi_ticket_min_players"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="1"
            aria-label="Người chơi tối thiểu"
            value={editData?.min_players ?? ''}
            onChange={(event) => set_players('min_players', event.target.value)}
            className={player_box_class}
          />
          <span className="text-slate-400">–</span>
          <input
            id="fmi_ticket_max_players"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="4"
            aria-label="Người chơi tối đa (để trống: không giới hạn)"
            value={editData?.max_players ?? ''}
            onChange={(event) => set_players('max_players', event.target.value)}
            className={player_box_class}
          />
          <span className="ml-auto whitespace-nowrap pl-1 text-sm text-slate-500">người</span>
        </div>
      </FormField>
      <FormField label="Thể loại VR" htmlFor="fmi_ticket_vr_genre">
        <Input
          id="fmi_ticket_vr_genre"
          placeholder="Phiêu lưu, Kinh dị"
          value={editData?.vr_genre || ''}
          onChange={(event) => setEditData({ ...editData, vr_genre: event.target.value })}
          className={cn(ADMIN_INPUT, 'bg-white')}
        />
      </FormField>
    </div>
  );
}

/** Where the package shows: its place in the list, members only, active. */
function PackageDisplaySection({ editData, setEditData, errors, clearError }: FormProps) {
  const hasPermission = useHasStaffPermission();
  // Editing: turning the package on or off is its own right (the server ignores it otherwise)
  const activeLockedReason = editData?.id && !hasPermission('tickets', 'toggle_status') ? 'Cần quyền Bật/tắt để đổi trạng thái' : '';
  const switch_box = (label: string, id: string, checked: boolean, onChange: (checked: boolean) => void, disabledReason = '') => (
    <label
      htmlFor={id}
      title={disabledReason || undefined}
      className={cn(
        'flex h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3',
        disabledReason ? 'cursor-not-allowed bg-slate-50' : 'cursor-pointer'
      )}
    >
      <span className="truncate text-sm text-slate-700">{label}</span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={!!disabledReason} className="shrink-0" />
    </label>
  );
  return (
    <FormSection title="Hiển thị">
      {/* One row from 1280px wide; below that the two switches would not fit beside the order box, so "Hoạt động" wraps */}
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)]">
        <FormField label="Thứ tự" htmlFor="fmi_ticket_display_order" error={errors.display_order}>
          <IntegerInput
            id="fmi_ticket_display_order"
            label="Thứ tự"
            fallback={0}
            min={0}
            placeholder="0"
            value={editData?.display_order ?? 0}
            onValueChange={(display_order) => {
              setEditData({ ...editData, display_order });
              clearError('display_order');
            }}
            hasError={!!errors.display_order}
          />
        </FormField>
        {switch_box('Chỉ thành viên', 'fmi_ticket_is_member_only', !!editData?.is_member_only, (checked) =>
          setEditData({ ...editData, is_member_only: checked })
        )}
        {switch_box(
          'Hoạt động',
          'fmi_ticket_is_active',
          editData?.is_active !== false,
          (checked) => setEditData({ ...editData, is_active: checked }),
          activeLockedReason
        )}
      </div>
    </FormSection>
  );
}

// ==== RIGHT COLUMN ====

/**
 * The cover of a VR package, like the movie poster: a chosen file is only previewed here and uploaded when the form is
 * saved (cancelling leaves nothing behind). "Dán URL ảnh" takes the address of an image already online.
 */
function VrCoverSection({ editData, setEditData, errors, clearError }: FormProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [showUrlBox, setShowUrlBox] = useState(false);
  const cover = editData?.cover_image || '';

  const take_file = (file: File | undefined) => {
    if (!file) return;
    if (editData?.cover_file && cover.startsWith('blob:')) URL.revokeObjectURL(cover);
    setEditData({ ...editData, cover_file: file, cover_image: URL.createObjectURL(file) });
    clearError('cover_image');
  };
  const clear_cover = () => {
    if (editData?.cover_file && cover.startsWith('blob:')) URL.revokeObjectURL(cover);
    setEditData({ ...editData, cover_file: undefined, cover_image: '' });
    clearError('cover_image');
  };

  return (
    <FormSection
      title="Ảnh bìa"
      action={
        <div className="flex items-center gap-3 text-xs font-semibold">
          {cover && (
            <button type="button" onClick={clear_cover} className="text-red-600 hover:underline">
              Xóa ảnh
            </button>
          )}
          <button type="button" onClick={() => setShowUrlBox(!showUrlBox)} className="inline-flex items-center gap-1 text-blue-600 hover:underline">
            <Link2 className="h-3.5 w-3.5" /> Dán URL ảnh
          </button>
        </div>
      }
    >
      {showUrlBox && (
        <Input
          aria-label="URL ảnh bìa"
          placeholder="https://..."
          value={editData?.cover_file ? '' : cover}
          onChange={(event) => {
            setEditData({ ...editData, cover_file: undefined, cover_image: event.target.value });
            clearError('cover_image');
          }}
          className={cn(ADMIN_INPUT, 'mb-3')}
        />
      )}
      <label
        id="fmi_ticket_cover"
        tabIndex={0}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          take_file(event.dataTransfer.files?.[0]);
        }}
        className={cn(
          // 16:9 like the cover on the website, kept to 304px wide so the VR form fits a 1440x900 screen
          'group relative mx-auto block aspect-video w-full max-w-[19rem] cursor-pointer overflow-hidden rounded-xl border-2 border-dashed bg-slate-50 transition-colors',
          isDragging ? 'border-blue-500 bg-blue-50' : errors.cover_image ? 'border-red-400' : 'border-slate-200 hover:border-blue-300'
        )}
      >
        {cover ? (
          <>
            <img src={cover} alt="Xem trước ảnh bìa VR" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
              Đổi ảnh
            </span>
          </>
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-slate-400">
            <Plus className="h-6 w-6" />
            <span className="text-xs font-medium">Kéo thả hoặc bấm để chọn ảnh (tỉ lệ 16:9)</span>
          </span>
        )}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={(event) => {
            take_file(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      {errors.cover_image ? (
        <p className="mt-2 text-xs font-medium text-red-600">{errors.cover_image}</p>
      ) : (
        <p className="mt-2 text-center text-xs text-slate-500">
          {IMAGE_HINT}{editData?.cover_file ? ' · tải lên khi bấm ' + (editData?.id ? 'Lưu' : 'Tạo mới') : ''}
        </p>
      )}
    </FormSection>
  );
}

/** "Bán ở chi nhánh": chosen first, the movie list and the hidden warning depend on it. */
function PackageBranchSection(props: SectionProps) {
  const { editData, errors, branchOptions, branchRequired } = props;
  const scope = branch_scope_of(editData);
  const chosenIds = ticked_branch_ids_of(editData, branchOptions);
  const allTicked = branchOptions.length > 0 && branchOptions.every((branch) => chosenIds.includes(branch.id));
  const { on_branch_change: set_branches } = use_branch_change_with_movies(props);
  const tick_all = () => set_branches({ all_branches: false, branch_ids: allTicked ? [] : branchOptions.map((branch) => branch.id) });
  return (
    <FormSection
      title={
        <>
          Bán ở chi nhánh
          {branchRequired && <span className="text-red-500">*</span>}
        </>
      }
      action={
        branchOptions.length > 0 && (
          <span className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">
              Đã chọn {chosenIds.length}/{branchOptions.length}
            </span>
            {branchOptions.length > 1 && (
              <button type="button" onClick={tick_all} className="font-semibold text-blue-600 hover:underline">
                {branch_tick_all_label(allTicked, branchOptions.length)}
              </button>
            )}
          </span>
        )
      }
    >
      <div id="fmi_ticket_branches">
        <BranchMultiSelect
          branches={branchOptions}
          value={scope}
          isLoading={branchOptions.length === 0}
          // No "every branch" for a package (prices differ by branch): a branch opened later is ticked by hand
          allowAll={false}
          columns={2}
          showTickAll={false}
          onChange={set_branches}
        />
      </div>
      {errors.branch_ids && <p className="mt-2 text-xs font-medium text-red-600">{errors.branch_ids}</p>}
    </FormSection>
  );
}

// ==== AUTO TICK OF THE MOVIES OF A BRANCH ====

/** The ticked branches (a package of every branch, from before the rule "no every branch", ticks them all). */
function ticked_branch_ids_of(editData: any, branchOptions: BranchOption[]): number[] {
  const scope = branch_scope_of(editData);
  return scope.all_branches ? branchOptions.map((branch) => branch.id) : scope.branch_ids;
}

/** Only "Chọn phim" names its movies; "Mọi phim ở chi nhánh" already takes them all and a VR package has none. */
function auto_tick_applies(editData: any): boolean {
  return !is_vr_package(editData) && editData?.movie_scope !== 'all_at_branch';
}

type BranchMovieCache = {
  /** The movies of these branches, or null while one of them is not loaded */
  movies_of: (branch_ids: number[]) => Map<number, ScopedMovie[]> | null;
  /** Loads the branches not loaded yet; false when the server could not be reached */
  load: (branch_ids: number[]) => Promise<boolean>;
  /** Title of a loaded movie, for a chip the picker list does not hold (it lists at most MOVIE_PAGE_SIZE movies) */
  title_of: (movie_id: number) => string | undefined;
};

/**
 * The active movies each branch shows, asked from the server per branch (not taken from the picker list: that one is
 * cut at MOVIE_PAGE_SIZE and follows the search box). Kept while the form is open, read again at the next open.
 * "Active" is the picker's own filter (status 'active' = is_active): a movie has no separate coming-soon status, a
 * movie not released yet is active too, so it is ticked like the others.
 */
function use_branch_movie_cache(isOpen: boolean): BranchMovieCache {
  const loadedRef = useRef(new Map<number, ScopedMovie[]>());
  useEffect(() => {
    if (isOpen) loadedRef.current = new Map();
  }, [isOpen]);

  const movies_of = (branch_ids: number[]) => {
    const loaded = loadedRef.current;
    return branch_ids.every((id) => loaded.has(id)) ? loaded : null;
  };
  const load = async (branch_ids: number[]) => {
    // The map of this open: a reply that comes after the form was closed and opened again lands in the old one
    const loaded = loadedRef.current;
    const missing = branch_ids.filter((id) => !loaded.has(id));
    try {
      const lists = await Promise.all(missing.map((id) => getAllMoviesForPicker({ status: 'active', branch_id: id })));
      lists.forEach((list, index) => loaded.set(missing[index], list.items.map(scoped_movie_of)));
      return true;
    } catch {
      return false;
    }
  };
  const title_of = (movie_id: number) => {
    for (const list of loadedRef.current.values()) {
      const movie = list.find((item) => item.id === movie_id);
      if (movie) return movie.title;
    }
    return undefined;
  };
  return { movies_of, load, title_of };
}

/**
 * The onChange of "Bán ở chi nhánh": sets the branches and, with "Chọn phim", ticks the movies of a ticked branch and
 * unticks those of an unticked one (rule and toast in package-movie-autotick.ts). Only a user tick calls it, so opening
 * a package never changes its movies. The branches change at once (a tick never waits for the server); movies of a
 * branch not loaded yet follow after the fetch, on top of the latest form data since the user may have changed more.
 */
function use_branch_change_with_movies({ editData, setEditData, clearError, branchOptions, isOpen, branchMovies }: SectionProps) {
  // setEditData takes a whole object: an answer that comes later must build on the data of that moment
  const latestRef = useRef(editData);
  latestRef.current = editData;
  // Counts the opens of the form, so an answer for a package closed meanwhile is dropped
  const openCountRef = useRef(0);
  useEffect(() => {
    if (isOpen) openCountRef.current += 1;
  }, [isOpen]);

  const commit = (data: any) => {
    latestRef.current = data;
    setEditData(data);
  };
  const branch_name = (id: number) => branchOptions.find((branch) => branch.id === id)?.name || `chi nhánh #${id}`;
  const with_movies = (data: any, change: BranchChange, movies_by_branch: Map<number, ScopedMovie[]>) => {
    const movie_ids = id_list_of(data?.movie_ids);
    const ticked_branch_ids = ticked_branch_ids_of(data, branchOptions);
    const result = movie_ids_after_branch_change({ movie_ids, ticked_branch_ids, change, movies_by_branch });
    return { data: { ...data, movie_ids: result.movie_ids }, message: auto_tick_message(result, change, branch_name) };
  };
  const tell = (message: string) => {
    if (!message) return;
    notify.success(message);
    clearError('movie_ids');
  };

  const apply_after_load = (change: BranchChange, touched: number[], openCount: number) => {
    const latest = latestRef.current;
    const loaded = branchMovies.movies_of(touched);
    if (!loaded || openCount !== openCountRef.current || !auto_tick_applies(latest)) return;
    // Only the part of this change the user has not undone while the movies were loading
    const ticked = ticked_branch_ids_of(latest, branchOptions);
    const still = { added: change.added.filter((id) => ticked.includes(id)), removed: change.removed.filter((id) => !ticked.includes(id)) };
    const next = with_movies(latest, still, loaded);
    if (!next.message) return;
    commit(next.data);
    tell(next.message);
  };

  // Sets nextData and applies the rule for `change` (movies of a branch not loaded yet follow after the fetch)
  const apply_change = (nextData: any, change: BranchChange) => {
    const touched = [...change.added, ...change.removed];
    if (!auto_tick_applies(nextData) || touched.length === 0) return commit(nextData);
    const cached = branchMovies.movies_of(touched);
    if (cached) {
      const next = with_movies(nextData, change, cached);
      commit(next.message ? next.data : nextData);
      return tell(next.message);
    }
    commit(nextData);
    const openCount = openCountRef.current;
    branchMovies.load(touched).then((ok) => {
      if (ok) apply_after_load(change, touched, openCount);
      else notify.error('Không tải được phim của chi nhánh, hãy chọn phim bằng tay');
    });
  };

  // A tick or untick in "Bán ở chi nhánh"
  const on_branch_change = (scope: BranchScope) => {
    const nextData = { ...editData, ...scope };
    clearError('branch_ids');
    apply_change(nextData, branch_change(ticked_branch_ids_of(editData, branchOptions), ticked_branch_ids_of(nextData, branchOptions)));
  };
  // Switching from "Mọi phim ở chi nhánh" to "Chọn phim": the movies of the branches already ticked are ticked, as if
  // each branch had just been ticked (movies chosen before stay)
  const on_choose_movies = () => {
    clearError('movie_ids');
    apply_change({ ...editData, movie_scope: 'selected' }, { added: ticked_branch_ids_of(editData, branchOptions), removed: [] });
  };
  return { on_branch_change, on_choose_movies };
}

/** "Phim áp dụng": every movie shown at the branch, or the chosen ones (chips on top, then search and list). */
function PackageMovieSection(props: SectionProps) {
  const { editData, setEditData, errors, clearError, branchOptions, isOpen, branchMovies } = props;
  const { on_choose_movies } = use_branch_change_with_movies(props);
  const scopeOfMovies = editData?.movie_scope === 'all_at_branch' ? 'all_at_branch' : 'selected';
  const selectedIds = id_list_of(editData?.movie_ids);
  const hiddenBranches = use_hidden_branches_preview(editData, isOpen);
  // The warning only makes sense once the package names its movies (or takes every movie of the branch)
  const showHiddenLine = scopeOfMovies === 'all_at_branch' || selectedIds.length > 0;

  const set_scope = (next: 'all_at_branch' | 'selected') => {
    if (next === scopeOfMovies) return;
    if (next === 'selected') return on_choose_movies();
    setEditData({ ...editData, movie_scope: next });
    clearError('movie_ids');
  };
  // A small switch in the section title (not two cards), so the movie list gets that height
  const scope_option = (value: 'all_at_branch' | 'selected', label: string, hint: string) => {
    const active = scopeOfMovies === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={active}
        title={hint}
        onClick={() => set_scope(value)}
        className={cn(
          'whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold normal-case tracking-normal transition-colors',
          active ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <FormSection
      title="Phim áp dụng"
      className="flex flex-1 flex-col"
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {scopeOfMovies === 'selected' && <span className="text-xs font-semibold text-blue-600">Đã chọn {selectedIds.length}</span>}
          <div className="inline-flex gap-0.5 rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="Phim áp dụng">
            {scope_option('all_at_branch', 'Mọi phim ở chi nhánh', 'Mọi phim chiếu ở chi nhánh của gói, gồm cả phim thêm sau này')}
            {scope_option('selected', 'Chọn phim', 'Chỉ các phim được chọn')}
          </div>
        </div>
      }
    >
      <div id="fmi_ticket_movies" className="flex flex-1 flex-col gap-2">
        {scopeOfMovies === 'all_at_branch' && (
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Gói dùng được cho mọi phim đang chiếu ở chi nhánh đã chọn, gồm cả phim thêm sau này.
          </p>
        )}
        {scopeOfMovies === 'selected' && (
          <MoviePicker
            editData={editData}
            setEditData={setEditData}
            clearError={clearError}
            branchOptions={branchOptions}
            isOpen={isOpen}
            selectedIds={selectedIds}
            branchMovies={branchMovies}
          />
        )}
        {errors.movie_ids && <p className="text-xs font-medium text-red-600">{errors.movie_ids}</p>}
        {showHiddenLine && <HiddenBranchesLine branches={hiddenBranches} />}
      </div>
    </FormSection>
  );
}

// ==== MOVIE PICKER ====

type PickerProps = Pick<SectionProps, 'editData' | 'setEditData' | 'clearError' | 'branchOptions' | 'isOpen' | 'branchMovies'> & {
  selectedIds: number[];
};

/** Chips of the chosen movies, the search box and the list (shown at the chosen branches first, then the others). */
function MoviePicker({ editData, setEditData, clearError, branchOptions, isOpen, selectedIds, branchMovies }: PickerProps) {
  const [search, setSearch] = useState('');
  const [movies, setMovies] = useState<any[]>([]);
  const [movieTotal, setMovieTotal] = useState(0);
  // The movie list request is running (true until the first reply, so the empty text does not flash)
  const [moviesLoading, setMoviesLoading] = useState(true);
  // Every movie seen so far, by id, to name the chosen ones that the current search does not list
  const [knownMovies, setKnownMovies] = useState<Record<number, any>>({});
  const [showAllChips, setShowAllChips] = useState(false);

  const remember_movies = (list: any[]) =>
    setKnownMovies((previous) => {
      const next = { ...previous };
      list.forEach((movie) => {
        next[Number(movie.id)] = { ...next[Number(movie.id)], ...movie };
      });
      return next;
    });

  // Names of the movies the package already has (the list row may not carry them; the detail does)
  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(editData?.movies)) remember_movies(editData.movies);
    const sourceId = Number(editData?.id || editData?.clone_source_id || 0);
    if (sourceId && selectedIds.length > 0) {
      getTicketById(sourceId)
        .then((response: any) => {
          const detail = response?.item ?? response;
          if (Array.isArray(detail?.movies)) remember_movies(detail.movies);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // The server searches by title, so any movie can be picked, not only the first page
  useEffect(() => {
    if (!isOpen) return;
    const text = search.trim();
    const timer = setTimeout(
      () => {
        setMoviesLoading(true);
        getMoviesAdmin({ status: 'active', pageSize: MOVIE_PAGE_SIZE, q: text, picker: true })
          .then((response) => {
            setMovies(response.items);
            setMovieTotal(Number(response.total ?? response.items.length));
            remember_movies(response.items);
          })
          .catch(() => notify.error('Không tải được danh sách phim'))
          .finally(() => setMoviesLoading(false));
      },
      text ? MOVIE_SEARCH_DEBOUNCE_MS : 0
    );
    return () => clearTimeout(timer);
  }, [isOpen, search]);

  const set_ids = (ids: number[]) => {
    setEditData({ ...editData, movie_ids: Array.from(new Set(ids)) });
    clearError('movie_ids');
  };
  const toggle_movie = (movieId: number, checked: boolean) => {
    const others = selectedIds.filter((id) => id !== movieId);
    set_ids(checked ? [...others, movieId] : others);
  };
  const toggle_group = (items: any[]) => {
    const groupIds = items.map((movie) => Number(movie.id));
    const wholeGroup = groupIds.every((id) => selectedIds.includes(id));
    set_ids(wholeGroup ? selectedIds.filter((id) => !groupIds.includes(id)) : [...selectedIds, ...groupIds]);
  };

  const groups = useMemo(() => movie_groups_for_package(movies, editData, branchOptions, selectedIds), [movies, editData, branchOptions, selectedIds]);

  return (
    <>
      <SelectedMovieChips
        selectedIds={selectedIds}
        title_of={(movieId) => knownMovies[movieId]?.title || branchMovies.title_of(movieId)}
        showAll={showAllChips}
        setShowAll={setShowAllChips}
        onRemove={(movieId) => toggle_movie(movieId, false)}
        onClear={() => set_ids([])}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          id="fmi_ticket_movie_search"
          placeholder="Tìm phim theo tên..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Tìm phim cho gói"
          className={cn(ADMIN_INPUT, 'pl-9')}
        />
      </div>
      {/* Grows to fill the column (no taller than the left column needs), never lower than MOVIE_LIST_MIN_HEIGHT */}
      <div
        className="flex-1 basis-0 overflow-y-auto rounded-xl border border-slate-200 bg-white px-1.5 pb-1.5"
        style={{ minHeight: MOVIE_LIST_MIN_HEIGHT }}
      >
        {groups.length === 0 && moviesLoading && ticked_branch_ids_of(editData, branchOptions).length > 0 ? (
          <InlineLoading text="Đang tải phim..." />
        ) : groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">{empty_picker_text(search, editData, branchOptions)}</p>
        ) : (
          groups.map((group) => (
            <div key={group.key}>
              {group.label && (
                <BranchGroupHeader
                  label={group.label}
                  count={group.items.length}
                  all_selected={group.items.every((movie: any) => selectedIds.includes(Number(movie.id)))}
                  on_toggle={() => toggle_group(group.items)}
                />
              )}
              {group.items.map((movie: any) => (
                <MovieRow
                  key={movie.id}
                  movie={movie}
                  checked={selectedIds.includes(Number(movie.id))}
                  dimmed={group.key === 'elsewhere'}
                  branchOptions={branchOptions}
                  onToggle={(checked) => toggle_movie(Number(movie.id), checked)}
                />
              ))}
            </div>
          ))
        )}
      </div>
      {movieTotal > movies.length && (
        <p className="text-xs text-slate-500">
          Đang hiện {movies.length}/{movieTotal} phim. Gõ tên phim để tìm thêm.
        </p>
      )}
    </>
  );
}

type MovieGroup = { key: string; label: string; items: any[] };

/** Why the movie list is empty: no branch ticked yet, a search with no result, or no movie at the ticked branches. */
function empty_picker_text(search: string, editData: any, branchOptions: BranchOption[]): string {
  if (ticked_branch_ids_of(editData, branchOptions).length === 0) return 'Chọn chi nhánh ở trên để thấy phim của chi nhánh đó';
  if (search.trim()) return 'Không tìm thấy phim nào ở chi nhánh đã chọn';
  return 'Chi nhánh đã chọn chưa có phim nào đang hoạt động';
}

/**
 * The movies shown at the ticked branches only: a movie of another branch is not offered. A movie already chosen that
 * none of the ticked branches shows (an older package, or a branch unticked since) is listed apart, dimmed, so it can
 * still be unticked. No branch ticked: no movie listed (the picker asks for a branch first).
 */
function movie_groups_for_package(movies: any[], editData: any, branchOptions: BranchOption[], selectedIds: number[]): MovieGroup[] {
  const scope = branch_scope_of(editData);
  const packageIds = scope.all_branches ? branchOptions.map((branch) => branch.id) : scope.branch_ids;
  const shownHere: any[] = [];
  const elsewhere: any[] = [];
  movies.forEach((movie) => {
    const movieScope = branch_scope_of(movie);
    const shown = packageIds.length > 0 && (movieScope.all_branches || movieScope.branch_ids.some((id) => packageIds.includes(id)));
    if (shown) shownHere.push(movie);
    else if (selectedIds.includes(Number(movie.id))) elsewhere.push(movie);
  });
  const placeName =
    packageIds.length === 1
      ? `Chiếu ở ${branchOptions.find((branch) => branch.id === packageIds[0])?.name || 'chi nhánh đã chọn'}`
      : `Chiếu ở ${packageIds.length} chi nhánh đã chọn`;
  const groups: MovieGroup[] = [];
  if (shownHere.length > 0) groups.push({ key: 'here', label: placeName, items: shownHere });
  if (elsewhere.length > 0) groups.push({ key: 'elsewhere', label: 'Đã chọn, không chiếu ở chi nhánh đã chọn', items: elsewhere });
  return groups;
}

function MovieRow({
  movie,
  checked,
  dimmed,
  branchOptions,
  onToggle
}: {
  movie: any;
  checked: boolean;
  dimmed: boolean;
  branchOptions: BranchOption[];
  onToggle: (checked: boolean) => void;
}) {
  const rowId = `fmi_ticket_movie_${movie.id}`;
  return (
    <div className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-slate-50', dimmed && !checked && 'opacity-60')}>
      <Checkbox id={rowId} checked={checked} onCheckedChange={(next) => onToggle(Boolean(next))} />
      <label htmlFor={rowId} className="min-w-0 flex-1 cursor-pointer truncate text-sm text-slate-700" title={movie.title}>
        {movie.title}
      </label>
      {dimmed && <BranchTag all_branches={movie.all_branches} branch_ids={movie.branch_ids} branches={branchOptions} />}
    </div>
  );
}

/** The chosen movies as chips, so they are seen without scrolling the list. */
function SelectedMovieChips({
  selectedIds,
  title_of,
  showAll,
  setShowAll,
  onRemove,
  onClear
}: {
  selectedIds: number[];
  // Movies picked by the branch tick may be missing from the picker list
  title_of: (movieId: number) => string | undefined;
  showAll: boolean;
  setShowAll: (show: boolean) => void;
  onRemove: (movieId: number) => void;
  onClear: () => void;
}) {
  if (selectedIds.length === 0) return null;
  const shown = showAll ? selectedIds : selectedIds.slice(0, VISIBLE_MOVIE_CHIPS);
  const hiddenCount = selectedIds.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((movieId) => {
        const title = title_of(movieId) || 'Đang tải tên phim...';
        return (
          <span
            key={movieId}
            className="inline-flex max-w-[14rem] items-center gap-1 rounded-md border border-blue-100 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700"
          >
            <span className="truncate" title={title}>
              {title}
            </span>
            <button
              type="button"
              onClick={() => onRemove(movieId)}
              className="opacity-70 hover:opacity-100"
              aria-label={`Bỏ phim ${title}`}
              title="Bỏ phim này"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        );
      })}
      <span className="text-xs text-slate-500">
        {hiddenCount > 0 && (
          <button type="button" onClick={() => setShowAll(true)} className="font-semibold text-blue-600 hover:underline">
            +{hiddenCount} phim
          </button>
        )}
        {showAll && selectedIds.length > VISIBLE_MOVIE_CHIPS && (
          <button type="button" onClick={() => setShowAll(false)} className="font-semibold text-blue-600 hover:underline">
            Thu gọn
          </button>
        )}
        {' · '}
        <button type="button" onClick={onClear} className="font-semibold text-slate-500 hover:text-red-600 hover:underline">
          Bỏ chọn hết
        </button>
      </span>
    </div>
  );
}

// ==== HIDDEN WARNING ====

/** One line instead of one per branch; "Xem" lists the branches. Saving stays allowed. */
function HiddenBranchesLine({ branches }: { branches: HiddenAtBranch[] }) {
  const [open, setOpen] = useState(false);
  if (branches.length === 0) return null;
  const single = branches.length === 1;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      <p className="flex items-start gap-1.5">
        <AlertTriangle className="mt-[1px] h-3.5 w-3.5 shrink-0 text-amber-600" />
        <span>
          Gói sẽ bị ẩn ở{' '}
          {single ? (
            <strong title={branches[0].name}>{short_branch_name(branches[0].name)}</strong>
          ) : (
            `${branches.length} chi nhánh`
          )}{' '}
          (không có phim nào của gói chiếu ở đó)
          {!single && (
            <>
              {' · '}
              <button type="button" onClick={() => setOpen(!open)} className="font-semibold underline">
                {open ? 'Ẩn' : 'Xem'}
              </button>
            </>
          )}
        </span>
      </p>
      {open && !single && <p className="mt-1 pl-5">{branches.map((branch) => branch.name).join(', ')}</p>}
    </div>
  );
}
