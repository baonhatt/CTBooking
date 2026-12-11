import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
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
      <div className="max-w-2xl mx-auto space-y-6">
        <PageHeader title="Hồ sơ cá nhân" />

        {/* Staff Info Card */}
        <Card className={ADMIN_CARD}>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle className="text-base font-bold text-slate-800">Thông tin cá nhân</CardTitle>
            <Button type="button" variant="outline" onClick={() => setProfileDialogOpen(true)} className={ADMIN_BTN_OUTLINE}>
              Sửa thông tin
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="text-sm text-slate-500">Họ và tên</Label>
              {meLoading && !profile.fullname ? (
                valueSkeleton
              ) : (
                <p className="font-medium text-slate-800">{profile.fullname}</p>
              )}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Email</Label>
              {meLoading && !profile.email ? valueSkeleton : <p className="font-medium text-slate-800">{profile.email}</p>}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Số điện thoại</Label>
              {meLoading ? valueSkeleton : <p className="font-medium text-slate-800">{profile.phone || NOT_UPDATED}</p>}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Vai trò</Label>
              {meLoading && !staff.isSuperAdmin ? (
                valueSkeleton
              ) : (
                <p className="font-medium text-slate-800">
                  {staff.isSuperAdmin ? 'Siêu quản trị' : roleNames.length > 0 ? roleNames.join(', ') : 'Nhân viên'}
                </p>
              )}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Chi nhánh phụ trách</Label>
              {meLoading && !staff.isSuperAdmin ? (
                valueSkeleton
              ) : (
                <p className="font-medium text-slate-800">
                  {staff.isSuperAdmin ? 'Tất cả chi nhánh' : branchNames.length > 0 ? branchNames.join(', ') : NOT_UPDATED}
                </p>
              )}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Ngày tạo tài khoản</Label>
              {meLoading ? (
                valueSkeleton
              ) : (
                <p className="font-medium text-slate-800">
                  {meData?.staff?.createdAt ? formatVnDateTime(meData.staff.createdAt) : NOT_UPDATED}
                </p>
              )}
            </div>
            <div>
              <Label className="text-sm text-slate-500">Lần đăng nhập cuối</Label>
              {meLoading ? (
                valueSkeleton
              ) : (
                <p className="font-medium text-slate-800">{lastLoginAt ? formatVnDateTime(lastLoginAt) : NOT_UPDATED}</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Change password: the form opens in a dialog */}
        <Card className={ADMIN_CARD}>
          <CardHeader>
            <CardTitle className="text-base font-bold text-slate-800">Mật khẩu</CardTitle>
          </CardHeader>
          <CardContent>
            <Button type="button" onClick={() => setPasswordDialogOpen(true)} className={ADMIN_BTN_PRIMARY}>
              Đổi mật khẩu
            </Button>
          </CardContent>
        </Card>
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
