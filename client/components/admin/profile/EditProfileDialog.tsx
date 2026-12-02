import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ADMIN_INPUT } from '@/components/admin/common/adminTokens';
import { notify } from '@/components/admin/common/notify';
import { updateOwnStaffProfile, type OwnStaffProfile } from '@/lib/api/admin';
import { isValidStaffPhone, STAFF_PHONE_INVALID_MESSAGE } from '@shared/staff-profile';

// "Sửa thông tin" on the profile (C12): the signed-in staff member edits their own name and phone.
// The email is shown but locked: it is the sign-in and OTP address, so only a siêu quản trị changes it.

type EditProfileDialogProps = {
  open: boolean;
  onClose: () => void;
  current: OwnStaffProfile;
  onSaved: (profile: OwnStaffProfile) => void;
};

export function EditProfileDialog({ open, onClose, current, onSaved }: EditProfileDialogProps) {
  const [fullname, setFullname] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ fullname?: string; phone?: string }>({});

  // Each opening starts from what is saved now
  useEffect(() => {
    if (!open) return;
    setFullname(current.fullname || '');
    setPhone(current.phone || '');
    setErrors({});
  }, [open, current.fullname, current.phone]);

  const dirty = fullname !== (current.fullname || '') || phone !== (current.phone || '');

  const saveMutation = useMutation({
    mutationFn: updateOwnStaffProfile,
    onSuccess: (data) => {
      notify.success(data.message);
      onSaved(data.staff);
      onClose();
    },
    onError: (error: any) => {
      notify.error(error.message || 'Không thể cập nhật thông tin');
    }
  });

  const handleSave = () => {
    const newErrors: { fullname?: string; phone?: string } = {};
    if (!fullname.trim()) newErrors.fullname = 'Vui lòng nhập họ và tên';
    if (phone.trim() && !isValidStaffPhone(phone.trim())) newErrors.phone = STAFF_PHONE_INVALID_MESSAGE;
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;
    saveMutation.mutate({ fullname: fullname.trim(), phone: phone.trim() });
  };

  return (
    <AdminDialog
      open={open}
      onClose={onClose}
      size="sm"
      mode="form"
      dirty={dirty}
      busy={saveMutation.isPending}
      title="Sửa thông tin"
      footer={
        <AdminDialogFooter
          onCancel={onClose}
          onSubmit={handleSave}
          submitText="Lưu"
          busy={saveMutation.isPending}
          submitDisabled={!dirty}
        />
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
        className="space-y-4"
      >
        <div>
          <Label htmlFor="profile-fullname">Họ và tên *</Label>
          <Input
            id="profile-fullname"
            value={fullname}
            onChange={(event) => setFullname(event.target.value)}
            placeholder="Nhập họ và tên"
            className={ADMIN_INPUT}
          />
          {errors.fullname && <p className="mt-1 text-xs text-red-600">{errors.fullname}</p>}
        </div>

        <div>
          <Label htmlFor="profile-phone">Số điện thoại</Label>
          <Input
            id="profile-phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="Ví dụ 0901234567"
            className={ADMIN_INPUT}
          />
          {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
        </div>

        <div>
          <Label htmlFor="profile-email">Email</Label>
          <Input id="profile-email" value={current.email || ''} disabled readOnly className={ADMIN_INPUT} />
          <p className="mt-1 text-xs text-slate-500">
            Email đăng nhập chỉ siêu quản trị đổi được ở mục Tài khoản nhân viên.
          </p>
        </div>
      </form>
    </AdminDialog>
  );
}
