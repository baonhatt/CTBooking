import { describe, it, expect } from 'vitest';
import { PERMISSIONS_SEED, ROLES_SEED } from './rbac-seed';
import { addRequiredPermissions } from '../../shared/permission-rules';

// The three default roles as decided on 30/11/2026. The table here is the reference the live roles are checked against.

const ALL_KEYS = PERMISSIONS_SEED.map((permission) => `${permission.module}:${permission.action}`);
const role = (name: string) => ROLES_SEED.find((item) => item.name === name)!;

describe('ROLES_SEED', () => {
  it('has exactly the three default roles, in level order, with a Vietnamese description', () => {
    expect(ROLES_SEED.map((item) => [item.name, item.level])).toEqual([
      ['staff', 0],
      ['manager', 1],
      ['admin', 2]
    ]);
    expect(role('staff').description).toMatch(/^Nhân viên rạp/);
    expect(role('manager').description).toMatch(/^Quản lý rạp/);
    expect(role('admin').description).toMatch(/^Quản trị chi nhánh/);
  });

  it('every permission of a role exists, appears once, and brings the permissions it needs', () => {
    for (const item of ROLES_SEED) {
      for (const key of item.permissions) expect(ALL_KEYS).toContain(key);
      expect(new Set(item.permissions).size).toBe(item.permissions.length);
      expect(addRequiredPermissions(item.permissions, ALL_KEYS).sort()).toEqual([...item.permissions].sort());
    }
  });

  it('Nhân viên rạp keeps its five permissions', () => {
    expect([...role('staff').permissions].sort()).toEqual(
      [
        'dashboard:view',
        'ticket_check:history',
        'ticket_check:scan',
        'ticket_check:validate',
        'transactions:view'
      ].sort()
    );
  });

  it('Quản lý rạp has no customer accounts and no toys, and deletes nothing', () => {
    const permissions = role('manager').permissions;
    expect(permissions.filter((key) => key.startsWith('users:') || key.startsWith('toys:'))).toEqual([]);
    expect(permissions.filter((key) => /:(delete|restore|view_deleted)$/.test(key))).toEqual([]);
    expect(permissions).toHaveLength(29);
  });

  it('Quản trị chi nhánh = Quản lý rạp + delete/restore of content + branch display details', () => {
    const manager = new Set(role('manager').permissions);
    const admin = role('admin').permissions;
    for (const key of manager) expect(admin).toContain(key);
    expect(admin.filter((key) => !manager.has(key)).sort()).toEqual(
      [
        'branches:edit',
        'movies:delete',
        'movies:restore',
        'movies:view_deleted',
        'posts:delete',
        'showtimes:delete',
        'tickets:delete',
        'tickets:restore',
        'tickets:view_deleted',
        'uploads:delete',
        'vouchers:delete',
        'vouchers:restore',
        'vouchers:view_deleted'
      ].sort()
    );
  });

  it('Quản trị chi nhánh has none of the Super Admin areas (staff accounts stay with the Super Admin)', () => {
    const admin = role('admin').permissions;
    const forbidden = admin.filter(
      (key) =>
        /^(users|toys|roles|settings|email_logs|audit_logs):/.test(key) ||
        /^branches:(create|toggle_status|delete|view_deleted|restore)$/.test(key) ||
        /^staff:(create|edit|delete|view_deleted|restore|reset_password)$/.test(key)
    );
    expect(forbidden).toEqual([]);
  });
});
