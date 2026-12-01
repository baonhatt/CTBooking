-- The settings of the admin settings screen move from KV to D1 (user decision of 01/12/2026): D1 is in the database
-- backups and Time Travel and a saved change applies at once; KV is neither. One row per group of settings, the value
-- as JSON; today one row, global_settings (OTP for customers and staff, 2FA), read by server/lib/global-settings.ts.
-- Adds a table only. The current value is copied from KV into the row after the backend that reads this table is
-- deployed (scripts/copy-settings-to-d1.cjs, INSERT OR IGNORE: a change saved meanwhile on the screen wins); until
-- then the backend reads KV.

CREATE TABLE `app_settings` (
  `key` text PRIMARY KEY NOT NULL,
  `value` text NOT NULL CHECK (json_valid(`value`)),
  `updated_at` text NOT NULL,
  `updated_by_staff_id` integer REFERENCES `staffs`(`id`) ON DELETE SET NULL
);
