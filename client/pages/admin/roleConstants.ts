export const MODULES = [
  'staff',
  'roles',
  'dashboard',
  'users',
  'movies',
  'showtimes',
  'toys',
  'tickets',
  'vouchers',
  'posts',
  'ticket_check',
  'branches',
  'uploads',
  'email_logs',
  'audit_logs',
  'settings',
  'transactions'
];

export const ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'export',
  'view_detail',
  'view_revenue',
  'manage',
  'upload',
  'reset_password',
  'view_deleted',
  'restore',
  'toggle_status',
  'scan',
  'validate',
  'history',
  'lock'
];

export const MODULE_LABELS: Record<string, string> = {
  staff: 'Nhân viên',
  roles: 'Vai trò',
  dashboard: 'Bảng điều khiển',
  users: 'Tài khoản khách hàng',
  movies: 'Phim',
  showtimes: 'Lịch chiếu',
  toys: 'Đồ chơi',
  tickets: 'Gói vé',
  vouchers: 'Mã giảm giá (Voucher)',
  posts: 'Bài viết',
  ticket_check: 'Soát vé',
  branches: 'Chi nhánh',
  uploads: 'Tệp media',
  email_logs: 'Nhật ký email',
  audit_logs: 'Nhật ký hoạt động',
  settings: 'Cấu hình hệ thống',
  transactions: 'Đơn hàng'
};

export const ACTION_LABELS: Record<string, string> = {
  view: 'Xem',
  create: 'Thêm',
  edit: 'Sửa',
  delete: 'Xóa',
  export: 'Xuất dữ liệu',
  view_detail: 'Xem chi tiết',
  view_revenue: 'Xem doanh thu',
  manage: 'Sửa cấu hình',
  upload: 'Tải lên',
  reset_password: 'Đặt lại mật khẩu',
  view_deleted: 'Xem đã xóa',
  restore: 'Khôi phục',
  toggle_status: 'Kích hoạt / ngừng hoạt động',
  scan: 'Tra cứu vé',
  validate: 'Xác nhận vé',
  history: 'Xem lịch sử soát vé',
  lock: 'Khóa / mở khóa tài khoản'
};

// Khớp requirePermission trong worker/src/index.ts + route/guard trên client
export const APPLICABLE_ACTIONS: Record<string, string[]> = {
  staff: ['view', 'create', 'edit', 'delete', 'reset_password', 'view_deleted', 'restore'],
  roles: ['view', 'create', 'edit', 'delete', 'view_deleted', 'restore'],
  dashboard: ['view', 'view_revenue'],
  users: ['view', 'view_detail', 'lock'],
  movies: ['view', 'create', 'edit', 'delete', 'toggle_status', 'view_deleted', 'restore'],
  showtimes: ['view', 'create', 'edit', 'delete'],
  toys: ['view', 'create', 'edit', 'delete', 'view_deleted', 'restore'],
  tickets: ['view', 'create', 'edit', 'delete', 'toggle_status', 'view_deleted', 'restore'],
  vouchers: ['view', 'create', 'edit', 'delete', 'toggle_status', 'view_deleted', 'restore'],
  posts: ['view', 'create', 'edit', 'delete'],
  ticket_check: ['scan', 'validate'],
  branches: ['view', 'create', 'edit', 'delete', 'toggle_status', 'view_deleted', 'restore'],
  uploads: ['view', 'upload', 'delete'],
  email_logs: ['view'],
  audit_logs: ['view'],
  settings: ['view', 'manage'],
  transactions: ['view', 'export']
};

// Boxes the server ignores for anyone but the Super Admin (roles, creating / hiding / deleting branches, staff passwords):
// the matrix shows them locked so nobody ticks them expecting an effect
export const SUPER_ADMIN_ONLY_ACTIONS: Record<string, string[]> = {
  roles: ['create', 'edit', 'delete', 'restore'],
  branches: ['create', 'toggle_status', 'delete', 'view_deleted', 'restore'],
  staff: ['reset_password']
};

export function isSuperAdminOnlyAction(module: string, action: string): boolean {
  return SUPER_ADMIN_ONLY_ACTIONS[module]?.includes(action) || false;
}

// The actions most modules have: the columns of the permission matrix. Every other action of a module (export, scan,
// lock, reset_password ...) is ticked in that module's "Quyền riêng" cell.
export const SHARED_MATRIX_ACTIONS = ['view', 'create', 'edit', 'delete', 'toggle_status', 'view_deleted', 'restore'];

// One wording for the role level, used by the create form, the list and the detail page
export const ROLE_LEVEL_LABELS: Record<number, string> = {
  0: 'Nhân viên rạp',
  1: 'Quản lý rạp',
  2: 'Quản trị chi nhánh'
};

// The three default roles (server/lib/rbac-seed.ts), by their stored name
export const DEFAULT_ROLE_LABELS: Record<string, string> = {
  staff: 'Nhân viên rạp',
  manager: 'Quản lý rạp',
  admin: 'Quản trị chi nhánh'
};

/** The name staff read for a role: the Vietnamese name of a default role, a role made by hand as it was named */
export function roleDisplayName(name: string | null | undefined): string {
  const stored = String(name || '');
  return DEFAULT_ROLE_LABELS[stored] || stored;
}

/** "movies:delete" -> "Phim: Xóa" */
export function permissionLabel(key: string): string {
  const [moduleName, actionName] = key.split(':');
  return `${MODULE_LABELS[moduleName] || moduleName}: ${ACTION_LABELS[actionName] || actionName}`;
}

export function roleLevelLabel(level: number): string {
  return ROLE_LEVEL_LABELS[level] || `Cấp ${level}`;
}

// How many permissions can be granted at all (the "M" in "Quyền: N/M")
export const TOTAL_APPLICABLE_PERMISSIONS = Object.values(APPLICABLE_ACTIONS).reduce(
  (total, actions) => total + actions.length,
  0
);

