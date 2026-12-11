// The default permissions and the three default roles. "Khởi tạo vai trò mặc định" (POST /api/admin/setup/seed-roles)
// makes the database match this file: missing permissions are added, descriptions updated, and each of the three roles
// gets exactly the permissions listed here. Roles made by hand and the roles given to staff are never touched.
//
// The Super Admin is a flag on the staff account (staffs.is_super_admin), not a role: it can do everything.
// Every role below works only inside the branches given to the staff member (staff_branches); the server checks it.
//
// In this file, in order: PERMISSIONS_SEED, the permission lists of each role, ROLES_SEED.

export const PERMISSIONS_SEED = [
  // Staff
  { module: 'staff', action: 'view', description: 'Xem danh sách nhân viên (chỉ nhân viên chi nhánh mình)' },
  { module: 'staff', action: 'create', description: 'Thêm nhân viên' },
  { module: 'staff', action: 'edit', description: 'Sửa thông tin nhân viên' },
  { module: 'staff', action: 'delete', description: 'Xóa nhân viên' },
  { module: 'staff', action: 'reset_password', description: 'Đặt lại mật khẩu nhân viên (chỉ Super Admin)' },
  { module: 'staff', action: 'view_deleted', description: 'Xem nhân viên đã xóa' },
  { module: 'staff', action: 'restore', description: 'Khôi phục nhân viên đã xóa' },

  // Roles
  { module: 'roles', action: 'view', description: 'Xem danh sách vai trò và quyền' },
  { module: 'roles', action: 'create', description: 'Tạo vai trò mới (chỉ Super Admin)' },
  { module: 'roles', action: 'edit', description: 'Sửa vai trò và quyền của vai trò (chỉ Super Admin)' },
  { module: 'roles', action: 'delete', description: 'Xóa vai trò (chỉ Super Admin)' },
  { module: 'roles', action: 'view_deleted', description: 'Xem vai trò đã xóa' },
  { module: 'roles', action: 'restore', description: 'Khôi phục vai trò đã xóa (chỉ Super Admin)' },

  // Dashboard
  { module: 'dashboard', action: 'view', description: 'Xem bảng điều khiển' },
  { module: 'dashboard', action: 'view_revenue', description: 'Xem doanh thu trên bảng điều khiển' },

  // Users (khách hàng)
  { module: 'users', action: 'view', description: 'Xem danh sách tài khoản khách hàng (mọi chi nhánh)' },
  { module: 'users', action: 'view_detail', description: 'Xem chi tiết tài khoản khách hàng' },
  { module: 'users', action: 'lock', description: 'Khóa / mở khóa tài khoản khách hàng' },

  // Movies
  { module: 'movies', action: 'view', description: 'Xem danh sách phim' },
  { module: 'movies', action: 'create', description: 'Thêm phim mới' },
  { module: 'movies', action: 'edit', description: 'Sửa thông tin phim' },
  { module: 'movies', action: 'delete', description: 'Xóa phim' },
  { module: 'movies', action: 'toggle_status', description: 'Bật / tắt phim đang chiếu (thiếu quyền này thì form Sửa không đổi được trạng thái)' },
  { module: 'movies', action: 'view_deleted', description: 'Xem phim đã xóa' },
  { module: 'movies', action: 'restore', description: 'Khôi phục phim đã xóa' },

  // Showtimes
  { module: 'showtimes', action: 'view', description: 'Xem lịch chiếu' },
  { module: 'showtimes', action: 'create', description: 'Thêm suất chiếu' },
  { module: 'showtimes', action: 'edit', description: 'Sửa suất chiếu' },
  { module: 'showtimes', action: 'delete', description: 'Xóa suất chiếu' },

  // Toys (module đang ẩn)
  { module: 'toys', action: 'view', description: 'Xem đồ chơi (module đang ẩn)' },
  { module: 'toys', action: 'create', description: 'Thêm đồ chơi (module đang ẩn)' },
  { module: 'toys', action: 'edit', description: 'Sửa đồ chơi (module đang ẩn)' },
  { module: 'toys', action: 'delete', description: 'Xóa đồ chơi (module đang ẩn)' },
  { module: 'toys', action: 'view_deleted', description: 'Xem đồ chơi đã xóa (module đang ẩn)' },
  { module: 'toys', action: 'restore', description: 'Khôi phục đồ chơi đã xóa (module đang ẩn)' },

  // Tickets (gói vé phim và gói VR)
  { module: 'tickets', action: 'view', description: 'Xem gói vé và gói VR' },
  { module: 'tickets', action: 'create', description: 'Thêm gói vé' },
  { module: 'tickets', action: 'edit', description: 'Sửa gói vé' },
  { module: 'tickets', action: 'toggle_status', description: 'Bật / tắt bán gói vé (thiếu quyền này thì form Sửa không đổi được trạng thái)' },
  { module: 'tickets', action: 'delete', description: 'Xóa gói vé' },
  { module: 'tickets', action: 'view_deleted', description: 'Xem gói vé đã xóa' },
  { module: 'tickets', action: 'restore', description: 'Khôi phục gói vé đã xóa' },

  // Posts
  { module: 'posts', action: 'view', description: 'Xem bài viết' },
  { module: 'posts', action: 'create', description: 'Thêm bài viết' },
  { module: 'posts', action: 'edit', description: 'Sửa bài viết' },
  { module: 'posts', action: 'delete', description: 'Xóa bài viết' },

  // Ticket check
  { module: 'ticket_check', action: 'scan', description: 'Tra cứu vé bằng mã (quét QR)' },
  {
    module: 'ticket_check',
    action: 'validate',
    description:
      'Xác nhận vé đã dùng, xác nhận thanh toán tay, gửi lại email vé, kiểm tra SePay, xử lý "Việc cần xử lý" ' +
      'và gán / bỏ qua chuyển khoản không khớp'
  },

  // Branches
  { module: 'branches', action: 'view', description: 'Xem chi nhánh của mình' },
  { module: 'branches', action: 'create', description: 'Thêm chi nhánh (chỉ Super Admin)' },
  {
    module: 'branches',
    action: 'edit',
    description:
      'Sửa thông tin hiển thị chi nhánh của mình (tên, địa chỉ, hotline, email, banner, bản đồ). ' +
      'Tài khoản ngân hàng, mã, mặc định, ẩn/hiện, đóng/mở cửa, hạn vé, thông tin pháp lý: chỉ Super Admin'
  },
  { module: 'branches', action: 'toggle_status', description: 'Ẩn / hiện chi nhánh (chỉ Super Admin)' },
  { module: 'branches', action: 'delete', description: 'Xóa chi nhánh (chỉ Super Admin)' },
  { module: 'branches', action: 'view_deleted', description: 'Xem chi nhánh đã xóa (chỉ Super Admin)' },
  { module: 'branches', action: 'restore', description: 'Khôi phục chi nhánh đã xóa (chỉ Super Admin)' },

  // Uploads
  { module: 'uploads', action: 'view', description: 'Xem ảnh / video trang chủ' },
  {
    module: 'uploads',
    action: 'upload',
    description: 'Tải lên ảnh / video ở trang Tệp media (ảnh trong bài viết, ảnh bìa VR, banner chi nhánh đi theo quyền Thêm / Sửa của mục đó)'
  },
  { module: 'uploads', action: 'delete', description: 'Xóa ảnh / video' },

  // Email logs
  { module: 'email_logs', action: 'view', description: 'Xem nhật ký email' },

  // Audit logs (khớp worker: audit_logs)
  { module: 'audit_logs', action: 'view', description: 'Xem nhật ký thao tác' },

  // Settings
  { module: 'settings', action: 'view', description: 'Xem cài đặt hệ thống' },
  { module: 'settings', action: 'manage', description: 'Sửa cài đặt hệ thống' },

  // Transactions
  { module: 'transactions', action: 'view', description: 'Xem hóa đơn và giao dịch' },
  { module: 'transactions', action: 'export', description: 'Xuất file giao dịch (Excel / CSV)' },

  // Vouchers
  { module: 'vouchers', action: 'view', description: 'Xem mã giảm giá' },
  { module: 'vouchers', action: 'create', description: 'Tạo mã giảm giá' },
  { module: 'vouchers', action: 'edit', description: 'Sửa mã giảm giá' },
  { module: 'vouchers', action: 'toggle_status', description: 'Bật / tắt mã giảm giá (thiếu quyền này thì form Sửa không đổi được trạng thái)' },
  { module: 'vouchers', action: 'delete', description: 'Xóa mã giảm giá' },
  { module: 'vouchers', action: 'view_deleted', description: 'Xem mã giảm giá đã xóa' },
  { module: 'vouchers', action: 'restore', description: 'Khôi phục mã giảm giá đã xóa' }
];

// ==================== PERMISSIONS OF EACH ROLE ====================

/** Nhân viên rạp: the counter. ticket_check:validate also covers confirming a payment by hand and resending the email. */
const STAFF_PERMISSIONS = [
  'dashboard:view',
  'transactions:view',
  'ticket_check:scan',
  'ticket_check:validate'
];

/**
 * Quản lý rạp: content and reports of the branch, no deleting. No customer accounts (that screen is not limited to a
 * branch) and no toys (module hidden).
 */
const MANAGER_PERMISSIONS = [
  'dashboard:view',
  'dashboard:view_revenue',
  'movies:view',
  'movies:create',
  'movies:edit',
  'movies:toggle_status',
  'showtimes:view',
  'showtimes:create',
  'showtimes:edit',
  'tickets:view',
  'tickets:create',
  'tickets:edit',
  'tickets:toggle_status',
  'vouchers:view',
  'vouchers:create',
  'vouchers:edit',
  'vouchers:toggle_status',
  'transactions:view',
  'transactions:export',
  'posts:view',
  'posts:create',
  'posts:edit',
  'staff:view',
  'branches:view',
  'uploads:view',
  'uploads:upload',
  'ticket_check:scan',
  'ticket_check:validate'
];

/**
 * Quản trị chi nhánh: everything the Quản lý rạp has, plus deleting / restoring content and editing the display details
 * of the branch. Staff accounts and their roles stay with the Super Admin (decided 30/11/2026), as do customer
 * accounts, toys, roles, logs, settings and the other branch actions (create, hide, delete, restore).
 */
const ADMIN_EXTRA_PERMISSIONS = [
  'movies:delete',
  'movies:view_deleted',
  'movies:restore',
  'tickets:delete',
  'tickets:view_deleted',
  'tickets:restore',
  'vouchers:delete',
  'vouchers:view_deleted',
  'vouchers:restore',
  'showtimes:delete',
  'posts:delete',
  'uploads:delete',
  'branches:edit'
];

// ==================== ROLES ====================

export const ROLES_SEED = [
  {
    name: 'staff',
    description: 'Nhân viên rạp — soát vé, xác nhận thanh toán tay, gửi lại email vé, xem giao dịch của chi nhánh mình',
    isSystem: true,
    level: 0,
    permissions: STAFF_PERMISSIONS
  },
  {
    name: 'manager',
    description:
      'Quản lý rạp — quản lý phim, lịch chiếu, gói vé, voucher, bài viết, ảnh và báo cáo của chi nhánh mình; không xóa dữ liệu',
    isSystem: true,
    level: 1,
    permissions: MANAGER_PERMISSIONS
  },
  {
    name: 'admin',
    description:
      'Quản trị chi nhánh — như Quản lý rạp, thêm xóa / khôi phục nội dung và sửa thông tin hiển thị của chi nhánh mình; ' +
      'nhân viên, vai trò và cài đặt hệ thống do Super Admin quản lý',
    isSystem: true,
    level: 2,
    permissions: [...MANAGER_PERMISSIONS, ...ADMIN_EXTRA_PERMISSIONS]
  }
];
