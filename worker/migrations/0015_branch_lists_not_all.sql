-- Movies, ticket packages and vouchers are never "every branch" any more (user decision of 03/12/2026): they carry
-- prices and money, and a branch opened later must be added to them by hand instead of getting them on its own. The
-- forms no longer offer the switch and the backend refuses { all_branches: true } for these three (assertBranchList).
-- Posts and homepage images keep "every branch".
--
-- This turns each such record that is still "every branch" into the explicit list of the branches that exist now (not
-- deleted), so nothing changes for customers today. Data only, no schema change. Safe to run before or after the
-- backend of the same batch: both read an explicit list the same way. Running it twice adds nothing (the rows exist and
-- all_branches is already 0).

INSERT INTO `movie_branches` (`movie_id`, `branch_id`, `created_at`, `updated_at`)
SELECT m.`id`, b.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `movies` m JOIN `branches` b ON b.`deleted_at` IS NULL
WHERE m.`all_branches` = 1
  AND NOT EXISTS (SELECT 1 FROM `movie_branches` x WHERE x.`movie_id` = m.`id` AND x.`branch_id` = b.`id`);
UPDATE `movies` SET `all_branches` = 0 WHERE `all_branches` = 1;

INSERT INTO `package_branches` (`package_id`, `branch_id`, `created_at`, `updated_at`)
SELECT p.`id`, b.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `ticket_packages` p JOIN `branches` b ON b.`deleted_at` IS NULL
WHERE p.`all_branches` = 1
  AND NOT EXISTS (SELECT 1 FROM `package_branches` x WHERE x.`package_id` = p.`id` AND x.`branch_id` = b.`id`);
UPDATE `ticket_packages` SET `all_branches` = 0 WHERE `all_branches` = 1;

INSERT INTO `voucher_branches` (`voucher_id`, `branch_id`, `created_at`, `updated_at`)
SELECT v.`id`, b.`id`, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `vouchers` v JOIN `branches` b ON b.`deleted_at` IS NULL
WHERE v.`all_branches` = 1
  AND NOT EXISTS (SELECT 1 FROM `voucher_branches` x WHERE x.`voucher_id` = v.`id` AND x.`branch_id` = b.`id`);
UPDATE `vouchers` SET `all_branches` = 0 WHERE `all_branches` = 1;
