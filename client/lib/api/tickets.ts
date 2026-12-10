import { request } from './http';

/** The filters of the package list ("Gói vé & bảng giá") and of its price list export: the same keys for both */
export interface TicketListFilters {
  q?: string;
  type?: 'all' | 'movie' | 'vr';
  includeInactive?: boolean;
  /** active / inactive / all; wins over includeInactive */
  status?: 'all' | 'active' | 'inactive';
  branch_id?: number | 'all' | null;
  /** Only the movie packages that sell this movie */
  movie_id?: number | null;
  /** Only the packages sold to members */
  member_only?: boolean;
  /** Only the movie packages customers can't see at some branch (at branch_id when given) */
  hidden?: boolean;
  sort?: string;
  dir?: string;
}

/** The query string of the package filters (empty values left out) */
function ticketFilterParams(options: TicketListFilters = {}) {
  const params = new URLSearchParams();
  if (options.q) params.set('q', options.q);
  if (options.type && options.type !== 'all') params.set('type', options.type);
  if (options.includeInactive) params.set('includeInactive', 'true');
  if (options.status) params.set('status', options.status);
  if (options.branch_id) params.set('branch_id', String(options.branch_id));
  if (options.movie_id) params.set('movie_id', String(options.movie_id));
  if (options.member_only) params.set('member_only', 'true');
  if (options.hidden) params.set('hidden', 'true');
  if (options.sort) params.set('sort', options.sort);
  if (options.dir) params.set('dir', options.dir);
  return params;
}

export async function getTickets(options?: TicketListFilters & { page?: number; pageSize?: number; signal?: AbortSignal }) {
  const params = ticketFilterParams(options);
  if (options?.page) params.set('page', String(options.page));
  if (options?.pageSize) params.set('pageSize', String(options.pageSize));
  const path = `/api/admin/tickets${params.toString() ? `?${params.toString()}` : ''}`;
  return request<{
    items: any[];
    page: number;
    pageSize: number;
    total: number;
  }>(path, { signal: options?.signal });
}

/**
 * "Xuất bảng giá": every package matching the filters, with branch_names (empty = every branch) and movie_titles
 * (the selected movies). The server returns at most `limit` rows and says when it cut the list.
 */
export async function exportTicketPackages(options: TicketListFilters = {}) {
  const params = ticketFilterParams(options);
  const path = '/api/admin/tickets/export' + (params.toString() ? '?' + params.toString() : '');
  return request<{ items: any[]; total: number; truncated: boolean; limit: number }>(path);
}

/** An active branch where a movie package is offered but none of its movies is shown, so customers don't see it there. */
export type HiddenAtBranch = { id: number; name: string };

/** The package form's draft, as the hidden-branches preview reads it. */
export type HiddenBranchesDraft = {
  type: 'movie' | 'vr';
  all_branches: boolean;
  branch_ids: number[];
  movie_scope: 'selected' | 'all_at_branch';
  movie_ids: number[];
};

/** Branches where the package being edited would be hidden (no movie of it shown there). 400 when no branch is stated. */
export async function previewHiddenBranches(draft: HiddenBranchesDraft, signal?: AbortSignal) {
  return request<{ hidden_at_branches: HiddenAtBranch[] }>(`/api/admin/tickets/hidden-branches-preview`, {
    method: 'POST',
    body: JSON.stringify(draft),
    signal
  });
}

export async function getTicketById(id: number) {
  return request<{ item: any }>(`/api/admin/tickets/${id}`);
}

export async function createTicketApi(body: {
  name: string;
  code?: string;
  description?: string;
  price: number;
  features?: string[];
  type?: string;
  movie_scope?: 'selected' | 'all_at_branch';
  movie_ids?: number[];
  is_member_only?: boolean;
  is_active?: boolean;
  display_order?: number;
  all_branches?: boolean;
  branch_ids?: number[];
  cover_image?: string;
  duration_min?: number;
  vr_genre?: string;
  min_players?: number;
  max_players?: number;
}) {
  return request<{ item: any }>(`/api/admin/tickets`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function updateTicketApi(
  id: number,
  body: {
    name?: string;
    code?: string;
    description?: string;
    price?: number;
    features?: string[] | string;
    type?: string;
    movie_scope?: 'selected' | 'all_at_branch';
    movie_ids?: number[];
    is_member_only?: boolean;
    is_active?: boolean;
    display_order?: number;
    all_branches?: boolean;
    branch_ids?: number[];
    cover_image?: string;
    duration_min?: number;
    vr_genre?: string;
    min_players?: number;
    max_players?: number;
  }
) {
  return request<{ item: any }>(`/api/admin/tickets/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
}

export async function deleteTicketApi(id: number) {
  return request<{ ok: boolean }>(`/api/admin/tickets/${id}`, { method: 'DELETE' });
}

export async function toggleTicketStatusApi(id: number) {
  return request<{ ok: boolean; is_active: boolean }>(`/api/admin/tickets/${id}/toggle-status`, {
    method: 'POST'
  });
}

/** The deleted-packages list (GET /api/admin/deleted/tickets): search by name or code, branch, sort by name or deletion time. */
export async function getDeletedTickets(options: {
  page: number;
  pageSize: number;
  search?: string;
  branch_id?: number | null;
  sort?: 'name' | 'deleted_at';
  dir?: 'asc' | 'desc';
}) {
  const params = new URLSearchParams({ page: String(options.page), pageSize: String(options.pageSize) });
  if (options.search) params.set('search', options.search);
  if (options.branch_id) params.set('branch_id', String(options.branch_id));
  if (options.sort) params.set('sort', options.sort);
  if (options.dir) params.set('dir', options.dir);
  return request<{ items: any[]; total: number; page: number; pageSize: number }>(`/api/admin/deleted/tickets?${params}`);
}

export async function restoreTicketApi(id: number) {
  return request<{ ok: boolean }>(`/api/admin/tickets/${id}/restore`, { method: 'POST' });
}
