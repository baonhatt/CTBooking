import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarClock, KeyRound, LogIn, Mail, Pencil, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/admin/common/PageHeader';
import { notify } from '@/components/admin/common/notify';
import { ADMIN_BTN_OUTLINE, ADMIN_BTN_PRIMARY, ADMIN_CARD, ADMIN_INPUT } from '@/components/admin/common/adminTokens';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { OtpBoxes } from '@/components/admin/common/OtpBoxes';
import { Skeleton } from '@/components/ui/skeleton';
import AdminLayout from '@/admin/layouts/AdminLayout';
import { useStaffStore } from '@/store/staffStore';
import { requestStaffPasswordChangeOTP, changeStaffPasswordWithOTP } from '@/lib/api/admin';
import { request } from '@/lib/api/http';
import { formatVnDateTime } from '@/lib/format';
import { roleDisplayName } from './roleConstants';
import { EditProfileDialog } from '@/components/admin/profile/EditProfileDialog';

// ==== PAGE PARTS ====

/** The round badge with the staff member's initial (the last word of a Vietnamese name, as the top bar does) */
function profileInitial(fullname: string, email: string) {
  const words = fullname.trim().split(/\s+/).filter(Boolean);
  const source = words.length > 0 ? words[words.length - 1] : email;
  return (source.charAt(0) || '?').toUpperCase();
}

/** A titled white card with an icon */
function ProfileSection({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${ADMIN_CARD} p-5`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-slate-500">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">{icon}</span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One line of a section: icon, label, value */
function ProfileRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 border-t border-slate-100 py-3 first:border-t-0 first:pt-0 last:pb-0">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-400">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <div className="mt-0.5 break-words text-sm font-semibold text-slate-800">{children}</div>
      </div>
    </div>
  );
}

/** Roles or branches as chips */
function ProfileChips({ items, tone }: { items: string[]; tone: 'blue' | 'slate' }) {
  const toneClass = tone === 'blue' ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-50 text-slate-700';
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <span key={item} className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-semibold ${toneClass}`}>
          {item}
        </span>
      ))}
    </div>
  );
}

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const { staff, clearStaff, updateStaffProfile } = useStaffStore();
  const navigate = useNavigate();

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };
  // The role names come from the server (the stored session only knows whether the user is a super admin)
  const { data: meData, isPending: meLoading } = useQuery({
    queryKey: ['staff-me'],
    queryFn: () =>
      request<{
        roleNames?: string[];
        branchNames?: string[];
        staff?: {
          fullname?: string;
          email?: string;
          phone?: string | null;
          createdAt?: string;
          lastLoginAt?: string | null;
        };
        otp?: { length?: number; expiryMinutes?: number; resendCooldownSeconds?: number };
      }>('/api/admin/auth/me')
  });
  // The three default roles are stored as staff / manager / admin: show them as the Roles screen does
  const roleNames = (meData?.roleNames || []).map(roleDisplayName);
  const lastLoginAt = meData?.staff?.lastLoginAt || staff?.lastLoginAt;
  const branchNames = meData?.branchNames || [];
  // Name / email / phone come fresh from the server; the stored sign-in copy only fills in while it loads
  const profile = {
    fullname: meData?.staff?.fullname ?? staff?.fullname ?? '',
    email: meData?.staff?.email ?? staff?.email ?? '',
    phone: meData?.staff ? (meData.staff.phone ?? null) : (staff?.phone ?? null)
  };
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);

  // Keep the stored copy (the name in the top bar) in line with the server
  useEffect(() => {
    if (meData?.staff?.fullname) {
      updateStaffProfile({ fullname: meData.staff.fullname, email: meData.staff.email, phone: meData.staff.phone });
    }
  }, [meData?.staff?.fullname, meData?.staff?.email, meData?.staff?.phone, updateStaffProfile]);
  const NOT_UPDATED = 'Chưa cập nhật';
  // The role line under the name: the super admin, else the roles (default "Nhân viên")
  const roleText = staff?.isSuperAdmin ? 'Siêu quản trị' : roleNames.length > 0 ? roleNames.join(', ') : 'Nhân viên';
  // While the server reply is pending, values it would change show a placeholder instead of a default
  const valueSkeleton = <Skeleton className="mt-1 h-5 w-40" />;
  // Staff OTP settings from the server (4-8 digits, default 6; wait between two sends, default 30 seconds)
  const otpLength = Math.min(8, Math.max(4, meData?.otp?.length || 6));
  const resendCooldownSeconds = meData?.otp?.resendCooldownSeconds || 30;
  const otpExpiryMinutes = meData?.otp?.expiryMinutes || 5;

  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(() => Array(6).fill(''));
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [otpSent, setOtpSent] = useState(false);
  const otp = otpDigits.join('');
  const otpComplete = otp.length === otpLength;

  // Empties the form; the resend countdown keeps running, since the server refuses a code sent too soon anyway
  const resetPasswordForm = () => {
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setOtpDigits(Array(otpLength).fill(''));
    setOtpSent(false);
  };

  const closePasswordDialog = () => {
    setPasswordDialogOpen(false);
    resetPasswordForm();
  };

  // The boxes follow the OTP length from the settings
  useEffect(() => {
    setOtpDigits(Array(otpLength).fill(''));
  }, [otpLength]);

  // Counts down until the code can be sent again
  useEffect(() => {
    if (resendSecondsLeft <= 0) return;
    const timer = setTimeout(() => setResendSecondsLeft((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendSecondsLeft]);

  // "Gửi OTP": the server checks the old password, then emails the code to the staff member
  const requestOTPMutation = useMutation({
    mutationFn: requestStaffPasswordChangeOTP,
    onSuccess: (data: any) => {
      if (data.status === 'success') {
        notify.success(data.message);
        setOtpSent(true);
        setResendSecondsLeft(resendCooldownSeconds);
      } else {
        notify.error(data.message);
      }
    },
    onError: (error: any) => {
      notify.error(error.message || 'Không gửi được OTP');
    }
  });

  // "Đổi mật khẩu": the server keeps this session and signs out the staff member's other devices
  const changePasswordMutation = useMutation({
    mutationFn: changeStaffPasswordWithOTP,
    onSuccess: (data: any) => {
      if (data.status === 'success') {
        notify.success(data.message);
        setResendSecondsLeft(0);
        closePasswordDialog();
      } else {
        notify.error(data.message);
      }
    },
    onError: (error: any) => {
      notify.error(error.message || 'Không đổi được mật khẩu');
    }
  });

  const handleRequestOTP = () => {
    if (!oldPassword) {
      notify.error('Vui lòng nhập mật khẩu cũ');
      return;
    }
    requestOTPMutation.mutate({ oldPassword });
  };

  const handleChangePassword = () => {
    if (!oldPassword || !newPassword || !confirmPassword || !otpComplete) {
      notify.error('Vui lòng điền đầy đủ thông tin');
      return;
    }

    if (newPassword !== confirmPassword) {
      notify.error('Mật khẩu mới không khớp');
      return;
    }

    if (newPassword.length < 12 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      notify.error('Mật khẩu mới phải có ít nhất 12 ký tự, gồm cả chữ và số');
      return;
    }

    if (newPassword === oldPassword) {
      notify.error('Mật khẩu mới phải khác mật khẩu cũ');
      return;
    }

    changePasswordMutation.mutate({ oldPassword, newPassword, otp });
  };

  const formFilled = Boolean(oldPassword && newPassword && confirmPassword && otpComplete);
  // Something typed and not saved: closing the dialog asks first
  const formDirty = Boolean(oldPassword || newPassword || confirmPassword || otp);
  const sendOtpLabel = requestOTPMutation.isPending
    ? 'Đang gửi...'
    : resendSecondsLeft > 0
      ? `Gửi lại sau ${resendSecondsLeft}s`
      : 'Gửi OTP';

  if (!staff) {
    return (
      <AdminLayout active="profile" setActive={() => {}} adminEmailState={staff?.email || ''} handleLogout={handleLogout}>
        <div className="p-6">
          <Skeleton className="h-8 w-48 mb-4" />
          <Skeleton className="h-64 w-full" />
        </div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout active="profile" setActive={() => {}} adminEmailState={staff?.email || ''} handleLogout={handleLogout}>
      <div className="mx-auto max-w-5xl space-y-5">
        <PageHeader title="Hồ sơ cá nhân" description="Thông tin tài khoản quản trị của bạn" />

        {/* ==== WHO: the badge, the name, the email and the role, with the two actions ==== */}
        <section className={`${ADMIN_CARD} p-5`}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br sm:h-16 sm:w-16 from-blue-600 to-indigo-600 text-2xl font-bold text-white shadow-sm">
                {profileInitial(profile.fullname, profile.email)}
              </div>
              <div className="min-w-0">
                {meLoading && !profile.fullname ? (
                  <Skeleton className="h-7 w-48" />
                ) : (
                  <h2 className="break-words text-lg font-bold leading-snug text-slate-900 sm:truncate sm:text-xl">{profile.fullname || NOT_UPDATED}</h2>
                )}
                <p className="truncate text-sm text-slate-500">{profile.email}</p>
                <div className="mt-2">
                  {meLoading && !staff.isSuperAdmin ? (
                    <Skeleton className="h-6 w-28" />
                  ) : (
                    <ProfileChips items={[roleText]} tone="blue" />
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <Button type="button" variant="outline" onClick={() => setProfileDialogOpen(true)} className={`${ADMIN_BTN_OUTLINE} px-3 sm:px-4`}>
                <Pencil className="mr-1.5 h-4 w-4" />
                Sửa thông tin
              </Button>
              <Button type="button" onClick={() => setPasswordDialogOpen(true)} className={`${ADMIN_BTN_PRIMARY} px-3 sm:px-4`}>
                <KeyRound className="mr-1.5 h-4 w-4" />
                Đổi mật khẩu
              </Button>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          {/* ==== CONTACT ==== */}
          <ProfileSection icon={<UserRound className="h-4 w-4" />} title="Thông tin cá nhân">
            <ProfileRow icon={<UserRound className="h-4 w-4" />} label="Họ và tên">
              {meLoading && !profile.fullname ? valueSkeleton : profile.fullname || NOT_UPDATED}
            </ProfileRow>
            <ProfileRow icon={<Mail className="h-4 w-4" />} label="Email đăng nhập">
              {meLoading && !profile.email ? valueSkeleton : profile.email}
            </ProfileRow>
            <ProfileRow icon={<Phone className="h-4 w-4" />} label="Số điện thoại">
              {meLoading ? valueSkeleton : profile.phone || <span className="font-medium text-slate-400">{NOT_UPDATED}</span>}
            </ProfileRow>
          </ProfileSection>

          {/* ==== RIGHTS: role and branches ==== */}
          <ProfileSection icon={<ShieldCheck className="h-4 w-4" />} title="Quyền và chi nhánh">
            <ProfileRow icon={<ShieldCheck className="h-4 w-4" />} label="Vai trò">
              {meLoading && !staff.isSuperAdmin ? (
                valueSkeleton
              ) : (
                <ProfileChips items={staff.isSuperAdmin || roleNames.length === 0 ? [roleText] : roleNames} tone="blue" />
              )}
            </ProfileRow>
            <ProfileRow icon={<Building2 className="h-4 w-4" />} label="Chi nhánh phụ trách">
              {meLoading && !staff.isSuperAdmin ? (
                valueSkeleton
              ) : staff.isSuperAdmin ? (
                <ProfileChips items={['Tất cả chi nhánh']} tone="slate" />
              ) : branchNames.length > 0 ? (
                <ProfileChips items={branchNames} tone="slate" />
              ) : (
                <span className="font-medium text-slate-400">{NOT_UPDATED}</span>
              )}
            </ProfileRow>
          </ProfileSection>
        </div>

        {/* ==== ACCOUNT AND SECURITY ==== */}
        <ProfileSection icon={<KeyRound className="h-4 w-4" />} title="Tài khoản và bảo mật">
          <div className="grid gap-x-6 sm:grid-cols-3 sm:[&>div]:border-t-0 sm:[&>div]:py-0">
            <ProfileRow icon={<CalendarClock className="h-4 w-4" />} label="Ngày tạo tài khoản">
              {meLoading ? valueSkeleton : meData?.staff?.createdAt ? formatVnDateTime(meData.staff.createdAt) : NOT_UPDATED}
            </ProfileRow>
            <ProfileRow icon={<LogIn className="h-4 w-4" />} label="Lần đăng nhập cuối">
              {meLoading ? valueSkeleton : lastLoginAt ? formatVnDateTime(lastLoginAt) : NOT_UPDATED}
            </ProfileRow>
            <ProfileRow icon={<KeyRound className="h-4 w-4" />} label="Mật khẩu">
              <span className="font-medium text-slate-600">Đổi mật khẩu cần mã OTP gửi về email</span>
            </ProfileRow>
          </div>
        </ProfileSection>
      </div>

      <AdminDialog
        open={passwordDialogOpen}
        onClose={closePasswordDialog}
        size="sm"
        mode="form"
        dirty={formDirty}
        busy={changePasswordMutation.isPending}
        // The OTP length and expiry come from the server: wait for them (and for the boxes to follow the length)
        loading={meLoading || otpDigits.length !== otpLength}
        loadingFields={4}
        title="Đổi mật khẩu"
        footer={
          <AdminDialogFooter
            onCancel={closePasswordDialog}
            onSubmit={handleChangePassword}
            submitText="Đổi mật khẩu"
            busy={changePasswordMutation.isPending}
            submitDisabled={!formFilled}
          />
        }
      >
        <form
          id="change-password-form"
          onSubmit={(e) => {
            e.preventDefault();
            handleChangePassword();
          }}
          className="space-y-4"
          autoComplete="off"
        >
          <div>
            <Label htmlFor="oldPassword">Mật khẩu cũ *</Label>
            {/* new-password, not current-password: the browser must not fill the saved password by itself, the staff
                member types it (no hidden username field either, it is what made the browser fill this box) */}
            <Input
              id="oldPassword"
              name="oldPassword"
              type="password"
              autoComplete="new-password"
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="Nhập mật khẩu cũ"
              className={ADMIN_INPUT}
            />
          </div>

          <div>
            <Label htmlFor="newPassword">Mật khẩu mới *</Label>
            <Input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nhập mật khẩu mới"
              className={ADMIN_INPUT}
            />
            <p className="text-xs text-slate-500 mt-1">Ít nhất 12 ký tự, gồm cả chữ và số.</p>
          </div>

          <div>
            <Label htmlFor="confirmPassword">Xác nhận mật khẩu mới *</Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              className={ADMIN_INPUT}
            />
          </div>

          <div>
            <Label htmlFor="otp-box-0">Mã OTP *</Label>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <OtpBoxes
                digits={otpDigits}
                onChange={setOtpDigits}
                disabled={changePasswordMutation.isPending}
                firstBoxId="otp-box-0"
              />
              <Button
                type="button"
                variant="outline"
                onClick={handleRequestOTP}
                disabled={requestOTPMutation.isPending || resendSecondsLeft > 0}
                className={ADMIN_BTN_OUTLINE}
              >
                {sendOtpLabel}
              </Button>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {otpSent
                ? `Đã gửi mã OTP tới email của bạn. Mã có hiệu lực trong ${otpExpiryMinutes} phút.`
                : 'Bấm "Gửi OTP" để nhận mã qua email.'}
            </p>
          </div>
        </form>
      </AdminDialog>

      <EditProfileDialog
        open={profileDialogOpen}
        onClose={() => setProfileDialogOpen(false)}
        current={profile}
        loading={meLoading}
        onSaved={(saved) => {
          updateStaffProfile(saved);
          void queryClient.invalidateQueries({ queryKey: ['staff-me'] });
        }}
      />
    </AdminLayout>
  );
}
