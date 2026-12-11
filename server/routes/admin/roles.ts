import { eq, and, desc, asc, count, isNull, isNotNull, sql, inArray } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds } from '../../lib/text-search';
import { logAuditAction } from '../../lib/audit-logger';
import { buildAuditPayload } from '../../lib/audit-utils';
import { addRequiredPermissions } from '../../../shared/permission-rules';
import { PERMISSIONS_SEED } from '../../lib/rbac-seed';

const SUPER_ADMIN_ONLY_MESSAGE = 'Chỉ siêu quản trị mới được quản lý vai trò';
const MAX_ROLE_NAME_LENGTH = 100;
// Levels offered by the role form (see roleConstants on the client)
const MIN_ROLE_LEVEL = 0;
const MAX_ROLE_LEVEL = 2;

// How many staff (not deleted) hold each role; a role with nobody gets 0. Skipped when the tables are not passed.
async function countStaffByRole(db: any, tables: any, roleIds: number[]): Promise<Map<number, number>> {
  const { staffRoles, staffs } = tables;
  const countByRole = new Map<number, number>();
  if (!staffRoles || !staffs || roleIds.length === 0) return countByRole;
  const rows = await db
    .select({ roleId: staffRoles.roleId, total: count() })
    .from(staffRoles)
    .innerJoin(staffs, eq(staffRoles.staffId, staffs.id))
    .where(and(inArray(staffRoles.roleId, roleIds), isNull(staffs.deletedAt)))
    .groupBy(staffRoles.roleId);
  for (const row of rows) {
    countByRole.set(row.roleId, row.total);
  }
  return countByRole;
}

/** The permissions the role screens can grant ("module:action"), the same matrix as the client's APPLICABLE_ACTIONS */
const GRANTABLE_PERMISSION_KEYS = new Set(PERMISSIONS_SEED.map((permission) => `${permission.module}:${permission.action}`));

// How many grantable permissions each role holds (older rows may hold permissions the matrix no longer shows)
async function countGrantedPermissionsByRole(
  db: any,
  rolePermissions: any,
  permissions: any,
  roleIds: number[]
): Promise<Map<number, number>> {
  const countByRole = new Map<number, number>();
  if (!rolePermissions || !permissions || roleIds.length === 0) return countByRole;
  const rows = await db
    .select({ roleId: rolePermissions.roleId, module: permissions.module, action: permissions.action })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(inArray(rolePermissions.roleId, roleIds));
  for (const row of rows) {
    if (!GRANTABLE_PERMISSION_KEYS.has(`${row.module}:${row.action}`)) continue;
    countByRole.set(row.roleId, (countByRole.get(row.roleId) || 0) + 1);
  }
  return countByRole;
}

// Checks the posted permission ids and adds the permissions they need (e.g. "edit" brings "view")
async function resolvePermissionIds(
  db: any,
  permissionsTable: any,
  permissionIds: unknown
): Promise<{ error?: string; ids?: number[] }> {
  if (!Array.isArray(permissionIds) || !permissionIds.every((item) => Number.isInteger(item))) {
    return { error: 'Danh sách quyền không hợp lệ' };
  }
  const allPermissions: { id: number; module: string; action: string }[] = await db
    .select({ id: permissionsTable.id, module: permissionsTable.module, action: permissionsTable.action })
    .from(permissionsTable);
  const keyById = new Map<number, string>();
  const idByKey = new Map<string, number>();
  for (const permission of allPermissions) {
    const key = `${permission.module}:${permission.action}`;
    keyById.set(permission.id, key);
    idByKey.set(key, permission.id);
  }
  const uniqueIds = Array.from(new Set(permissionIds as number[]));
  if (uniqueIds.some((permissionId) => !keyById.has(permissionId))) {
    return { error: 'Có quyền không tồn tại' };
  }
  const selectedKeys = uniqueIds.map((permissionId) => keyById.get(permissionId) as string);
  const completeKeys = addRequiredPermissions(selectedKeys, Array.from(idByKey.keys()));
  return { ids: completeKeys.map((key) => idByKey.get(key) as number) };
}

function isValidRoleLevel(level: unknown): level is number {
  return Number.isInteger(level) && (level as number) >= MIN_ROLE_LEVEL && (level as number) <= MAX_ROLE_LEVEL;
}

export async function listRolesImpl(
  db: any,
  tables: any,
  params?: { page?: number; pageSize?: number; q?: string; isSystem?: boolean }
) {
  const { roles, rolePermissions, permissions } = tables;
  const { page = 1, pageSize = 100, isSystem } = params || {};
  const q = String(params?.q || '').trim();
  const offset = (page - 1) * pageSize;

  // Only what the roles screen and the staff form read
  const query = db
    .select({
      id: roles.id,
      name: roles.name,
      description: roles.description,
      isSystem: roles.isSystem,
      level: roles.level,
      createdAt: roles.createdAt,
      updatedAt: roles.updatedAt
    })
    .from(roles);
  
  const conditions = [isNull(roles.deleted_at)];
  if (isSystem !== undefined) {
    // Some drizzle tables use isSystem, some is_system, sql handles SQLite natively
    conditions.push(sql`is_system = ${isSystem ? 1 : 0}`);
  }
  const match = await matchingIds(db, { from: roles, id: roles.id, text: [roles.name], where: and(...conditions) }, q);
  const searchCondition = matchCondition(roles.id, match);
  if (searchCondition) conditions.push(searchCondition);

  const roleList = await query
    .where(and(...conditions))
    // Roles matching the search text as typed first, like a web search
    .orderBy(...idsRankOrder(roles.id, match), desc(roles.level))
    .limit(pageSize)
    .offset(offset);

  const roleIds = roleList.map((r: any) => r.id);
  const staffCountByRole = await countStaffByRole(db, tables, roleIds);
  const permissionCountByRole = await countGrantedPermissionsByRole(db, rolePermissions, permissions, roleIds);
  // The list screen shows "Quyền: N/M", so it gets the number, not the permission rows
  const rolesWithCounts = roleList.map((r: any) => ({
    ...r,
    staffCount: staffCountByRole.get(r.id) || 0,
    permissionCount: permissionCountByRole.get(r.id) || 0
  }));

  // Get total count
  const [countResult] = await db
    .select({ count: count() })
    .from(roles)
    .where(and(...conditions));

  return {
    items: rolesWithCounts,
    total: countResult?.count || 0,
    page,
    pageSize
  };
}

export async function listDeletedRolesImpl(
  db: any,
  tables: { roles: any; staffs: any },
  options: { page?: number; pageSize?: number; search?: string; sort?: string; dir?: string } = {}
) {
  const { roles, staffs } = tables;
  const { page = 1, pageSize = 10, sort, dir } = options;
  // Spaces typed around the words never hide a role
  const search = String(options.search || '').trim();

  const conditions = [];
  conditions.push(isNotNull(roles.deleted_at));
  // The name only, like the list of roles: a description is long text whose common words match unrelated roles
  const match = await matchingIds(db, { from: roles, id: roles.id, text: [roles.name], where: and(...conditions) }, search);
  const searchCondition = matchCondition(roles.id, match);
  if (searchCondition) conditions.push(searchCondition);

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const items = await db
    .select({
      id: roles.id,
      name: roles.name,
      description: roles.description,
      isSystem: roles.isSystem,
      level: roles.level,
      deleted_at: roles.deleted_at,
      deleted_by_staff_name: staffs.fullname
    })
    .from(roles)
    .leftJoin(staffs, eq(roles.deleted_by_staff_id, staffs.id))
    .where(whereClause)
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .orderBy(
      // The default order (latest deleted first) puts roles matching the text as typed first
      ...(sort !== 'name' && dir !== 'asc' ? idsRankOrder(roles.id, match) : []),
      sort === 'name'
        ? dir === 'asc' ? asc(roles.name) : desc(roles.name)
        : dir === 'asc' ? asc(roles.deleted_at) : desc(roles.deleted_at)
    );

  const [countResult] = await db.select({ count: count() }).from(roles).where(whereClause);

  return {
    status: 'success',
    items,
    total: countResult?.count || 0,
    page,
    pageSize
  };
}

export async function getRoleByIdImpl(db: any, tables: any, id: number) {
  const { roles, rolePermissions, permissions, auditLogs } = tables;

  const [role] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  if (!role) {
    return { status: 'error', message: 'Không tìm thấy vai trò' };
  }

  const permData = await db
    .select({
      permissionId: rolePermissions.permissionId,
      module: permissions.module,
      action: permissions.action
    })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, id));

  // Get tracking data from audit logs
  const [createLog] = await db
    .select({ staffFullname: auditLogs.staffFullname })
    .from(auditLogs)
    .where(and(eq(auditLogs.entityType, 'role'), eq(auditLogs.entityId, String(id)), eq(auditLogs.action, 'create')))
    .orderBy(auditLogs.createdAt)
    .limit(1);

  const [updateLog] = await db
    .select({ staffFullname: auditLogs.staffFullname })
    .from(auditLogs)
    .where(and(eq(auditLogs.entityType, 'role'), eq(auditLogs.entityId, String(id)), eq(auditLogs.action, 'update')))
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);

  const staffCountByRole = await countStaffByRole(db, tables, [id]);

  return {
    status: 'success',
    role: {
      ...role,
      staffCount: staffCountByRole.get(id) || 0,
      created_by_staff_name: createLog?.staffFullname || null,
      updated_by_staff_name: updateLog?.staffFullname || null,
      permissions: permData.map((p) => ({
        id: p.permissionId,
        module: p.module,
        action: p.action
      }))
    }
  };
}

export async function createRoleImpl(
  db: any,
  tables: any,
  body: {
    name: string;
    description: string;
    level: number;
    permissionIds: number[];
  },
  staffInfo?: { id: number; email: string; fullname: string; isSuperAdmin?: boolean }
) {
  const { roles, rolePermissions, permissions } = tables;
  const { description, level } = body;
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const now = new Date().toISOString();

  if (!staffInfo?.isSuperAdmin) {
    return { status: 'error', message: SUPER_ADMIN_ONLY_MESSAGE };
  }
  if (!name || name.length > MAX_ROLE_NAME_LENGTH) {
    return { status: 'error', message: `Tên vai trò không được để trống và tối đa ${MAX_ROLE_NAME_LENGTH} ký tự` };
  }
  if (!isValidRoleLevel(level)) {
    return { status: 'error', message: 'Cấp độ vai trò không hợp lệ' };
  }
  const resolved = await resolvePermissionIds(db, permissions, body.permissionIds ?? []);
  if (resolved.error) {
    return { status: 'error', message: resolved.error };
  }
  const permissionIds = resolved.ids as number[];

  // Check if role name already exists
  const [existing] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
  if (existing) {
    return { status: 'error', message: 'Tên vai trò đã có' };
  }

  // Create role
  const [newRole] = await db
    .insert(roles)
    .values({
      name,
      description,
      isSystem: false,
      level,
      createdAt: now,
      updatedAt: now
    })
    .returning();

  // Assign permissions
  for (const permissionId of permissionIds) {
    await db.insert(rolePermissions).values({
      roleId: newRole.id,
      permissionId
    });
  }

  const auditNew = buildAuditPayload({ ...newRole, permissionIds });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'create',
      'role',
      newRole.id,
      `Tạo vai trò: ${name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      undefined,
      auditNew
    );
  }

  return {
    status: 'success',
    message: 'Đã tạo vai trò',
    role: {
      id: newRole.id,
      name: newRole.name
    }
  };
}

export async function updateRoleImpl(
  db: any,
  tables: any,
  id: number,
  body: {
    name?: string;
    description?: string;
    level?: number;
    permissionIds?: number[];
  },
  staffInfo?: { id: number; email: string; fullname: string; isSuperAdmin?: boolean }
) {
  const { roles, rolePermissions, permissions } = tables;
  const { description, level } = body;
  const name = typeof body.name === 'string' ? body.name.trim() : undefined;
  const now = new Date().toISOString();

  if (!staffInfo?.isSuperAdmin) {
    return { status: 'error', message: SUPER_ADMIN_ONLY_MESSAGE };
  }

  // Check if role exists
  const [existing] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy vai trò' };
  }

  if (name !== undefined && (!name || name.length > MAX_ROLE_NAME_LENGTH)) {
    return { status: 'error', message: `Tên vai trò không được để trống và tối đa ${MAX_ROLE_NAME_LENGTH} ký tự` };
  }
  // The seed finds system roles by name, so renaming one would make the next seed add a second copy
  if (existing.isSystem && name !== undefined && name !== existing.name) {
    return { status: 'error', message: 'Không đổi tên được vai trò mặc định' };
  }
  // A role made before the form had levels keeps its level; any other change must stay inside the form's range
  if (level !== undefined && level !== existing.level && !isValidRoleLevel(level)) {
    return { status: 'error', message: 'Cấp độ vai trò không hợp lệ' };
  }

  let permissionIds: number[] | undefined;
  if (body.permissionIds !== undefined) {
    const resolved = await resolvePermissionIds(db, permissions, body.permissionIds);
    if (resolved.error) {
      return { status: 'error', message: resolved.error };
    }
    permissionIds = resolved.ids;
  }

  // Check name uniqueness if changing name
  if (name && name !== existing.name) {
    const [nameCheck] = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
    if (nameCheck) {
      return { status: 'error', message: 'Tên vai trò đã có' };
    }
  }

  const existingPerms = await db
    .select({ permissionId: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, id));

  const auditOld = buildAuditPayload({ ...existing, permissionIds: existingPerms.map((p) => p.permissionId) });

  // Update role
  const updateData: any = { updatedAt: now };
  if (name) updateData.name = name;
  // An empty description clears it
  if (description !== undefined) updateData.description = String(description).trim() || null;
  if (level !== undefined) updateData.level = level;

  await db.update(roles).set(updateData).where(eq(roles.id, id));

  // Update permissions if provided
  if (permissionIds !== undefined) {
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, id));
    for (const permissionId of permissionIds) {
      await db.insert(rolePermissions).values({ roleId: id, permissionId });
    }
  }

  const [updatedRole] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  const newPerms = await db
    .select({ permissionId: rolePermissions.permissionId })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, id));

  const auditNew = buildAuditPayload({ ...updatedRole, permissionIds: newPerms.map((p) => p.permissionId) });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'update',
      'role',
      id,
      `Cập nhật vai trò: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return {
    status: 'success',
    message: 'Đã lưu vai trò'
  };
}

export async function deleteRoleImpl(
  db: any,
  tables: any,
  id: number,
  staffInfo?: { id: number; email: string; fullname: string; isSuperAdmin?: boolean }
) {
  const { roles, staffRoles, staffs } = tables;

  if (!staffInfo?.isSuperAdmin) {
    return { status: 'error', message: SUPER_ADMIN_ONLY_MESSAGE };
  }

  // Check if role exists
  const [existing] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy vai trò' };
  }

  // Cannot delete system roles
  if (existing.isSystem) {
    return { status: 'error', message: 'Không xóa được vai trò mặc định' };
  }

  // A role still held by a staff member who is not deleted cannot be deleted. This counts the same staff as the
  // "staff" number on the roles list (countStaffByRole), so a role showing 0 staff can always be deleted.
  // Deleted staff keep their staff_roles row, so restoring them gives the role back. The role delete is a soft delete:
  // restoring the role first keeps it on those staff, and restoring a staff member while the role is still deleted
  // drops the link to it (restoreStaffImpl), so nobody gets the permissions of a deleted role back.
  const [staffCheck] = await db
    .select({ staffId: staffRoles.staffId })
    .from(staffRoles)
    .innerJoin(staffs, eq(staffRoles.staffId, staffs.id))
    .where(and(eq(staffRoles.roleId, id), isNull(staffs.deletedAt)))
    .limit(1);

  if (staffCheck) {
    return { status: 'error', message: 'Vai trò đang được giao cho nhân viên nên chưa xóa được' };
  }

  const deletionTimestamp = new Date().toISOString();

  // Soft delete role by setting deleted_at
  await db
    .update(roles)
    .set({ deleted_at: deletionTimestamp, deleted_by_staff_id: staffInfo?.id })
    .where(eq(roles.id, id));

  const auditOld = buildAuditPayload(existing);
  const auditNew = buildAuditPayload({
    ...existing,
    deleted_at: deletionTimestamp,
    deleted_by_staff_id: staffInfo?.id
  });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'delete',
      'role',
      id,
      `Xóa vai trò: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return {
    status: 'success',
    message: 'Đã xóa vai trò'
  };
}

export async function restoreRoleImpl(
  db: any,
  tables: any,
  id: number,
  staffInfo?: { id: number; email: string; fullname: string; isSuperAdmin?: boolean }
) {
  const { roles } = tables;

  if (!staffInfo?.isSuperAdmin) {
    return { status: 'error', code: 'forbidden', message: SUPER_ADMIN_ONLY_MESSAGE };
  }

  // Check if role exists and is deleted
  const [existing] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.id, id), isNotNull(roles.deleted_at)))
    .limit(1);
  if (!existing) {
    return { status: 'error', code: 'not_found', message: 'Không tìm thấy vai trò đã xóa' };
  }

  // Check constraint: Active role with same name?
  const [activeRoleWithSameName] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.name, existing.name), isNull(roles.deleted_at)))
    .limit(1);

  if (activeRoleWithSameName) {
    return { status: 'error', code: 'conflict', message: `Chưa khôi phục được: đã có vai trò "${existing.name}" đang hoạt động` };
  }

  // Restore by setting deleted_at to null
  await db.update(roles).set({ deleted_at: null }).where(eq(roles.id, id));

  const auditOld = buildAuditPayload(existing);
  const auditNew = buildAuditPayload({ ...existing, deleted_at: null });

  // Log audit action
  if (staffInfo) {
    await logAuditAction(
      db,
      tables.auditLogs,
      'restore',
      'role',
      id,
      `Khôi phục vai trò: ${existing.name}`,
      staffInfo.id,
      staffInfo.email,
      staffInfo.fullname,
      auditOld,
      auditNew
    );
  }

  return {
    status: 'success',
    message: 'Đã khôi phục vai trò'
  };
}

export async function listPermissionsImpl(db: any, tables: any) {
  const { permissions } = tables;

  const permList = await db.select().from(permissions).orderBy(permissions.module, permissions.action);

  return {
    status: 'success',
    permissions: permList
  };
}
