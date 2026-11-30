import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb } from '../test-utils/sqlite-db';
import { logAuditAction } from './audit-logger';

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
