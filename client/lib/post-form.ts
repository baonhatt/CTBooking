/*
 * The admin post form (create and edit pages share it): the post's fields, the slug, the check before saving and
 * what the customer site shows when an SEO field is left empty. Pure functions, so they are tested on their own.
 */
import { branch_scope_of, branch_scope_payload } from '@/lib/branch-scope';
import { image_file_error, POST_IMAGE_MAX_BYTES } from '@/components/admin/common/imageFileRules';

export type PostStatus = 'draft' | 'published' | 'archived';

export interface PostData {
  id: number;
  title: string;
  slug?: string;
  content: string;
  excerpt?: string;
  featured_image?: string;
  status: string;
  is_featured?: boolean;
  view_count?: number;
  published_at?: string;
  created_at: string;
  updated_at: string;
  meta_description?: string;
  meta_keywords?: string;
  seo_title?: string;
  og_image?: string;
  canonical_url?: string;
  schema_type?: string;
  // all_branches = every branch (also branches opened later); otherwise the branches in branch_ids
  all_branches?: boolean;
  branch_ids?: number[];
}

// What the form edits: the post plus the image files picked but not uploaded yet (they upload on save)
export type PostFormData = Partial<PostData> & { imageFile?: File; ogImageFile?: File };

// Fields that can show an error under them, from the top of the form to the bottom, with the element that gets the cursor
export type PostErrorField = 'title' | 'featured_image' | 'content' | 'branches' | 'og_image';
export type PostFormErrors = Partial<Record<PostErrorField, string>>;
export const POST_ERROR_ORDER: Array<[PostErrorField, string]> = [
  ['title', 'fmi_post_title'],
  ['featured_image', 'fmi_post_featured_image'],
  ['content', 'fmi_post_content'],
  ['branches', 'fmi_post_branches'],
  ['og_image', 'fmi_post_og_image']
];

// Lengths Google shows; longer text is cut in the results (the inputs stop there too)
export const POST_SEO_TITLE_MAX = 60;
export const POST_META_DESCRIPTION_MAX = 160;
// Summary length that still fits the news cards of the customer site (a hint only, not a limit)
export const POST_EXCERPT_ADVISED = 200;

/** Address part of a post made from its title: no accents, lowercase, words joined by "-". */
export function make_post_slug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 255);
}

/** True when the editor holds no text and no picture (CKEditor leaves "<p>&nbsp;</p>" behind when cleared). */
export function is_post_content_empty(content: string | undefined): boolean {
  if (!content) return true;
  if (/<(img|iframe|video|table)\b/i.test(content)) return false;
  const text = content
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();
  return text === '';
}

/** Errors to show under the fields before saving ({} when the post can be saved). */
export function validate_post(data: PostFormData, is_super_admin: boolean): PostFormErrors {
  const errors: PostFormErrors = {};
  if (!data.title?.trim()) errors.title = 'Vui lòng nhập tiêu đề';
  const featured_image_error = image_file_error(data.imageFile, POST_IMAGE_MAX_BYTES);
  if (featured_image_error) errors.featured_image = featured_image_error;
  if (is_post_content_empty(data.content)) errors.content = 'Vui lòng nhập nội dung';
  // A branch staff member picks at least one of their branches; a Super Admin may leave the post without a branch
  const scope = branch_scope_of(data);
  if (!is_super_admin && (scope.all_branches || scope.branch_ids.length === 0)) {
    errors.branches = 'Vui lòng chọn ít nhất một chi nhánh bạn phụ trách';
  }
  const og_image_error = image_file_error(data.ogImageFile, POST_IMAGE_MAX_BYTES);
  if (og_image_error) errors.og_image = og_image_error;
  return errors;
}

/** The form state as a string, to tell whether anything changed since it was loaded or saved. */
export function snapshot_post_data(data: PostFormData): string {
  return JSON.stringify({
    id: data.id ?? 0,
    title: data.title ?? '',
    slug: data.slug ?? '',
    content: data.content ?? '',
    excerpt: data.excerpt ?? '',
    featured_image: data.featured_image ?? '',
    status: data.status ?? 'draft',
    is_featured: Boolean(data.is_featured),
    published_at: data.published_at ?? '',
    all_branches: branch_scope_of(data).all_branches,
    // Sorted: ticking the same branches in another order is no change
    branch_ids: [...branch_scope_of(data).branch_ids].sort((a, b) => a - b),
    meta_description: data.meta_description ?? '',
    meta_keywords: data.meta_keywords ?? '',
    seo_title: data.seo_title ?? '',
    og_image: data.og_image ?? '',
    canonical_url: data.canonical_url ?? '',
    schema_type: data.schema_type ?? 'Article',
    imageFileName: data.imageFile?.name || '',
    ogImageFileName: data.ogImageFile?.name || ''
  });
}

/**
 * Fields changed since the snapshot (the post as loaded or last saved). Both sides go through snapshot_post_data, so a
 * field the API sends as null and the form holds as '' does not count as changed.
 */
export function changed_post_fields(initial_snapshot: string, data: PostFormData): Record<string, boolean> {
  if (!initial_snapshot) return {};
  const initial = JSON.parse(initial_snapshot) as Record<string, unknown>;
  const current = JSON.parse(snapshot_post_data(data)) as Record<string, unknown>;
  const changed: Record<string, boolean> = {};
  for (const field of Object.keys(current)) {
    if (JSON.stringify(initial[field]) !== JSON.stringify(current[field])) changed[field] = true;
  }
  // A new image file is a change of the image itself
  if (changed.imageFileName) changed.featured_image = true;
  if (changed.ogImageFileName) changed.og_image = true;
  return changed;
}

/**
 * What Google and Facebook/Zalo get for the post, with the same fallbacks as the customer site
 * (next-client/src/app/bai-viet/[slug]/page.tsx): an empty SEO field takes the title, the summary or the cover image.
 */
export function post_share_preview(data: PostFormData): { title: string; description: string; image: string } {
  const title = data.seo_title?.trim() || data.title?.trim() || '';
  const description =
    data.meta_description?.trim() ||
    data.excerpt?.trim() ||
    (data.title?.trim() ? `Đọc bài viết "${data.title.trim()}" tại Cinesphere - Rạp chiếu phim công nghệ hiện đại.` : '');
  return { title, description, image: data.og_image || data.featured_image || '' };
}

/** Body of the create / update call, with the uploaded image addresses. */
export function build_post_payload(
  data: PostFormData,
  status: PostStatus,
  images: { featured_image?: string; og_image?: string }
) {
  return {
    title: data.title!.trim(),
    slug: data.slug,
    content: data.content!,
    excerpt: data.excerpt,
    featured_image: images.featured_image,
    og_image: images.og_image,
    status,
    is_featured: data.is_featured || false,
    // A cleared date is sent as null: publishing then dates the post now. A draft keeps the date typed.
    published_at: data.published_at || null,
    ...branch_scope_payload(branch_scope_of(data)),
    meta_description: data.meta_description,
    meta_keywords: data.meta_keywords,
    seo_title: data.seo_title,
    canonical_url: data.canonical_url,
    schema_type: data.schema_type
  };
}
