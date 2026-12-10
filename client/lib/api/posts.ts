import { request } from './http';

export async function getPosts(options?: {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  /** Only the posts shown at this branch (posts for every branch included) */
  branch_id?: number | null;
  /** 'yes' = featured posts only, 'no' = the others */
  featured?: string;
  /** updated_at / published_at / view_count; none = status, then newest */
  sort?: string;
  dir?: 'asc' | 'desc';
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.pageSize) params.set('pageSize', String(options.pageSize));
  if (options?.q) params.set('q', options.q);
  if (options?.status) params.set('status', options.status);
  if (options?.branch_id) params.set('branch_id', String(options.branch_id));
  if (options?.featured) params.set('featured', options.featured);
  if (options?.sort) params.set('sort', options.sort);
  if (options?.dir) params.set('dir', options.dir);

  return request<{ items: any[]; page: number; pageSize: number; total: number }>(
    `/api/admin/posts?${params.toString()}`,
    {
      signal: options?.signal
    }
  );
}

export async function getPostById(id: number | string) {
  return request<{ post: any }>(`/api/admin/posts/${id}`);
}

export async function createPostApi(body: {
  title: string;
  content: string;
  excerpt?: string;
  featured_image?: string;
  image_base64?: string;
  status?: string;
  is_featured?: boolean;
}) {
  return request<{ post: any }>('/api/admin/posts', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function updatePostApi(
  id: number,
  body: {
    title?: string;
    content?: string;
    excerpt?: string;
    featured_image?: string;
    image_base64?: string;
    status?: string;
    is_featured?: boolean;
  }
) {
  return request<{ post: any }>(`/api/admin/posts/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
}

export async function deletePostApi(id: number, hardDelete?: boolean) {
  return request<any>(`/api/admin/posts/${id}${hardDelete ? '?hardDelete=true' : ''}`, {
    method: 'DELETE'
  });
}
