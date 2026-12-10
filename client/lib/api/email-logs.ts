import { request } from './http';

// The email log list with the filters of the "Nhật ký email" screen.
// The server limits the lines to the caller's branches (Super Admin: every line).

export interface EmailLogListOptions {
  page?: number;
  limit?: number;
  // 'sent' / 'failed' / 'pending'; '' = all
  status?: string;
  email_type?: string;
  // Recipient address, subject, booking code or transfer content
  search?: string;
  // 'user' / 'staff'; '' = both
  recipient_type?: string;
  // ISO times (bounds of whole Vietnam days)
  from?: string;
  to?: string;
  signal?: AbortSignal;
}

export async function getEmailLogListApi(options: EmailLogListOptions = {}) {
  const params = new URLSearchParams();
  if (options.page) params.set('page', String(options.page));
  if (options.limit) params.set('limit', String(options.limit));
  if (options.status) params.set('status', options.status);
  if (options.email_type) params.set('email_type', options.email_type);
  if (options.search) params.set('search', options.search);
  if (options.recipient_type) params.set('recipient_type', options.recipient_type);
  if (options.from) params.set('from', options.from);
  if (options.to) params.set('to', options.to);

  return request<{
    data: any[];
    pagination: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }>(`/api/admin/email-logs?${params.toString()}`, { signal: options.signal });
}
