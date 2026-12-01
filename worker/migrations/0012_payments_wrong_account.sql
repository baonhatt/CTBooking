-- A new reason on a money row (user decision of 01/12/2026): a transfer of exactly the order's price, in time, but
-- into another bank account than the order's branch account. The order is still paid automatically (as before) and
-- its money row is matched, but the row now also lists in "Đơn cần xử lý" as "Sai tài khoản chi nhánh" until a
-- staff member marks it handled with a note (for example "đã chuyển nội bộ về tài khoản chi nhánh").
--   payments.issue gains the value 'wrong_account' (result stays 'matched', resolved_at empty until handled).
--
-- SQLite cannot change a CHECK, so the payments table is rebuilt with the same columns, in the same order, the same
-- ids, foreign keys and indexes; only the CHECK of `issue` lists one more value. No table points at payments, so
-- dropping the old table touches nothing else. Rows are copied as they are.

PRAGMA defer_foreign_keys = true;

CREATE TABLE `_new_payments` (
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
  `issue` text CHECK (`issue` IS NULL OR `issue` IN ('insufficient', 'overpaid', 'late', 'duplicate', 'unmatched', 'wrong_account')),
  `refund_amount` integer,
  `refunded_at` text,
  `refund_bank_ref` text
);
INSERT INTO `_new_payments` (`id`, `booking_id`, `source`, `sepay_id`, `bank_ref`, `gateway`, `account_number`, `sub_account`, `amount`, `content`, `transfer_at`, `result`, `note`, `staff_id`, `staff_name`, `resolved_at`, `created_at`, `issue`, `refund_amount`, `refunded_at`, `refund_bank_ref`)
SELECT `id`, `booking_id`, `source`, `sepay_id`, `bank_ref`, `gateway`, `account_number`, `sub_account`, `amount`, `content`, `transfer_at`, `result`, `note`, `staff_id`, `staff_name`, `resolved_at`, `created_at`, `issue`, `refund_amount`, `refunded_at`, `refund_bank_ref` FROM `payments`;
DROP TABLE `payments`;
ALTER TABLE `_new_payments` RENAME TO `payments`;
CREATE INDEX `idx_payments_booking` ON `payments` (`booking_id`);
CREATE INDEX `idx_payments_result` ON `payments` (`result`, `created_at`);
CREATE INDEX `idx_payments_issue` ON `payments` (`issue`, `resolved_at`);

PRAGMA defer_foreign_keys = false;
