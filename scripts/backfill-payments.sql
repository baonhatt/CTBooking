-- Copies the money history into the ledger of migration 0007 (docs/thiet-ke-database-dat-ve.md, step 1).
-- Run AFTER migration 0007 and the deploy of the code that writes the ledger, then check with
-- `node scripts/check-payments.cjs <place>`.
--
--   npx wrangler d1 execute <db> <place> --config worker/wrangler.toml --file scripts/backfill-payments.sql
--   place: --local | --remote (live, cinema-db) | --remote --env preview (cinema-db-preview)
--
-- It writes rows into payments only. Every other table (bookings, unmatched_transfers, audit_logs) is only read;
-- no order column is changed (original_total_price stays as it is: read it as
-- coalesce(original_total_price, total_price + voucher_discount_amount); closed_at of old orders stays empty).
-- Nothing is made up: amounts and references come from where the system wrote them.
--   1. unmatched_transfers  every transfer that matched no order, with what staff did with it (same SePay id)
--   2. audit_logs sepay_*   the SePay results the webhook wrote as audit lines (paid, account mismatch, short, late,
--                           duplicate), with the amount and reference it recorded. A late / short one that staff later
--                           confirmed with its bank reference is 'matched'; "Đã xử lý" on it gives the staff and note.
--   3. paid orders          a paid order that still has no matched row (paid before the audit lines existed, or
--                           confirmed by hand): source 'legacy', amount EMPTY (not known), the bank reference the order
--                           holds if any, its paid time, the staff member who confirmed it if known.
-- It can be run again: each step skips what is already there (the same SePay id, the same order and amount and
-- reference, an order that has a matched row), also rows the new code wrote meanwhile.

-- ===== 1. UNMATCHED TRANSFERS =====
INSERT INTO payments
  (booking_id, source, sepay_id, bank_ref, amount, content, transfer_at, result, note, staff_id, staff_name, resolved_at, created_at)
SELECT
  ut.booking_id,
  'sepay',
  ut.sepay_id,
  ut.bank_ref,
  ut.amount,
  ut.content,
  strftime('%Y-%m-%dT%H:%M:%fZ', ut.transfer_at, '-7 hours'),
  CASE ut.status WHEN 'matched' THEN 'matched' WHEN 'ignored' THEN 'ignored' ELSE 'unmatched' END,
  ut.note,
  (SELECT s.id FROM staffs s WHERE s.id = ut.resolved_by_staff_id),
  ut.resolved_by_name,
  ut.resolved_at,
  ut.created_at
FROM unmatched_transfers ut
WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.sepay_id = ut.sepay_id)
  AND (ut.sepay_id IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM payments p
    WHERE p.sepay_id IS NULL AND p.amount = ut.amount AND coalesce(p.bank_ref, '') = coalesce(ut.bank_ref, '')
      AND coalesce(p.content, '') = coalesce(ut.content, '')
  ));

-- ===== 2. SEPAY AUDIT LINES =====
INSERT INTO payments
  (booking_id, source, bank_ref, gateway, account_number, sub_account, amount, result, note, staff_id, staff_name, resolved_at, created_at)
SELECT
  b.id,
  'sepay',
  nullif(json_extract(a.new_values, '$.bank_ref'), ''),
  json_extract(a.new_values, '$.gateway'),
  json_extract(a.new_values, '$.account_number'),
  json_extract(a.new_values, '$.sub_account'),
  CAST(round(json_extract(a.new_values, '$.amount_received')) AS INTEGER),
  CASE
    WHEN a.action IN ('sepay_paid', 'sepay_account_mismatch') THEN 'matched'
    WHEN a.action = 'sepay_duplicate' THEN 'duplicate'
    WHEN lower(b.payment_status) = 'paid' AND b.confirmed_by_staff_id IS NOT NULL
      AND coalesce(b.transaction_id, '') <> '' AND b.transaction_id = json_extract(a.new_values, '$.bank_ref') THEN 'matched'
    WHEN a.action = 'sepay_insufficient' THEN 'insufficient'
    ELSE 'late'
  END,
  CASE
    WHEN a.action = 'sepay_account_mismatch' THEN json_extract(a.new_values, '$.warning')
    WHEN a.action = 'sepay_late_payment' THEN
      json_extract(a.new_values, '$.reason') || coalesce(' | ' || json_extract(r.new_values, '$.note'), '')
    ELSE json_extract(r.new_values, '$.note')
  END,
  (SELECT s.id FROM staffs s WHERE s.id = r.staff_id),
  r.staff_fullname,
  r.created_at,
  a.created_at
FROM audit_logs a
JOIN bookings b ON b.id = a.entity_id
LEFT JOIN audit_logs r ON r.id = (
  SELECT max(x.id) FROM audit_logs x
  WHERE x.action = 'action_item_resolved' AND x.entity_type = 'audit_log' AND CAST(x.entity_id AS TEXT) = CAST(a.id AS TEXT)
)
WHERE a.action IN ('sepay_paid', 'sepay_account_mismatch', 'sepay_insufficient', 'sepay_late_payment', 'sepay_duplicate')
  AND a.entity_type = 'booking'
  AND json_extract(a.new_values, '$.amount_received') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM payments p
    WHERE p.booking_id = b.id
      AND p.amount = CAST(round(json_extract(a.new_values, '$.amount_received')) AS INTEGER)
      AND coalesce(p.bank_ref, '') = coalesce(json_extract(a.new_values, '$.bank_ref'), '')
  );

-- ===== 3. PAID ORDERS WITHOUT A MATCHED ROW =====
INSERT INTO payments (booking_id, source, bank_ref, amount, result, note, staff_id, resolved_at, created_at)
SELECT
  b.id,
  'legacy',
  nullif(b.transaction_id, ''),
  NULL,
  'matched',
  'Dữ liệu chuyển sang: đơn đã thanh toán trước khi có sổ tiền, không có dấu vết số tiền nhận',
  (SELECT s.id FROM staffs s WHERE s.id = b.confirmed_by_staff_id),
  CASE WHEN b.confirmed_by_staff_id IS NOT NULL THEN b.paid_at END,
  coalesce(b.paid_at, b.updated_at)
FROM bookings b
WHERE lower(b.payment_status) = 'paid'
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id AND p.result = 'matched');
