'use client';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { AuthField } from '@/components/AuthField';
import { AuthDialogShell } from '@/components/auth/AuthDialogShell';
import { AUTH_LINK_BUTTON_CLASS, AuthAlert, AuthSubmitButton, TurnstileBox } from '@/components/auth/AuthParts';
import { toast } from 'sonner';
import { Lock, Mail } from 'lucide-react';
import { EMAIL_PATTERN } from '@/components/constants';
import { OTPDialog } from './OTPDialog';
import { saveCustomerProfile } from '@/lib/customer-session';
import { useTurnstile } from '@/hooks/useTurnstile';

interface LoginDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onRegister: () => void;
  onForgetPassword: () => void;
  // Filled into the email field when the dialog opens (for example right after registering)
  initialEmail?: string;
  auth: any;
  setUserName: (name: string) => void;
  setErrorModal: (modal: { open: boolean; title: string; message: string }) => void;
}

// The API has set the HttpOnly session cookie; only the profile the header shows is kept on this site
function saveSignedInUser(user: any) {
  saveCustomerProfile(user);
}

export function LoginDialog({
  isOpen,
  onOpenChange,
  onRegister,
  onForgetPassword,
  initialEmail,
  auth,
  setUserName
}: LoginDialogProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const turnstile = useTurnstile('user_login', isOpen);

  // OTP states
  const [showOTPDialog, setShowOTPDialog] = useState(false);
  // Signed, short-lived ticket from /api/login that the OTP step sends back (the server never takes a bare account id)
  const [otpChallenge, setOtpChallenge] = useState<string | null>(null);
  const [otpEmail, setOtpEmail] = useState('');

  // Ensure all states are clean when the dialog opens
  useEffect(() => {
    if (isOpen) {
      setEmail(initialEmail || '');
      setPassword('');
      setEmailError('');
      setPasswordError('');
      setSubmitError('');
      setShowOTPDialog(false);
      setOtpChallenge(null);
      setOtpEmail('');
    }
  }, [isOpen]);

  // The customer stays on the page they were on: signing in only refreshes the header
  const finishSignIn = (user: any) => {
    setUserName(user.username);
    window.dispatchEvent(new Event('user-auth-changed'));
    toast.success('Đăng nhập thành công', { description: user.email });
    onOpenChange(false);
    setEmail('');
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setPasswordError('');
    setSubmitError('');

    // Validate email
    if (!EMAIL_PATTERN.test(email)) {
      // An empty field asks for the email, as the other fields do; a typed one that is wrong says so
      setEmailError(email.trim() ? 'Email không hợp lệ' : 'Vui lòng nhập email');
      return;
    }

    // Only "not empty" is checked: the account may hold an older, simpler password, and the server says "wrong password"
    if (!password) {
      setPasswordError('Vui lòng nhập mật khẩu');
      return;
    }

    if (!turnstile.token) {
      setSubmitError('Vui lòng chờ bước kiểm tra bảo mật bên dưới xong (nếu có ô xác minh, hãy bấm vào ô đó).');
      return;
    }

    try {
      setIsLoading(true);
      const data = await auth.login(email, password, turnstile.token);

      if (data?.requires_otp) {
        // Show OTP dialog
        setOtpChallenge(data.otp_challenge);
        setOtpEmail(data.email);
        setShowOTPDialog(true);
        setIsLoading(false);
        return;
      }

      if (data?.status === 'success') {
        saveSignedInUser(data.user);
        finishSignIn(data.user);
      } else {
        // The server's answer (for example "Email hoặc mật khẩu không đúng!") is about the pair, not one field: it goes
        // in the error box only. Field errors stay for what is checked above (empty, bad email format).
        setSubmitError(data?.message || 'Đăng nhập thất bại');
      }
    } catch (err: any) {
      // A refused sign-in (wrong password, locked account, no network) arrives here; the box above the button shows it
      setSubmitError(String(err?.message || 'Đăng nhập thất bại'));
    } finally {
      setIsLoading(false);
      // A token works once: the next try needs a new one
      turnstile.reset();
    }
  };

  return (
    <>
      <AuthDialogShell
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        title="Đăng nhập tài khoản"
        description="Nhập email và mật khẩu của bạn."
        asideTitle="Chào mừng trở lại"
        asideText="Đăng nhập để đặt vé nhanh hơn và quản lý vé của bạn ở một nơi."
      >
        <form
          key={isOpen ? 'login-dialog-active' : 'login-dialog-inactive'}
          className="space-y-4"
          onSubmit={handleSubmit}
          noValidate
        >
          <AuthField
            id="login-email"
            name="email"
            label="Email"
            type="email"
            icon={Mail}
            value={email}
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

          <AuthField
            id="login-password"
            name="password"
            label="Mật khẩu"
            type="password"
            icon={Lock}
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (passwordError && value) setPasswordError('');
              if (submitError) setSubmitError('');
            }}
            error={passwordError}
            autoComplete="current-password"
            maxLength={50}
            disabled={isLoading}
          />

          <div className="-mt-3 flex justify-end">
            <Button variant="link" className={`${AUTH_LINK_BUTTON_CLASS} px-1`} type="button" onClick={onForgetPassword}>
              Quên mật khẩu?
            </Button>
          </div>

          {submitError && <AuthAlert>{submitError}</AuthAlert>}

          <TurnstileBox containerRef={turnstile.containerRef} hasToken={!!turnstile.token} loadFailed={turnstile.loadFailed} skipped={turnstile.skipped} />

          <AuthSubmitButton
            label="Đăng nhập"
            loadingLabel="Đang đăng nhập..."
            isLoading={isLoading}
            disabled={!turnstile.token}
          />

          <div className="flex items-center justify-center gap-1 border-t border-white/10 pt-2 text-sm text-slate-300">
            Bạn chưa có tài khoản?
            <Button variant="link" className={`${AUTH_LINK_BUTTON_CLASS} px-1 font-semibold`} type="button" onClick={onRegister}>
              Đăng ký
            </Button>
          </div>
        </form>
      </AuthDialogShell>

      {/* OTP Dialog */}
      {otpChallenge && (
        <OTPDialog
          isOpen={showOTPDialog}
          onOpenChange={(open) => {
            setShowOTPDialog(open);
            if (!open) {
              setOtpChallenge(null);
              setOtpEmail('');
            }
          }}
          otpChallenge={otpChallenge}
          email={otpEmail}
          onSuccess={(userData) => {
            saveSignedInUser(userData);
            finishSignIn(userData);
          }}
          auth={auth}
        />
      )}
    </>
  );
}

export default LoginDialog;
