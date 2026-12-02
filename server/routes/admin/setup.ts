import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { PERMISSIONS_SEED, ROLES_SEED } from '../../lib/rbac-seed';
import { runBatch } from '../../lib/catalog-scope';
import { logAuditAction } from '../../lib/audit-logger';

export async function checkSuperAdminExists(db: any, tables: any) {
  const { staffs } = tables;

  const existingSuperAdmin = await db.select().from(staffs).where(eq(staffs.isSuperAdmin, true)).limit(1);

  return existingSuperAdmin.length > 0;
}

export async function setupSuperAdminImpl(
  db: any,
  tables: any,
  body: { email: string; password: string; fullname: string },
  env?: { SUPER_ADMIN_EMAIL?: string; SUPER_ADMIN_PASSWORD?: string; SUPER_ADMIN_FULLNAME?: string }
) {
  const { staffs } = tables;

  // Check if super admin already exists
  const existingSuperAdmin = await db.select().from(staffs).where(eq(staffs.isSuperAdmin, true)).limit(1);

  if (existingSuperAdmin.length > 0) {
    return { status: 'error', message: 'Đã có tài khoản siêu quản trị' };
  }

  // Use env vars if provided, otherwise use body
  const email = env?.SUPER_ADMIN_EMAIL || body.email;
  const password = env?.SUPER_ADMIN_PASSWORD || body.password;
  const fullname = env?.SUPER_ADMIN_FULLNAME || body.fullname;

  if (!email || !password || !fullname) {
    return { status: 'error', message: 'Vui lòng nhập đủ email, mật khẩu và họ tên' };
  }

  const now = new Date().toISOString();

  // Hash password
  const hashedPassword = await bcrypt.hash(password, 10);

  // Create super admin
  const [newStaff] = await db
    .insert(staffs)
    .values({
      email,
      password: hashedPassword,
      fullname,
      isSuperAdmin: true,
      isActive: true,
      forcePasswordChange: false,
      createdAt: now,
      updatedAt: now
    })
    .returning();

  // Seed permissions and roles
  await seedRolesAndPermissionsImpl(db, tables);

  return {
    status: 'success',
    message: 'Đã tạo tài khoản siêu quản trị',
    staff: {
      id: newStaff.id,
      email: newStaff.email,
      fullname: newStaff.fullname
    }
  };
}

// ==================== DEFAULT ROLES (rbac-seed.ts) ====================
// "Khởi tạo vai trò mặc định" first shows what would change (planRoleSeedImpl), and runs only after the Super Admin
// confirms (seedRolesAndPermissionsImpl). Only the three roles of ROLES_SEED are written; roles made by hand and the
// roles given to staff (staff_roles) are never touched.

const permissionKey = (permission: { module: string; action: string }) => `${permission.module}:${permission.action}`;

/** What one default role would get: the permissions added and taken away compared with the database now. */
export interface RoleSeedChange {
  name: string;
  description: string;
  exists: boolean;
  /** The role row is soft-deleted: it is updated but stays deleted (restore it on the roles screen) */
  deleted: boolean;
  added: string[];
  removed: string[];
  descriptionChanged: boolean;
  levelChanged: boolean;
}

export interface RoleSeedPlan {
  permissionsAdded: string[];
  permissionDescriptionsUpdated: string[];
  roles: RoleSeedChange[];
  /** True when running it would change nothing */
  unchanged: boolean;
  /**
   * SHA-256 of the database state the plan was made from (permissions, the three default roles and their permissions).
   * The run is refused when the database no longer has this state, so it does exactly what the Super Admin saw.
   */
  version: string;
}

/** The answer when the roles changed between the preview and the confirmation */
export const STALE_ROLE_SEED_MESSAGE = 'Dữ liệu vai trò đã thay đổi từ lúc xem trước, hãy xem lại danh sách thay đổi';

/** Hex SHA-256 of a text (Web Crypto: the same in the worker and in Node) */
async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Reads the permissions and the three default roles and lists what the seed would change. Writes nothing. */
export async function planRoleSeedImpl(db: any, tables: any): Promise<RoleSeedPlan> {
  const { permissions, roles, rolePermissions } = tables;
  const existingPermissions: any[] = await db.select().from(permissions);
  const byKey = new Map(existingPermissions.map((row) => [permissionKey(row), row]));

  const permissionsAdded = PERMISSIONS_SEED.filter((seed) => !byKey.has(permissionKey(seed))).map(permissionKey);
  const permissionDescriptionsUpdated = PERMISSIONS_SEED.filter((seed) => {
    const row = byKey.get(permissionKey(seed));
    return row && String(row.description ?? '') !== seed.description;
  }).map(permissionKey);

  const keyById = new Map(existingPermissions.map((row) => [Number(row.id), permissionKey(row)]));
  const roleChanges: RoleSeedChange[] = [];
  // What the version is made of, in a stable order
  const state: unknown[] = [
    existingPermissions
      .map((row) => [Number(row.id), row.module, row.action, String(row.description ?? '')])
      .sort((a, b) => Number(a[0]) - Number(b[0]))
  ];
  for (const seedRole of ROLES_SEED) {
    const [row] = await db.select().from(roles).where(eq(roles.name, seedRole.name)).limit(1);
    const links: any[] = row ? await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, row.id)) : [];
    const held: string[] = links.map((link: any) => keyById.get(Number(link.permissionId))).filter(Boolean) as string[];
    state.push(
      row
        ? [
            Number(row.id),
            row.name,
            String(row.description ?? ''),
            Number(row.level),
            row.deleted_at ?? null,
            links.map((link: any) => Number(link.permissionId)).sort((a: number, b: number) => a - b)
          ]
        : [seedRole.name, 'missing']
    );
    const heldSet = new Set(held);
    const wantedSet = new Set(seedRole.permissions);
    roleChanges.push({
      name: seedRole.name,
      description: seedRole.description,
      exists: Boolean(row),
      deleted: Boolean(row?.deleted_at),
      added: seedRole.permissions.filter((key) => !heldSet.has(key)),
      removed: [...heldSet].filter((key) => !wantedSet.has(key)).sort(),
      descriptionChanged: !row || String(row.description ?? '') !== seedRole.description,
      levelChanged: !row || Number(row.level) !== seedRole.level
    });
  }

  const unchanged =
    permissionsAdded.length === 0 &&
    permissionDescriptionsUpdated.length === 0 &&
    roleChanges.every((role) => role.exists && !role.added.length && !role.removed.length && !role.descriptionChanged && !role.levelChanged);
  const version = await sha256Hex(JSON.stringify(state));
  return { permissionsAdded, permissionDescriptionsUpdated, roles: roleChanges, unchanged, version };
}

/**
 * Makes the permissions and the three default roles match rbac-seed.ts. The permissions of all three roles are
 * deleted and written again in ONE batch (a failure part way leaves every role as it was, never without permissions).
 * The Super Admin's run is written to the audit log with the list of changes.
 *
 * expectedVersion (from the preview): the run is refused with 409 when the database changed since, so it never does more
 * or less than what was shown. When nothing would change, nothing is written and no audit line is added.
 */
export async function seedRolesAndPermissionsImpl(
  db: any,
  tables: any,
  staffInfo?: { id: number; email: string; fullname: string },
  options: { expectedVersion?: string } = {}
) {
  const { permissions, roles, rolePermissions, auditLogs } = tables;
  const now = new Date().toISOString();
  const plan = await planRoleSeedImpl(db, tables);
  if (options.expectedVersion !== undefined && options.expectedVersion !== plan.version) {
    throw Object.assign(new Error(STALE_ROLE_SEED_MESSAGE), { statusCode: 409, plan });
  }
  if (plan.unchanged) {
    return { status: 'success', message: 'Không có thay đổi', changes: plan };
  }

  // 1. Permissions: add the missing ones, bring every description up to date (one batch)
  const existingPermissions: any[] = await db.select().from(permissions);
  const byKey = new Map(existingPermissions.map((row) => [permissionKey(row), row]));
  await runBatch(db, [
    ...PERMISSIONS_SEED.filter((seed) => !byKey.has(permissionKey(seed))).map((seed) =>
      db.insert(permissions).values({ module: seed.module, action: seed.action, description: seed.description })
    ),
    ...PERMISSIONS_SEED.filter((seed) => {
      const row = byKey.get(permissionKey(seed));
      return row && String(row.description ?? '') !== seed.description;
    }).map((seed) => db.update(permissions).set({ description: seed.description }).where(eq(permissions.id, byKey.get(permissionKey(seed)).id)))
  ]);
  const permissionIds = new Map((await db.select().from(permissions)).map((row: any) => [permissionKey(row), Number(row.id)]));

  // 2. A default role missing from the database is created first (it holds no permission until step 3)
  for (const seedRole of ROLES_SEED) {
    const [row] = await db.select().from(roles).where(eq(roles.name, seedRole.name)).limit(1);
    if (!row) {
      await db.insert(roles).values({
        name: seedRole.name,
        description: seedRole.description,
        isSystem: seedRole.isSystem,
        level: seedRole.level,
        createdAt: now,
        updatedAt: now
      });
    }
  }

  // 3. Every default role: its row, and its permissions deleted and written again, all in one batch
  const statements: any[] = [];
  for (const seedRole of ROLES_SEED) {
    const [row] = await db.select().from(roles).where(eq(roles.name, seedRole.name)).limit(1);
    statements.push(
      db
        .update(roles)
        .set({ description: seedRole.description, isSystem: seedRole.isSystem, level: seedRole.level, updatedAt: now })
        .where(eq(roles.id, row.id)),
      db.delete(rolePermissions).where(eq(rolePermissions.roleId, row.id))
    );
    for (const key of seedRole.permissions) {
      const permissionId = permissionIds.get(key);
      if (permissionId) statements.push(db.insert(rolePermissions).values({ roleId: row.id, permissionId }));
    }
  }
  await runBatch(db, statements);

  if (staffInfo && auditLogs) {
    await logAuditAction(
      db,
      auditLogs,
      'seed',
      'roles',
      null,
      `Khởi tạo vai trò mặc định: ${describeRoleSeedPlan(plan)}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      undefined,
      JSON.stringify(plan)
    );
  }

  // The roles screen reads the outcome and reloads the roles and permissions itself
  return { status: 'success', message: 'Đã khởi tạo vai trò mặc định', changes: plan };
}

/** One line for the audit log: per role, how many permissions were added and taken away. */
export function describeRoleSeedPlan(plan: RoleSeedPlan): string {
  if (plan.unchanged) return 'không có thay đổi';
  const parts = plan.roles.map(
    (role) => `${role.name}${role.exists ? '' : ' (mới)'} +${role.added.length}/-${role.removed.length}`
  );
  if (plan.permissionsAdded.length) parts.push(`${plan.permissionsAdded.length} quyền mới`);
  if (plan.permissionDescriptionsUpdated.length) parts.push(`${plan.permissionDescriptionsUpdated.length} mô tả quyền cập nhật`);
  return parts.join('; ');
}
