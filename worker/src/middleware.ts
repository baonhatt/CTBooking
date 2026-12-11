import { Context, Next } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import { validateSessionTokenImpl, ACCOUNT_LOCKED_MESSAGE } from '../../server/routes/user/auth';
import { loadStaffPermissions } from '../../server/lib/staff-auth';
import { eq, and, isNull, gt } from 'drizzle-orm';
import * as schema from '../../shared/schema';

/**
 * Middleware requireAuth - Check session token
 * Sử dụng cho các routes cần login (client và admin)
 */
export async function requireAuth(c: Context, next: any) {
  try {
    const token =
      c.req.header('cookie')?.match(/session_token=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return c.json({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const db = drizzle(c.env.cinema_db, { schema });

    const validation = await validateSessionTokenImpl(db, { tokens: schema.tokens }, token);

    if (!validation.valid) {
      // 401 keeps the client's "session ended" handling; the message tells a locked customer why
      return c.json({ status: 'error', message: validation.locked ? ACCOUNT_LOCKED_MESSAGE : 'Unauthorized' }, 401);
    }

    c.set('userId', validation.userId);
    c.set('accountId', validation.accountId);

    await next();
  } catch (error) {
    return c.json({ status: 'error', message: 'Internal server error' }, 500);
  }
}

/**
 * Admin routes that can be called without a staff session.
 * Every other /api/admin route, including the rest of /api/admin/auth/*, needs a valid staff token.
 */
export const PUBLIC_ADMIN_PATHS = [
  '/api/admin/setup/super-admin',
  '/api/admin/login',
  '/api/admin/auth/login',
  '/api/admin/auth/verify-login-otp',
  '/api/admin/auth/forgot-password',
  '/api/admin/auth/reset-password'
];

export function isPublicAdminPath(pathname: string): boolean {
  return PUBLIC_ADMIN_PATHS.includes(pathname);
}

/**
 * The only admin routes a staff member who must change their password may call: read the session (the admin app asks
 * /me before showing anything), keep it alive, sign out, and the forced change itself (the screen in AdminGate.tsx).
 */
// What a staff member signed in with a temporary password may still call, by path and method. /me is read-only
// here: editing the profile (PATCH /me) waits until the password is changed.
export const FORCE_PASSWORD_CHANGE_ALLOWED: Record<string, string[] | 'any'> = {
  '/api/admin/auth/me': ['GET', 'HEAD'],
  '/api/admin/auth/extend-session': 'any',
  '/api/admin/auth/logout': 'any',
  '/api/admin/auth/force-change-password': 'any'
};

export function allowedDuringForcedPasswordChange(method: string, path: string): boolean {
  const allowed = FORCE_PASSWORD_CHANGE_ALLOWED[path];
  return allowed === 'any' || (Array.isArray(allowed) && allowed.includes(method.toUpperCase()));
}

export const FORCE_PASSWORD_CHANGE_MESSAGE = 'Vui lòng đổi mật khẩu trước khi tiếp tục';

/**
 * Middleware requireStaffAuth - Check staff session token
 * Sử dụng cho các admin routes cần staff authentication
 */
export async function requireStaffAuth(c: Context, next: Next) {
  // Only the routes listed in PUBLIC_ADMIN_PATHS skip authentication.
  // The other /api/admin/auth/* routes (me, logout, change-password...) read the staff id set below.
  if (isPublicAdminPath(c.req.path)) {
    return await next();
  }

  try {
    const token =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    if (!token) {
      return c.json({ status: 'error', message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' }, 401);
    }

    const db = drizzle(c.env.cinema_db, { schema });
    const { staffTokens, staffs } = schema;

    const now = new Date().toISOString();

    // Validate token: not revoked, not expired, staff is active
    const [tokenRecord] = await db
      .select({
        token: staffTokens.token,
        staffId: staffTokens.staffId,
        staff: {
          id: staffs.id,
          email: staffs.email,
          fullname: staffs.fullname,
          isSuperAdmin: staffs.isSuperAdmin,
          isActive: staffs.isActive,
          forcePasswordChange: staffs.forcePasswordChange
        }
      })
      .from(staffTokens)
      .innerJoin(staffs, eq(staffTokens.staffId, staffs.id))
      .where(
        and(
          eq(staffTokens.token, token),
          // Only a session token signs a staff member in. OTP codes and reset links live in the same table.
          eq(staffTokens.type, 'session'),
          isNull(staffTokens.revokedAt),
          gt(staffTokens.expiredAt, now),
          eq(staffs.isActive, true)
        )
      )
      .limit(1);

    if (!tokenRecord) {
      return c.json({ status: 'error', message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' }, 401);
    }

    // Signed in with a temporary password (new account or reset): nothing but the forced change until it is done.
    // The admin app shows only the change screen, but the API must refuse the rest itself.
    if (tokenRecord.staff.forcePasswordChange && !allowedDuringForcedPasswordChange(c.req.method, c.req.path)) {
      return c.json({ status: 'error', code: 'force_password_change', message: FORCE_PASSWORD_CHANGE_MESSAGE }, 403);
    }

    // Load permissions and branch assignments
    const { permissions, branchIds, isSuperAdmin } = await loadStaffPermissions(
      db,
      schema,
      tokenRecord.staff.id
    );

    // A staff member with no branch sees no branch data at all (an empty list never means "all branches").
    // Only their own account routes stay open (me, logout, change password...), so they can still sign out.
    if (!isSuperAdmin && (!Array.isArray(branchIds) || branchIds.length === 0) && !c.req.path.startsWith('/api/admin/auth/')) {
      return c.json(
        { status: 'error', code: 'no_branch', message: 'Tài khoản chưa được gán chi nhánh. Hãy nhờ quản lý hoặc siêu quản trị gán chi nhánh.' },
        403
      );
    }

    // Set context values
    c.set('staffId', tokenRecord.staff.id);
    c.set('staffEmail', tokenRecord.staff.email);
    c.set('staffFullname', tokenRecord.staff.fullname);
    c.set('isSuperAdmin', isSuperAdmin);
    c.set('staffPermissions', permissions);
    c.set('staffBranchIds', branchIds);

    await next();
  } catch (error) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
}

/**
 * For public routes that show more to staff (inactive packages, hidden movies...): true when the request carries a
 * valid staff session (same check as requireStaffAuth, without refusing anyone).
 */
export async function hasStaffSession(c: Context): Promise<boolean> {
  try {
    const token =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] || c.req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return false;
    const db = drizzle(c.env.cinema_db, { schema });
    const { staffTokens, staffs } = schema;
    const rows = await db
      .select({ staffId: staffTokens.staffId })
      .from(staffTokens)
      .innerJoin(staffs, eq(staffTokens.staffId, staffs.id))
      .where(
        and(
          eq(staffTokens.token, token),
          eq(staffTokens.type, 'session'),
          isNull(staffTokens.revokedAt),
          gt(staffTokens.expiredAt, new Date().toISOString()),
          eq(staffs.isActive, true)
        )
      )
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Middleware requirePermission - Check specific permission
 * Factory function that returns middleware
 */
export function requirePermission(module: string, action: string) {
  return async (c: Context, next: Next) => {
    const isSuperAdmin = c.get('isSuperAdmin');
    const permissions = c.get('staffPermissions') || [];

    // Super admin bypasses all permission checks
    if (isSuperAdmin) {
      await next();
      return;
    }

    // Check if staff has the required permission
    const hasPermission = permissions.some(
      (p: { module: string; action: string }) => p.module === module && p.action === action
    );

    if (!hasPermission) {
      return c.json({ status: 'error', message: 'Không có quyền thực hiện thao tác này' }, 403);
    }

    await next();
  };
}

/** Whether the signed-in staff member holds module:action (the Super Admin holds everything) */
export function staffHasPermission(c: Context, module: string, action: string): boolean {
  if (c.get('isSuperAdmin')) return true;
  const permissions: Array<{ module: string; action: string }> = c.get('staffPermissions') || [];
  return permissions.some((permission) => permission.module === module && permission.action === action);
}

/** Lets the request through when the staff member holds any one of the given "module:action" permissions */
export function requireAnyPermission(...keys: string[]) {
  return async (c: Context, next: Next) => {
    const allowed = keys.some((key) => {
      const [module, action] = key.split(':');
      return staffHasPermission(c, module, action);
    });
    if (!allowed) return c.json({ status: 'error', message: 'Không có quyền thực hiện thao tác này' }, 403);
    await next();
  };
}

/**
 * Turning an item on or off is its own right (toggle_status). The edit forms always send is_active, so without that
 * right the field is dropped from an edit and the item keeps its current state.
 */
export function dropStatusWithoutToggleRight(c: Context, module: string, body: any): any {
  if (!body || typeof body !== 'object' || staffHasPermission(c, module, 'toggle_status')) return body;
  const { is_active: _ignored, ...rest } = body;
  return rest;
}



