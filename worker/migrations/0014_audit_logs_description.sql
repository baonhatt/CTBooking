-- The sentence of an audit line ("Gỡ quyền Super Admin", "Xóa phim: Núi tuyết") gets its own column (user decision of
-- 02/12/2026, bug-fix batch C4). Until now logAuditAction kept it in old_values only when the line had no "before"
-- record, so a line with before / after values lost its sentence. From the backend that ships with this migration every
-- new line writes it here (server/lib/audit-logger.ts); old_values keeps its old use so old lines and old screens read
-- the same. Old lines have no sentence here (NULL): the screen shows them as before.
-- Adds a column only. Run it BEFORE the backend that writes the column; the old backend does not know the column, so
-- running it first is harmless.

ALTER TABLE `audit_logs` ADD COLUMN `description` text;
