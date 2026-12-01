import { request } from '@/lib/api/http';

export async function getUsers(options?: { page?: number; pageSize?: number; q?: string; signal?: AbortSignal }) {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.pageSize) params.set('pageSize', String(options.pageSize));
  if (options?.q) params.set('q', options.q);
  const path = `/api/admin/users${params.toString() ? `?${params.toString()}` : ''}`;
  return request<{
    items: any[];
    page: number;
    pageSize: number;
    total: number;
  }>(path, { signal: options?.signal });
}

export async function getUserById(id: number) {
  return request<{
    id: number;
    fullname: string;
    phone: string;
    email: string;
    is_active: boolean;
    login_type: string;
    account_created_at: string;
    user_created_at: string;
    user_updated_at: string;
    recent_bookings: Array<{
      id: number;
      ticket_count: number;
      total_price: number;
      payment_method: string;
      payment_status: string;
      created_at: string;
    }>;
    total_bookings: number;
  }>(`/api/admin/users/${id}`);
}

export async function updateUserProfileApi(body: {
  email: string;
  name?: string;
  phone?: string;
  gender?: string;
  dob?: string;
}) {
  return request<{ status: string; message: string }>(`/api/user/profile`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function changePasswordApi(body: { email: string; oldPassword: string; newPassword: string }) {
  return request<{ ok: boolean }>(`/api/user/password`, {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function getUserTransactionsApi(options: {
  email: string;
  status?: 'paid' | 'all';
  page?: number;
  pageSize?: number;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  params.set('email', options.email);
  if (options.status) params.set('status', options.status);
  if (options.page) params.set('page', String(options.page));
  if (options.pageSize) params.set('pageSize', String(options.pageSize));
  const path = `/api/user/transactions?${params.toString()}`;
  // server_now is the server's clock, used to count a payment deadline against the server's time
  return request<{ items: any[]; page?: number; pageSize?: number; total?: number; server_now?: string }>(path, {
    signal: options.signal
  });
}

/** The largest page the transactions route serves (MAX_PAGE_SIZE in server/lib/paging.ts) */
const TRANSACTIONS_PAGE_SIZE = 100;
/** Most pages read for one customer (20 x 100 orders), so a wrong total can never loop for long */
const TRANSACTIONS_MAX_PAGES = 20;

/**
 * All of a customer's orders: reads the transactions route page by page (the route sends 10 per page when no size is
 * given) until the total is reached, an empty or short page comes back, or TRANSACTIONS_MAX_PAGES is hit.
 * An order seen twice (the list moved between two reads) is kept once.
 */
export async function getAllUserTransactionsApi(options: { email: string; status?: 'paid' | 'all'; signal?: AbortSignal }) {
  const items: any[] = [];
  const seen = new Set<unknown>();
  let serverNow: string | undefined;
  for (let pageNo = 1; pageNo <= TRANSACTIONS_MAX_PAGES; pageNo++) {
    const res = await getUserTransactionsApi({ ...options, page: pageNo, pageSize: TRANSACTIONS_PAGE_SIZE });
    if (pageNo === 1) serverNow = res?.server_now;
    const pageItems = res?.items || [];
    for (const item of pageItems) {
      const key = item?.booking_id ?? item?.id;
      if (key !== undefined && key !== null) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      items.push(item);
    }
    const total = Number(res?.total);
    // The server may clamp the page size; a page shorter than what it says it used is the last one
    const servedPageSize = Number(res?.pageSize) || TRANSACTIONS_PAGE_SIZE;
    if (pageItems.length === 0 || pageItems.length < servedPageSize) break;
    if (Number.isFinite(total) && pageNo * servedPageSize >= total) break;
  }
  return { items, total: items.length, server_now: serverNow };
}

export async function getUserProfileByEmailApi(email: string) {
  const params = new URLSearchParams();
  params.set('email', email);
  return request<{
    fullname?: string;
    phone?: string;
    gender?: string | null;
    dob?: string | null;
    email: string;
  }>(`/api/user/profile?${params.toString()}`);
}
