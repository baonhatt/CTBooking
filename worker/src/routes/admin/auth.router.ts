import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '../../../../shared/schema';
import { requireStaffAuth } from '../../middleware';
import { isLocal } from '../../utils';
import { getMailer } from './admin-helpers';
import { resolveOrderTokenSecret } from '../../../../server/lib/order-token';
import {
  LOCKED_MESSAGE,
  clearStaffLoginFailures,
  isStaffLoginLocked,
  recordStaffLoginFailure
} from '../../../../server/lib/login-throttle';

import {
  checkSuperAdminExists,
  setupSuperAdminImpl,
  seedRolesAndPermissionsImpl,
  planRoleSeedImpl
} from '../../../../server/routes/admin/setup';

import {
  staffLoginImpl,
  staffLogoutImpl,
  staffExtendSessionImpl,
  staffGetMeImpl,
  staffUpdateOwnProfileImpl,
  staffChangePasswordImpl,
  staffRequestPasswordChangeOTP,
  staffChangePasswordWithOTP,
  staffForceChangePasswordImpl
} from '../../../../server/routes/admin/staff-auth';

type Variables = {
  staffId?: number;
  staffEmail?: string;
  staffFullname?: string;
  isSuperAdmin?: boolean;
  staffPermissions?: Array<{ module: string; action: string }>;
  staffBranchIds?: number[];
};

const authRouter = new Hono<{ Bindings: any; Variables: Variables }>();

// Check setup

authRouter.get('/api/admin/setup/super-admin', async (c) => {
  try {
    const db = drizzle(c.env.cinema_db, { schema });

    const exists = await checkSuperAdminExists(db, { staffs: schema.staffs });

    return c.json({ exists });
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Create super admin
authRouter.post('/api/admin/setup/super-admin', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const env = {
      SUPER_ADMIN_EMAIL: c.env.SUPER_ADMIN_EMAIL,

      SUPER_ADMIN_PASSWORD: c.env.SUPER_ADMIN_PASSWORD,

      SUPER_ADMIN_FULLNAME: c.env.SUPER_ADMIN_FULLNAME
    };

    const r = await setupSuperAdminImpl(
      db,
      {
        staffs: schema.staffs,
        permissions: schema.permissions,
        roles: schema.roles,
        rolePermissions: schema.rolePermissions
      },
      body,
      env
    );

    if (r.status === 'error') return c.json(r, 409);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// ===== DEFAULT ROLES ("Khởi tạo vai trò mặc định", Super Admin only) =====
const SEED_ROLES_SUPER_ADMIN_ONLY = 'Chỉ siêu quản trị làm được việc này';
const seedTables = () => ({
  permissions: schema.permissions,
  roles: schema.roles,
  rolePermissions: schema.rolePermissions,
  auditLogs: schema.auditLogs
});

// What the seed would change for each default role (permissions added / taken away). Writes nothing.
authRouter.get('/api/admin/setup/seed-roles/preview', requireStaffAuth, async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SEED_ROLES_SUPER_ADMIN_ONLY }, 403);
  try {
    const db = drizzle(c.env.cinema_db, { schema });
    return c.json({ status: 'success', plan: await planRoleSeedImpl(db, seedTables()) });
  } catch (err: any) {
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// Runs the seed once the Super Admin confirmed the preview: body { confirm: true, version } where version is the one
// the preview answered. The database changed since (another tab, another admin) -> 409, the screen shows the preview again.
authRouter.post('/api/admin/setup/seed-roles', requireStaffAuth, async (c) => {
  if (!c.get('isSuperAdmin')) return c.json({ status: 'error', message: SEED_ROLES_SUPER_ADMIN_ONLY }, 403);
  try {
    const body: any = await c.req.json().catch(() => ({}));
    if (body?.confirm !== true || typeof body?.version !== 'string' || !body.version) {
      return c.json({ status: 'error', message: 'Hãy xem danh sách thay đổi và xác nhận trước khi khởi tạo' }, 400);
    }
    const db = drizzle(c.env.cinema_db, { schema });
    const r = await seedRolesAndPermissionsImpl(
      db,
      seedTables(),
      { id: c.get('staffId'), email: c.get('staffEmail'), fullname: c.get('staffFullname') },
      { expectedVersion: body.version }
    );
    return c.json(r);
  } catch (err: any) {
    if (err?.statusCode === 409) {
      return c.json({ status: 'error', code: 'stale_preview', message: String(err.message), plan: err.plan }, 409);
    }
    return c.json({ status: 'error', message: 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.' }, 500);
  }
});

// Login
authRouter.post('/api/admin/auth/login', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));

    // --- TURNSTILE VALIDATION BLOCK BẮT ĐẦU ---
    const turnstileToken = (body as any).turnstileToken;
    const clientIp = c.req.header('CF-Connecting-IP') || '127.0.0.1';

    // On localhost the check is skipped, as the customer routes do (verifyTurnstile). A real host is never localhost.
    if (!isLocal(c.req.url)) {
      if (typeof turnstileToken !== 'string' || turnstileToken.length === 0) {
        return c.json({ status: 'error', message: 'Chưa hoàn tất bước kiểm tra bảo mật, vui lòng thử lại.' }, 403);
      }
      try {
        const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            secret: String(c.env.TURNSTILE_SECRET || ''),
            response: turnstileToken,
            remoteip: clientIp
          })
        });
        if (!r.ok) throw new Error(`Turnstile error ${r.status}`);
        const result: any = await r.json();
        if (!result.success || result.action !== 'admin_login') {
          return c.json(
            { status: 'error', message: 'Bước kiểm tra bảo mật chưa thành công, vui lòng thử lại.' },
            403
          );
        }
      } catch (err) {
        return c.json({ status: 'error', message: 'Hệ thống đang bận, vui lòng thử lại sau ít phút.' }, 500);
      }
    }
    // --- TURNSTILE VALIDATION BLOCK KẾT THÚC ---

    const db = drizzle(c.env.cinema_db, { schema });

    // Too many wrong passwords from this email and IP, or from this IP overall: refuse before checking credentials
    const loginEmail = (body as any).email;
    if (await isStaffLoginLocked(c.env.SETTINGS_KV, loginEmail, clientIp)) {
      return c.json({ status: 'error', message: LOCKED_MESSAGE }, 400);
    }

    const r = await staffLoginImpl(
      db,
      {
        staffs: schema.staffs,
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs,
        staffRoles: schema.staffRoles,
        staffBranches: schema.staffBranches,
        roles: schema.roles,
        rolePermissions: schema.rolePermissions,
        permissions: schema.permissions,
        email_logs: schema.email_logs
      },
      c.env.SETTINGS_KV,
      body,
      resolveOrderTokenSecret(c.env, c.req.url),
      // the login OTP is emailed (2FA on for staff who are not Super Admin)
      getMailer(c),
      c.executionCtx
    );

    if (r.status === 'error') {
      if ((r as any).code === 'invalid_credentials') {
        await recordStaffLoginFailure(c.env.SETTINGS_KV, loginEmail, clientIp);
      }
      return c.json(r, 400);
    }

    // Password was correct: forget earlier failures for this email and IP
    await clearStaffLoginFailures(c.env.SETTINGS_KV, loginEmail, clientIp);

    // Bỏ qua tạo session cookie nếu yêu cầu OTP
    if (r.status === 'require_otp') {
      return c.json(r);
    }

    // Set cookie
    c.header('Set-Cookie', `staff_session=${r.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

authRouter.post('/api/admin/auth/verify-login-otp', async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    if (!body.otpChallenge || !body.otp) {
      return c.json({ status: 'error', message: 'Thiếu thông tin xác thực' }, 400);
    }

    // Ensure IP matching if strict security is required?
    // Here we just verify OTP code against the database.
    const db = drizzle(c.env.cinema_db, { schema });
    
    // Import manually since we don't pollute top level imports if possible (or reuse existing)
    const { staffVerifyLoginOtpImpl } = await import('../../../../server/routes/admin/staff-auth');
    
    // Call implementation
    const r = await staffVerifyLoginOtpImpl(
      db,
      {
        staffs: schema.staffs,
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs,
        staffRoles: schema.staffRoles,
        staffBranches: schema.staffBranches,
        roles: schema.roles,
        rolePermissions: schema.rolePermissions,
        permissions: schema.permissions
      },
      c.env.SETTINGS_KV,
      { otpChallenge: String(body.otpChallenge), otp: String(body.otp) },
      resolveOrderTokenSecret(c.env, c.req.url)
    );

    if (r.status === 'error') return c.json(r, 400);

    // Important: set the session cookie finally when 2FA is successful
    c.header('Set-Cookie', `staff_session=${r.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);
    
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Logout
authRouter.post('/api/admin/auth/logout', requireStaffAuth, async (c) => {
  try {
    const token =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    if (!token) return c.json({ status: 'error', message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' }, 401);

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffLogoutImpl(db, { staffTokens: schema.staffTokens }, token);

    // Clear cookie

    c.header('Set-Cookie', 'staff_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Extend Session
authRouter.post('/api/admin/auth/extend-session', requireStaffAuth, async (c) => {
  try {
    const token =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    if (!token) return c.json({ status: 'error', message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.' }, 401);

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffExtendSessionImpl(
      db,
      {
        staffTokens: schema.staffTokens,
        staffs: schema.staffs
      },
      token
    );

    if (r.status === 'error') return c.json(r, 400);

    // Refresh cookie expiry

    c.header('Set-Cookie', `staff_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Get Me
authRouter.get('/api/admin/auth/me', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffGetMeImpl(
      db,
      {
        staffs: schema.staffs,
        staffRoles: schema.staffRoles,
        staffBranches: schema.staffBranches,
        roles: schema.roles,
        rolePermissions: schema.rolePermissions,
        permissions: schema.permissions,
        // Without it the branch names on the profile page were always empty
        branches: schema.branches
      },
      c.env.SETTINGS_KV,
      staffId
    );

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

authRouter.post('/api/admin/auth/change-password', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');
    // The session making the change stays signed in; the staff member's other sessions are revoked
    const currentSessionToken =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffChangePasswordImpl(
      db,
      {
        staffs: schema.staffs,
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs,
        staffRoles: schema.staffRoles,
        staffBranches: schema.staffBranches,
        roles: schema.roles,
        rolePermissions: schema.rolePermissions,
        permissions: schema.permissions
      },
      c.env.SETTINGS_KV,
      staffId,
      body,
      currentSessionToken
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

authRouter.post('/api/admin/auth/force-change-password', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffForceChangePasswordImpl(
      db,
      {
        staffs: schema.staffs,
        staffTokens: schema.staffTokens,
        auditLogs: schema.auditLogs
      },
      c.env.SETTINGS_KV,
      staffId,
      body
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/auth/request-password-change-otp - Request OTP for password change

authRouter.post('/api/admin/auth/request-password-change-otp', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffRequestPasswordChangeOTP(
      db,
      { staffs: schema.staffs, staffTokens: schema.staffTokens, email_logs: schema.email_logs },
      staffId,
      body,
      getMailer(c),
      c.executionCtx,
      c.env.SETTINGS_KV
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// PATCH /api/admin/auth/me - the signed-in staff member edits their own name and phone (no staff.* permission needed)
authRouter.patch('/api/admin/auth/me', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');
    const body = await c.req.json().catch(() => ({}));
    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffUpdateOwnProfileImpl(db, { staffs: schema.staffs, auditLogs: schema.auditLogs }, staffId, body);

    if (r.status === 'error') return c.json(r, 400);
    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// POST /api/admin/auth/change-password-with-otp - Change password with OTP verification

authRouter.post('/api/admin/auth/change-password-with-otp', requireStaffAuth, async (c) => {
  try {
    const staffId = c.get('staffId');
    // The session making the change stays signed in; the staff member's other sessions are revoked
    const currentSessionToken =
      c.req.header('cookie')?.match(/staff_session=([^;]+)/)?.[1] ||
      c.req.header('Authorization')?.replace('Bearer ', '');

    const body = await c.req.json().catch(() => ({}));

    const db = drizzle(c.env.cinema_db, { schema });

    const r = await staffChangePasswordWithOTP(
      db,
      { staffs: schema.staffs, staffTokens: schema.staffTokens, auditLogs: schema.auditLogs },
      c.env.SETTINGS_KV,
      staffId,
      body,
      currentSessionToken
    );

    if (r.status === 'error') return c.json(r, 400);

    return c.json(r);
  } catch (err: any) {
    return c.json({ status: 'error', message: String(err?.message || 'Máy chủ đang gặp lỗi, vui lòng thử lại sau.') }, 500);
  }
});

// Staff forgot-password and reset-password-by-token are switched off.
// Staff emails are placeholders, so no reset link can be delivered. A Super Admin resets
// a staff password from the staff screen instead (POST /api/admin/staff/:id/reset-password).
authRouter.post('/api/admin/auth/forgot-password', (c) => {
  return c.json({ status: 'error', message: 'Không tìm thấy chức năng này' }, 404);
});

authRouter.post('/api/admin/auth/reset-password', (c) => {
  return c.json({ status: 'error', message: 'Không tìm thấy chức năng này' }, 404);
});

// ── Helper ──────────────────────────────────────────────────────────────────

// ===== DEPRECATED ADMIN LOGIN ===============================
// ============================================================
authRouter.post('/api/admin/login', (c) => {
  return c.json(
    {
      status: 'error',
      message: 'Endpoint này đã bị xóa. Vui lòng dùng /api/admin/auth/login'
    },
    410
  );
});

// ============================================================

export default authRouter;
