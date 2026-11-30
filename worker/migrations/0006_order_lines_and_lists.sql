-- Order lines and the lists that were JSON text, as tables (docs/ke-hoach-tai-cau-truc-chi-nhanh.md, QĐ 20–23).
-- Only adds tables, columns and indexes: no existing row or value is changed. The old columns (bookings.ticket_package_name,
-- ticket_unit_price, combo, movie_title, movie_poster, movie_duration; booking_vr_items; movies.genres;
-- ticket_packages.features; branches.banner_images; the bank account inside branches.settings) stay in the database;
-- the code no longer reads them. Their data is copied by scripts/migrate-order-lines.cjs.

-- ===== ORDER LINES: one row per package of an order (movie or VR), with the package as it was when bought =====
CREATE TABLE IF NOT EXISTS `booking_items` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `booking_id` integer NOT NULL REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `package_id` integer REFERENCES `ticket_packages`(`id`) ON DELETE SET NULL,
  `package_type` text NOT NULL CHECK (`package_type` IN ('movie', 'vr')),
  `package_code` text,
  `package_name` text,
  `description` text,
  `features` text,
  `movie_scope` text,
  `min_group_size` integer,
  `max_group_size` integer,
  `min_players` integer,
  `max_players` integer,
  `vr_genre` text,
  `duration_min` integer,
  `cover_image` text,
  `unit_price` real NOT NULL,
  `quantity` integer NOT NULL,
  `discounted_unit_price` real,
  `voucher_discount_amount` real NOT NULL DEFAULT 0,
  `line_total` real NOT NULL,
  `branch_id` integer REFERENCES `branches`(`id`),
  `source` text NOT NULL DEFAULT 'order',
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  UNIQUE (`booking_id`, `position`)
);
CREATE INDEX IF NOT EXISTS `idx_booking_items_package` ON `booking_items` (`package_id`);

-- ===== THE MOVIES OF A MOVIE LINE, as they were when bought =====
CREATE TABLE IF NOT EXISTS `booking_item_movies` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `item_id` integer NOT NULL REFERENCES `booking_items`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `movie_id` integer REFERENCES `movies`(`id`) ON DELETE SET NULL,
  `title` text,
  `cover_image` text,
  `duration_min` integer,
  `genres` text,
  `release_date` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  UNIQUE (`item_id`, `position`)
);
CREATE INDEX IF NOT EXISTS `idx_booking_item_movies_movie` ON `booking_item_movies` (`movie_id`);

-- ===== GENRES OF MOVIES =====
CREATE TABLE IF NOT EXISTS `genres` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `name` text NOT NULL UNIQUE,
  `slug` text NOT NULL UNIQUE,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE TABLE IF NOT EXISTS `movie_genres` (
  `movie_id` integer NOT NULL REFERENCES `movies`(`id`) ON DELETE CASCADE,
  `genre_id` integer NOT NULL REFERENCES `genres`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`movie_id`, `genre_id`)
);
CREATE INDEX IF NOT EXISTS `idx_movie_genres_genre` ON `movie_genres` (`genre_id`);

-- ===== FEATURES OF A PACKAGE (the bullet lines of the price card) =====
CREATE TABLE IF NOT EXISTS `package_features` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `package_id` integer NOT NULL REFERENCES `ticket_packages`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `content` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_package_features_package` ON `package_features` (`package_id`, `position`);

-- ===== THE BANK ACCOUNT OF A BRANCH (QR page, SePay check) =====
CREATE TABLE IF NOT EXISTS `branch_payment_accounts` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `branch_id` integer NOT NULL UNIQUE REFERENCES `branches`(`id`) ON DELETE CASCADE,
  `bank_code` text,
  `bank_name` text,
  `account_number` text,
  `account_name` text,
  `qr_code_url` text,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);

-- ===== HOME PAGE BANNERS OF A BRANCH =====
CREATE TABLE IF NOT EXISTS `branch_banners` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `branch_id` integer NOT NULL REFERENCES `branches`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `image_url` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_branch_banners_branch` ON `branch_banners` (`branch_id`, `position`);
