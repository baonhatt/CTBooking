-- The money ledger and the time an order closed (docs/thiet-ke-database-dat-ve.md, step 1).
-- Only adds a table, a column and indexes: no existing row or value is changed. The old places keep being written as
-- before (bookings.transaction_id, unmatched_transfers, the sepay_* audit lines), so the code before this migration
-- still works. Old data is copied in by scripts/backfill-payments.sql, checked by scripts/check-payments.cjs.

-- ===== PAYMENTS: every transfer SePay reports and every manual confirmation, one row each =====
CREATE TABLE IF NOT EXISTS `payments` (
  `id` integer PRIMARY KEY AUTOINCREMENT,
  -- the order the money belongs to; empty while no order is known (unmatched)
  `booking_id` integer REFERENCES `bookings`(`id`) ON DELETE SET NULL,
  -- sepay = reported by the SePay webhook; manual = a staff member confirmed the order without a reported transfer;
  -- free = a 0đ order (100% voucher), nothing to transfer; legacy = copied from an order paid before this table
  -- existed that left no trace of the money (amount unknown, never made up)
  `source` text NOT NULL CHECK (`source` IN ('sepay', 'manual', 'free', 'legacy')),
  -- SePay's own id: a webhook sent twice is stored once
  `sepay_id` text UNIQUE,
  `bank_ref` text,
  `gateway` text,
  `account_number` text,
  `sub_account` text,
  -- whole đồng; empty only for a legacy row
  `amount` integer CHECK (`amount` IS NOT NULL OR `source` = 'legacy'),
  `content` text,
  -- when the bank recorded the transfer (ISO, UTC)
  `transfer_at` text,
  -- matched = paid the order (or accepted by staff). An order is paid automatically only by ONE transfer of exactly its
  -- price inside its 10 minutes; anything else is left for staff: insufficient (short), overpaid (too much), late
  -- (after the 10 minutes, or the order was closed), duplicate (the order was already paid). unmatched = no order
  -- found; ignored = set aside by staff
  `result` text NOT NULL CHECK (`result` IN ('matched', 'insufficient', 'overpaid', 'late', 'duplicate', 'unmatched', 'ignored')),
  -- the reason of a late payment, or the warning of a matched one (money went to another account)
  `note` text,
  `staff_id` integer REFERENCES `staffs`(`id`) ON DELETE SET NULL,
  `staff_name` text,
  `resolved_at` text,
  `created_at` text NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_payments_booking` ON `payments` (`booking_id`);
CREATE INDEX IF NOT EXISTS `idx_payments_result` ON `payments` (`result`, `created_at`);

-- ===== BOOKINGS: when the order was cancelled, expired or failed (updated_at moves on later edits) =====
-- Written from this migration on; orders closed before it keep it empty (their real closing time is not known).
ALTER TABLE `bookings` ADD COLUMN `closed_at` text;
