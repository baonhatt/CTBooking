import { siteConfig } from '@/config/site';
import { serverFetchSignal } from '@/lib/api/server-timeout';

const API = process.env.NEXT_PUBLIC_API_URL ?? '';

/**
 * A post from the public API. The list (GET /api/posts) has only the card fields (id, title, slug, excerpt,
 * featured_image, status, is_featured, published_at, created_at, updated_at, all_branches, branch_ids); the article
 * (GET /api/posts/:slug-id) also has the text, the SEO fields and the view count.
 */
export type PostItem = {
  id: number;
  title: string;
  slug?: string;
  excerpt?: string;
  featured_image?: string;
  status: string;
  is_featured?: boolean;
  published_at?: string;
  created_at?: string;
  updated_at?: string;
  view_count?: number;
  content?: string;
  meta_description?: string;
  meta_keywords?: string;
  seo_title?: string;
  og_image?: string;
  canonical_url?: string;
  schema_type?: string;
  // Offered at every branch; when false, only at branch_ids (empty = offered nowhere)
  all_branches?: boolean;
  branch_ids?: number[];
};

export type PostsResponse = {
  items: PostItem[];
  page: number;
  pageSize: number;
  total: number;
};

/**
 * One page of public posts - always fresh.
 *   branch_id - only the posts shown at that branch (an unknown or hidden branch gives an empty page); without it,
 *               every post shown at some branch (the server-rendered news page, the sitemap)
 *   featured  - featured posts first, then the newest by publish date (the news page's order)
 *   q         - searches the title and the text on the server
 */
export async function getPublicPosts(options?: {
  page?: number;
  pageSize?: number;
  q?: string;
  branchId?: number | null;
  featured?: boolean;
  signal?: AbortSignal;
}): Promise<PostsResponse> {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.pageSize) params.set('pageSize', String(options.pageSize));
  if (options?.q) params.set('q', options.q);
  if (options?.branchId) params.set('branch_id', String(options.branchId));
  if (options?.featured) params.set('featured', '1');

  const res = await fetch(`${API}/api/posts?${params.toString()}`, {
    cache: 'no-store',
    signal: serverFetchSignal(options?.signal),
    headers: {
      // Thêm headers để giúp SEO bot nhận diện request server-side
      ...(typeof window === 'undefined' && {
        'User-Agent': `Mozilla/5.0 (compatible; CinesphereBot/1.0; +${siteConfig.domain})`
      })
    }
  });

  if (!res.ok) throw new Error(`Failed to fetch posts: ${res.status}`);
  return res.json();
}

/** Lấy chi tiết bài viết theo slug-id pattern (vd: "ten-bai-viet-123") - luôn lấy dữ liệu mới */
export async function getPostBySlugId(slugId: string): Promise<PostItem | null> {
  const res = await fetch(`${API}/api/posts/${slugId}`, {
    cache: 'no-store',
    signal: serverFetchSignal(),
    headers: {
      // Thêm headers để giúp SEO bot nhận diện request server-side
      ...(typeof window === 'undefined' && {
        'User-Agent': `Mozilla/5.0 (compatible; CinesphereBot/1.0; +${siteConfig.domain})`
      })
    }
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to fetch post: ${res.status}`);
  const data = (await res.json()) as { post?: PostItem } | PostItem;
  // Worker có thể trả về { post: ... } hoặc trực tiếp object
  return (data as any)?.post ?? (data as PostItem);
}
