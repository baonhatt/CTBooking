'use client';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { AuthField } from '@/components/AuthField';
import { AuthDialogShell } from '@/components/auth/AuthDialogShell';
import { AUTH_LINK_BUTTON_CLASS, AuthAlert, AuthSubmitButton, TurnstileBox } from '@/components/auth/AuthParts';
import { EMAIL_PATTERN } from '@/components/constants';
import { MailCheck, Mail } from 'lucide-react';
import { useTurnstile } from '@/hooks/useTurnstile';

interface ForgetPasswordDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onBackToLogin: () => void;
  auth: any;
}

export function ForgetPasswordDialog({ isOpen, onOpenChange, onBackToLogin, auth }: ForgetPasswordDialogProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitError, setSubmitError] = useState('');
  // The address the link was sent to; while it is set the dialog shows the "check your mail" message instead of the form
  const [sentEmail, setSentEmail] = useState('');
  const isFormStep = !sentEmail;
  const turnstile = useTurnstile('forget_password', isOpen && isFormStep);

  useEffect(() => {
    if (isOpen) {
      setEmail('');
      setEmailError('');
      setSubmitError('');
      setSentEmail('');
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setSubmitError('');

    // Validate email
    if (!EMAIL_PATTERN.test(email)) {
      // An empty field asks for the email, as the other fields do; a typed one that is wrong says so
      setEmailError(email.trim() ? 'Email không hợp lệ' : 'Vui lòng nhập email');
      return;
    }

    if (!turnstile.token) {
      setSubmitError('Vui lòng chờ bước kiểm tra bảo mật bên dưới xong (nếu có ô xác minh, hãy bấm vào ô đó).');
      return;
    }

    try {
      setIsLoading(true);
      const data = await auth.forgetPass(email, turnstile.token);

      if (data?.status === 'success') {
        // Only an email was sent: the password is not changed until the customer opens the link in it
        setSentEmail(email);
      } else {
        setSubmitError(String(data?.message || 'Chưa gửi được email, vui lòng thử lại.'));
      }
    } catch (err: any) {
      setSubmitError(String(err?.message || 'Chưa gửi được email, vui lòng thử lại.'));
    } finally {
      setIsLoading(false);
      turnstile.reset();
    }
  };

  return (
    <AuthDialogShell
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      title="Quên mật khẩu"
      description={
        isFormStep
          ? 'Nhập email đã đăng ký, chúng tôi sẽ gửi liên kết để bạn đặt lại mật khẩu.'
          : 'Nếu email này đã đăng ký tài khoản, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.'
      }
      asideTitle="Lấy lại mật khẩu"
      showBenefits={false}
      asideText="Liên kết đặt lại mật khẩu được gửi qua email và chỉ dùng được một lần."
    >
      {isFormStep ? (
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <AuthField
            id="forgot-email"
            name="email"
            label="Email"
            type="email"
            icon={Mail}
            value={email}
            placeholder="you@email.com"
            onChange={(value) => {
              setEmail(value);
              if (emailError && EMAIL_PATTERN.test(value)) setEmailError('');
              if (submitError) setSubmitError('');
            }}
            onBlur={() => {
              if (email && !EMAIL_PATTERN.test(email)) setEmailError('Email không hợp lệ');
            }}
            error={emailError}
            autoComplete="email"
            inputMode="email"
            maxLength={50}
            disabled={isLoading}
          />

          {submitError && <AuthAlert>{submitError}</AuthAlert>}

          <TurnstileBox containerRef={turnstile.containerRef} hasToken={!!turnstile.token} loadFailed={turnstile.loadFailed} skipped={turnstile.skipped} />

          <AuthSubmitButton
            label="Gửi email đặt lại mật khẩu"
            loadingLabel="Đang gửi..."
            isLoading={isLoading}
            disabled={!turnstile.token}
          />

          <div className="flex justify-center border-t border-white/10 pt-2">
            <Button variant="link" className={AUTH_LINK_BUTTON_CLASS} type="button" onClick={onBackToLogin}>
              Quay lại đăng nhập
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5 text-center md:text-left">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 md:mx-0">
            <MailCheck className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-white">Hãy kiểm tra email của bạn</p>
            <p className="text-sm leading-relaxed text-slate-300">
              Nếu <strong className="break-all text-white">{sentEmail}</strong> đã đăng ký tài khoản, bạn sẽ nhận được email có liên kết đặt lại mật khẩu (xem cả thư rác). Liên kết dùng được trong 60 phút.
            </p>
          </div>
          <div className="space-y-1">
            <AuthSubmitButton label="Quay lại đăng nhập" loadingLabel="" isLoading={false} type="button" onClick={onBackToLogin} />
            <Button variant="link" className={`${AUTH_LINK_BUTTON_CLASS} w-full`} type="button" onClick={() => setSentEmail('')}>
              Chưa nhận được? Gửi lại
            </Button>
          </div>
        </div>
      )}
    </AuthDialogShell>
  );
}

export default ForgetPasswordDialog;
