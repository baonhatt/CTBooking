-- Step 2+3 cleanup (docs/thiet-ke-database-dat-ve.md): drops what the code no longer reads or writes.
-- DRAFT kept in scripts/: it becomes worker/migrations/0009_cleanup_old_structures.sql only AFTER the code that no
-- longer uses these columns / tables is deployed (the code before it still reads them). Applied with the other
-- migrations (one D1 transaction: all or nothing). Take a fresh backup first (export + load test + Time Travel).
--
-- What it does:
--   1. bookings rebuilt: without transaction_id, is_used, combo, movie_title, movie_duration, movie_poster,
--      ticket_package_name, ticket_unit_price, movie_id, ticket_package_id; user_id ON DELETE SET NULL (deleting a
--      customer keeps their orders), confirmed_by_staff_id -> staffs SET NULL. Every other value and id is copied.
--   2. dropped: booking_vr_items, voucher_redemption_logs, unmatched_transfers (their data is in booking_items /
--      bookings / payments since steps 1-2).
--   3. dropped columns of the catalog (old JSON lists, read by nothing): movies.genres, movies.branch_ids,
--      ticket_packages.features, ticket_packages.combo, ticket_packages.branch_ids, vouchers.branch_ids,
--      vouchers.applicable_ticket_package_ids, vouchers.excluded_ticket_package_ids, vouchers.applicable_user_ids,
--      posts.branch_ids, site_media.branch_ids, branches.banner_images.
--      movies.branch_id and ticket_packages.branch_id stay: they are foreign keys, which SQLite cannot drop without
--      rebuilding movies, ticket_packages and their eight child tables.
--
-- Why the children are moved aside: dropping a parent table runs its ON DELETE actions even with
-- defer_foreign_keys on (DROP TABLE is an implicit DELETE), so dropping bookings would delete every booking_items row
-- (CASCADE) and empty payments.booking_id / email_logs.booking_id (SET NULL). The children are copied to plain
-- tables, dropped, and created again with the same definition after bookings is rebuilt.

PRAGMA defer_foreign_keys = true;

-- ===== 1. THE CHILDREN OF bookings, ASIDE =====
CREATE TABLE `_keep_booking_items` AS SELECT * FROM `booking_items`;
CREATE TABLE `_keep_booking_item_movies` AS SELECT * FROM `booking_item_movies`;
CREATE TABLE `_keep_payments` AS SELECT * FROM `payments`;
CREATE TABLE `_keep_email_logs` AS SELECT * FROM `email_logs`;

DROP TABLE `booking_item_movies`;
DROP TABLE `booking_items`;
DROP TABLE `payments`;
DROP TABLE `email_logs`;

-- ===== 2. OLD TABLES =====
DROP TABLE `booking_vr_items`;
DROP TABLE `voucher_redemption_logs`;
DROP TABLE `unmatched_transfers`;

-- ===== 3. bookings REBUILT =====
CREATE TABLE `bookings_new` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  -- deleting a customer keeps the order (the money record); it only loses the link
  `user_id` integer REFERENCES `users`(`id`) ON DELETE SET NULL,
  `name` text NOT NULL DEFAULT '',
  `phone` text NOT NULL DEFAULT '',
  `email` text NOT NULL DEFAULT '',
  `branch_id` integer REFERENCES `branches`(`id`) ON DELETE SET NULL,
  `booking_type` text DEFAULT 'movie',
  `ticket_count` integer NOT NULL DEFAULT 1,
  `total_price` real NOT NULL,
  `original_total_price` real,
  `voucher_discount_amount` real DEFAULT 0,
  `voucher_id` integer REFERENCES `vouchers`(`id`) ON DELETE SET NULL,
  `voucher_code_snapshot` text,
  `payment_method` text DEFAULT 'cash',
  `payment_status` text DEFAULT 'pending',
  `pay_txt_code` text UNIQUE,
  `booking_code` text UNIQUE,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  `updated_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  `payment_expires_at` text,
  `paid_at` text,
  `closed_at` text,
  `confirmed_by_staff_id` integer REFERENCES `staffs`(`id`) ON DELETE SET NULL,
  `expiry_date` text,
  `checked_in_at` text
);
INSERT INTO `bookings_new` (
  `id`, `user_id`, `name`, `phone`, `email`, `branch_id`, `booking_type`, `ticket_count`, `total_price`,
  `original_total_price`, `voucher_discount_amount`, `voucher_id`, `voucher_code_snapshot`, `payment_method`,
  `payment_status`, `pay_txt_code`, `booking_code`, `created_at`, `updated_at`, `payment_expires_at`, `paid_at`,
  `closed_at`, `confirmed_by_staff_id`, `expiry_date`, `checked_in_at`
)
SELECT
  `id`, `user_id`, `name`, `phone`, `email`, `branch_id`, `booking_type`, `ticket_count`, `total_price`,
  `original_total_price`, `voucher_discount_amount`, `voucher_id`, `voucher_code_snapshot`, `payment_method`,
  `payment_status`, `pay_txt_code`, `booking_code`, `created_at`, `updated_at`, `payment_expires_at`, `paid_at`,
  `closed_at`, `confirmed_by_staff_id`, `expiry_date`, `checked_in_at`
FROM `bookings`;
DROP TABLE `bookings`;
ALTER TABLE `bookings_new` RENAME TO `bookings`;
CREATE INDEX `idx_bookings_branch_created` ON `bookings` (`branch_id`, `created_at`);
CREATE INDEX `idx_bookings_status_expires` ON `bookings` (`payment_status`, `payment_expires_at`);

-- ===== 4. THE CHILDREN BACK, SAME DEFINITION =====
CREATE TABLE `booking_items` (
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
INSERT INTO `booking_items` (`id`, `booking_id`, `position`, `package_id`, `package_type`, `package_code`, `package_name`, `description`, `features`, `movie_scope`, `min_group_size`, `max_group_size`, `min_players`, `max_players`, `vr_genre`, `duration_min`, `cover_image`, `unit_price`, `quantity`, `discounted_unit_price`, `voucher_discount_amount`, `line_total`, `branch_id`, `source`, `created_at`, `updated_at`)
SELECT `id`, `booking_id`, `position`, `package_id`, `package_type`, `package_code`, `package_name`, `description`, `features`, `movie_scope`, `min_group_size`, `max_group_size`, `min_players`, `max_players`, `vr_genre`, `duration_min`, `cover_image`, `unit_price`, `quantity`, `discounted_unit_price`, `voucher_discount_amount`, `line_total`, `branch_id`, `source`, `created_at`, `updated_at` FROM `_keep_booking_items`;
CREATE INDEX `idx_booking_items_package` ON `booking_items` (`package_id`);

CREATE TABLE `booking_item_movies` (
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
INSERT INTO `booking_item_movies` (`id`, `item_id`, `position`, `movie_id`, `title`, `cover_image`, `duration_min`, `genres`, `release_date`, `created_at`, `updated_at`)
SELECT `id`, `item_id`, `position`, `movie_id`, `title`, `cover_image`, `duration_min`, `genres`, `release_date`, `created_at`, `updated_at` FROM `_keep_booking_item_movies`;
CREATE INDEX `idx_booking_item_movies_movie` ON `booking_item_movies` (`movie_id`);

CREATE TABLE `payments` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `booking_id` integer REFERENCES `bookings`(`id`) ON DELETE SET NULL,
  `source` text NOT NULL CHECK (`source` IN ('sepay', 'manual', 'free', 'legacy')),
  `sepay_id` text UNIQUE,
  `bank_ref` text,
  `gateway` text,
  `account_number` text,
  `sub_account` text,
  `amount` integer CHECK (`amount` IS NOT NULL OR `source` = 'legacy'),
  `content` text,
  `transfer_at` text,
  `result` text NOT NULL CHECK (`result` IN ('matched', 'insufficient', 'overpaid', 'late', 'duplicate', 'unmatched', 'ignored')),
  `note` text,
  `staff_id` integer REFERENCES `staffs`(`id`) ON DELETE SET NULL,
  `staff_name` text,
  `resolved_at` text,
  `created_at` text NOT NULL,
  `issue` text CHECK (`issue` IS NULL OR `issue` IN ('insufficient', 'overpaid', 'late', 'duplicate', 'unmatched'))
);
INSERT INTO `payments` (`id`, `booking_id`, `source`, `sepay_id`, `bank_ref`, `gateway`, `account_number`, `sub_account`, `amount`, `content`, `transfer_at`, `result`, `note`, `staff_id`, `staff_name`, `resolved_at`, `created_at`, `issue`)
SELECT `id`, `booking_id`, `source`, `sepay_id`, `bank_ref`, `gateway`, `account_number`, `sub_account`, `amount`, `content`, `transfer_at`, `result`, `note`, `staff_id`, `staff_name`, `resolved_at`, `created_at`, `issue` FROM `_keep_payments`;
CREATE INDEX `idx_payments_booking` ON `payments` (`booking_id`);
CREATE INDEX `idx_payments_result` ON `payments` (`result`, `created_at`);
CREATE INDEX `idx_payments_issue` ON `payments` (`issue`, `resolved_at`);

CREATE TABLE `email_logs` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  `recipient` text NOT NULL,
  `subject` text NOT NULL,
  `email_type` text NOT NULL,
  `status` text NOT NULL DEFAULT 'pending',
  `provider` text,
  `error_message` text,
  `user_id` integer REFERENCES `users`(`id`) ON DELETE SET NULL,
  `booking_id` integer REFERENCES `bookings`(`id`) ON DELETE SET NULL,
  `metadata` text,
  `sent_at` text,
  `created_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  `updated_at` text NOT NULL DEFAULT (CURRENT_TIMESTAMP),
  `recipient_type` text DEFAULT 'user',
  `staff_id` integer
);
INSERT INTO `email_logs` (`id`, `recipient`, `subject`, `email_type`, `status`, `provider`, `error_message`, `user_id`, `booking_id`, `metadata`, `sent_at`, `created_at`, `updated_at`, `recipient_type`, `staff_id`)
SELECT `id`, `recipient`, `subject`, `email_type`, `status`, `provider`, `error_message`, `user_id`, `booking_id`, `metadata`, `sent_at`, `created_at`, `updated_at`, `recipient_type`, `staff_id` FROM `_keep_email_logs`;
CREATE INDEX `idx_email_logs_booking_id` ON `email_logs` (`booking_id`);
CREATE INDEX `idx_email_logs_created_at` ON `email_logs` (`created_at` DESC);
CREATE INDEX `idx_email_logs_email_type` ON `email_logs` (`email_type`);
CREATE INDEX `idx_email_logs_recipient` ON `email_logs` (`recipient`);
CREATE INDEX `idx_email_logs_status` ON `email_logs` (`status`);
CREATE INDEX `idx_email_logs_user_id` ON `email_logs` (`user_id`);

DROP TABLE `_keep_booking_items`;
DROP TABLE `_keep_booking_item_movies`;
DROP TABLE `_keep_payments`;
DROP TABLE `_keep_email_logs`;

-- ===== 5. OLD CATALOG COLUMNS =====
ALTER TABLE `movies` DROP COLUMN `genres`;
ALTER TABLE `movies` DROP COLUMN `branch_ids`;
ALTER TABLE `ticket_packages` DROP COLUMN `features`;
ALTER TABLE `ticket_packages` DROP COLUMN `combo`;
ALTER TABLE `ticket_packages` DROP COLUMN `branch_ids`;
ALTER TABLE `vouchers` DROP COLUMN `branch_ids`;
ALTER TABLE `vouchers` DROP COLUMN `applicable_ticket_package_ids`;
ALTER TABLE `vouchers` DROP COLUMN `excluded_ticket_package_ids`;
ALTER TABLE `vouchers` DROP COLUMN `applicable_user_ids`;
ALTER TABLE `posts` DROP COLUMN `branch_ids`;
ALTER TABLE `site_media` DROP COLUMN `branch_ids`;
ALTER TABLE `branches` DROP COLUMN `banner_images`;

PRAGMA defer_foreign_keys = false;
