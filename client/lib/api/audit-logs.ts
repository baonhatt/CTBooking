import { request } from './http';
import { vnDayBoundIso } from '@/lib/audit-diff';

// The "Nhật ký hoạt động" list and its export, with the filters of the screen (AuditLogs.tsx, in the address bar).

/** The screen's filters: staff = staff id, branch = branch id (branches of the staff who acted), from/to = yyyy-mm-dd */
export interface AuditLogFilters {
  q?: string;
  staff?: string;
  module?: string;
  action?: string;
  branch?: string;
  from?: string;
  to?: string;
}

/** The query of the list and the export: the same filters, the dates as whole Vietnam days */
export function auditLogParams(filters: AuditLogFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.append('search', filters.q);
  if (filters.staff) params.append('staffId', filters.staff);
  if (filters.action) params.append('action', filters.action);
  if (filters.module) params.append('module', filters.module);
  if (filters.branch) params.append('branch_id', filters.branch);
  // whole Vietnam days: "Đến 30/11" includes the lines of the 30th
  if (filters.from) params.append('from', vnDayBoundIso(filters.from, 'start'));
  if (filters.to) params.append('to', vnDayBoundIso(filters.to, 'end'));
  return params;
}

/** One page of the list */
export async function getAuditLogsApi(filters: AuditLogFilters, page: number, pageSize: number) {
  const params = auditLogParams(filters);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return request<{ items: any[]; total: number; page: number; pageSize: number }>(`/api/admin/audit-logs?${params}`);
}

/** One line of the export: what the CSV shows, no internal id */
export interface AuditLogExportRow {
  createdAt: string;
  staffFullname: string | null;
  staffEmail: string | null;
  action: string;
  entityType: string;
  entity_name: string;
  booking_code: string;
  /** The sentence(s) of the line */
  note: string;
  userAgent: string | null;
  ipAddress: string | null;
}

/** Every line matching the filters, all pages. The server returns at most `limit` lines and says when it cut the list. */
export async function exportAuditLogsApi(filters: AuditLogFilters) {
  const params = auditLogParams(filters);
  const query = params.toString();
  return request<{ items: AuditLogExportRow[]; total: number; truncated: boolean; limit: number }>(
    `/api/admin/audit-logs/export${query ? `?${query}` : ''}`
  );
}
