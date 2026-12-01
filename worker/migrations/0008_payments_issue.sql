-- Why a money row needed staff (docs/thiet-ke-database-dat-ve.md, step 2, D1). Only adds a column and an index.
-- payments.result is the CURRENT state and becomes 'matched' when staff accept the money, which loses why it was
-- left for them; issue keeps that reason and never changes after the row is written:
--   insufficient / overpaid / late / duplicate  -> "Đơn cần xử lý"
--   unmatched                                   -> "Chuyển khoản chưa khớp"
--   empty                                       -> paid the order by itself, manual, free (0đ) or legacy rows
-- The rows written before this migration get their issue from scripts/backfill-payments-issue.sql.
ALTER TABLE `payments` ADD COLUMN `issue` text CHECK (`issue` IS NULL OR `issue` IN ('insufficient', 'overpaid', 'late', 'duplicate', 'unmatched'));
CREATE INDEX IF NOT EXISTS `idx_payments_issue` ON `payments` (`issue`, `resolved_at`);
