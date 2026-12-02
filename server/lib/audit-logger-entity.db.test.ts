import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb } from '../test-utils/sqlite-db';
import { getAuditLogByIdImpl, getAuditLogsImpl, logAuditAction } from './audit-logger';

// An audit line about no single record (for example "Khởi tạo vai trò") keeps entity_id empty, never the text "null".

describe('logAuditAction entity_id', () => {
  it('is NULL when there is no record, and the id otherwise', async () => {
    const { db, raw } = makeSqliteDb(['auditLogs']);
    await logAuditAction(db, (schema as any).auditLogs, 'seed', 'roles', null, 'Khởi tạo vai trò', 1, 'a@example.com', 'A');
    await logAuditAction(db, (schema as any).auditLogs, 'update', 'booking', 55, 'Sửa đơn', 1, 'a@example.com', 'A');
    const rows = raw.prepare('SELECT entity_id, typeof(entity_id) AS kind FROM audit_logs ORDER BY id').all() as any[];
    expect(rows).toEqual([
      { entity_id: null, kind: 'null' },
      { entity_id: 55, kind: 'integer' }
    ]);
  });
});
// C4 (migration 0014): every line keeps its sentence in description, also a line with before / after values, whose
// sentence old_values never held. old_values keeps its old use (the sentence when there is no "before").
describe('logAuditAction description', () => {
  const tables = { auditLogs: (schema as any).auditLogs };

  it('a line with before / after values keeps its sentence; old_values and new_values stay the records', async () => {
    const { db, raw } = makeSqliteDb(['auditLogs']);
    const before = JSON.stringify({ is_super_admin: true });
    const after = JSON.stringify({ is_super_admin: false });
    await logAuditAction(db, tables.auditLogs, 'update', 'staff', 9, 'Gỡ quyền Super Admin', 1, 'a@example.com', 'A', before, after);

    const row = raw.prepare('SELECT description, old_values, new_values FROM audit_logs').get() as any;
    expect({ ...row }).toEqual({ description: 'Gỡ quyền Super Admin', old_values: before, new_values: after });
    const detail: any = await getAuditLogByIdImpl(db, tables, 1);
    expect(detail.log).toMatchObject({ description: 'Gỡ quyền Super Admin', oldValues: before, newValues: after });
  });

  it('a line with no "before" keeps the sentence in both places, as old lines did; an empty sentence is NULL', async () => {
    const { db, raw } = makeSqliteDb(['auditLogs']);
    await logAuditAction(db, tables.auditLogs, 'delete', 'movies', 3, 'Xóa phim: Núi tuyết', 1, 'a@example.com', 'A');
    await logAuditAction(db, tables.auditLogs, 'update', 'movies', 3, '  ', 1, 'a@example.com', 'A', '{"a":1}', '{"a":2}');

    const rows = raw.prepare('SELECT description, old_values FROM audit_logs ORDER BY id').all() as any[];
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { description: 'Xóa phim: Núi tuyết', old_values: 'Xóa phim: Núi tuyết' },
      { description: null, old_values: '{"a":1}' }
    ]);
  });

  it('the list search finds a line by its sentence', async () => {
    const { db } = makeSqliteDb(['auditLogs']);
    await logAuditAction(db, tables.auditLogs, 'update', 'staff', 9, 'Gỡ quyền Super Admin', 1, 'a@example.com', 'A', '{"x":1}', '{"x":2}');
    await logAuditAction(db, tables.auditLogs, 'update', 'staff', 10, 'Đổi tên', 1, 'a@example.com', 'A', '{"y":1}', '{"y":2}');

    const found: any = await getAuditLogsImpl(db, tables, { page: 1, pageSize: 20, search: 'Super Admin' });
    expect(found.total).toBe(1);
  });
});
