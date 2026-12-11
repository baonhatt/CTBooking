import { describe, it, expect, beforeEach } from 'vitest';
import * as schema from '../../../shared/schema';
import { makeSqliteDb, insertRows } from '../../test-utils/sqlite-db';
import { listRolesImpl, listDeletedRolesImpl, restoreRoleImpl } from './roles';

// The roles list on a real in-memory SQLite database.

const tables: any = {
  roles: (schema as any).roles,
  rolePermissions: (schema as any).rolePermissions,
  permissions: (schema as any).permissions,
  staffRoles: (schema as any).staffRoles,
  staffs: (schema as any).staffs,
  auditLogs: (schema as any).auditLogs
};

let db: any;
let raw: any;

beforeEach(() => {
  // roles without its unique name rule: one test needs an active and a deleted role of the same name
  ({ db, raw } = makeSqliteDb(['roles', 'rolePermissions', 'permissions', 'staffRoles', 'staffs', 'auditLogs'], {
    withoutUnique: ['roles']
  }));
  insertRows(raw, 'permissions', [
    { id: 1, module: 'movies', action: 'view' },
    { id: 2, module: 'movies', action: 'edit' },
    // An old permission the role screens no longer show
    { id: 3, module: 'movies', action: 'publish' }
  ]);
  insertRows(raw, 'roles', [
    { id: 1, name: 'Thu ngân', description: 'Bán vé', is_system: 0, level: 0, created_at: '2026-01-01', updated_at: '2026-01-02' },
    { id: 2, name: 'Cũ', is_system: 0, level: 0, created_at: 'x', updated_at: 'x', deleted_at: '2026-02-01' }
  ]);
  insertRows(raw, 'rolePermissions', [
    { role_id: 1, permission_id: 1 },
    { role_id: 1, permission_id: 2 },
    { role_id: 1, permission_id: 3 }
  ]);
});

describe('roles list', () => {
  it('sends the number of grantable permissions, not the permission rows', async () => {
    const result: any = await listRolesImpl(db, tables, { page: 1, pageSize: 100 });

    expect(result.items).toEqual([
      {
        id: 1,
        name: 'Thu ngân',
        description: 'Bán vé',
        isSystem: false,
        level: 0,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-02',
        staffCount: 0,
        permissionCount: 2
      }
    ]);
  });
});

describe('deleted roles list', () => {
  it('finds a role by its name only (not its description) and ignores spaces around the search', async () => {
    insertRows(raw, 'roles', [
      { id: 4, name: 'Kế toán', description: 'Đối soát chuyển khoản', is_system: 0, level: 0, created_at: 'x', updated_at: 'x', deleted_at: '2026-03-01' }
    ]);

    const byDescription: any = await listDeletedRolesImpl(db, tables, { search: '  chuyển khoản ' });
    const byName: any = await listDeletedRolesImpl(db, tables, { search: ' Cũ ' });
    const byNewName: any = await listDeletedRolesImpl(db, tables, { search: ' kế toán ' });

    expect(byDescription.items).toEqual([]);
    expect(byDescription.total).toBe(0);
    expect(byName.items.map((role: any) => role.id)).toEqual([2]);
    expect(byNewName.items.map((role: any) => role.id)).toEqual([4]);
  });

  it('finds a Vietnamese name or description in any letter case', async () => {
    insertRows(raw, 'roles', [
      { id: 5, name: 'KẾ TOÁN TRƯỞNG', description: null, is_system: 0, level: 0, created_at: 'x', updated_at: 'x', deleted_at: '2026-03-02' }
    ]);
    const found = async (search: string) =>
      ((await listDeletedRolesImpl(db, tables, { search })) as any).items.map((role: any) => role.id);
    expect(await found('kế toán')).toEqual([5]);
    expect(await found('  Kế Toán Trưởng ')).toEqual([5]);
    expect(await found('CŨ')).toEqual([2]);
    // Without accents, in any case
    expect(await found('ke toan truong')).toEqual([5]);
    expect(await found('KE TOAN')).toEqual([5]);
  });
});

describe('role restore', () => {
  const superAdmin = { id: 1, email: 'root@example.com', fullname: 'Root', isSuperAdmin: true };

  it('says why it refused, so the router can answer the right status', async () => {
    expect(await restoreRoleImpl(db, tables, 2, { ...superAdmin, isSuperAdmin: false })).toMatchObject({ code: 'forbidden' });
    expect(await restoreRoleImpl(db, tables, 99, superAdmin)).toMatchObject({ code: 'not_found' });
    insertRows(raw, 'roles', [{ id: 3, name: 'Cũ', is_system: 0, level: 0, created_at: 'x', updated_at: 'x' }]);
    expect(await restoreRoleImpl(db, tables, 2, superAdmin)).toMatchObject({ code: 'conflict' });
  });
});
