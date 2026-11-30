import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { planRoleSeedImpl, seedRolesAndPermissionsImpl } from './setup';
import { PERMISSIONS_SEED, ROLES_SEED } from '../../lib/rbac-seed';

// "Khởi tạo vai trò mặc định": the preview lists the changes, the run makes the three default roles match rbac-seed.ts
// in one batch, writes the audit log, and leaves roles made by hand and the roles given to staff alone.

const S: any = schema;
const NOW = '2026-11-30T03:00:00.000Z';
const staffInfo = { id: 1, email: 'super@example.com', fullname: 'Super' };
const tables = {
  permissions: S.permissions,
  roles: S.roles,
  rolePermissions: S.rolePermissions,
  auditLogs: S.auditLogs
};
let db: any;
let raw: any;

beforeEach(() => {
  ({ db, raw } = makeSqliteDb(['permissions', 'roles', 'rolePermissions', 'staffRoles', 'auditLogs']));
});

/** The permission keys a role holds now, sorted */
function heldBy(roleName: string): string[] {
  return raw
    .prepare(
      `SELECT p.module || ':' || p.action AS permission_key FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id WHERE r.name = ? ORDER BY 1`
    )
    .all(roleName)
    .map((row: any) => row.permission_key);
}

const seeded = (roleName: string) => [...ROLES_SEED.find((role) => role.name === roleName)!.permissions].sort();

describe('seed on an empty database', () => {
  it('the preview lists every role as new with all its permissions, and writes nothing', async () => {
    const plan = await planRoleSeedImpl(db, tables);
    expect(plan.permissionsAdded).toHaveLength(PERMISSIONS_SEED.length);
    expect(plan.roles.map((role) => [role.name, role.exists, role.added.length])).toEqual(
      ROLES_SEED.map((role) => [role.name, false, role.permissions.length])
    );
    expect(raw.prepare('SELECT COUNT(*) AS n FROM roles').get().n).toBe(0);
  });

  it('the run gives each role exactly its seed permissions; a second preview shows no change', async () => {
    const result: any = await seedRolesAndPermissionsImpl(db, tables, staffInfo);
    expect(result.status).toBe('success');
    for (const role of ROLES_SEED) expect(heldBy(role.name)).toEqual(seeded(role.name));
    expect((await planRoleSeedImpl(db, tables)).unchanged).toBe(true);
  });
});

describe('seed on a database with older roles', () => {
  beforeEach(async () => {
    await seedRolesAndPermissionsImpl(db, tables);
    // the manager as it was before: customer accounts and toys
    const managerId = raw.prepare("SELECT id FROM roles WHERE name = 'manager'").get().id;
    for (const key of ['users:view', 'users:view_detail', 'toys:view']) {
      const [moduleName, action] = key.split(':');
      const permissionId = raw
        .prepare('SELECT id FROM permissions WHERE module = ? AND action = ?')
        .get(moduleName, action).id;
      insertRows(raw, 'rolePermissions', [{ role_id: managerId, permission_id: permissionId }]);
    }
    raw.prepare("UPDATE permissions SET description = 'old' WHERE module = 'movies' AND action = 'view'").run();
  });

  it('the preview lists what each role loses and the descriptions to update', async () => {
    const plan = await planRoleSeedImpl(db, tables);
    const manager = plan.roles.find((role) => role.name === 'manager')!;
    expect(manager.removed).toEqual(['toys:view', 'users:view', 'users:view_detail']);
    expect(manager.added).toEqual([]);
    expect(plan.permissionDescriptionsUpdated).toEqual(['movies:view']);
    expect(plan.unchanged).toBe(false);
  });

  it('the run takes the old permissions away and updates the descriptions', async () => {
    await seedRolesAndPermissionsImpl(db, tables, staffInfo);
    expect(heldBy('manager')).toEqual(seeded('manager'));
    expect(
      raw.prepare("SELECT description FROM permissions WHERE module = 'movies' AND action = 'view'").get().description
    ).toBe('Xem danh sách phim');
  });

  it('a role made by hand and the roles given to staff are left as they were', async () => {
    insertRows(raw, 'roles', [
      { id: 50, name: 'ke-toan', description: 'Kế toán', is_system: false, level: 1, created_at: NOW, updated_at: NOW }
    ]);
    const exportId = raw
      .prepare("SELECT id FROM permissions WHERE module = 'transactions' AND action = 'export'")
      .get().id;
    insertRows(raw, 'rolePermissions', [{ role_id: 50, permission_id: exportId }]);
    insertRows(raw, 'staffRoles', [
      { staff_id: 9, role_id: 50 },
      { staff_id: 8, role_id: raw.prepare("SELECT id FROM roles WHERE name = 'manager'").get().id }
    ]);
    await seedRolesAndPermissionsImpl(db, tables, staffInfo);
    expect(heldBy('ke-toan')).toEqual(['transactions:export']);
    expect(raw.prepare('SELECT staff_id, role_id FROM staff_roles ORDER BY staff_id').all()).toHaveLength(2);
  });

  it('the run is written to the audit log with the changes', async () => {
    await seedRolesAndPermissionsImpl(db, tables, staffInfo);
    const log = raw
      .prepare("SELECT action, entity_type, old_values AS details, new_values FROM audit_logs WHERE action = 'seed'")
      .get();
    expect(log.entity_type).toBe('roles');
    expect(log.details).toContain('manager +0/-3');
    const changes = JSON.parse(log.new_values);
    expect(changes.roles.find((role: any) => role.name === 'manager').removed).toContain('users:view');
  });

  it('when the batch fails part way, every role keeps the permissions it had', async () => {
    const before = heldBy('manager');
    const realBatch = db.batch.bind(db);
    // The batch that rewrites the role permissions gets a last statement that fails (a second role named "staff")
    db.batch = (statements: any[]) =>
      statements.length > 20
        ? realBatch([
            ...statements,
            db.insert(S.roles).values({ name: 'staff', level: 0, createdAt: NOW, updatedAt: NOW })
          ])
        : realBatch(statements);
    await expect(seedRolesAndPermissionsImpl(db, tables, staffInfo)).rejects.toThrow();
    expect(heldBy('manager')).toEqual(before);
    expect(heldBy('admin')).toEqual(seeded('admin'));
  });
});

describe('the run is the one that was previewed', () => {
  beforeEach(async () => {
    await seedRolesAndPermissionsImpl(db, tables);
    raw.prepare("UPDATE permissions SET description = 'old' WHERE module = 'movies' AND action = 'view'").run();
  });

  it('the same database gives the same version; any change to it gives another', async () => {
    const first = await planRoleSeedImpl(db, tables);
    expect(first.version).toMatch(/^[0-9a-f]{64}$/);
    expect((await planRoleSeedImpl(db, tables)).version).toBe(first.version);
    const managerId = raw.prepare("SELECT id FROM roles WHERE name = 'manager'").get().id;
    raw.prepare('DELETE FROM role_permissions WHERE role_id = ? AND permission_id = (SELECT MIN(permission_id) FROM role_permissions WHERE role_id = ?)').run(managerId, managerId);
    expect((await planRoleSeedImpl(db, tables)).version).not.toBe(first.version);
  });

  it('a confirmation with the version of the preview runs', async () => {
    const plan = await planRoleSeedImpl(db, tables);
    const result: any = await seedRolesAndPermissionsImpl(db, tables, staffInfo, { expectedVersion: plan.version });
    expect(result.status).toBe('success');
    expect(raw.prepare("SELECT description FROM permissions WHERE module = 'movies' AND action = 'view'").get().description).toBe(
      'Xem danh sách phim'
    );
  });

  it('the database changed after the preview: 409, nothing written, no audit line', async () => {
    const plan = await planRoleSeedImpl(db, tables);
    raw.prepare("UPDATE roles SET description = 'sửa ở tab khác' WHERE name = 'staff'").run();
    const error: any = await seedRolesAndPermissionsImpl(db, tables, staffInfo, { expectedVersion: plan.version }).catch(
      (caught) => caught
    );
    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('đã thay đổi từ lúc xem trước');
    expect(raw.prepare("SELECT description FROM permissions WHERE module = 'movies' AND action = 'view'").get().description).toBe('old');
    expect(raw.prepare("SELECT description FROM roles WHERE name = 'staff'").get().description).toBe('sửa ở tab khác');
    expect(raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'seed'").get().n).toBe(0);
  });

  it('nothing to change: nothing is written and no audit line is added', async () => {
    await seedRolesAndPermissionsImpl(db, tables, staffInfo);
    const auditBefore = raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'seed'").get().n;
    const updatedBefore = raw.prepare('SELECT updated_at FROM roles ORDER BY id').all();
    const plan = await planRoleSeedImpl(db, tables);
    expect(plan.unchanged).toBe(true);
    const realBatch = db.batch.bind(db);
    let batches = 0;
    db.batch = (statements: any[]) => {
      batches += 1;
      return realBatch(statements);
    };
    const result: any = await seedRolesAndPermissionsImpl(db, tables, staffInfo, { expectedVersion: plan.version });
    expect(result.message).toBe('Không có thay đổi');
    expect(batches).toBe(0);
    expect(raw.prepare('SELECT updated_at FROM roles ORDER BY id').all()).toEqual(updatedBefore);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'seed'").get().n).toBe(auditBefore);
  });
});