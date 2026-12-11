/*
 * The post form shared by the create page (PostCreate) and the edit / view page (PostEdit).
 *
 * In this file, in order:
 * - CONSTANTS: look of the controls
 * - SMALL PARTS: image drop zone, address line, Google preview
 * - PAGE PARTS: sticky page header, leave confirmation, branch list loader, image upload
 * - THE FORM: left the content (title, address, what the news list shows, text) and under it the optional
 *   "Google & chia sẻ" card with every field open; right the "Hiển thị" card. From 1280px the right column sticks
 *   while the page scrolls; below that "Hiển thị" sits between the content and "Google & chia sẻ".
 *
 * The pages keep the loading, the saving and their header buttons; the fields, their order and their errors are here.
 */
import React, { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { ArrowDown, ArrowLeft, Eye, ImagePlus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { BranchMultiSelect } from '@/components/admin/BranchMultiSelect';
import { ConfirmDialog } from '@/components/admin/common/ConfirmDialog';
import { FormField, FormSection } from '@/components/admin/common/FormField';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { VnDateTimeInput } from '@/components/admin/common/VnDateTimeInput';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_INPUT, ADMIN_TEXTAREA } from '@/components/admin/common/adminTokens';
import {
  IMAGE_ACCEPT,
  POST_IMAGE_HINT,
  POST_IMAGE_MAX_BYTES,
  image_file_error
} from '@/components/admin/common/imageFileRules';
import { PostRichTextEditor, useStickyHeaderHeight } from '@/components/admin/content/PostRichTextEditor';
import { getAdminBranchOptions } from '@/lib/api';
import { uploadDirectToCloudinary } from '@/lib/api/uploads';
import { branch_scope_of } from '@/lib/branch-scope';
import { formatVnDateTime } from '@/lib/format';
import { getPublicPostUrl, getPublicSiteBaseUrl } from '@/lib/site-url';
import { cn, formatToVNDatetimeLocal, vnDatetimeLocalToUTC } from '@/lib/utils';
import {
  POST_EXCERPT_ADVISED,
  POST_META_DESCRIPTION_MAX,
  POST_SEO_TITLE_MAX,
  make_post_slug,
  post_share_preview,
  type PostErrorField,
  type PostFormData,
  type PostFormErrors
} from '@/lib/post-form';

// ==== CONSTANTS ====

const POST_SELECT_CLASS =
  'h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/20 focus-visible:border-blue-600 disabled:cursor-not-allowed disabled:opacity-50';
// Amber frame of a field changed since the last save (edit page only)
const POST_CHANGED_CLASS = 'border-amber-500 ring-1 ring-amber-500';
// Red frame of a field with an error
const POST_INVALID_CLASS = 'border-red-400 ring-1 ring-red-400';
// Gap between the page's sticky header and the sticky right column
const SIDE_STICKY_GAP = 16;
// Height of the admin top bar above the scroll area (the right column must fit under it)
const ADMIN_TOPBAR_HEIGHT = 64;

// Which error a change of these fields clears
const ERROR_OF_FIELD: Partial<Record<keyof PostFormData, PostErrorField>> = {
  title: 'title',
  content: 'content',
  imageFile: 'featured_image',
  featured_image: 'featured_image',
  all_branches: 'branches',
  branch_ids: 'branches',
  ogImageFile: 'og_image',
  og_image: 'og_image'
};

// ==== SMALL PARTS ====

// Image picker: drop a file or click; shows the picture with "Đổi ảnh" on hover and "Gỡ ảnh" under it.
// The file is only checked here; it is uploaded when the post is saved.
function PostImageDrop({
  id,
  url,
  aspectClass,
  fill = false,
  hint,
  error,
  changed,
  disabled,
  onPick,
  onClear
}: {
  id: string;
  url?: string;
  aspectClass: string;
  // Grow to the height of the row it sits in (the frame takes what the hint line leaves; aspectClass is then a lowest
  // height), so it lines up with the fields beside it
  fill?: boolean;
  hint: string;
  error?: string;
  changed?: boolean;
  disabled?: boolean;
  onPick: (file: File) => void;
  onClear: () => void;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const take_file = (file: File | undefined) => {
    if (file && !disabled) onPick(file);
  };

  const frame_class = cn(
    'group relative block w-full overflow-hidden rounded-xl border-2 border-dashed bg-white transition-colors',
    aspectClass,
    fill && 'flex-1',
    disabled ? 'cursor-default' : 'cursor-pointer',
    isDragging
      ? 'border-blue-500 bg-blue-50'
      : error
        ? 'border-red-400'
        : changed
          ? 'border-amber-500'
          : url
            ? 'border-slate-200 border-solid'
            : 'border-slate-300 hover:border-blue-400'
  );

  // View only: the picture opens full size, nothing can be picked
  if (disabled) {
    return url ? (
      <button type="button" id={id} className={frame_class} onClick={() => window.open(url, '_blank', 'noopener,noreferrer')} title="Bấm để xem ảnh lớn">
        <img src={url} alt="Ảnh đã chọn" className="h-full w-full object-cover" />
      </button>
    ) : (
      <div id={id} className={cn(frame_class, 'flex items-center justify-center text-xs text-slate-400')}>
        Chưa có ảnh
      </div>
    );
  }

  return (
    <div className={cn(fill && 'flex flex-1 flex-col')}>
      <label
        id={id}
        tabIndex={0}
        className={frame_class}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          take_file(event.dataTransfer.files?.[0]);
        }}
      >
        {url ? (
          <>
            <img src={url} alt="Ảnh đã chọn" className="h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
              Đổi ảnh
            </span>
          </>
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center text-slate-500">
            <ImagePlus className="h-6 w-6 text-slate-400" />
            <span className="text-xs">Kéo thả hoặc bấm để chọn ảnh</span>
          </span>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_ACCEPT}
          className="hidden"
          onChange={(event) => {
            take_file(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      <div className="mt-1.5 flex items-start justify-between gap-2 text-xs">
        {error ? <span className="font-medium text-red-600">{error}</span> : <span className="text-slate-500">{hint}</span>}
        {url && (
          <button type="button" onClick={onClear} className="shrink-0 font-semibold text-red-600 hover:underline">
            Gỡ ảnh
          </button>
        )}
      </div>
    </div>
  );
}

// The post's address as one line under the title; "Sửa" opens the input (a published post warns that old links break)
function PostSlugLine({
  slug,
  title,
  disabled,
  changed,
  isPublished,
  onChange
}: {
  slug: string;
  title: string;
  disabled?: boolean;
  changed?: boolean;
  isPublished?: boolean;
  onChange: (slug: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const site_host = getPublicSiteBaseUrl().replace(/^https?:\/\//, '');

  if (!isEditing) {
    return (
      <div className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
        <span className="shrink-0">Đường dẫn:</span>
        <span className={cn('truncate font-medium text-slate-700', changed && 'text-amber-700')} title={slug ? getPublicPostUrl(slug) : undefined}>
          {site_host}/bai-viet/{slug || <span className="font-normal text-slate-400">(tự tạo từ tiêu đề)</span>}
        </span>
        {!disabled && (
          <button type="button" onClick={() => setIsEditing(true)} className="shrink-0 font-semibold text-blue-600 hover:underline">
            Sửa
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-sm text-slate-400">/bai-viet/</span>
        <Input
          id="fmi_post_slug"
          autoFocus
          className={cn(ADMIN_INPUT, 'flex-1', changed && POST_CHANGED_CLASS)}
          value={slug}
          onChange={(event) => onChange(event.target.value)}
          placeholder="tu-dong-tao-tu-tieu-de"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onChange(make_post_slug(title))}
          title="Tạo lại đường dẫn từ tiêu đề"
          aria-label="Tạo lại đường dẫn từ tiêu đề"
          className="h-10 w-10 shrink-0 rounded-xl border-slate-200 text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Button type="button" variant="outline" onClick={() => setIsEditing(false)} className="h-10 shrink-0 rounded-xl border-slate-200 px-3 text-sm">
          Xong
        </Button>
      </div>
      {isPublished && <p className="text-xs text-amber-700">Bài đã xuất bản: đổi đường dẫn thì link cũ đã chia sẻ sẽ không mở được.</p>}
    </div>
  );
}

// How many "Google & chia sẻ" fields hold a value of their own (the others take the title, summary or cover image)
function share_custom_count(data: PostFormData): number {
  const own = [
    data.seo_title,
    data.meta_description,
    data.og_image || data.ogImageFile,
    data.meta_keywords,
    data.canonical_url,
    data.schema_type && data.schema_type !== 'Article'
  ];
  return own.filter(Boolean).length;
}

// One line in the sticky "Hiển thị" column that says what "Google & chia sẻ" holds and jumps to it: that card sits under
// the content, so on a long post it is far down the page, while this line stays in sight (wide screens only, where the
// column sticks; on narrow ones the card comes right after "Hiển thị")
// Its line, most urgent first: a wrong share image, then no description at all (Google gets the stock sentence), then
// what is filled in
function share_status(data: PostFormData, hasError: boolean): { text: string; className: string } {
  if (hasError) return { text: 'Ảnh chia sẻ chưa hợp lệ', className: 'font-medium text-red-600' };
  if (!data.meta_description?.trim() && !data.excerpt?.trim()) {
    return { text: 'Chưa có mô tả: Google đang dùng câu mẫu', className: 'font-medium text-amber-600' };
  }
  const ownCount = share_custom_count(data);
  if (ownCount > 0) return { text: `Đã ghi riêng ${ownCount} mục`, className: 'text-slate-600' };
  return { text: 'Đang tự lấy từ tiêu đề, tóm tắt, ảnh đại diện', className: 'text-slate-600' };
}

function ShareShortcut({ data, hasError, viewOnly, onGo }: { data: PostFormData; hasError: boolean; viewOnly?: boolean; onGo: () => void }) {
  const status = share_status(data, hasError);
  return (
    <button
      type="button"
      onClick={onGo}
      className="hidden w-full items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-3 text-left transition-colors hover:border-blue-400 hover:bg-blue-50 xl:flex"
    >
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-800">Google & chia sẻ</span>
        <span className={cn('mt-0.5 block text-xs', status.className)}>{status.text}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-semibold text-blue-700">
        {viewOnly ? 'Xem' : 'Sửa'}
        <ArrowDown className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

// How the post shows in Google, with the fallbacks of the customer site (empty fields take the title / summary)
function GooglePreview({ data }: { data: PostFormData }) {
  const preview = post_share_preview(data);
  const site_host = getPublicSiteBaseUrl().replace(/^https?:\/\//, '');
  return (
    <div className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs text-emerald-700">
          {site_host} › bai-viet › {data.slug || '...'}
        </p>
        <p className="mt-0.5 line-clamp-2 text-[15px] font-medium leading-snug text-[#1a0dab]">{preview.title || 'Tiêu đề bài viết'}</p>
        <p className="mt-0.5 line-clamp-3 text-xs leading-relaxed text-slate-600">{preview.description || 'Mô tả ngắn của bài viết'}</p>
      </div>
      {preview.image && <img src={preview.image} alt="Ảnh khi chia sẻ" className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover" />}
    </div>
  );
}

// Text counter under a field: "12/60"
function CharCount({ count, max, className }: { count: number; max: number; className?: string }) {
  return (
    <span className={cn('shrink-0 tabular-nums', className)}>
      {count}/{max}
    </span>
  );
}

// ==== PAGE PARTS ====

/** Sticky page header of the create and edit pages: back, title, status (+ "Chưa lưu"), facts, buttons. */
export function PostPageHeader({
  headerRef,
  title,
  status,
  isDirty,
  facts,
  onBack,
  actions
}: {
  headerRef: RefObject<HTMLDivElement>;
  title: string;
  status: React.ReactNode;
  isDirty: boolean;
  facts?: { view_count?: number; created_at?: string; updated_at?: string; created_by_staff_name?: string | null; updated_by_staff_name?: string | null } | null;
  onBack: () => void;
  actions: React.ReactNode;
}) {
  return (
    <div ref={headerRef} className="sticky -top-4 z-10 border-b border-slate-200 bg-white md:-top-6">
      <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8 [&>div]:mb-0 [&>div]:pb-4">
        <PageHeader
          title={title}
          description={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {status}
              {isDirty && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Chưa lưu
                </span>
              )}
              {/* Facts on a line of their own: on the status line they pushed the header buttons onto a second row */}
              {facts && (
                <span className="flex basis-full flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1 text-xs">
                    <Eye className="h-3.5 w-3.5" />
                    <b className="text-slate-700">{(facts.view_count || 0).toLocaleString('vi-VN')}</b> lượt xem
                  </span>
                  <span className="text-xs">
                    Tạo {formatVnDateTime(facts.created_at)}
                    {facts.created_by_staff_name ? ` bởi ${facts.created_by_staff_name}` : ''}
                  </span>
                  <span className="text-xs">
                    Cập nhật {formatVnDateTime(facts.updated_at)}
                    {facts.updated_by_staff_name ? ` bởi ${facts.updated_by_staff_name}` : ''}
                  </span>
                </span>
              )}
            </span>
          }
          leading={
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0 rounded-full" title="Quay lại" aria-label="Quay lại danh sách bài viết">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={actions}
        />
      </div>
    </div>
  );
}

/** "Leave with unsaved changes?" of the create and edit pages. */
export function PostLeaveConfirm({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      variant="warning"
      title="Thay đổi chưa được lưu"
      description="Bạn đang có những thay đổi dở dang. Nếu thoát bây giờ, các nội dung vừa nhập sẽ bị mất."
      cancelText="Tiếp tục chỉnh sửa"
      confirmText="Thoát, bỏ thay đổi"
      onConfirm={onConfirm}
    />
  );
}

/** Branches the staff member can pick (the server already limits the list to their branches). */
export function usePostBranchOptions() {
  const [branchOptions, setBranchOptions] = useState<Array<{ id: number; name: string }>>([]);
  const [branchOptionsLoading, setBranchOptionsLoading] = useState(true);
  useEffect(() => {
    getAdminBranchOptions({ includeInactive: true })
      .then((res) => setBranchOptions(res.items || []))
      .catch(() => setBranchOptions([]))
      .finally(() => setBranchOptionsLoading(false));
  }, []);
  return { branchOptions, branchOptionsLoading };
}

/**
 * Uploads the image files picked in the form; returns the addresses to save, or null when an upload failed
 * (the error is already shown).
 */
export async function upload_post_images(data: PostFormData): Promise<{ featured_image?: string; og_image?: string } | null> {
  let featured_image: string | undefined = data.imageFile ? undefined : data.featured_image;
  if (data.imageFile) {
    try {
      featured_image = (await uploadDirectToCloudinary(data.imageFile, 'posts')).url;
    } catch (uploadErr: any) {
      notify.error(uploadErr, 'Không tải ảnh đại diện lên được');
      return null;
    }
  }
  let og_image: string | undefined = data.ogImageFile ? undefined : data.og_image;
  if (data.ogImageFile) {
    try {
      og_image = (await uploadDirectToCloudinary(data.ogImageFile, 'posts')).url;
    } catch (uploadErr: any) {
      notify.error(uploadErr, 'Không tải được ảnh chia sẻ Facebook/Zalo');
      return null;
    }
  }
  return { featured_image, og_image };
}

// ==== THE FORM ====

type PostFormProps = {
  data: PostFormData;
  setData: Dispatch<SetStateAction<PostFormData>>;
  errors: PostFormErrors;
  setErrors: Dispatch<SetStateAction<PostFormErrors>>;
  isSuperAdmin: boolean;
  branchOptions: Array<{ id: number; name: string }>;
  branchOptionsLoading: boolean;
  stickyHeaderRef: RefObject<HTMLDivElement>;
  // View only (no right to edit, or the post is locked for this staff member)
  disabled?: boolean;
  // Edit page: fields changed since the last save get an amber frame
  isChanged?: (field: string) => boolean;
  // Create page: the address follows the title until the user edits the address
  slugFollowsTitle?: boolean;
  // Edit page of a published post: editing the address warns that old links break
  isPublished?: boolean;
};

export function PostForm({
  data,
  setData,
  errors,
  setErrors,
  isSuperAdmin,
  branchOptions,
  branchOptionsLoading,
  stickyHeaderRef,
  disabled,
  isChanged = () => false,
  slugFollowsTitle,
  isPublished
}: PostFormProps) {
  const [slugTouched, setSlugTouched] = useState(false);
  const headerHeight = useStickyHeaderHeight(stickyHeaderRef);
  // The "Google & chia sẻ" card, for the shortcut in the "Hiển thị" column
  const shareRef = useRef<HTMLDivElement>(null);
  const sideTop = headerHeight + SIDE_STICKY_GAP;

  // Change fields and clear the errors they had
  const update = (patch: Partial<PostFormData>) => {
    setData((prev) => ({ ...prev, ...patch }));
    const cleared = Object.keys(patch)
      .map((field) => ERROR_OF_FIELD[field as keyof PostFormData])
      .filter((field): field is PostErrorField => Boolean(field));
    if (cleared.some((field) => errors[field])) {
      setErrors((prev) => {
        const next = { ...prev };
        for (const field of cleared) delete next[field];
        return next;
      });
    }
  };

  const set_title = (title: string) => {
    const follow = (slugFollowsTitle && !slugTouched) || !data.slug;
    update(follow ? { title, slug: make_post_slug(title) } : { title });
  };

  const set_slug = (slug: string) => {
    setSlugTouched(true);
    update({ slug });
  };

  // A picked image is checked at once; a wrong file keeps the image there was and shows why
  const pick_image = (file: File, kind: 'featured' | 'og') => {
    const error_field: PostErrorField = kind === 'featured' ? 'featured_image' : 'og_image';
    const error = image_file_error(file, POST_IMAGE_MAX_BYTES);
    if (error) {
      setErrors((prev) => ({ ...prev, [error_field]: error }));
      return;
    }
    const url = URL.createObjectURL(file);
    update(kind === 'featured' ? { featured_image: url, imageFile: file } : { og_image: url, ogImageFile: file });
  };

  const changed_class = (field: string) => (isChanged(field) ? POST_CHANGED_CLASS : '');
  const scope = branch_scope_of(data);
  const excerptLength = data.excerpt?.length || 0;
  const seoTitleLength = data.seo_title?.length || 0;
  const metaLength = data.meta_description?.length || 0;

  // ---- Left: the content (z-[1]: an editor dropdown reaching past the card stays above the sticky right column) ----
  const contentCard = (
    <div className="relative z-[1] space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <FormField label="Tiêu đề bài viết" htmlFor="fmi_post_title" required error={errors.title}>
        <Input
          id="fmi_post_title"
          disabled={disabled}
          className={cn(ADMIN_INPUT, 'h-12 text-lg font-semibold', errors.title ? POST_INVALID_CLASS : changed_class('title'))}
          value={data.title || ''}
          onChange={(event) => set_title(event.target.value)}
          placeholder="Nhập tiêu đề bài viết..."
        />
        <PostSlugLine
          slug={data.slug || ''}
          title={data.title || ''}
          disabled={disabled}
          changed={isChanged('slug')}
          isPublished={isPublished}
          onChange={set_slug}
        />
      </FormField>

      {/* WHAT THE NEWS LIST SHOWS */}
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
        <p className="mb-3 text-xs text-slate-500">Hiện ngoài danh sách tin và khi chia sẻ lên Facebook/Zalo</p>
        <div className="grid gap-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,272px)_minmax(0,1fr)]">
          {/* flex-col on both fields of the row: their labels then sit the same way, so the two boxes start level */}
          <FormField label="Ảnh đại diện" className="flex flex-col">
            <PostImageDrop
              id="fmi_post_featured_image"
              url={data.featured_image}
              aspectClass="aspect-video"
              hint={POST_IMAGE_HINT}
              error={errors.featured_image}
              changed={isChanged('featured_image')}
              disabled={disabled}
              onPick={(file) => pick_image(file, 'featured')}
              onClear={() => update({ featured_image: '', imageFile: undefined })}
            />
          </FormField>
          {/* As tall as the cover image beside it (the grid row stretches both, the box takes what the label and the
              line under it leave); one column on narrow screens keeps the lowest height */}
          <FormField label="Tóm tắt" htmlFor="fmi_post_excerpt" className="flex flex-col">
            <Textarea
              id="fmi_post_excerpt"
              disabled={disabled}
              className={cn(ADMIN_TEXTAREA, 'min-h-[118px] flex-1 resize-none', changed_class('excerpt'))}
              value={data.excerpt || ''}
              onChange={(event) => update({ excerpt: event.target.value })}
              placeholder="1-2 câu giới thiệu bài viết"
            />
            <div className="flex justify-between gap-2 text-xs text-slate-500">
              {/* Empty: a nudge, not an error (saving stays allowed). The summary is the Google description when that box
                  is empty, otherwise every post shares one stock sentence. Kept to one line so the row stays level. */}
              {excerptLength === 0 && !disabled ? (
                <span className="font-medium text-amber-600">Nên viết: làm mô tả trên Google</span>
              ) : (
                <span>Hiện dưới tiêu đề ngoài trang tin tức.</span>
              )}
              <CharCount
                count={excerptLength}
                max={POST_EXCERPT_ADVISED}
                className={excerptLength > POST_EXCERPT_ADVISED ? 'text-amber-600' : excerptLength > 0 ? 'text-emerald-600' : ''}
              />
            </div>
          </FormField>
        </div>
      </div>

      <FormField label="Nội dung" required error={errors.content}>
        <PostRichTextEditor
          id="fmi_post_content"
          stickyHeaderRef={stickyHeaderRef}
          disabled={disabled}
          invalid={Boolean(errors.content)}
          changed={isChanged('content')}
          value={data.content || ''}
          onChange={(content) => update({ content })}
        />
      </FormField>
    </div>
  );

  // The shortcut scrolls the card under the page header and puts the cursor in its first box (not when only viewing)
  const go_to_share = () => {
    shareRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!disabled) document.getElementById('fmi_post_seo_title')?.focus({ preventScroll: true });
  };

  // ---- Right: where and when the post shows ----
  const displayCard = (
    <FormSection title="Hiển thị">
      <div className="space-y-4">
        <FormField
          label="Chi nhánh hiển thị"
          required={!isSuperAdmin}
          error={errors.branches}
          helper={
            isSuperAdmin
              ? 'Bật "Tất cả chi nhánh" để bài hiện ở mọi chi nhánh, kể cả chi nhánh mở sau.'
              : 'Khách chỉ thấy bài ở chi nhánh được chọn.'
          }
        >
          <div id="fmi_post_branches" className={cn('rounded-xl', errors.branches && POST_INVALID_CLASS, isChanged('branch_ids') || isChanged('all_branches') ? POST_CHANGED_CLASS : '')}>
            {disabled && scope.all_branches ? (
              // View only: say "every branch" instead of the staff member's own branches shown ticked
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600">Tất cả chi nhánh (kể cả chi nhánh mở sau)</p>
            ) : (
              <BranchMultiSelect
                branches={branchOptions}
                isLoading={branchOptionsLoading}
                value={scope}
                allowAll={isSuperAdmin}
                onChange={(next) => update(next)}
                disabled={disabled}
                className="rounded-xl text-xs"
              />
            )}
          </div>
        </FormField>

        <div className="flex items-center justify-between gap-3">
          <div>
            <label htmlFor="fmi_post_is_featured" className="text-sm font-medium text-slate-700">
              Bài nổi bật
            </label>
            <p className="text-xs text-slate-500">Xếp lên đầu trang tin tức</p>
          </div>
          <Switch
            id="fmi_post_is_featured"
            disabled={disabled}
            checked={data.is_featured || false}
            onCheckedChange={(checked) => update({ is_featured: checked })}
            className="data-[state=checked]:bg-blue-600"
          />
        </div>

        <FormField label="Ngày đăng" htmlFor="fmi_post_published_at" helper="Để trống = lúc bấm Xuất bản. Chỉ chọn ngày đã qua (giờ Việt Nam).">
          <VnDateTimeInput
            id="fmi_post_published_at"
            disabled={disabled}
            inputClassName={cn(ADMIN_INPUT, changed_class('published_at'))}
            max={formatToVNDatetimeLocal(new Date())}
            value={formatToVNDatetimeLocal(data.published_at)}
            onChange={(value) => update({ published_at: vnDatetimeLocalToUTC(value) || undefined })}
          />
        </FormField>

        <ShareShortcut data={data} hasError={Boolean(errors.og_image)} viewOnly={disabled} onGo={go_to_share} />
      </div>
    </FormSection>
  );

  // ---- Under the content: Google and sharing. Every field shows at once (nothing folded, so none is missed);
  // all are optional and an empty one takes the title, summary or cover image. Left the texts, right how it looks ----
  const shareCard = (
    <FormSection
      title="Google & chia sẻ"
      className="p-5 sm:p-6"
      action={<span className="text-xs text-slate-400">Không bắt buộc · ô trống tự lấy từ bài</span>}
    >
      {/* Rows that line up across the two columns (each field is flex-col, so every label sits the same way):
          1. Google title | Google preview   2. Google description + keywords | share image (grows to the row)
          3. canonical address + content type. One column on narrow screens, in that order. */}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        <FormField label="Tiêu đề trên Google" htmlFor="fmi_post_seo_title" className="flex flex-col">
          <Input
            id="fmi_post_seo_title"
            disabled={disabled}
            className={cn(ADMIN_INPUT, changed_class('seo_title'))}
            value={data.seo_title || ''}
            onChange={(event) => update({ seo_title: event.target.value })}
            placeholder={data.title || 'Để trống = tiêu đề bài viết'}
            maxLength={POST_SEO_TITLE_MAX}
          />
          <div className="flex justify-between gap-2 text-xs text-slate-500">
            <span>Để trống = tiêu đề bài viết</span>
            <CharCount count={seoTitleLength} max={POST_SEO_TITLE_MAX} />
          </div>
        </FormField>
        <FormField label="Xem trước trên Google" className="flex flex-col">
          <GooglePreview data={data} />
        </FormField>

        <div className="flex flex-col gap-4">
          <FormField label="Mô tả trên Google" htmlFor="fmi_post_meta_description" className="flex flex-col">
            <Textarea
              id="fmi_post_meta_description"
              disabled={disabled}
              className={cn(ADMIN_TEXTAREA, 'min-h-[88px] resize-none', changed_class('meta_description'))}
              value={data.meta_description || ''}
              onChange={(event) => update({ meta_description: event.target.value })}
              placeholder={data.excerpt?.slice(0, POST_META_DESCRIPTION_MAX) || 'Để trống = tóm tắt bài viết'}
              maxLength={POST_META_DESCRIPTION_MAX}
            />
            <div className="flex justify-between gap-2 text-xs text-slate-500">
              <span>Nên 120-160 ký tự. Để trống = tóm tắt</span>
              <CharCount
                count={metaLength}
                max={POST_META_DESCRIPTION_MAX}
                className={metaLength >= 120 ? 'text-emerald-600' : metaLength > 0 ? 'text-amber-600' : ''}
              />
            </div>
          </FormField>
          <FormField label="Từ khóa" htmlFor="fmi_post_meta_keywords" helper="Cách nhau bằng dấu phẩy." className="flex flex-col">
            <Input
              id="fmi_post_meta_keywords"
              disabled={disabled}
              className={cn(ADMIN_INPUT, changed_class('meta_keywords'))}
              value={data.meta_keywords || ''}
              onChange={(event) => update({ meta_keywords: event.target.value })}
              placeholder="phim, rạp chiếu, review"
            />
          </FormField>
        </div>
        <FormField label="Ảnh khi chia sẻ Facebook/Zalo" className="flex flex-col">
          <PostImageDrop
            id="fmi_post_og_image"
            url={data.og_image}
            aspectClass="min-h-[140px]"
            fill
            hint="Để trống = ảnh đại diện. Nên 1200×630."
            error={errors.og_image}
            changed={isChanged('og_image')}
            disabled={disabled}
            onPick={(file) => pick_image(file, 'og')}
            onClear={() => update({ og_image: '', ogImageFile: undefined })}
          />
        </FormField>

        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_180px]">
          <FormField
            label="URL chuẩn"
            htmlFor="fmi_post_canonical_url"
            helper="Thường để trống. Chỉ điền khi bài đã đăng gốc ở trang khác."
            className="flex flex-col"
          >
            <Input
              id="fmi_post_canonical_url"
              disabled={disabled}
              className={cn(ADMIN_INPUT, changed_class('canonical_url'))}
              value={data.canonical_url || ''}
              onChange={(event) => update({ canonical_url: event.target.value })}
              placeholder={getPublicPostUrl(data.slug) || `${getPublicSiteBaseUrl()}/bai-viet/ten-bai-viet`}
            />
          </FormField>
          <FormField label="Loại nội dung" htmlFor="fmi_post_schema_type" className="flex flex-col">
            <select
              id="fmi_post_schema_type"
              disabled={disabled}
              className={cn(POST_SELECT_CLASS, changed_class('schema_type'))}
              value={data.schema_type || 'Article'}
              onChange={(event) => update({ schema_type: event.target.value })}
            >
              <option value="Article">Bài viết</option>
              <option value="NewsArticle">Tin tức</option>
              <option value="BlogPosting">Bài blog</option>
            </select>
          </FormField>
        </div>
      </div>
    </FormSection>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        {contentCard}
        {/* From 1280px the right column sticks under the page header (beside both left cards) and scrolls on its own when taller than the screen */}
        <div
          className="grid items-start gap-4 xl:sticky xl:row-span-2 xl:overflow-y-auto xl:p-0.5 xl:[max-height:var(--post-side-max-height)] xl:[top:var(--post-side-top)]"
          style={
            {
              '--post-side-top': `${sideTop}px`,
              '--post-side-max-height': `calc(100dvh - ${ADMIN_TOPBAR_HEIGHT + sideTop + SIDE_STICKY_GAP}px)`
            } as React.CSSProperties
          }
        >
          {displayCard}
        </div>
        {/* Under the content on wide screens (column 1), last on narrow ones */}
        <div id="div_post_share" ref={shareRef} className="xl:col-start-1" style={{ scrollMarginTop: sideTop }}>
          {shareCard}
        </div>
      </div>
    </div>
  );
}
