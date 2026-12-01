-- Drops the columns that nothing reads or that always hold a value computable from other columns (column review of
-- 01/12/2026, docs/thiet-ke-database-dat-ve.md). Applied with the other migrations (one D1 transaction: all or nothing),
-- after a fresh backup. The code that stopped reading and writing these columns ships before this migration.
--
-- What it does:
--   1. booking_items rebuilt: without description, features, movie_scope, min_group_size, max_group_size, min_players,
--      max_players, vr_genre, cover_image (copied from the package, shown nowhere), discounted_unit_price
--      (= line_total / quantity) and branch_id (= the order's branch_id). Kept: code, name, VR duration, price,
--      quantity, discount, line total, source.
--      booking_item_movies rebuilt: without cover_image, genres, release_date (shown nowhere). Kept: title, duration.
--   2. posts rebuilt: without author_id (never written by the form, shown nowhere, and it pointed at customers).
--   3. dropped columns (no foreign key, no index): users.avatar, staffs.avatar, ticket_packages.min_group_size,
--      ticket_packages.max_group_size (no field on the form, never checked when booking),
--      bookings.original_total_price (= total_price + voucher_discount_amount), email_logs.provider,
--      email_logs.metadata (never passed by any caller), branch_payment_accounts.qr_code_url (a fixed QR image has
--      no amount and no transfer text, so SePay could not match the order; the QR is always built from the account).
--
-- Kept on purpose: movies.detail_images (gallery planned, shown in the admin movie detail), bookings.payment_method
-- (cash / VietQR split of the dashboard), bookings.confirmed_by_staff_id (who confirmed or cancelled by hand),
-- movies.branch_id and ticket_packages.branch_id (unused foreign keys: dropping them means rebuilding both tables
-- and their eight child tables).
--
-- Why the children are moved aside: dropping a parent table runs its ON DELETE actions even with
-- defer_foreign_keys on (DROP TABLE is an implicit DELETE), so dropping booking_items would delete every
-- booking_item_movies row and dropping posts every post_branches row (CASCADE). The children are copied to plain
-- tables, dropped, and created again after their parent is rebuilt. Every id is kept.

PRAGMA defer_foreign_keys = true;

-- ===== 1. ORDER LINES =====
CREATE TABLE `_keep_booking_items` AS SELECT * FROM `booking_items`;
CREATE TABLE `_keep_booking_item_movies` AS SELECT * FROM `booking_item_movies`;
DROP TABLE `booking_item_movies`;
DROP TABLE `booking_items`;

CREATE TABLE `booking_items` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `booking_id` integer NOT NULL REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `package_id` integer REFERENCES `ticket_packages`(`id`) ON DELETE SET NULL,
  `package_type` text NOT NULL CHECK (`package_type` IN ('movie', 'vr')),
  `package_code` text,
  `package_name` text,
  `duration_min` integer,
  `unit_price` real NOT NULL,
  `quantity` integer NOT NULL,
  `voucher_discount_amount` real NOT NULL DEFAULT 0,
  `line_total` real NOT NULL,
  `source` text NOT NULL DEFAULT 'order',
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  UNIQUE (`booking_id`, `position`)
);
INSERT INTO `booking_items` (`id`, `booking_id`, `position`, `package_id`, `package_type`, `package_code`, `package_name`, `duration_min`, `unit_price`, `quantity`, `voucher_discount_amount`, `line_total`, `source`, `created_at`, `updated_at`)
SELECT `id`, `booking_id`, `position`, `package_id`, `package_type`, `package_code`, `package_name`, `duration_min`, `unit_price`, `quantity`, `voucher_discount_amount`, `line_total`, `source`, `created_at`, `updated_at` FROM `_keep_booking_items`;
CREATE INDEX `idx_booking_items_package` ON `booking_items` (`package_id`);

CREATE TABLE `booking_item_movies` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `item_id` integer NOT NULL REFERENCES `booking_items`(`id`) ON DELETE CASCADE,
  `position` integer NOT NULL,
  `movie_id` integer REFERENCES `movies`(`id`) ON DELETE SET NULL,
  `title` text,
  `duration_min` integer,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  UNIQUE (`item_id`, `position`)
);
INSERT INTO `booking_item_movies` (`id`, `item_id`, `position`, `movie_id`, `title`, `duration_min`, `created_at`, `updated_at`)
SELECT `id`, `item_id`, `position`, `movie_id`, `title`, `duration_min`, `created_at`, `updated_at` FROM `_keep_booking_item_movies`;
CREATE INDEX `idx_booking_item_movies_movie` ON `booking_item_movies` (`movie_id`);

DROP TABLE `_keep_booking_item_movies`;
DROP TABLE `_keep_booking_items`;

-- ===== 2. POSTS =====
CREATE TABLE `_keep_posts` AS SELECT * FROM `posts`;
CREATE TABLE `_keep_post_branches` AS SELECT * FROM `post_branches`;
DROP TABLE `post_branches`;
DROP TABLE `posts`;

CREATE TABLE `posts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `title` text NOT NULL,
  `slug` text,
  `content` text NOT NULL,
  `excerpt` text,
  `featured_image` text,
  `status` text DEFAULT 'draft' NOT NULL,
  `is_featured` integer DEFAULT false,
  `view_count` integer DEFAULT 0,
  `published_at` text,
  `created_at` text DEFAULT (CURRENT_TIMESTAMP),
  `updated_at` text DEFAULT (CURRENT_TIMESTAMP),
  `meta_description` text,
  `meta_keywords` text,
  `seo_title` text,
  `og_image` text,
  `canonical_url` text,
  `schema_type` text DEFAULT 'Article',
  `all_branches` integer NOT NULL DEFAULT 0
);
INSERT INTO `posts` (`id`, `title`, `slug`, `content`, `excerpt`, `featured_image`, `status`, `is_featured`, `view_count`, `published_at`, `created_at`, `updated_at`, `meta_description`, `meta_keywords`, `seo_title`, `og_image`, `canonical_url`, `schema_type`, `all_branches`)
SELECT `id`, `title`, `slug`, `content`, `excerpt`, `featured_image`, `status`, `is_featured`, `view_count`, `published_at`, `created_at`, `updated_at`, `meta_description`, `meta_keywords`, `seo_title`, `og_image`, `canonical_url`, `schema_type`, `all_branches` FROM `_keep_posts`;
CREATE UNIQUE INDEX `posts_slug_unique` ON `posts` (`slug`);

CREATE TABLE `post_branches` (
  `post_id` integer NOT NULL REFERENCES `posts`(`id`) ON DELETE CASCADE,
  `branch_id` integer NOT NULL REFERENCES `branches`(`id`) ON DELETE RESTRICT,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`post_id`, `branch_id`)
);
INSERT INTO `post_branches` (`post_id`, `branch_id`, `created_at`, `updated_at`)
SELECT `post_id`, `branch_id`, `created_at`, `updated_at` FROM `_keep_post_branches`;

DROP TABLE `_keep_post_branches`;
DROP TABLE `_keep_posts`;

-- ===== 3. PLAIN COLUMNS =====
ALTER TABLE `users` DROP COLUMN `avatar`;
ALTER TABLE `staffs` DROP COLUMN `avatar`;
ALTER TABLE `ticket_packages` DROP COLUMN `min_group_size`;
ALTER TABLE `ticket_packages` DROP COLUMN `max_group_size`;
ALTER TABLE `bookings` DROP COLUMN `original_total_price`;
ALTER TABLE `email_logs` DROP COLUMN `provider`;
ALTER TABLE `email_logs` DROP COLUMN `metadata`;
ALTER TABLE `branch_payment_accounts` DROP COLUMN `qr_code_url`;
