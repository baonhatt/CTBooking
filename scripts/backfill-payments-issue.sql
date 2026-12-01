-- Fills payments.issue (migration 0008) for the rows written before it (docs/thiet-ke-database-dat-ve.md, D1).
-- Run AFTER migration 0008 and BEFORE the step 2 code is deployed:
--   npx wrangler d1 execute <db> <place> --config worker/wrangler.toml --file scripts/backfill-payments-issue.sql
-- It changes only payments.issue of rows where it is still empty; no other table or column. Running it again changes
-- nothing.
--   - a transfer that once matched no order (its SePay id is in unmatched_transfers, or it is still unmatched or was
--     set aside) -> 'unmatched'
--   - a short / too much / late / duplicate row -> that result
--   - a late or short row that staff accepted (result now 'matched'): its sepay_late_payment / sepay_insufficient /
--     sepay_overpaid audit line with the same order and bank reference -> that reason
--   - everything else (paid by itself, manual, free, legacy) stays empty
UPDATE payments SET issue = 'unmatched'
WHERE issue IS NULL
  AND (result IN ('unmatched', 'ignored')
       OR (sepay_id IS NOT NULL AND sepay_id IN (SELECT ut.sepay_id FROM unmatched_transfers ut WHERE ut.sepay_id IS NOT NULL)));

UPDATE payments SET issue = result
WHERE issue IS NULL AND result IN ('insufficient', 'overpaid', 'late', 'duplicate');

UPDATE payments SET issue = (
  SELECT CASE a.action
    WHEN 'sepay_late_payment' THEN 'late'
    WHEN 'sepay_insufficient' THEN 'insufficient'
    ELSE 'overpaid'
  END
  FROM audit_logs a
  WHERE a.action IN ('sepay_late_payment', 'sepay_insufficient', 'sepay_overpaid')
    AND a.entity_type = 'booking'
    AND CAST(a.entity_id AS TEXT) = CAST(payments.booking_id AS TEXT)
    AND coalesce(json_extract(a.new_values, '$.bank_ref'), '') = coalesce(payments.bank_ref, '')
  ORDER BY a.id
  LIMIT 1
)
WHERE issue IS NULL AND result = 'matched' AND source = 'sepay' AND staff_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM audit_logs a
    WHERE a.action IN ('sepay_late_payment', 'sepay_insufficient', 'sepay_overpaid')
      AND a.entity_type = 'booking'
      AND CAST(a.entity_id AS TEXT) = CAST(payments.booking_id AS TEXT)
      AND coalesce(json_extract(a.new_values, '$.bank_ref'), '') = coalesce(payments.bank_ref, '')
  );
