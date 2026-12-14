'use client';

import { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AuthField } from '@/components/AuthField';
import { AuthAlert, AuthSubmitButton, PasswordChecklist } from '@/components/auth/AuthParts';
import { PASSWORD_PATTERN, PASSWORD_RULE_TEXT } from '@/components/constants';
import { changePasswordApi } from '@/lib/api';

interface ChangePasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The signed-in customer's email, which the server uses to find the account
  email: string;
}

/** The "Đổi mật khẩu" dialog of the account page. It keeps its own form, so the account page does not. */
export default function ChangePasswordDialog({ open, onOpenChange, email }: ChangePasswordDialogProps) {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // The problem with the form, shown inside the dialog
  const [errorMessage, setErrorMessage] = useState('');

  // A fresh form every time the dialog opens
  useEffect(() => {
    if (!open) return;
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorMessage('');
  }, [open]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage('');
    if (!oldPassword) {
      setErrorMessage('Vui lòng nhập mật khẩu hiện tại');
      return;
    }
    if (!PASSWORD_PATTERN.test(newPassword)) {
      setErrorMessage(`Mật khẩu mới chưa hợp lệ. ${PASSWORD_RULE_TEXT}`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Mật khẩu nhập lại không khớp với mật khẩu mới');
      return;
    }
    if (newPassword === oldPassword) {
      setErrorMessage('Mật khẩu mới phải khác mật khẩu hiện tại');
      return;
    }

    setIsSaving(true);
    try {
      await changePasswordApi({ email, oldPassword, newPassword });
      // This device stays signed in; the server ends the sessions on other devices
      toast.success('Đã cập nhật mật khẩu. Các thiết bị khác đã được đăng xuất.');
      onOpenChange(false);
    } catch (error: any) {
      setErrorMessage(error?.message ? error.message : 'Chưa đổi được mật khẩu, vui lòng thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* The dialog's own navy panel (components/ui/dialog); same fields and button as the sign-in dialogs */}
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-10 text-left">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-cyan-300/15 text-cyan-300">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <DialogTitle>Đổi mật khẩu</DialogTitle>
          <DialogDescription>Nhập mật khẩu hiện tại và mật khẩu mới để thay đổi.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={handleSubmit}>
          <AuthField
            id="account-old-password"
            label="Mật khẩu hiện tại"
            type="password"
            icon={Lock}
            autoComplete="current-password"
            maxLength={50}
            value={oldPassword}
            onChange={(value) => {
              setOldPassword(value);
              setErrorMessage('');
            }}
            disabled={isSaving}
          />
          <div className="space-y-2">
            <AuthField
              id="account-new-password"
              label="Mật khẩu mới"
              type="password"
              icon={Lock}
              autoComplete="new-password"
              maxLength={50}
              value={newPassword}
              onChange={(value) => {
                setNewPassword(value);
                setErrorMessage('');
              }}
              disabled={isSaving}
            />
            <PasswordChecklist password={newPassword} />
          </div>
          <AuthField
            id="account-confirm-password"
            label="Nhập lại mật khẩu mới"
            type="password"
            icon={Lock}
            autoComplete="new-password"
            maxLength={50}
            value={confirmPassword}
            onChange={(value) => {
              setConfirmPassword(value);
              setErrorMessage('');
            }}
            disabled={isSaving}
          />
          {errorMessage && <AuthAlert>{errorMessage}</AuthAlert>}
          <AuthSubmitButton label="Cập nhật" loadingLabel="Đang cập nhật..." isLoading={isSaving} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
