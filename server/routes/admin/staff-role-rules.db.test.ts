import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { deleteRoleImpl, updateRoleImpl } from './roles';
import { loadStaffPermissions } from '../../lib/staff-auth';
import {
  createStaffImpl,
  deleteStaffImpl,
  resetStaffPasswordImpl,
  restoreStaffImpl,
  updateStaffImpl
} from './staff-management';

// Rules between staff, roles, the Super Admin flag and sessions, on a real in-memory SQLite database.

const tables: any = {
  staffs: (schema as any).staffs,
  staffRoles: (schema as any).staffRoles,
  staffBranches: (schema as any).staffBranches,
  staffTokens: (schema as any).staffTokens,
  roles: (schema as any).roles,
  rolePermissions: (schema as any).rolePermissions,
  permissions: (schema as any).permissions,
  auditLogs: (schema as any).auditLogs
};

const ROOT = { id: 1, email: 'root@example.com', fullname: 'Root', isSuperAdmin: true, branchIds: [] as number[] };
const SECOND_ROOT = { id: 2, email: 'root2@example.com', fullname: 'Root 2', isSuperAdmin: true, branchIds: [] as number[] };

let db: any;
let raw: any;

function staff(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    email: 'staff' + id + '@example.com',
    password: 'hash',
    fullname: 'Staff ' + id,
    phone: null,
    is_super_admin: 0,
    is_active: 1,
    force_password_change: 0,
    created_at: 'x',
    updated_at: 'x',
    ...overrides
  };
}

function session(id: number, staffId: number, overrides: Record<string, unknown> = {}) {
  return { id, staff_id: staffId, token: 'token-' + id, type: 'session', expired_at: '2999-01-01', created_at: 'x', ...overrides };
}

/** The open (not revoked) tokens of a staff member. */
function openTokens(staffId: number) {
  return raw.prepare('SELECT id FROM staff_tokens WHERE staff_id = ? AND revoked_at IS NULL').all(staffId);
}

function staffRow(staffId: number) {
  return raw.prepare('SELECT * FROM staffs WHERE id = ?').get(staffId);
}

function roleIdsOf(staffId: number) {
  return raw
    .prepare('SELECT role_id FROM staff_roles WHERE staff_id = ? ORDER BY role_id')
    .all(staffId)
    .map((row: any) => row.role_id);
}

function lastAuditText() {
  return raw.prepare('SELECT old_values FROM audit_logs ORDER BY id DESC LIMIT 1').get()?.old_values;
}

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['staffs', 'staffRoles', 'staffBranches', 'staffTokens', 'roles', 'rolePermissions', 'permissions', 'auditLogs', 'accounts']));
  insertRows(raw, 'staffs', [
    staff(1, { email: ROOT.email, fullname: ROOT.fullname, is_super_admin: 1 }),
    staff(2, { email: SECOND_ROOT.email, fullname: SECOND_ROOT.fullname, is_super_admin: 1 }),
    staff(30),
    staff(31, { is_active: 0, deleted_at: '2026-11-01' })
  ]);
  insertRows(raw, 'roles', [
    { id: 1, name: 'Thu ngân', description: 'Bán vé', is_system: 0, level: 0, created_at: 'x', updated_at: 'x' },
    { id: 2, name: 'Kế toán', is_system: 0, level: 0, created_at: 'x', updated_at: 'x' }
  ]);
  insertRows(raw, 'staffBranches', [
    { staff_id: 30, branch_id: 1 },
    { staff_id: 31, branch_id: 1 }
  ]);
});

describe('role delete counts only staff who are not deleted (B19)', () => {
  it('refuses a role held by an active staff member', async () => {
    insertRows(raw, 'staffRoles', [{ staff_id: 30, role_id: 1 }]);
    const result: any = await deleteRoleImpl(db, tables, 1, ROOT);
    expect(result.status).toBe('error');
    expect(raw.prepare('SELECT deleted_at FROM roles WHERE id = 1').get().deleted_at).toBeNull();
  });

  it('deletes a role held only by a deleted staff member, who keeps the row until restored', async () => {
    insertRows(raw, 'staffRoles', [{ staff_id: 31, role_id: 2 }]);
    const result: any = await deleteRoleImpl(db, tables, 2, ROOT);
    expect(result.status).toBe('success');
    expect(raw.prepare('SELECT deleted_at FROM roles WHERE id = 2').get().deleted_at).not.toBeNull();
    expect(roleIdsOf(31)).toEqual([2]);
  });

  it('restoring that staff member drops the deleted role and keeps the others', async () => {
    insertRows(raw, 'staffRoles', [
      { staff_id: 31, role_id: 1 },
      { staff_id: 31, role_id: 2 }
    ]);
    await deleteRoleImpl(db, tables, 2, ROOT);

    const result: any = await restoreStaffImpl(db, tables, 31, ROOT);

    expect(result.status).toBe('success');
    expect(roleIdsOf(31)).toEqual([1]);
    expect(staffRow(31).deleted_at).toBeNull();
    // The audit line shows the role list before and after
    expect(JSON.parse(lastAuditText()).roleIds.sort()).toEqual([1, 2]);
    expect(JSON.parse(raw.prepare('SELECT new_values FROM audit_logs ORDER BY id DESC LIMIT 1').get().new_values).roleIds).toEqual([1]);
  });

  it('a staff member restored after the role is restored keeps the role', async () => {
    insertRows(raw, 'staffRoles', [{ staff_id: 31, role_id: 2 }]);
    await deleteRoleImpl(db, tables, 2, ROOT);
    raw.exec('UPDATE roles SET deleted_at = NULL WHERE id = 2');

    await restoreStaffImpl(db, tables, 31, ROOT);

    expect(roleIdsOf(31)).toEqual([2]);
  });
});

describe('role description can be cleared (B29)', () => {
  it('an empty description clears it, a missing one keeps it', async () => {
    await updateRoleImpl(db, tables, 1, { name: 'Thu ngân' }, ROOT);
    expect(raw.prepare('SELECT description FROM roles WHERE id = 1').get().description).toBe('Bán vé');

    const result: any = await updateRoleImpl(db, tables, 1, { name: 'Thu ngân', description: '' }, ROOT);

    expect(result.status).toBe('success');
    expect(raw.prepare('SELECT description FROM roles WHERE id = 1').get().description).toBeNull();
  });
});

describe('Super Admin accounts (B24)', () => {
  it('a Super Admin edits their own name and phone', async () => {
    const result: any = await updateStaffImpl(db, tables, null, 1, { fullname: 'Root New', phone: '0901234567' }, ROOT);

    expect(result.status).toBe('success');
    expect(staffRow(1)).toMatchObject({ fullname: 'Root New', phone: '0901234567', is_super_admin: 1 });
    expect(JSON.parse(lastAuditText()).fullname).toBe('Root');
  });

  it('a Super Admin cannot change their own email, active flag, roles or branches', async () => {
    const edits = [{ email: 'other@example.com' }, { isActive: false }, { roleIds: [1] }, { branchIds: [1] }];
    for (const edit of edits) {
      const result: any = await updateStaffImpl(db, tables, null, 1, { fullname: 'X', ...edit }, ROOT);
      expect(result.status).toBe('error');
    }
    expect(staffRow(1)).toMatchObject({ fullname: 'Root', email: ROOT.email, is_active: 1 });
  });

  it('accepts the unchanged email and active flag a form sends', async () => {
    const result: any = await updateStaffImpl(db, tables, null, 1, { email: ROOT.email, isActive: true, fullname: 'Root B' }, ROOT);
    expect(result.status).toBe('success');
  });

  it('an empty or missing email is no change for a Super Admin account (the same as for other staff)', async () => {
    for (const email of ['', '   ', null, undefined]) {
      const result: any = await updateStaffImpl(db, tables, null, 1, { email: email as any, fullname: 'Root C' }, ROOT);
      expect(result.status).toBe('success');
    }
    expect(staffRow(1)).toMatchObject({ fullname: 'Root C', email: ROOT.email });
  });

  it('an empty or missing email is no change for an ordinary staff member either', async () => {
    for (const email of ['', '   ', null, undefined]) {
      const result: any = await updateStaffImpl(db, tables, null, 30, { email: email as any, fullname: 'Staff C' }, ROOT);
      expect(result.status).toBe('success');
    }
    expect(staffRow(30)).toMatchObject({ fullname: 'Staff C', email: 'staff30@example.com' });
  });

  it('a non-Super Admin cannot edit a Super Admin, and a Super Admin cannot edit another one\'s details', async () => {
    const manager = { id: 30, email: 'staff30@example.com', fullname: 'Staff 30', isSuperAdmin: false, branchIds: [1] };
    const byManager: any = await updateStaffImpl(db, tables, null, 1, { fullname: 'Hacked' }, manager);
    const byOtherRoot: any = await updateStaffImpl(db, tables, null, 1, { fullname: 'Renamed' }, SECOND_ROOT);

    expect(byManager.status).toBe('error');
    expect(byManager.code).toBe('forbidden');
    expect(byOtherRoot.status).toBe('error');
    expect(staffRow(1).fullname).toBe('Root');
  });

  it('a Super Admin removes the flag from another Super Admin, who then needs a branch', async () => {
    const withoutBranch: any = await updateStaffImpl(db, tables, null, 2, { isSuperAdmin: false }, ROOT);
    expect(withoutBranch.status).toBe('error');
    expect(staffRow(2).is_super_admin).toBe(1);

    const result: any = await updateStaffImpl(db, tables, null, 2, { isSuperAdmin: false, branchIds: [1], roleIds: [1] }, ROOT);

    expect(result.status).toBe('success');
    expect(staffRow(2).is_super_admin).toBe(0);
    expect(roleIdsOf(2)).toEqual([1]);
    const auditRow = raw.prepare('SELECT action, old_values, new_values FROM audit_logs ORDER BY id DESC LIMIT 1').get();
    expect(auditRow.action).toBe('update');
    expect(JSON.parse(auditRow.old_values).isSuperAdmin).toBe(true);
    expect(JSON.parse(auditRow.new_values).isSuperAdmin).toBe(false);
  });

  it('never removes the flag from yourself', async () => {
    const result: any = await updateStaffImpl(db, tables, null, 1, { isSuperAdmin: false, branchIds: [1] }, ROOT);
    expect(result.status).toBe('error');
    expect(staffRow(1).is_super_admin).toBe(1);
  });

  it('never leaves zero active Super Admins', async () => {
    // The caller's own account is locked here, so the target is the last active Super Admin
    raw.exec('UPDATE staffs SET is_active = 0 WHERE id = 1');
    const result: any = await updateStaffImpl(db, tables, null, 2, { isSuperAdmin: false, branchIds: [1] }, ROOT);
    expect(result.status).toBe('error');
    expect(staffRow(2).is_super_admin).toBe(1);
  });
});

describe('sessions end whenever a password change is forced', () => {
  beforeEach(() => {
    insertRows(raw, 'staffTokens', [session(1, 30), session(2, 30), session(3, 30, { revoked_at: 'old', revoke_reason: 'logout' })]);
  });

  it('an admin password reset revokes every open session with reason password_reset', async () => {
    const result: any = await resetStaffPasswordImpl(db, tables, null, 30, ROOT);

    expect(result.status).toBe('success');
    expect(staffRow(30).force_password_change).toBe(1);
    expect(openTokens(30)).toEqual([]);
    const reasons = raw.prepare('SELECT revoke_reason FROM staff_tokens WHERE id IN (1, 2)').all();
    expect(reasons.map((row: any) => row.revoke_reason)).toEqual(['password_reset', 'password_reset']);
    // A token revoked earlier keeps its own reason
    expect(raw.prepare('SELECT revoke_reason FROM staff_tokens WHERE id = 3').get().revoke_reason).toBe('logout');
  });

  it('turning forcePasswordChange on through an edit revokes the open sessions', async () => {
    const result: any = await updateStaffImpl(db, tables, null, 30, { forcePasswordChange: true }, ROOT);
    expect(result.status).toBe('success');
    expect(openTokens(30)).toEqual([]);
  });

  it('an edit that does not force a password change leaves the sessions open', async () => {
    await updateStaffImpl(db, tables, null, 30, { fullname: 'Renamed' }, ROOT);
    expect(openTokens(30)).toHaveLength(2);
  });

  it('reactivating a deleted account (new password) revokes the sessions left from before', async () => {
    insertRows(raw, 'staffTokens', [session(4, 31)]);
    const result: any = await createStaffImpl(
      db,
      tables,
      null,
      { email: 'staff31@example.com', fullname: 'Back', roleIds: [], branchIds: [1] },
      ROOT
    );
    expect(result.status).toBe('success');
    expect(staffRow(31).force_password_change).toBe(1);
    expect(openTokens(31)).toEqual([]);
  });

  it('deleting a staff member revokes their sessions, so a restore does not open them again', async () => {
    await deleteStaffImpl(db, tables, 30, ROOT);
    await restoreStaffImpl(db, tables, 30, ROOT);
    expect(openTokens(30)).toEqual([]);
  });
});

describe('deleted or unknown roles (B35)', () => {
  it('a deleted role gives no permission to the staff who still hold it', async () => {
    insertRows(raw, 'permissions', [{ id: 1, module: 'tickets', action: 'view', description: 'x' }]);
    insertRows(raw, 'rolePermissions', [
      { role_id: 1, permission_id: 1 },
      { role_id: 2, permission_id: 1 }
    ]);
    insertRows(raw, 'staffRoles', [{ staff_id: 30, role_id: 1 }]);

    expect((await loadStaffPermissions(db, tables, 30)).permissions).toEqual([{ module: 'tickets', action: 'view' }]);
    raw.exec("UPDATE roles SET deleted_at = '2026-12-01' WHERE id = 1");
    expect((await loadStaffPermissions(db, tables, 30)).permissions).toEqual([]);
  });

  it('creating or editing a staff member refuses a deleted or unknown role id, and changes nothing', async () => {
    raw.exec("UPDATE roles SET deleted_at = '2026-12-01' WHERE id = 2");
    const created: any = await createStaffImpl(db, tables, null, { email: 'new@example.com', fullname: 'New', roleIds: [2], branchIds: [1] }, ROOT);
    expect(created).toMatchObject({ status: 'error', message: 'Có vai trò không tồn tại hoặc đã bị xóa' });
    expect(raw.prepare("SELECT COUNT(*) AS n FROM staffs WHERE email = 'new@example.com'").get()).toEqual({ n: 0 });

    insertRows(raw, 'staffRoles', [{ staff_id: 30, role_id: 1 }]);
    expect(await updateStaffImpl(db, tables, null, 30, { roleIds: [1, 99] }, ROOT)).toMatchObject({ status: 'error' });
    expect(await updateStaffImpl(db, tables, null, 30, { roleIds: [0] }, ROOT)).toMatchObject({ status: 'error', message: 'Vai trò không hợp lệ' });
    expect(roleIdsOf(30)).toEqual([1]);

    expect(await updateStaffImpl(db, tables, null, 30, { roleIds: [1] }, ROOT)).toMatchObject({ status: 'success' });
  });

  it('role ids with no roles table to check them are refused, never let through', async () => {
    const { roles: _roles, ...withoutRoles } = tables;
    expect(await updateStaffImpl(db, withoutRoles, null, 30, { roleIds: [1] }, ROOT)).toMatchObject({ status: 'error' });
    expect(roleIdsOf(30)).toEqual([]);
  });
});
