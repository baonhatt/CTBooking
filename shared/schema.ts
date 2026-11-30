import { sqliteTable, integer, text, real, primaryKey, unique } from 'drizzle-orm/sqlite-core';
import { relations, sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  fullname: text('fullname'),
  phone: text('phone'),
  avatar: text('avatar'),
  gender: text('gender'),
  dob: text('dob'),
  created_at: text('created_at'),
  updated_at: text('updated_at')
});

export const accounts = sqliteTable('accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  user_id: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull().unique(),
  password: text('password'),
  login_type: text('login_type').default('email').notNull(),
  is_active: integer('is_active', { mode: 'boolean' }).default(true),
  created_at: text('created_at'),
  updated_at: text('updated_at')
});

export const tokens = sqliteTable('tokens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  account_id: integer('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  token: text('token').notNull().unique(),
  expired_at: text('expired_at'),
  created_at: text('created_at').notNull()
});

export const movies = sqliteTable('movies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  description: text('description'),
  cover_image: text('cover_image'),
  // TẠM BỎ QUA NHIỀU ẢNH (20261110): hiện mỗi phim chỉ dùng 1 poster (cover_image). Ảnh chi tiết (detail_images) chưa dùng: website khách không hiển thị và form sửa chưa có chỗ thêm/xóa ảnh này. Khi cần thư viện ảnh phim: thêm upload nhiều ảnh vào form sửa (MovieEditModal), hiển thị ở website khách, rồi bỏ ghi chú này.
  detail_images: text('detail_images'), // JSON string in SQLite
  rating: real('rating'),
  duration_min: integer('duration_min'),
  // Shown at every branch, also the ones opened later. Otherwise the branches are the rows of movie_branches.
  // (The old columns branch_id / branch_ids stay in the database but are no longer read: migration 0005.)
  all_branches: integer('all_branches', { mode: 'boolean' }).notNull().default(false),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  is_active: integer('is_active', { mode: 'boolean' }).default(true),
  release_date: text('release_date'),
  deleted_at: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

export const ticket_packages = sqliteTable('ticket_packages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  code: text('code').unique(),
  description: text('description'),
  price: real('price').notNull(),
  type: text('type'),
  min_group_size: integer('min_group_size'),
  max_group_size: integer('max_group_size'),
  is_member_only: integer('is_member_only', { mode: 'boolean' }).default(false),
  is_active: integer('is_active', { mode: 'boolean' }).default(true),
  display_order: integer('display_order').default(0),
  // Sold at every branch, also the ones opened later. Otherwise the branches are the rows of package_branches.
  // (The old columns branch_id / branch_ids / combo stay in the database but are no longer read: migration 0005.)
  all_branches: integer('all_branches', { mode: 'boolean' }).notNull().default(false),
  // 'selected' = the movies of package_movies; 'all_at_branch' = every movie shown at the branch of the order
  movie_scope: text('movie_scope').notNull().default('selected'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  deleted_at: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' }),
  // ===== VR-specific columns (ignored for type='movie') =====
  cover_image: text('cover_image'),
  duration_min: integer('duration_min'),
  vr_genre: text('vr_genre'),
  min_players: integer('min_players').default(1),
  max_players: integer('max_players').default(1)
});

export const bookings = sqliteTable('bookings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  // Cho phép null để lưu booking của khách vãng lai (không có user/account)
  user_id: integer('user_id').references(() => users.id, {
    onDelete: 'cascade'
  }),
  ticket_count: integer('ticket_count').default(1).notNull(),
  total_price: real('total_price').notNull(),
  created_at: text('created_at').notNull(),
  paid_at: text('paid_at'),
  payment_method: text('payment_method').default('cash'),
  payment_status: text('payment_status').default('pending'),
  transaction_id: text('transaction_id'),
  updated_at: text('updated_at').notNull(),
  name: text('name').default('').notNull(),
  phone: text('phone').default('').notNull(),
  email: text('email').default('').notNull(),
  booking_code: text('booking_code').unique(),
  pay_txt_code: text('pay_txt_code').unique(),
  // The packages, movies and line prices of an order are its booking_items rows (migration 0006). The old snapshot
  // columns (combo, movie_title, movie_duration, movie_poster, ticket_package_name, ticket_unit_price, movie_id,
  // ticket_package_id) stay in the database but are no longer read or written.
  is_used: integer('is_used', { mode: 'boolean' }).default(false),
  expiry_date: text('expiry_date'),
  checked_in_at: text('checked_in_at'),
  branch_id: integer('branch_id').references(() => branches.id, { onDelete: 'restrict' }),
  confirmed_by_staff_id: integer('confirmed_by_staff_id').references(() => staffs.id, { onDelete: 'set null' }),
  // ===== VR + Voucher columns =====
  voucher_id: integer('voucher_id').references(() => vouchers.id, { onDelete: 'set null' }),
  voucher_code_snapshot: text('voucher_code_snapshot'),
  voucher_discount_amount: real('voucher_discount_amount').default(0),
  booking_type: text('booking_type').default('movie'), // 'movie' | 'vr' | 'combo_vr'
  original_total_price: real('original_total_price'),
  // Booking auto-expiry: set to now+10min when booking is created, cleared when paid
  payment_expires_at: text('payment_expires_at'),
  // When the order became cancelled / expired / failed (migration 0007); cleared if staff later confirm it paid
  closed_at: text('closed_at')
});

export const toys = sqliteTable('toys', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  category: text('category'),
  price: real('price').notNull(),
  stock: integer('stock').default(0).notNull(),
  status: text('status').default('active').notNull(),
  image_url: text('image_url'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  deleted_at: text('deleted_at')
});

export const email_logs = sqliteTable('email_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  email_type: text('email_type').notNull(), // 'welcome', 'reset_password', 'booking_confirmation'
  status: text('status').notNull().default('pending'), // 'pending', 'sent', 'failed'
  provider: text('provider'), // 'mailtrap', 'brevo', 'mailchannels', 'resend'
  error_message: text('error_message'),
  recipient_type: text('recipient_type').default('user'), // 'user' or 'staff'
  user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  staff_id: integer('staff_id').references(() => staffs.id, { onDelete: 'set null' }),
  booking_id: integer('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
  metadata: text('metadata'), // JSON string
  sent_at: text('sent_at'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const site_media = sqliteTable('site_media', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  section: text('section').notNull(),
  type: text('type').notNull(),
  // Shown at every branch; otherwise the branches are the rows of site_media_branches
  all_branches: integer('all_branches', { mode: 'boolean' }).notNull().default(false),
  title: text('title'),
  description: text('description'),
  public_id: text('public_id'),
  url: text('url').notNull(),
  format: text('format'),
  width: integer('width'),
  height: integer('height'),
  duration: real('duration'),
  display_order: integer('display_order').default(0),
  is_active: integer('is_active', { mode: 'boolean' }).default(true),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  deleted_at: text('deleted_at')
});

export const branches = sqliteTable('branches', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  code: text('code').unique().notNull(),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  is_default: integer('is_default', { mode: 'boolean' }).default(false),
  is_active: integer('is_active', { mode: 'boolean' }).default(true),
  is_open: integer('is_open', { mode: 'boolean' }).default(true),
  settings: text('settings'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  deleted_at: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

export const showtimes = sqliteTable('showtimes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  movie_id: integer('movie_id')
    .notNull()
    .references(() => movies.id, { onDelete: 'restrict' }),
  start_time: text('start_time').notNull(),
  end_time: text('end_time').notNull(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const posts = sqliteTable('posts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  slug: text('slug').unique(),
  content: text('content').notNull(),
  // Shown at every branch; otherwise the branches are the rows of post_branches
  all_branches: integer('all_branches', { mode: 'boolean' }).notNull().default(false),
  excerpt: text('excerpt'),
  featured_image: text('featured_image'),
  meta_description: text('meta_description'),
  meta_keywords: text('meta_keywords'),
  seo_title: text('seo_title'),
  og_image: text('og_image'),
  canonical_url: text('canonical_url'),
  schema_type: text('schema_type').default('Article'),
  author_id: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
  status: text('status').default('draft').notNull(),
  is_featured: integer('is_featured', { mode: 'boolean' }).default(false),
  view_count: integer('view_count').default(0),
  published_at: text('published_at'),
  created_at: text('created_at'),
  updated_at: text('updated_at')
});

// ==================== VR + VOUCHER TABLES (migration 0012, 0013) ====================

export const vouchers = sqliteTable('vouchers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  scope: text('scope').notNull().default('vr'), // 'vr' | 'movie' | 'all'
  discount_type: text('discount_type').notNull(), // 'percent' | 'fixed'
  discount_value: real('discount_value').notNull(),
  min_order_value: real('min_order_value').default(0),
  max_discount: real('max_discount'),
  usage_limit: integer('usage_limit'),
  per_user_limit: integer('per_user_limit').default(1),
  used_count: integer('used_count').notNull().default(0),
  is_active: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  valid_from: text('valid_from'),
  valid_until: text('valid_until'),
  // Valid at every branch / for every package of its scope; otherwise the rows of voucher_branches / voucher_packages.
  // (The old JSON columns stay in the database but are no longer read: migration 0005.)
  all_branches: integer('all_branches', { mode: 'boolean' }).notNull().default(false),
  all_packages: integer('all_packages', { mode: 'boolean' }).notNull().default(false),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
  deleted_at: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

export const voucher_redemption_logs = sqliteTable('voucher_redemption_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  voucher_id: integer('voucher_id')
    .notNull()
    .references(() => vouchers.id, { onDelete: 'restrict' }),
  booking_id: integer('booking_id')
    .notNull()
    .references(() => bookings.id, { onDelete: 'cascade' }),
  user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  redeemed_at: text('redeemed_at').notNull(),
  discount_amount_applied: real('discount_amount_applied').notNull(),
  order_total_before_discount: real('order_total_before_discount').notNull(),
  order_total_after_discount: real('order_total_after_discount').notNull(),
  staff_id: integer('staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

// booking_vr_items (VR lines of the old code) stays in the database; its rows were copied to booking_items (0006).

// ==================== BRANCH LINKS (migration 0005) ====================
// One row per record and branch = offered at that branch (taking it off deletes the row). Every row has its times.
// Read and written only through server/lib/catalog-scope.ts.

export const movie_branches = sqliteTable('movie_branches', {
  movie_id: integer('movie_id')
    .notNull()
    .references(() => movies.id, { onDelete: 'cascade' }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const package_branches = sqliteTable('package_branches', {
  package_id: integer('package_id')
    .notNull()
    .references(() => ticket_packages.id, { onDelete: 'cascade' }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const package_movies = sqliteTable('package_movies', {
  package_id: integer('package_id')
    .notNull()
    .references(() => ticket_packages.id, { onDelete: 'cascade' }),
  movie_id: integer('movie_id')
    .notNull()
    .references(() => movies.id, { onDelete: 'cascade' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const voucher_branches = sqliteTable('voucher_branches', {
  voucher_id: integer('voucher_id')
    .notNull()
    .references(() => vouchers.id, { onDelete: 'cascade' }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const voucher_packages = sqliteTable('voucher_packages', {
  voucher_id: integer('voucher_id')
    .notNull()
    .references(() => vouchers.id, { onDelete: 'cascade' }),
  package_id: integer('package_id')
    .notNull()
    .references(() => ticket_packages.id, { onDelete: 'cascade' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const post_branches = sqliteTable('post_branches', {
  post_id: integer('post_id')
    .notNull()
    .references(() => posts.id, { onDelete: 'cascade' }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const site_media_branches = sqliteTable('site_media_branches', {
  media_id: integer('media_id')
    .notNull()
    .references(() => site_media.id, { onDelete: 'cascade' }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});


// ==================== ORDER LINES AND LISTS (migration 0006) ====================

// One row per package of an order (movie or VR), with the package as it was when bought. The order's money is the sum
// of line_total. Read and written only through server/lib/order-lines.ts.
export const booking_items = sqliteTable('booking_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  booking_id: integer('booking_id')
    .notNull()
    .references(() => bookings.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  package_id: integer('package_id').references(() => ticket_packages.id, { onDelete: 'set null' }),
  package_type: text('package_type').notNull(), // 'movie' | 'vr'
  package_code: text('package_code'),
  package_name: text('package_name'),
  description: text('description'),
  features: text('features'), // JSON list, as shown when bought
  movie_scope: text('movie_scope'),
  min_group_size: integer('min_group_size'),
  max_group_size: integer('max_group_size'),
  min_players: integer('min_players'),
  max_players: integer('max_players'),
  vr_genre: text('vr_genre'),
  duration_min: integer('duration_min'),
  cover_image: text('cover_image'),
  unit_price: real('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  discounted_unit_price: real('discounted_unit_price'),
  voucher_discount_amount: real('voucher_discount_amount').notNull().default(0),
  line_total: real('line_total').notNull(),
  branch_id: integer('branch_id').references(() => branches.id),
  source: text('source').notNull().default('order'), // 'order' | 'migrated'
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
}, (table) => [unique('booking_items_booking_position').on(table.booking_id, table.position)]);

// The movies of a movie line, as they were when bought
export const booking_item_movies = sqliteTable('booking_item_movies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  item_id: integer('item_id')
    .notNull()
    .references(() => booking_items.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  movie_id: integer('movie_id').references(() => movies.id, { onDelete: 'set null' }),
  title: text('title'),
  cover_image: text('cover_image'),
  duration_min: integer('duration_min'),
  genres: text('genres'), // JSON list, as shown when bought
  release_date: text('release_date'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
}, (table) => [unique('booking_item_movies_item_position').on(table.item_id, table.position)]);

export const genres = sqliteTable('genres', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const movie_genres = sqliteTable('movie_genres', {
  movie_id: integer('movie_id')
    .notNull()
    .references(() => movies.id, { onDelete: 'cascade' }),
  genre_id: integer('genre_id')
    .notNull()
    .references(() => genres.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
}, (table) => [primaryKey({ columns: [table.movie_id, table.genre_id] })]);

export const package_features = sqliteTable('package_features', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  package_id: integer('package_id')
    .notNull()
    .references(() => ticket_packages.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  content: text('content').notNull(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const branch_payment_accounts = sqliteTable('branch_payment_accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  branch_id: integer('branch_id')
    .notNull()
    .unique()
    .references(() => branches.id, { onDelete: 'cascade' }),
  bank_code: text('bank_code'),
  bank_name: text('bank_name'),
  account_number: text('account_number'),
  account_name: text('account_name'),
  qr_code_url: text('qr_code_url'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

export const branch_banners = sqliteTable('branch_banners', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  branch_id: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  image_url: text('image_url').notNull(),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull()
});

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  accounts: many(accounts),
  bookings: many(bookings)
}));

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  user: one(users, {
    fields: [accounts.user_id],
    references: [users.id]
  }),
  tokens: many(tokens)
}));

export const tokensRelations = relations(tokens, ({ one }) => ({
  account: one(accounts, {
    fields: [tokens.account_id],
    references: [accounts.id]
  })
}));

export const moviesRelations = relations(movies, ({ many }) => ({
  showtimes: many(showtimes)
}));

export const showtimesRelations = relations(showtimes, ({ one }) => ({
  branch: one(branches, {
    fields: [showtimes.branch_id],
    references: [branches.id]
  }),
  movie: one(movies, {
    fields: [showtimes.movie_id],
    references: [movies.id]
  })
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  user: one(users, {
    fields: [bookings.user_id],
    references: [users.id]
  }),
  items: many(booking_items),
  voucher: one(vouchers, {
    fields: [bookings.voucher_id],
    references: [vouchers.id]
  }),
  voucher_redemption_logs: many(voucher_redemption_logs)
}));

export const ticketPackagesRelations = relations(ticket_packages, ({ many }) => ({
  booking_items: many(booking_items)
}));

export const bookingItemsRelations = relations(booking_items, ({ one, many }) => ({
  booking: one(bookings, {
    fields: [booking_items.booking_id],
    references: [bookings.id]
  }),
  package: one(ticket_packages, {
    fields: [booking_items.package_id],
    references: [ticket_packages.id]
  }),
  movies: many(booking_item_movies)
}));

export const bookingItemMoviesRelations = relations(booking_item_movies, ({ one }) => ({
  item: one(booking_items, {
    fields: [booking_item_movies.item_id],
    references: [booking_items.id]
  })
}));

export const vouchersRelations = relations(vouchers, ({ one, many }) => ({
  bookings: many(bookings),
  redemption_logs: many(voucher_redemption_logs),
  deleted_by_staff: one(staffs, {
    fields: [vouchers.deleted_by_staff_id],
    references: [staffs.id]
  })
}));

export const voucherRedemptionLogsRelations = relations(voucher_redemption_logs, ({ one }) => ({
  voucher: one(vouchers, {
    fields: [voucher_redemption_logs.voucher_id],
    references: [vouchers.id]
  }),
  booking: one(bookings, {
    fields: [voucher_redemption_logs.booking_id],
    references: [bookings.id]
  }),
  user: one(users, {
    fields: [voucher_redemption_logs.user_id],
    references: [users.id]
  }),
  staff: one(staffs, {
    fields: [voucher_redemption_logs.staff_id],
    references: [staffs.id]
  })
}));

// RBAC Tables
export const staffs = sqliteTable('staffs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull().unique(),
  password: text('password').notNull(),
  fullname: text('fullname').notNull(),
  phone: text('phone'),
  avatar: text('avatar'),
  isSuperAdmin: integer('is_super_admin', { mode: 'boolean' }).notNull().default(false),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  forcePasswordChange: integer('force_password_change', { mode: 'boolean' }).notNull().default(false),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

export const staffTokens = sqliteTable('staff_tokens', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staffs.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  type: text('type').notNull().default('session'),
  expiredAt: text('expired_at').notNull(),
  revokedAt: text('revoked_at'),
  revokeReason: text('revoke_reason'),
  createdAt: text('created_at').notNull()
});

export const roles = sqliteTable('roles', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  description: text('description'),
  isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
  level: integer('level').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deleted_at: text('deleted_at'),
  deleted_by_staff_id: integer('deleted_by_staff_id').references(() => staffs.id, { onDelete: 'set null' })
});

export const permissions = sqliteTable('permissions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  module: text('module').notNull(),
  action: text('action').notNull(),
  description: text('description')
});

export const rolePermissions = sqliteTable('role_permissions', {
  roleId: integer('role_id')
    .notNull()
    .references(() => roles.id, { onDelete: 'cascade' }),
  permissionId: integer('permission_id')
    .notNull()
    .references(() => permissions.id, { onDelete: 'cascade' })
});

export const staffRoles = sqliteTable('staff_roles', {
  staffId: integer('staff_id')
    .notNull()
    .references(() => staffs.id, { onDelete: 'cascade' }),
  roleId: integer('role_id')
    .notNull()
    .references(() => roles.id, { onDelete: 'cascade' })
});

export const staffBranches = sqliteTable('staff_branches', {
  staffId: integer('staff_id')
    .notNull()
    .references(() => staffs.id, { onDelete: 'cascade' }),
  branchId: integer('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'cascade' })
});

// A registration waiting for its email code. No account exists until the code is right (register-otp.ts).
// One row per email; registration_id changes with every new start, so an older challenge can no longer finish it.
// Times are epoch milliseconds. fails is raised in one UPDATE ... RETURNING, so parallel guesses cannot share a count.
export const register_pending = sqliteTable('register_pending', {
  email: text('email').primaryKey(), // lower case
  registration_id: text('registration_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  gender: text('gender'),
  dob: text('dob'),
  password_hash: text('password_hash').notNull(),
  code_hash: text('code_hash').notNull(),
  code_expires_at: integer('code_expires_at').notNull(),
  sent_at: integer('sent_at').notNull(),
  fails: integer('fails').notNull().default(0),
  expires_at: integer('expires_at').notNull()
});

// Money that reached the bank account but matched no order (no "CS..." code in the transfer text, or a code of no order).
// Filled by the SePay webhook; staff assign it to an order or set it aside (worker admin route unmatched-transfers).
export const unmatched_transfers = sqliteTable('unmatched_transfers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sepay_id: text('sepay_id').unique(), // SePay transaction id: the same transfer sent twice is stored once
  amount: integer('amount').notNull().default(0),
  content: text('content'), // the transfer text exactly as the bank sent it
  bank_ref: text('bank_ref'), // bank reference (SePay referenceCode)
  transfer_at: text('transfer_at'), // when the bank recorded it (SePay transactionDate)
  status: text('status').notNull().default('open'), // open | matched | ignored
  booking_id: integer('booking_id'), // the order it was assigned to (status matched)
  note: text('note'), // staff note, required when set aside
  resolved_by_staff_id: integer('resolved_by_staff_id'),
  resolved_by_name: text('resolved_by_name'),
  resolved_at: text('resolved_at'),
  created_at: text('created_at').notNull()
});

// The money ledger (migration 0007): every transfer SePay reports and every manual confirmation, one row each.
// Written by server/lib/payment-ledger.ts.
// result: matched | insufficient | overpaid | late | duplicate | unmatched | ignored.
export const payments = sqliteTable('payments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  booking_id: integer('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
  source: text('source').notNull(), // sepay | manual | free | legacy
  sepay_id: text('sepay_id').unique(), // SePay transaction id: the same transfer sent twice is stored once
  bank_ref: text('bank_ref'),
  gateway: text('gateway'),
  account_number: text('account_number'),
  sub_account: text('sub_account'),
  amount: integer('amount'), // whole đồng; empty only for a legacy row (amount not known)
  content: text('content'),
  transfer_at: text('transfer_at'), // when the bank recorded it (ISO, UTC)
  result: text('result').notNull(),
  note: text('note'),
  staff_id: integer('staff_id').references(() => staffs.id, { onDelete: 'set null' }),
  staff_name: text('staff_name'),
  resolved_at: text('resolved_at'),
  created_at: text('created_at').notNull()
});

export const auditLogs = sqliteTable('audit_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  staffId: integer('staff_id').references(() => staffs.id, { onDelete: 'set null' }),
  staffEmail: text('staff_email'),
  staffFullname: text('staff_fullname'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  oldValues: text('old_values'),
  newValues: text('new_values'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: text('created_at').notNull()
});

// RBAC Relations
export const staffsRelations = relations(staffs, ({ many }) => ({
  tokens: many(staffTokens),
  roles: many(staffRoles),
  branches: many(staffBranches),
  auditLogs: many(auditLogs)
}));

export const staffTokensRelations = relations(staffTokens, ({ one }) => ({
  staff: one(staffs, {
    fields: [staffTokens.staffId],
    references: [staffs.id]
  })
}));

export const rolesRelations = relations(roles, ({ many }) => ({
  permissions: many(rolePermissions),
  staff: many(staffRoles)
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  roles: many(rolePermissions)
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id]
  }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id]
  })
}));

export const staffRolesRelations = relations(staffRoles, ({ one }) => ({
  staff: one(staffs, {
    fields: [staffRoles.staffId],
    references: [staffs.id]
  }),
  role: one(roles, {
    fields: [staffRoles.roleId],
    references: [roles.id]
  })
}));

export const staffBranchesRelations = relations(staffBranches, ({ one }) => ({
  staff: one(staffs, {
    fields: [staffBranches.staffId],
    references: [staffs.id]
  }),
  branch: one(branches, {
    fields: [staffBranches.branchId],
    references: [branches.id]
  })
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  staff: one(staffs, {
    fields: [auditLogs.staffId],
    references: [staffs.id]
  })
}));
