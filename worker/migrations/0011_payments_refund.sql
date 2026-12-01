-- The refund of a money row (column review of 01/12/2026, user decision): when staff close a row of "Đơn cần xử lý"
-- (short, too much, late, paid twice) or set aside an unmatched transfer, they record the money sent back, so the month
-- reconciles: money in - refunds = revenue. Before, the refund was only words in payments.note.
--   refund_amount   whole đồng, never more than payments.amount (checked by the screens, server/lib/payment-ledger.ts)
--   refunded_at     the Vietnam date of the refund, YYYY-MM-DD
--   refund_bank_ref the bank reference of the refund transfer (optional)
-- Empty on every existing row (no refund recorded). Adds columns only.

ALTER TABLE `payments` ADD COLUMN `refund_amount` integer;
ALTER TABLE `payments` ADD COLUMN `refunded_at` text;
ALTER TABLE `payments` ADD COLUMN `refund_bank_ref` text;
