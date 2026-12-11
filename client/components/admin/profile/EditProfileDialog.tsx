import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AdminDialog, AdminDialogFooter } from '@/components/admin/common/AdminDialog';
import { ADMIN_INPUT } from '@/components/admin/common/adminTokens';
import { notify } from '@/components/admin/common/notify';
import { updateOwnStaffProfile, type OwnStaffProfile } from '@/lib/api/admin';
import { PhoneInput } from '@/components/admin/common/PhoneInput';
import { isValidVnPhone, PHONE_INVALID_MESSAGE } from '@shared/phone';

// "Sửa thông tin" on the profile (C12): the signed-in staff member edits their own name and phone.
// The email is shown but locked: it is the sign-in and OTP address, and no one can change a staff email.

type EditProfileDialogProps = {
  open: boolean;
  onClose: () => void;
  current: OwnStaffProfile;
  // True while the saved profile is still loading: the dialog shows a skeleton until it is known
  loading?: boolean;
  onSaved: (profile: OwnStaffProfile) => void;
};

export function EditProfileDialog({ open, onClose, current, loading = false, onSaved }: EditProfileDialogProps) {
  const [fullname, setFullname] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ fullname?: string; phone?: string }>({});
  // The values this opening started from (null until they are copied into the fields)
  const [startValues, setStartValues] = useState<{ fullname: string; phone: string } | null>(null);

  // Each opening starts from what is saved now, once it is loaded. This runs during render (not in an effect) so the
  // fields are never shown empty for a frame, and only once per opening so a later refetch never overwrites typing.
  if (open && !loading && !startValues) {
    const start = { fullname: current.fullname || '', phone: current.phone || '' };
    setStartValues(start);
    setFullname(start.fullname);
    setPhone(start.phone);
    setErrors({});
  }
  if (!open && startValues) setStartValues(null);

  const dirty = Boolean(startValues) && (fullname !== startValues?.fullname || phone !== startValues?.phone);

  const saveMutation = useMutation({
    mutationFn: updateOwnStaffProfile,
    onSuccess: (data) => {
      notify.success(data.message);
      onSaved(data.staff);
      onClose();
    },
    onError: (error: any) => {
      notify.error(error.message || 'Không lưu được thông tin');
    }
  });

  const handleSave = () => {
    const newErrors: { fullname?: string; phone?: string } = {};
    if (!fullname.trim()) newErrors.fullname = 'Vui lòng nhập họ và tên';
    if (phone.trim() && !isValidVnPhone(phone)) newErrors.phone = PHONE_INVALID_MESSAGE;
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
      loading={loading}
      loadingFields={3}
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
          <PhoneInput
            id="profile-phone"
            value={phone}
            onValueChange={(digits) => {
              setPhone(digits);
              if (errors.phone) setErrors((prev) => ({ ...prev, phone: '' }));
            }}
            className={errors.phone ? `${ADMIN_INPUT} border-destructive` : ADMIN_INPUT}
          />
          {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
        </div>

        <div>
          <Label htmlFor="profile-email">Email</Label>
          <Input id="profile-email" value={current.email || ''} disabled readOnly className={ADMIN_INPUT} />
          <p className="mt-1 text-xs text-slate-500">
            Email đăng nhập không đổi được.
          </p>
        </div>
      </form>
    </AdminDialog>
  );
}
