import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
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
    // Spaces typed around the words are left out
    const trimmed: any = await getAuditLogsImpl(db, tables, { page: 1, pageSize: 20, search: '  Super Admin  ' });
    expect(trimmed.total).toBe(1);
    // Without accents, in any case
    const plain: any = await getAuditLogsImpl(db, tables, { page: 1, pageSize: 20, search: 'GO QUYEN' });
    expect(plain.items.map((line: any) => line.entityType)).toEqual(['staff']);
    expect(plain.total).toBe(1);
    expect((await getAuditLogsImpl(db, tables, { page: 1, pageSize: 20, search: 'doi ten' }) as any).total).toBe(1);
  });
});

// C21: a line about an order, or one of its money rows, carries the order code, so "Đối tượng" reads
// "Đơn hàng: YSV2WESC" and never the internal id.
describe('audit log list: order code of order lines', () => {
  const tables = { auditLogs: (schema as any).auditLogs, bookings: schema.bookings, payments: schema.payments };

  function makeOrderLines() {
    const { db, raw } = makeSqliteDb(['auditLogs', 'bookings', 'payments']);
    insertRows(raw, 'bookings', [
      { id: 701, booking_code: 'YSV2WESC', pay_txt_code: 'CS111', payment_status: 'paid', created_at: '2026-11-30' },
      // not paid yet: no booking code, the transfer code stands in
      { id: 702, booking_code: null, pay_txt_code: 'CS222', payment_status: 'pending', created_at: '2026-11-30' }
    ]);
    insertRows(raw, 'payments', [
      { id: 31, booking_id: 702, source: 'sepay', result: 'rejected', created_at: '2026-11-30' },
      // an ignored transfer belongs to no order
      { id: 32, booking_id: null, source: 'sepay', result: 'unmatched', created_at: '2026-11-30' }
    ]);
    const line = (id: number, action: string, entityType: string, entityId: number | string | null) => ({
      id,
      staff_fullname: 'Staff A',
      action,
      entity_type: entityType,
      entity_id: entityId,
      created_at: `2026-11-30 1${id}:00:00`
    });
    insertRows(raw, 'auditLogs', [
      line(1, 'check_in', 'booking', 701),
      // entity_id stored as text, as logAuditAction writes it on D1
      line(2, 'confirm_payment', 'booking', '702'),
      line(3, 'action_item_resolved', 'payment', 31),
      line(4, 'unmatched_transfer_ignored', 'payment', 32),
      line(5, 'update', 'movie', 701),
      line(6, 'resend_booking_email', 'booking', 999)
    ]);
    return db;
  }

  it('gives the booking code, else the transfer code, and nothing for other lines', async () => {
    const result: any = await getAuditLogsImpl(makeOrderLines(), tables, { page: 1, pageSize: 20 });
    const codeOf = Object.fromEntries(result.items.map((row: any) => [row.id, row.booking_code]));

    expect(codeOf).toEqual({ 1: 'YSV2WESC', 2: 'CS222', 3: 'CS222', 4: '', 5: '', 6: '' });
    for (const row of result.items) expect(row).not.toHaveProperty('entityId');
  });

  it('reads the orders of a page in a fixed number of queries, not one per line', async () => {
    const db = makeOrderLines();
    const queries: string[] = [];
    const counted = new Proxy(db, {
      get(target: any, key) {
        if (key === 'select') {
          return (...args: any[]) => {
            queries.push('select');
            return target.select(...args);
          };
        }
        return target[key];
      }
    });
    await getAuditLogsImpl(counted, tables, { page: 1, pageSize: 20 });
    // the lines, the money rows, the orders, the total
    expect(queries).toHaveLength(4);
  });

  it('still lists when the order tables are not given', async () => {
    const result: any = await getAuditLogsImpl(makeOrderLines(), { auditLogs: tables.auditLogs }, { page: 1, pageSize: 20 });
    expect(result.items.every((row: any) => row.booking_code === '')).toBe(true);
  });
});
