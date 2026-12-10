import { describe, it, expect } from 'vitest';
import * as schema from '../../shared/schema';
import { makeSqliteDb, insertRows } from '../test-utils/sqlite-db';
import { exportAuditLogsImpl, getAuditLogByIdImpl, getAuditLogsImpl } from './audit-logger';

// Audit lines have no branch of their own. The "Chi nhánh" filter and the limit of a caller who is not a Super Admin
// both go through the branches of the staff member who did the action (staff_branches).
//
// Staff: 1 = Super Admin (also listed in branch 1), 2 = branch 1, 3 = branch 2, 4 = branches 1 and 2, 5 = no branch.

const tables = {
  auditLogs: schema.auditLogs,
  bookings: schema.bookings,
  payments: schema.payments,
  staff_branches: schema.staffBranches,
  staffs: schema.staffs
};

function makeBranchLogs() {
  const { db, raw } = makeSqliteDb(['auditLogs', 'bookings', 'payments', 'staffBranches', 'staffs']);
  insertRows(raw, 'staffs', [
    { id: 1, email: 'boss@x.test', fullname: 'Boss', is_super_admin: true },
    { id: 2, email: 'a@x.test', fullname: 'Staff A', is_super_admin: false },
    { id: 3, email: 'b@x.test', fullname: 'Staff B', is_super_admin: false },
    { id: 4, email: 'ab@x.test', fullname: 'Staff AB', is_super_admin: false },
    { id: 5, email: 'none@x.test', fullname: 'Staff None', is_super_admin: false }
  ]);
  insertRows(raw, 'staffBranches', [
    { staff_id: 1, branch_id: 1 },
    { staff_id: 2, branch_id: 1 },
    { staff_id: 3, branch_id: 2 },
    { staff_id: 4, branch_id: 1 },
    { staff_id: 4, branch_id: 2 }
  ]);
  const line = (id: number, staffId: number) => ({
    id,
    staff_id: staffId,
    staff_fullname: `Staff ${staffId}`,
    action: 'update',
    entity_type: 'movie',
    entity_id: id,
    created_at: `2026-11-0${id}T01:00:00.000Z`
  });
  insertRows(raw, 'auditLogs', [line(1, 1), line(2, 2), line(3, 3), line(4, 4), line(5, 5)]);
  return { db, raw };
}

const idsOf = (result: any) => result.items.map((row: any) => row.id).sort();

describe('audit log: branch filter (branches of the staff who acted)', () => {
  it('branch 1 = lines by the staff of branch 1, the Super Admin listed there included', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, { page: 1, pageSize: 20, branchId: 1 });
    expect(idsOf(result)).toEqual([1, 2, 4]);
    expect(result.total).toBe(3);
  });

  it('combines with the other filters (AND)', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, { page: 1, pageSize: 20, branchId: 2, staffId: 4 });
    expect(idsOf(result)).toEqual([4]);
  });

  it('gives nothing without the staff_branches table, never every line', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, { auditLogs: schema.auditLogs }, { page: 1, pageSize: 20, branchId: 1 });
    expect(result.total).toBe(0);
  });
});

describe('audit log: a caller who is not a Super Admin', () => {
  it('a Super Admin (no limit) sees every line', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, { page: 1, pageSize: 20, restrictToBranchIds: null, callerStaffId: 1 });
    expect(idsOf(result)).toEqual([1, 2, 3, 4, 5]);
  });

  it('sees the lines of the staff of their branches, Super Admins left out, plus their own lines', async () => {
    // Staff 5 has no branch in the table but is the caller: their own line shows
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, {
      page: 1,
      pageSize: 20,
      restrictToBranchIds: [1],
      callerStaffId: 5
    });
    expect(idsOf(result)).toEqual([2, 4, 5]);
    expect(result.total).toBe(3);
  });

  it('a caller without a branch sees only their own lines', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, { page: 1, pageSize: 20, restrictToBranchIds: [], callerStaffId: 3 });
    expect(idsOf(result)).toEqual([3]);
  });

  it('a branch outside their own gives nothing', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, {
      page: 1,
      pageSize: 20,
      branchId: 2,
      restrictToBranchIds: [1],
      callerStaffId: 2
    });
    expect(result.total).toBe(0);
  });

  it('one of their branches narrows the list to it', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, tables, {
      page: 1,
      pageSize: 20,
      branchId: 2,
      restrictToBranchIds: [1, 2],
      callerStaffId: 2
    });
    expect(idsOf(result)).toEqual([3, 4]);
  });

  it('without the staff tables, only their own lines', async () => {
    const result: any = await getAuditLogsImpl(makeBranchLogs().db, { auditLogs: schema.auditLogs }, {
      page: 1,
      pageSize: 20,
      restrictToBranchIds: [1],
      callerStaffId: 2
    });
    expect(idsOf(result)).toEqual([2]);
  });

  it('cannot open a line the list hides by its id', async () => {
    const { db } = makeBranchLogs();
    const scope = { restrictToBranchIds: [1], callerStaffId: 2 };
    expect(await getAuditLogByIdImpl(db, tables, 3, scope)).toBeNull();
    // a Super Admin's line, even one listed in the caller's branch
    expect(await getAuditLogByIdImpl(db, tables, 1, scope)).toBeNull();
    expect(((await getAuditLogByIdImpl(db, tables, 4, scope)) as any).log.id).toBe(4);
    // no limit given: as before
    expect(((await getAuditLogByIdImpl(db, tables, 3)) as any).log.id).toBe(3);
  });
});

describe('exportAuditLogsImpl', () => {
  function makeExportLogs(count: number) {
    const { db, raw } = makeBranchLogs();
    raw.exec('DELETE FROM audit_logs');
    insertRows(
      raw,
      'auditLogs',
      Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        staff_id: 2,
        staff_email: 'a@x.test',
        staff_fullname: 'Staff A',
        action: index % 2 === 0 ? 'update' : 'delete',
        entity_type: 'movie',
        entity_id: 900 + index,
        // one second apart, newest last
        created_at: new Date(Date.UTC(2026, 10, 1, 0, 0, index)).toISOString()
      }))
    );
    return { db, raw };
  }

  it('returns every page of the matching lines, newest first, without internal ids', async () => {
    const { db } = makeExportLogs(1203);
    const result: any = await exportAuditLogsImpl(db, tables, { action: 'update' });
    expect(result.total).toBe(602);
    expect(result.items).toHaveLength(602);
    expect(result.truncated).toBe(false);
    expect(result.items[0].createdAt > result.items[1].createdAt).toBe(true);
    // no line appears twice across the chunks
    expect(new Set(result.items.map((row: any) => row.createdAt)).size).toBe(602);
    for (const key of ['id', 'staffId', 'entityId', 'oldValues', 'newValues', 'description']) {
      expect(result.items[0]).not.toHaveProperty(key);
    }
  });

  it('stops at the cap and says it cut the list', async () => {
    const { db } = makeExportLogs(30);
    const result: any = await exportAuditLogsImpl(db, tables, {}, 25);
    expect(result).toMatchObject({ total: 30, truncated: true, limit: 25 });
    expect(result.items).toHaveLength(25);
  });

  it('applies the branch filter and the caller limit like the list', async () => {
    const { db } = makeBranchLogs();
    const byBranch: any = await exportAuditLogsImpl(db, tables, { branchId: 2 });
    expect(byBranch.items.map((row: any) => row.staffFullname).sort()).toEqual(['Staff 3', 'Staff 4']);
    const scoped: any = await exportAuditLogsImpl(db, tables, { restrictToBranchIds: [2], callerStaffId: 5 });
    expect(scoped.items.map((row: any) => row.staffFullname).sort()).toEqual(['Staff 3', 'Staff 4', 'Staff 5']);
  });

  it('carries the record name, the order code and the sentence of each line', async () => {
    const { db, raw } = makeBranchLogs();
    raw.exec('DELETE FROM audit_logs');
    insertRows(raw, 'bookings', [
      { id: 701, booking_code: 'YSV2WESC', pay_txt_code: 'CS111', payment_status: 'paid', created_at: '2026-11-30' },
      { id: 702, booking_code: null, pay_txt_code: 'CS222', payment_status: 'pending', created_at: '2026-11-30' }
    ]);
    insertRows(raw, 'payments', [{ id: 31, booking_id: 702, source: 'sepay', result: 'rejected', created_at: '2026-11-30' }]);
    const line = (id: number, values: Record<string, unknown>) => ({
      id,
      staff_id: 2,
      staff_fullname: 'Staff A',
      action: 'update',
      created_at: `2026-11-30T0${id}:00:00.000Z`,
      ...values
    });
    insertRows(raw, 'auditLogs', [
      line(1, { entity_type: 'booking', entity_id: 701, description: 'Soát vé', old_values: 'Soát vé', ip_address: '1.2.3.4' }),
      line(2, { entity_type: 'payment', entity_id: 31, old_values: 'Gán chuyển khoản' }),
      line(3, { entity_type: 'movie', entity_id: 5, description: 'Sửa phim', old_values: '{"name":"Cũ"}', new_values: '{"name":"Núi tuyết"}' }),
      line(4, { entity_type: 'booking', entity_id: 999, old_values: '{"a":1}', new_values: '{"a":2}' })
    ]);

    const result: any = await exportAuditLogsImpl(db, tables, {});
    const byTime = Object.fromEntries(result.items.map((row: any) => [row.createdAt.slice(11, 13), row]));
    expect(byTime['01']).toMatchObject({ booking_code: 'YSV2WESC', note: 'Soát vé', ipAddress: '1.2.3.4' });
    expect(byTime['02']).toMatchObject({ booking_code: 'CS222', note: 'Gán chuyển khoản' });
    expect(byTime['03']).toMatchObject({ booking_code: '', entity_name: 'Núi tuyết', note: 'Sửa phim' });
    expect(byTime['04']).toMatchObject({ booking_code: '', entity_name: '', note: '' });
  });

  it('reads 1203 lines in a few queries, not one per page of 100', async () => {
    const { db } = makeExportLogs(1203);
    let selects = 0;
    const counted = new Proxy(db, {
      get(target: any, key) {
        if (key === 'select') {
          return (...args: any[]) => {
            selects += 1;
            return target.select(...args);
          };
        }
        return target[key];
      }
    });
    await exportAuditLogsImpl(counted, tables, {});
    // the total, then chunks of 500
    expect(selects).toBe(4);
  });
});
