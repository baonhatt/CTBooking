import { eq, ne, and, or, isNull, isNotNull, desc, asc, count, sql, aliasedTable, inArray } from 'drizzle-orm';
import { idsRankOrder, matchCondition, matchingIds } from '../../lib/text-search';
import bcrypt from 'bcryptjs';
import { generateStrongPassword, hashPassword, invalidateStaffPermissionCache } from '../../lib/staff-auth';
import { canManageStaffTarget, type StaffScope } from '../../lib/branch-guard';
import { logAuditAction } from '../../lib/audit-logger';
import { buildAuditPayload } from '../../lib/audit-utils';
import { accountEmailIs, normalizeStaffEmail, staffEmailIs } from '../../lib/account-email';
import { isValidVnPhone, normalizePhone, PHONE_INVALID_MESSAGE } from '../../../shared/phone';

/**
 * Why a list of role ids cannot be given to a staff member (a role that does not exist or is deleted), or null.
 * Role ids without the roles table to check them against are refused, never let through unchecked.
 */
async function roleIdsProblem(db: any, roles: any, roleIds: unknown): Promise<string | null> {
  if (!Array.isArray(roleIds) || roleIds.length === 0) return null;
  if (!roles) return 'Không kiểm tra được vai trò, vui lòng thử lại';
  const ids = roleIds.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return 'Vai trò không hợp lệ';
  const unique = [...new Set(ids)];
  const found = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(inArray(roles.id, unique), isNull(roles.deleted_at)));
  return found.length === unique.length ? null : 'Có vai trò không tồn tại hoặc đã bị xóa';
}

/**
 * Revokes every open session of a staff member, so a token issued before a lock or a delete does not work again
 * after an unlock or a restore. The staff member signs in again.
 */
async function revokeStaffSessions(db: any, staffTokens: any, staffId: number, reason: string, now: string) {
  await db
    .update(staffTokens)
    .set({ revokedAt: now, revokeReason: reason })
    .where(and(eq(staffTokens.staffId, staffId), eq(staffTokens.type, 'session'), isNull(staffTokens.revokedAt)));
}

// The "Trạng thái" choices of the staff list. "Chưa đổi mật khẩu" = an active account whose owner has not replaced the
// password they were given (a locked account is listed as locked, whatever its password).
const STAFF_STATUS_FILTERS: Record<string, (staffs: any) => any> = {
  active: (staffs) => eq(staffs.isActive, true),
  inactive: (staffs) => eq(staffs.isActive, false),
  must_change_password: (staffs) => and(eq(staffs.isActive, true), eq(staffs.forcePasswordChange, true))
};

export async function listStaffImpl(
  db: any,
  tables: any,
  params: {
    page: number;
    pageSize: number;
    q?: string;
    includeInactive?: boolean;
    roleId?: number;
    branchId?: number;
    restrictToBranchIds?: number[] | null;
    // STAFF_STATUS_FILTERS key; '' = every staff member not deleted (locked ones only with includeInactive)
    status?: string;
    // STAFF_SORTS key; unknown = newest account first
    sort?: string;
    dir?: string;
  }
) {
  const { staffs, staffRoles, roles, staffBranches, branches } = tables;
  const { page = 1, pageSize = 20, includeInactive = false, roleId, branchId, restrictToBranchIds, status = '', sort, dir } = params;
  const q = String(params.q || '').trim();
  const offset = (page - 1) * pageSize;
  const statusFilter = STAFF_STATUS_FILTERS[status];
  // The columns a click on their title sorts by; ties keep the newest account first
  const STAFF_SORTS: Record<string, any> = {
    fullname: staffs.fullname,
    lastLoginAt: staffs.lastLoginAt,
    createdAt: staffs.createdAt
  };
  const sortColumn = STAFF_SORTS[String(sort || '')] || staffs.createdAt;
  // "Đăng nhập cuối" newest first puts the never-signed-in last; oldest first puts them first
  const sortOrder = dir === 'asc' ? asc(sortColumn) : desc(sortColumn);

  // Only what the staff screen, the audit-log filter and the voucher form read.
  // The role filter is a sub-query, so a staff member with several roles is still one row.
  let query = db
    .select({
      id: staffs.id,
      email: staffs.email,
      fullname: staffs.fullname,
      phone: staffs.phone,
      isSuperAdmin: staffs.isSuperAdmin,
      isActive: staffs.isActive,
      forcePasswordChange: staffs.forcePasswordChange,
      lastLoginAt: staffs.lastLoginAt,
      createdAt: staffs.createdAt,
      updatedAt: staffs.updatedAt
    })
    .from(staffs)
    .limit(pageSize)
    .offset(offset);
  const conditions = [];

  // A status filter names locked staff itself, so it works without includeInactive
  if (statusFilter) {
    conditions.push(isNull(staffs.deletedAt), statusFilter(staffs));
  } else if (includeInactive) {
    conditions.push(isNull(staffs.deletedAt));
  } else {
    conditions.push(and(eq(staffs.isActive, true), isNull(staffs.deletedAt)));
  }

  if (roleId) {
    conditions.push(inArray(staffs.id, db.select({ staffId: staffRoles.staffId }).from(staffRoles).where(eq(staffRoles.roleId, roleId))));
  }

  if (branchId) {
    // Subquery condition for branch filtering without disrupting existing joins
    conditions.push(
      sql`${staffs.id} IN (SELECT staff_id FROM staff_branches WHERE branch_id = ${branchId})`
    );
  }

  // null = unrestricted (Super Admin). An empty list means the caller has no branch, so they see nobody.
  if (restrictToBranchIds && restrictToBranchIds.length === 0) {
    conditions.push(sql`1 = 0`);
  } else if (restrictToBranchIds) {
    // 1) Không cho phép xem Super Admin
    conditions.push(eq(staffs.isSuperAdmin, false));
    // 2) Chỉ được thấy những nhân viên thuộc các chi nhánh mà caller quản lý
    conditions.push(
      inArray(
        staffs.id,
        db.select({ staffId: staffBranches.staffId }).from(staffBranches).where(inArray(staffBranches.branchId, restrictToBranchIds))
      )
    );
  }

  // The email and phone are plain ASCII; the name may carry accents. Read among the staff the other filters keep.
  const match = await matchingIds(
    db,
    { from: staffs, id: staffs.id, text: [staffs.fullname], plain: [staffs.email, staffs.phone], where: and(...conditions) },
    q
  );
  const searchCondition = matchCondition(staffs.id, match);
  if (searchCondition) conditions.push(searchCondition);

  if (conditions.length > 0) {
    query = query.where(and(...conditions));
  }
  // The default order (newest account first) puts staff matching the search text as typed first
  const rankOrder = sortColumn === staffs.createdAt && dir !== 'asc' ? idsRankOrder(staffs.id, match) : [];
  query = query.orderBy(...rankOrder, sortOrder, desc(staffs.createdAt), desc(staffs.id));

  const staffList = await query;

  const staffIds = staffList.map((s: any) => s.id);
  const staffWithDetails = staffList.map((s: any) => ({ ...s, roleIds: [], roles: [], branchIds: [], branchNames: [] }));

  if (staffIds.length > 0) {
    const allRoles = await db
      .select({ staffId: staffRoles.staffId, roleId: staffRoles.roleId, roleName: roles.name })
      .from(staffRoles)
      .innerJoin(roles, eq(staffRoles.roleId, roles.id))
      .where(inArray(staffRoles.staffId, staffIds));

    const allBranches = await db
      .select({ staffId: staffBranches.staffId, branchId: staffBranches.branchId, branchName: branches.name })
      .from(staffBranches)
      .innerJoin(branches, eq(staffBranches.branchId, branches.id))
      .where(inArray(staffBranches.staffId, staffIds));

    const rolesByStaff = allRoles.reduce((acc: any, r: any) => {
      if (!acc[r.staffId]) acc[r.staffId] = [];
      acc[r.staffId].push(r);
      return acc;
    }, {});
    const branchesByStaff = allBranches.reduce((acc: any, b: any) => {
      if (!acc[b.staffId]) acc[b.staffId] = [];
      acc[b.staffId].push(b);
      return acc;
    }, {});

    staffWithDetails.forEach((s: any) => {
      const r = rolesByStaff[s.id] || [];
      const b = branchesByStaff[s.id] || [];
      s.roleIds = r.map((x: any) => x.roleId);
      s.roles = r.map((x: any) => x.roleName);
      s.branchIds = b.map((x: any) => x.branchId);
      s.branchNames = b.map((x: any) => x.branchName);
    });
  }

  let countQuery = db.select({ count: count() }).from(staffs);

  if (conditions.length > 0) {
    countQuery = countQuery.where(and(...conditions));
  }

  const [totalResult] = await countQuery;

  return {
    items: staffWithDetails,
    total: totalResult?.count || 0,
    page,
    pageSize
  };
}

export async function getStaffByIdImpl(db: any, tables: any, id: number, caller?: StaffScope) {
  const { staffs, staffRoles, roles, staffBranches, branches, auditLogs } = tables;

  const [staffRow] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  if (!staffRow) {
    return { status: 'error', message: 'Không tìm thấy nhân viên' };
  }

  // The password hash must never leave the server
  const { password: _passwordHash, ...staff } = staffRow;

  // Outside the caller's scope the reply is the same as for a missing staff member, so existence is not revealed
  if (caller && !caller.isSuperAdmin) {
    const targetBranchRows = await db
      .select({ branchId: staffBranches.branchId })
      .from(staffBranches)
      .where(eq(staffBranches.staffId, id));
    const targetBranchIds = targetBranchRows.map((row: any) => row.branchId);
    if (staff.deletedAt || !canManageStaffTarget(caller, staff, targetBranchIds, 'view')) {
      return { status: 'error', message: 'Không tìm thấy nhân viên' };
    }
  }

  const roleData = await db
    .select({ roleId: staffRoles.roleId, roleName: roles.name })
    .from(staffRoles)
    .innerJoin(roles, eq(staffRoles.roleId, roles.id))
    .where(eq(staffRoles.staffId, id));

  const branchData = await db
    .select({ branchId: staffBranches.branchId, branchName: branches.name })
    .from(staffBranches)
    .innerJoin(branches, eq(staffBranches.branchId, branches.id))
    .where(eq(staffBranches.staffId, id));

  // Get tracking data from audit logs (skipped when the caller did not pass the audit table)
  let createLog: any;
  let updateLog: any;
  if (auditLogs) {
    [createLog] = await db
      .select({ staffFullname: auditLogs.staffFullname })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'staff'), eq(auditLogs.entityId, String(id)), eq(auditLogs.action, 'create')))
      .orderBy(auditLogs.createdAt)
      .limit(1);

    [updateLog] = await db
      .select({ staffFullname: auditLogs.staffFullname })
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'staff'), eq(auditLogs.entityId, String(id)), eq(auditLogs.action, 'update')))
      .orderBy(desc(auditLogs.createdAt))
      .limit(1);
  }

  return {
    status: 'success',
    staff: {
      ...staff,
      created_by_staff_name: createLog?.staffFullname || null,
      updated_by_staff_name: updateLog?.staffFullname || null,
      roles: roleData.map((r) => ({ id: r.roleId, name: r.roleName })),
      branches: branchData.map((b) => ({ id: b.branchId, name: b.branchName }))
    }
  };
}

export async function createStaffImpl(
  db: any,
  tables: any,
  kv: any,
  body: {
    email: string;
    fullname: string;
    phone?: string;
    roleIds?: number[];
    branchIds?: number[];
  },
  caller?: { isSuperAdmin?: boolean; branchIds?: number[]; id?: number; email?: string; fullname?: string }
) {
  const { staffs, staffRoles, staffBranches } = tables;
  const { fullname, phone, roleIds = [], branchIds = [] } = body;
  // Stored trimmed and in lower case, so the same person cannot get a second account by typing capitals
  const email = normalizeStaffEmail(body.email);
  const callerBranchIds = caller?.branchIds || [];
  const callerIsSuperAdmin = !!caller?.isSuperAdmin;
  const now = new Date().toISOString();

  if (!email) {
    return { status: 'error', message: 'Vui lòng nhập email nhân viên' };
  }
  // The phone is optional; when given it follows the one phone rule (shared/phone.ts) and is stored as its digits
  const phoneText = String(phone ?? '').trim();
  if (phoneText && !isValidVnPhone(phoneText)) {
    return { status: 'error', message: PHONE_INVALID_MESSAGE };
  }
  const storedPhone = phoneText ? normalizePhone(phoneText) : null;

  // Check if email already exists in staffs (ignoring case and spaces: older rows may hold the email as it was typed)
  const [existingStaff] = await db.select().from(staffs).where(staffEmailIs(staffs.email, email)).limit(1);
  if (existingStaff && !existingStaff.deletedAt) {
    return { status: 'error', message: 'Email đã tồn tại trong danh sách nhân viên đang hoạt động' };
  }

  // Reactivating a deleted account overwrites its password, roles and branches, so only the Super Admin may do it
  if (existingStaff && existingStaff.deletedAt && !callerIsSuperAdmin) {
    return {
      status: 'error',
      code: 'forbidden',
      message: 'Email này thuộc một nhân viên đã bị xóa. Chỉ siêu quản trị mới được kích hoạt lại tài khoản đó.'
    };
  }

  // Check if email already exists in accounts (Users)
  const { accounts } = await import('../../../shared/schema');
  const [existingUser] = await db.select().from(accounts).where(accountEmailIs(accounts.email, email)).limit(1);
  if (existingUser) {
    return {
      status: 'error',
      message: 'Email này đã thuộc một tài khoản khách hàng. Vui lòng dùng email khác.'
    };
  }

  // Every staff member works for at least one branch. No branch never means "all branches" (that is the Super Admin).
  if (!isBranchIdList(branchIds) || branchIds.length === 0) {
    return { status: 'error', message: 'Vui lòng chọn ít nhất một chi nhánh cho nhân viên' };
  }

  if (!callerIsSuperAdmin) {
    if (roleIds.length > 0) {
      return { status: 'error', message: 'Chỉ siêu quản trị mới được giao vai trò cho nhân viên' };
    }

    const invalidBranch = branchIds.some((branchId) => !callerBranchIds.includes(branchId));
    if (invalidBranch) {
      return { status: 'error', message: 'Chỉ được chọn chi nhánh bạn phụ trách' };
    }
  }

  // Last check before anything is written: every role exists and is not deleted
  const rolesProblem = await roleIdsProblem(db, tables.roles, roleIds);
  if (rolesProblem) return { status: 'error', message: rolesProblem };

  // The password is always generated here. The router emails it to the new staff member and, for the Super Admin only,
  // also returns it once for the screen. It is never written to a log.
  const generatedPassword = generateStrongPassword();
  const hashedPassword = await hashPassword(generatedPassword);

  let targetStaffId: number;

  if (existingStaff && existingStaff.deletedAt) {
    // Reactivate soft-deleted staff
    targetStaffId = existingStaff.id;
    await db
      .update(staffs)
      .set({
        email,
        password: hashedPassword,
        fullname,
        phone: storedPhone,
        isSuperAdmin: false,
        isActive: true,
        deletedAt: null,
        deleted_by_staff_id: null,
        forcePasswordChange: true,
        updatedAt: now
      })
      .where(eq(staffs.id, targetStaffId));

    // Sessions left from before the delete must not come back with the reactivated account
    await revokeStaffSessions(db, tables.staffTokens, targetStaffId, 'deleted', now);

    // Clean old roles and branches
    await db.delete(staffRoles).where(eq(staffRoles.staffId, targetStaffId));
    await db.delete(staffBranches).where(eq(staffBranches.staffId, targetStaffId));
    await invalidateStaffPermissionCache(kv, targetStaffId);
  } else {
    // Create brand new staff
    const [newStaff] = await db
      .insert(staffs)
      .values({
        email,
        password: hashedPassword,
        fullname,
        phone: storedPhone,
        isSuperAdmin: false,
        isActive: true,
        forcePasswordChange: true,
        createdAt: now,
        updatedAt: now
      })
      .returning();
    targetStaffId = newStaff.id;
  }

  // Assign roles
  for (const roleId of roleIds) {
    await db.insert(staffRoles).values({
      staffId: targetStaffId,
      roleId
    });
  }

  // Assign branches
  for (const branchId of branchIds) {
    await db.insert(staffBranches).values({
      staffId: targetStaffId,
      branchId
    });
  }

  const [finalStaff] = await db.select().from(staffs).where(eq(staffs.id, targetStaffId)).limit(1);
  const auditNew = buildAuditPayload(finalStaff, 'staff', { roleIds, branchIds });

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    existingStaff?.deletedAt ? 'restore' : 'create',
    'staff',
    targetStaffId,
    `${existingStaff?.deletedAt ? 'Tạo lại (kích hoạt)' : 'Tạo'} nhân viên: ${fullname} (${email})`,
    caller?.id || null,
    caller?.email || email,
    caller?.fullname || fullname,
    undefined,
    auditNew
  );

  return {
    status: 'success',
    message: 'Đã tạo nhân viên thành công',
    staff: {
      id: targetStaffId,
      email: email,
      fullname: fullname
    },
    // Shown once on screen. Not stored anywhere readable.
    generated_password: generatedPassword
  };
}

/** True for an array of positive whole numbers (branch ids sent by the form). */
function isBranchIdList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((branchId) => Number.isInteger(branchId) && branchId > 0);
}

/** The refusal of any staff email change (A70): the email is the login, nobody changes it, the Super Admin included. */
export const STAFF_EMAIL_LOCKED_MESSAGE = 'Email đăng nhập không đổi được. Cần email khác thì tạo tài khoản nhân viên mới.';

/**
 * True when an edit asks for a different login email. Emails are compared trimmed and in lower case, as they are
 * stored; a missing, null or empty email means "no change" (the same rule for a Super Admin and for other staff).
 */
function asksEmailChange(bodyEmail: unknown, existingEmail: unknown): boolean {
  const email = normalizeStaffEmail(bodyEmail);
  return email !== '' && email !== normalizeStaffEmail(existingEmail);
}

const OUT_OF_SCOPE_MESSAGE =
  'Bạn chỉ được thao tác trên nhân viên làm việc duy nhất tại chi nhánh của mình. Nhân viên thuộc nhiều chi nhánh chỉ siêu quản trị được thao tác.';

/**
 * Checks an edit of a Super Admin account. Returns the refusal, or null when the edit may go on.
 * - Only a Super Admin may edit a Super Admin account.
 * - A Super Admin may change their own name and phone, nothing else (an unchanged email or active flag, as a form
 *   sends them, is accepted).
 * - A Super Admin may remove the flag from another Super Admin, never from themselves, and never when that would
 *   leave no active Super Admin. The account then becomes a normal staff member, so the normal rules (branches,
 *   roles) apply to the rest of that edit.
 */
async function checkSuperAdminTargetEdit(
  db: any,
  staffs: any,
  existing: any,
  body: Record<string, any>,
  caller?: { isSuperAdmin?: boolean; id?: number }
) {
  if (!caller?.isSuperAdmin) {
    return { status: 'error', code: 'forbidden', message: 'Không sửa được tài khoản siêu quản trị' };
  }

  if (body.isSuperAdmin !== undefined && !body.isSuperAdmin) {
    if (caller.id === existing.id) {
      return { status: 'error', message: 'Bạn không tự gỡ quyền siêu quản trị của chính mình được' };
    }
    const [otherActiveSuperAdmin] = await db
      .select({ id: staffs.id })
      .from(staffs)
      .where(and(eq(staffs.isSuperAdmin, true), eq(staffs.isActive, true), isNull(staffs.deletedAt), ne(staffs.id, existing.id)))
      .limit(1);
    if (!otherActiveSuperAdmin) {
      return { status: 'error', message: 'Phải còn ít nhất một siêu quản trị đang hoạt động' };
    }
    return null;
  }

  if (caller.id !== existing.id) {
    return { status: 'error', message: 'Không sửa được thông tin của siêu quản trị khác' };
  }

  const changesEmail = asksEmailChange(body.email, existing.email);
  const changesActive = body.isActive !== undefined && Boolean(body.isActive) !== Boolean(existing.isActive);
  if (changesEmail) {
    return { status: 'error', message: STAFF_EMAIL_LOCKED_MESSAGE };
  }
  if (changesActive || body.roleIds !== undefined || body.branchIds !== undefined || body.forcePasswordChange !== undefined) {
    return { status: 'error', message: 'Tài khoản siêu quản trị chỉ được sửa họ tên và số điện thoại' };
  }
  return null;
}

/** The audit text of a staff edit: granting or removing the Super Admin flag is named, so it is easy to find. */
function describeStaffUpdate(existing: any, updateData: any, callerId?: number): string {
  const who = `${existing.fullname} (${existing.email})`;
  if (existing.isSuperAdmin && updateData.isSuperAdmin === false) return `Gỡ quyền siêu quản trị: ${who}`;
  if (!existing.isSuperAdmin && updateData.isSuperAdmin === true) return `Cấp quyền siêu quản trị: ${who}`;
  if (existing.isSuperAdmin && callerId === existing.id) return `Siêu quản trị tự cập nhật thông tin: ${who}`;
  return `Cập nhật nhân viên: ${who}`;
}

async function loadStaffBranchIds(db: any, staffBranches: any, staffId: number): Promise<number[]> {
  const rows = await db
    .select({ branchId: staffBranches.branchId })
    .from(staffBranches)
    .where(eq(staffBranches.staffId, staffId));
  return rows.map((row: any) => row.branchId);
}

export async function updateStaffImpl(
  db: any,
  tables: any,
  kv: any,
  id: number,
  body: {
    email?: string;
    fullname?: string;
    phone?: string;
    isActive?: boolean;
    roleIds?: number[];
    branchIds?: number[];
    forcePasswordChange?: boolean;
    // Super Admin only: grants the flag, or removes it from another Super Admin
    isSuperAdmin?: boolean;
  },
  caller?: { isSuperAdmin?: boolean; branchIds?: number[]; id?: number; email?: string; fullname?: string }
) {
  const { staffs, staffRoles, staffBranches, staffTokens } = tables;
  const { fullname, phone, isActive, roleIds, branchIds, forcePasswordChange } = body;
  const callerBranchIds = caller?.branchIds || [];
  const callerIsSuperAdmin = !!caller?.isSuperAdmin;
  const now = new Date().toISOString();

  // Check if staff exists
  const [existing] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy nhân viên' };
  }

  // A Super Admin account: only its owner's name and phone, or removing the flag (see checkSuperAdminTargetEdit)
  const revokesSuperAdmin = Boolean(existing.isSuperAdmin) && body.isSuperAdmin !== undefined && !body.isSuperAdmin;
  if (existing.isSuperAdmin) {
    const refusal = await checkSuperAdminTargetEdit(db, staffs, existing, body, caller);
    if (refusal) return refusal;
  }

  if (existing.deletedAt) {
    return { status: 'error', message: 'Nhân viên đã bị xóa. Hãy khôi phục trước khi sửa.' };
  }

  const oldBranchIds = await loadStaffBranchIds(db, staffBranches, id);
  // The edit form always sends the email, so only a different address is a change, and a change is refused (A70)
  const emailChanged = asksEmailChange(body.email, existing.email);

  if (!callerIsSuperAdmin) {
    if (!canManageStaffTarget({ isSuperAdmin: false, branchIds: callerBranchIds }, existing, oldBranchIds, 'modify')) {
      return { status: 'error', code: 'forbidden', message: OUT_OF_SCOPE_MESSAGE };
    }

    if ((body as any).isSuperAdmin !== undefined) {
      return { status: 'error', message: 'Chỉ siêu quản trị mới được thay đổi quyền siêu quản trị' };
    }

    if (roleIds !== undefined) {
      return { status: 'error', message: 'Chỉ siêu quản trị mới được đổi vai trò của nhân viên' };
    }

    if (branchIds !== undefined) {
      const invalidBranch = branchIds.some((branchId) => !callerBranchIds.includes(branchId));
      if (invalidBranch) {
        return { status: 'error', message: 'Chỉ được chọn chi nhánh bạn phụ trách' };
      }
    }
  }

  // The email is the login and never changes, not even by the Super Admin (A70): another address needs a new staff
  // account. Checked after the scope checks above, so a caller outside their scope still gets the 403.
  if (emailChanged) {
    return { status: 'error', message: STAFF_EMAIL_LOCKED_MESSAGE };
  }

  // The phone, when sent, follows the one phone rule (shared/phone.ts); an empty box clears it. Also after the scope
  // checks, for the same reason.
  const phoneText = phone === undefined ? undefined : String(phone ?? '').trim();
  if (phoneText && !isValidVnPhone(phoneText)) {
    return { status: 'error', message: PHONE_INVALID_MESSAGE };
  }

  // The branch list may change but never become empty, unless the person is being made Super Admin
  const becomesSuperAdmin = callerIsSuperAdmin && Boolean((body as any).isSuperAdmin);
  if (branchIds !== undefined && !becomesSuperAdmin && (!isBranchIdList(branchIds) || branchIds.length === 0)) {
    return { status: 'error', message: 'Vui lòng chọn ít nhất một chi nhánh cho nhân viên' };
  }
  // Without the flag the account is a normal staff member, who always works for at least one branch
  if (revokesSuperAdmin && branchIds === undefined && oldBranchIds.length === 0) {
    return { status: 'error', message: 'Vui lòng chọn ít nhất một chi nhánh cho nhân viên' };
  }

  if (isActive === false && caller?.id === id) {
    return { status: 'error', message: 'Bạn không tự khóa tài khoản của chính mình được' };
  }

  // Last check before anything is written: every role exists and is not deleted
  const rolesProblem = await roleIdsProblem(db, tables.roles, roleIds);
  if (rolesProblem) return { status: 'error', message: rolesProblem };

  const oldRoles = await db.select({ roleId: staffRoles.roleId }).from(staffRoles).where(eq(staffRoles.staffId, id));

  const auditOld = buildAuditPayload(existing, 'staff', {
    roleIds: oldRoles.map((r) => r.roleId),
    branchIds: oldBranchIds
  });

  // Update staff
  const updateData: any = { updatedAt: now };
  if (fullname) updateData.fullname = fullname;
  if (phoneText !== undefined) updateData.phone = phoneText ? normalizePhone(phoneText) : null;
  if (isActive !== undefined) updateData.isActive = isActive;
  if (forcePasswordChange !== undefined) updateData.forcePasswordChange = forcePasswordChange;
  if (callerIsSuperAdmin && (body as any).isSuperAdmin !== undefined) {
    updateData.isSuperAdmin = Boolean((body as any).isSuperAdmin);
  }

  await db.update(staffs).set(updateData).where(eq(staffs.id, id));

  // A locked staff member is signed out everywhere. The middleware already refuses them while locked; revoking the
  // tokens keeps an old session from working again after the unlock. An unlock also revokes what is left over, for
  // staff locked before this rule. Turning on "force password change" signs them out too, so the next sign-in shows
  // the change screen instead of a session whose every admin call is refused.
  if (isActive === false || (isActive === true && !existing.isActive)) {
    await revokeStaffSessions(db, staffTokens, id, 'locked', now);
  } else if (forcePasswordChange === true && !existing.forcePasswordChange) {
    await revokeStaffSessions(db, staffTokens, id, 'force_password_change', now);
  }

  // Update roles if provided
  if (roleIds !== undefined) {
    await db.delete(staffRoles).where(eq(staffRoles.staffId, id));
    for (const roleId of roleIds) {
      await db.insert(staffRoles).values({ staffId: id, roleId });
    }
  }

  // Update branches if provided
  if (branchIds !== undefined) {
    await db.delete(staffBranches).where(eq(staffBranches.staffId, id));
    for (const branchId of branchIds) {
      await db.insert(staffBranches).values({ staffId: id, branchId });
    }
  }

  // Invalidate permission cache
  await invalidateStaffPermissionCache(kv, id);

  const [updatedStaff] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  const newRoles = await db.select({ roleId: staffRoles.roleId }).from(staffRoles).where(eq(staffRoles.staffId, id));
  const newBranchIds = await loadStaffBranchIds(db, staffBranches, id);

  const auditNew = buildAuditPayload(updatedStaff, 'staff', {
    roleIds: newRoles.map((r) => r.roleId),
    branchIds: newBranchIds
  });

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'update',
    'staff',
    id,
    describeStaffUpdate(existing, updateData, caller?.id),
    caller?.id || null,
    caller?.email || existing.email,
    caller?.fullname || existing.fullname,
    auditOld,
    auditNew
  );

  return {
    status: 'success',
    message: 'Đã cập nhật nhân viên thành công'
  };
}

export async function deleteStaffImpl(
  db: any,
  tables: any,
  id: number,
  caller?: { id?: number; email?: string; fullname?: string; isSuperAdmin?: boolean; branchIds?: number[] }
) {
  const { staffs, staffBranches } = tables;

  // Check if staff exists
  const [existing] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy nhân viên' };
  }

  // Cannot delete super admin
  if (existing.isSuperAdmin) {
    return { status: 'error', message: 'Không xóa được tài khoản siêu quản trị' };
  }

  if (existing.deletedAt) {
    return { status: 'error', message: 'Nhân viên này đã bị xóa trước đó' };
  }

  if (caller?.id === id) {
    return { status: 'error', message: 'Bạn không tự xóa tài khoản của chính mình được' };
  }

  if (!caller?.isSuperAdmin) {
    const targetBranchIds = await loadStaffBranchIds(db, staffBranches, id);
    if (!canManageStaffTarget(caller || {}, existing, targetBranchIds, 'modify')) {
      return { status: 'error', code: 'forbidden', message: OUT_OF_SCOPE_MESSAGE };
    }
  }

  const deletionTimestamp = new Date().toISOString();

  // Soft delete by setting isActive to false and deleted_at
  await db
    .update(staffs)
    .set({ isActive: false, deletedAt: deletionTimestamp, deleted_by_staff_id: caller?.id })
    .where(eq(staffs.id, id));

  // A deleted staff member is signed out everywhere, so a restore does not bring an old session back
  await revokeStaffSessions(db, tables.staffTokens, id, 'deleted', deletionTimestamp);

  const auditOld = buildAuditPayload(existing, 'staff');
  const auditNew = buildAuditPayload(
    {
      ...existing,
      isActive: false,
      deletedAt: deletionTimestamp,
      deleted_by_staff_id: caller?.id
    },
    'staff'
  );

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'delete',
    'staff',
    id,
    `Xóa nhân viên: ${existing.fullname} (${existing.email})`,
    caller?.id || null,
    caller?.email || existing.email,
    caller?.fullname || existing.fullname,
    auditOld,
    auditNew
  );

  return {
    status: 'success',
    message: 'Đã xóa nhân viên thành công'
  };
}

/** Removes a staff member's links to roles that are deleted and returns those roles. Skipped without the tables. */
async function dropDeletedRoles(db: any, staffRoles: any, roles: any, staffId: number): Promise<Array<{ id: number; name: string }>> {
  if (!staffRoles || !roles) return [];
  const deletedRoles: Array<{ id: number; name: string }> = await db
    .select({ id: roles.id, name: roles.name })
    .from(staffRoles)
    .innerJoin(roles, eq(staffRoles.roleId, roles.id))
    .where(and(eq(staffRoles.staffId, staffId), isNotNull(roles.deleted_at)));
  if (deletedRoles.length === 0) return [];
  await db
    .delete(staffRoles)
    .where(and(eq(staffRoles.staffId, staffId), inArray(staffRoles.roleId, deletedRoles.map((role) => role.id))));
  return deletedRoles;
}

export async function restoreStaffImpl(
  db: any,
  tables: any,
  id: number,
  caller?: { id?: number; email?: string; fullname?: string; isSuperAdmin?: boolean; branchIds?: number[] }
) {
  const { staffs, staffBranches, staffRoles, roles } = tables;

  const [existing] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy nhân viên' };
  }

  // Only a staff member that is actually deleted can be restored
  if (!existing.deletedAt) {
    return { status: 'error', message: 'Nhân viên này chưa bị xóa' };
  }

  if (!caller?.isSuperAdmin) {
    const targetBranchIds = await loadStaffBranchIds(db, staffBranches, id);
    if (!canManageStaffTarget(caller || {}, existing, targetBranchIds, 'modify')) {
      return { status: 'error', code: 'forbidden', message: OUT_OF_SCOPE_MESSAGE };
    }
  }

  // Restore by setting isActive to true and deleted_at to null
  await db.update(staffs).set({ isActive: true, deletedAt: null }).where(eq(staffs.id, id));

  // Sessions left from a delete made before deletes revoked them do not come back either
  await revokeStaffSessions(db, tables.staffTokens, id, 'deleted', new Date().toISOString());

  // A deleted staff member keeps their roles, and a role they hold may be deleted meanwhile (deleteRoleImpl counts only
  // staff who are not deleted). The link to such a role is dropped here, so the restored account never gets the
  // permissions of a deleted role. Restoring the role later does not give it back: assign it again on the staff form.
  const droppedRoles = await dropDeletedRoles(db, staffRoles, roles, id);
  const droppedRolesText = droppedRoles.length > 0 ? `. Bỏ vai trò đã xóa: ${droppedRoles.map((role) => role.name).join(', ')}` : '';

  // When roles were dropped, the audit line shows the role list before and after
  let auditRolesOld: Record<string, any> | undefined;
  let auditRolesNew: Record<string, any> | undefined;
  if (droppedRoles.length > 0) {
    const keptRows = await db.select({ roleId: staffRoles.roleId }).from(staffRoles).where(eq(staffRoles.staffId, id));
    const keptRoleIds = keptRows.map((row: any) => row.roleId);
    auditRolesOld = { roleIds: [...keptRoleIds, ...droppedRoles.map((role) => role.id)] };
    auditRolesNew = { roleIds: keptRoleIds };
  }

  const auditOld = buildAuditPayload(existing, 'staff', auditRolesOld);
  const auditNew = buildAuditPayload({ ...existing, isActive: true, deletedAt: null }, 'staff', auditRolesNew);

  // Log audit action
  await logAuditAction(
    db,
    tables.auditLogs,
    'restore',
    'staff',
    id,
    `Khôi phục nhân viên: ${existing.fullname} (${existing.email})${droppedRolesText}`,
    caller?.id,
    caller?.email,
    caller?.fullname,
    auditOld,
    auditNew
  );

  return {
    status: 'success',
    message: 'Đã khôi phục nhân viên'
  };
}

export async function listDeletedStaffImpl(
  db: any,
  tables: any,
  // branchId: only staff of that branch (inside the caller's own branches, which still apply)
  options: { page?: number; pageSize?: number; search?: string; sort?: string; dir?: string; branchId?: number } = {},
  restrictToBranchIds: number[] | null = null
) {
  const { staffs, staffBranches, staffRoles, roles } = tables;
  const { page = 1, pageSize = 10, sort, dir } = options;
  const search = String(options.search || '').trim();

  const conditions = [];
  conditions.push(isNotNull(staffs.deletedAt));
  if (options.branchId) {
    conditions.push(
      inArray(staffs.id, db.select({ staffId: staffBranches.staffId }).from(staffBranches).where(eq(staffBranches.branchId, options.branchId)))
    );
  }

  // Same scope as the normal staff list: no Super Admins, only staff of the caller's branches (null = Super Admin)
  if (restrictToBranchIds && restrictToBranchIds.length === 0) {
    conditions.push(sql`1 = 0`);
  } else if (restrictToBranchIds) {
    conditions.push(eq(staffs.isSuperAdmin, false));
    conditions.push(
      inArray(
        staffs.id,
        db.select({ staffId: staffBranches.staffId }).from(staffBranches).where(inArray(staffBranches.branchId, restrictToBranchIds))
      )
    );
  }
  const match = await matchingIds(
    db,
    { from: staffs, id: staffs.id, text: [staffs.fullname], plain: [staffs.email, staffs.phone], where: and(...conditions) },
    search
  );
  const searchCondition = matchCondition(staffs.id, match);
  if (searchCondition) conditions.push(searchCondition);

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  // Self-join to get deleted_by staff info
  const staffsAlias = aliasedTable(staffs, 'deleted_by_staff');
  const query = db
    .select({
      id: staffs.id,
      email: staffs.email,
      fullname: staffs.fullname,
      phone: staffs.phone,
      // The names the "deleted staff" screen reads
      deleted_at: staffs.deletedAt,
      deleted_by_staff_name: staffsAlias.fullname
    })
    .from(staffs)
    .leftJoin(staffsAlias, eq(staffs.deleted_by_staff_id, staffsAlias.id))
    .where(whereClause)
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .orderBy(
      // The default order (latest deleted first) puts staff matching the text as typed first
      ...(sort !== 'name' && dir !== 'asc' ? idsRankOrder(staffs.id, match) : []),
      sort === 'name'
        ? dir === 'asc' ? asc(staffs.fullname) : desc(staffs.fullname)
        : dir === 'asc' ? asc(staffs.deletedAt) : desc(staffs.deletedAt),
      desc(staffs.id)
    );

  const rows = await query;

  // The role names of each staff member on the page, as one text ("Thu ngân, Quản lý")
  const roleNamesByStaff = new Map<number, string[]>();
  const staffIds = rows.map((row: any) => row.id);
  if (staffRoles && roles && staffIds.length > 0) {
    const roleRows = await db
      .select({ staffId: staffRoles.staffId, roleName: roles.name })
      .from(staffRoles)
      .innerJoin(roles, eq(staffRoles.roleId, roles.id))
      .where(inArray(staffRoles.staffId, staffIds));
    for (const roleRow of roleRows) {
      roleNamesByStaff.set(roleRow.staffId, [...(roleNamesByStaff.get(roleRow.staffId) || []), roleRow.roleName]);
    }
  }
  // roles: the stored names, so the screen shows each one translated; role: the same names as one text
  const items = rows.map((row: any) => ({
    ...row,
    roles: roleNamesByStaff.get(row.id) || [],
    role: (roleNamesByStaff.get(row.id) || []).join(', ') || null
  }));

  const [countResult] = await db.select({ count: count() }).from(staffs).where(whereClause);

  return {
    status: 'success',
    items,
    total: countResult?.count || 0,
    page,
    pageSize
  };
}

/**
 * Resets a staff member's password. Only the Super Admin may do this.
 * The new password is generated here and returned once, so the Super Admin sees it. The router also emails it to
 * the staff member. It is not written to any log. The staff member must change it at the next login, and every
 * session they have is revoked.
 */
export async function resetStaffPasswordImpl(
  db: any,
  tables: any,
  kv: any,
  id: number,
  caller?: { id?: number; email?: string; fullname?: string; isSuperAdmin?: boolean }
) {
  const { staffs, staffTokens } = tables;
  const now = new Date().toISOString();

  if (!caller?.isSuperAdmin) {
    return { status: 'error', code: 'forbidden', message: 'Chỉ siêu quản trị mới được đặt lại mật khẩu nhân viên' };
  }

  const [existing] = await db.select().from(staffs).where(eq(staffs.id, id)).limit(1);
  if (!existing) {
    return { status: 'error', message: 'Không tìm thấy nhân viên' };
  }

  if (existing.deletedAt) {
    return { status: 'error', message: 'Nhân viên đã bị xóa. Hãy khôi phục trước khi đặt lại mật khẩu.' };
  }

  if (caller.id === id) {
    return {
      status: 'error',
      message: 'Hãy dùng chức năng đổi mật khẩu trong Hồ sơ để đổi mật khẩu của chính bạn'
    };
  }

  const newPassword = generateStrongPassword();
  const hashedPassword = await hashPassword(newPassword);

  // Update password and force change on next login
  await db
    .update(staffs)
    .set({
      password: hashedPassword,
      forcePasswordChange: true,
      updatedAt: now
    })
    .where(eq(staffs.id, id));

  // Revoke all sessions
  await db
    .update(staffTokens)
    .set({ revokedAt: now, revokeReason: 'password_reset' })
    .where(and(eq(staffTokens.staffId, id), isNull(staffTokens.revokedAt)));

  // Invalidate permission cache
  await invalidateStaffPermissionCache(kv, id);

  const auditOld = buildAuditPayload(existing, 'staff');
  const auditNew = buildAuditPayload(
    {
      ...existing,
      forcePasswordChange: true,
      updatedAt: now
    },
    'staff'
  );

  // The audit entry names the Super Admin who did it, not the staff member who was reset
  await logAuditAction(
    db,
    tables.auditLogs,
    'reset_password',
    'staff',
    id,
    `Đặt lại mật khẩu nhân viên: ${existing.fullname} (${existing.email})`,
    caller.id || null,
    caller.email,
    caller.fullname,
    auditOld,
    auditNew
  );

  return {
    status: 'success',
    message: 'Đã đặt lại mật khẩu và gửi vào email nhân viên. Mật khẩu cũng chỉ hiển thị một lần tại đây, phòng khi thư chưa tới.',
    generated_password: newPassword
  };
}
