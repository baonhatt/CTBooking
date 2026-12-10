import { request } from '@/lib/api/http';

export async function adminLoginApi(body: { email: string; password: string }) {
  const res = await request<any>('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify(body)
  });

  if (res.status === 'success' && res.staff && !res.user) {
    res.user = {
      ...res.staff,
      username: res.staff.fullname
    };
  }

  return res;
}

export async function getAdminRevenue(options?: {
  from?: string;
  to?: string;
  status?: 'all' | 'paid';
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  if (options?.from) params.set('from', options.from);
  if (options?.to) params.set('to', options.to);
  if (options?.status) params.set('status', options.status);
  const path = `/api/admin/revenue${params.toString() ? `?${params.toString()}` : ''}`;
  return request<{ total: number; count: number }>(path, {
    signal: options?.signal
  });
}

export async function getTransactions(options?: {
  page?: number;
  pageSize?: number;
  searchText?: string;
  status?: 'all' | 'paid' | 'failed' | 'pending';
  payment_method?: string;
  from?: string;
  to?: string;
  sort?: 'created_at' | 'paid_at';
  dir?: 'asc' | 'desc';
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.pageSize) params.set('pageSize', String(options.pageSize));
  if (options?.searchText) params.set('searchText', options.searchText);
  if (options?.status) params.set('status', options.status);
  if (options?.payment_method) params.set('payment_method', options.payment_method);
  if (options?.from) params.set('from', options.from);
  if (options?.to) params.set('to', options.to);
  if (options?.sort) params.set('sort', options.sort);
  if (options?.dir) params.set('dir', options.dir);
  const path = `/api/admin/transactions${params.toString() ? `?${params.toString()}` : ''}`;
  return request<{
    items: any[];
    page: number;
    pageSize: number;
    total: number;
  }>(path, { signal: options?.signal });
}

export async function getTransactionById(id: number) {
  return request<{
    id: number;
    user: {
      email_auth: string;
      fullname: string;
      email: string;
      phone: string | null;
      is_active: boolean;
    };
    booking_details: {
      ticket_count: number;
      total_price: number;
      pay_txt_code: string | null;
      booking_code: string | null;
      is_used: boolean;
      checked_in_at: string;
      created_at: string;
    };
    payment_info: {
      payment_method: string | null;
      payment_status: string | null;
      transaction_id: string | null;
      paid_at: string | null;
      expiry_date: string | null;
      expired: boolean;
      days_left: number | null;
    };
  }>(`/api/admin/transactions/${id}`);
}
export async function getEmailLogsApi(options?: {
  page?: number;
  limit?: number;
  status?: string;
  email_type?: string;
  search?: string;
  signal?: AbortSignal;
}) {
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.status) params.set('status', options.status);
  if (options?.email_type) params.set('email_type', options.email_type);
  if (options?.search) params.set('search', options.search);

  const path = `/api/admin/email-logs?${params.toString()}`;
  return request<{
    data: any[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }>(path, { signal: options?.signal });
}

export async function requestStaffPasswordChangeOTP(body: { oldPassword: string }) {
  return request<{ status: string; message: string }>('/api/admin/auth/request-password-change-otp', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export async function changeStaffPasswordWithOTP(body: { oldPassword: string; newPassword: string; otp: string }) {
  return request<{ status: string; message: string }>('/api/admin/auth/change-password-with-otp', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}
