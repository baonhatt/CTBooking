'use client';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthDialogShell } from '@/components/auth/AuthDialogShell';
import { AUTH_LINK_BUTTON_CLASS, AuthAlert, AuthSubmitButton, TurnstileBox } from '@/components/auth/AuthParts';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buildUrl } from '@/lib/api/http';
import { useTurnstile } from '@/hooks/useTurnstile';

interface OTPDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  otpChallenge: string;
  email: string;
  onSuccess: (userData: any) => void;
  auth: any;
  // 'login': the 2-step login code. 'register': the code that proves the email before the account is created.
  purpose?: 'login' | 'register';
}

// Where each kind of code is checked and sent again
const OTP_ENDPOINTS = {
  login: { verify: '/api/validate-otp', resend: '/api/resend-otp' },
  register: { verify: '/api/register/verify', resend: '/api/register/resend' }
};

// The customer OTP settings (GET /api/otp/settings); these defaults are used until they arrive, or when the call fails
type OtpCodeSettings = { length: number; lifetimeSeconds: number; resendSeconds: number };
const DEFAULT_OTP_CODE: OtpCodeSettings = { length: 6, lifetimeSeconds: 300, resendSeconds: 30 };
const OTP_MIN_LENGTH = 4;
const OTP_MAX_LENGTH = 8;

/** A whole number from min to max, else the fallback */
const wholeIn = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
};

async function fetchOtpCodeSettings(): Promise<OtpCodeSettings> {
  try {
    const response = await fetch(buildUrl('/api/otp/settings'), { credentials: 'include' });
    const data = await response.json();
    if (!response.ok) return DEFAULT_OTP_CODE;
    return {
      length: wholeIn(data.otp_length, OTP_MIN_LENGTH, OTP_MAX_LENGTH, DEFAULT_OTP_CODE.length),
      lifetimeSeconds: wholeIn(data.otp_expiry_minutes, 1, 30, DEFAULT_OTP_CODE.lifetimeSeconds / 60) * 60,
      resendSeconds: wholeIn(data.otp_resend_cooldown_seconds, 10, 300, DEFAULT_OTP_CODE.resendSeconds)
    };
  } catch {
    return DEFAULT_OTP_CODE;
  }
}

const emptyBoxes = (length: number) => Array.from({ length }, () => '');

export function OTPDialog({ isOpen, onOpenChange, otpChallenge, email, onSuccess, auth, purpose = 'login' }: OTPDialogProps) {
  const endpoints = OTP_ENDPOINTS[purpose];
  const [codeSettings, setCodeSettings] = useState<OtpCodeSettings>(DEFAULT_OTP_CODE);
  const codeLength = codeSettings.length;
  const [otp, setOtp] = useState(emptyBoxes(DEFAULT_OTP_CODE.length));
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState('');
  const [timeLeft, setTimeLeft] = useState(DEFAULT_OTP_CODE.lifetimeSeconds);
  const [canResend, setCanResend] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(DEFAULT_OTP_CODE.resendSeconds);
  
  const turnstile = useTurnstile('user_otp', isOpen);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  // The code already sent for checking, so a complete code is submitted once, not on every render
  const autoSubmitCodeRef = useRef('');

  // Starts the boxes and both timers again for a code just sent
  const startCode = (settings: OtpCodeSettings) => {
    setOtp(emptyBoxes(settings.length));
    setTimeLeft(settings.lifetimeSeconds);
    setCanResend(false);
    setResendCooldown(settings.resendSeconds);
  };

  // Reset state when dialog opens; the settings arrive a moment later and set the boxes and timers they give
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError('');
    startCode(codeSettings);
    setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 100);
    fetchOtpCodeSettings().then((settings) => {
      if (cancelled) return;
      setCodeSettings(settings);
      startCode(settings);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Countdown timer for OTP expiry
  useEffect(() => {
    if (!isOpen || timeLeft <= 0) return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen, timeLeft]);

  // Resend cooldown timer
  useEffect(() => {
    if (!isOpen || resendCooldown <= 0) {
      if (resendCooldown <= 0) setCanResend(true);
      return;
    }

    const timer = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setCanResend(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen, resendCooldown]);

  // Puts digits into the boxes from startIndex on, and moves the focus after the last one
  const fillBoxes = (startIndex: number, digits: string) => {
    const newOtp = [...otp];
    for (let offset = 0; offset < digits.length && startIndex + offset < codeLength; offset++) {
      newOtp[startIndex + offset] = digits[offset];
    }
    setOtp(newOtp);
    setError('');
    inputRefs.current[Math.min(startIndex + digits.length, codeLength - 1)]?.focus();
  };

  const handleOtpChange = (index: number, value: string) => {
    const digits = value.replace(/\D/g, '');

    // The phone's SMS suggestion puts the whole code into one box
    if (digits.length > 1) {
      fillBoxes(digits.length >= codeLength ? 0 : index, digits.slice(0, codeLength));
      return;
    }

    const newOtp = [...otp];
    newOtp[index] = digits;
    setOtp(newOtp);
    setError('');

    // Auto-focus next input
    if (digits && index < codeLength - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pastedDigits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, codeLength);
    if (!pastedDigits) return;
    fillBoxes(0, pastedDigits);
  };

  // The server does not ask for the CAPTCHA when a code is checked (only when a new one is sent), so none is demanded here
  const submitOtp = async () => {
    const otpValue = otp.join('');

    if (otpValue.length !== codeLength) {
      setError(`Vui lòng nhập đủ ${codeLength} số của mã OTP`);
      return;
    }

    try {
      setIsLoading(true);
      setError('');

      // credentials: 'include' so the browser stores the HttpOnly session cookie the API sets on success
      const response = await fetch(buildUrl(endpoints.verify), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          otp_challenge: otpChallenge,
          otp: otpValue
        })
      });

      const data = await response.json();

      if (data.status === 'success' || data.status === 200) {
        // For sign-in, LoginDialog's onSuccess already says "Đăng nhập thành công": one toast is enough
        if (purpose === 'register') toast.success('Đăng ký thành công!');
        onSuccess(data.user);
        onOpenChange(false);
      } else {
        setError(data.message || 'Mã OTP không đúng, vui lòng kiểm tra lại.');
        setOtp(emptyBoxes(codeLength));
        inputRefs.current[0]?.focus();
      }
    } catch (err: any) {
      setError('Đã có lỗi xảy ra, vui lòng thử lại.');
      console.error('OTP validation error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitOtp();
  };

  // A complete code is checked at once, so the customer does not need to find the button
  useEffect(() => {
    const code = otp.join('');
    if (code.length !== codeLength) {
      autoSubmitCodeRef.current = '';
      return;
    }
    if (autoSubmitCodeRef.current === code || isLoading || timeLeft === 0) return;
    autoSubmitCodeRef.current = code;
    submitOtp();
  }, [otp]);

  const handleResend = async () => {
    if (!canResend) return;

    // The server asks for a fresh security check when a new code is sent
    if (!turnstile.token) {
      setError('Bước kiểm tra bảo mật bên dưới chưa xong. Hãy đợi vài giây (hoặc bấm vào ô xác minh) rồi bấm "Gửi lại OTP".');
      return;
    }

    try {
      setIsResending(true);
      setError('');

      const response = await fetch(buildUrl(endpoints.resend), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          otp_challenge: otpChallenge,
          turnstileToken: turnstile.token
        })
      });

      const data = await response.json();

      if (data.status === 'success' || data.status === 200) {
        toast.success('OTP mới đã được gửi đến email của bạn');
        startCode(codeSettings);
        inputRefs.current[0]?.focus();
      } else {
        setError(data.message || 'Không thể gửi lại OTP');
      }
    } catch (err: any) {
      setError('Đã có lỗi xảy ra, vui lòng thử lại.');
      console.error('Resend OTP error:', err);
    } finally {
      setIsResending(false);
      turnstile.reset();
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <AuthDialogShell
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      layerClass="z-[10000]"
      title={purpose === 'register' ? 'Xác minh email' : 'Xác thực 2 lớp'}
      // The code goes to the address stored on the account (trimmed, lower case), whatever case was typed
      description={`Mã OTP đã được gửi đến ${String(email || '').trim().toLowerCase()}`}
      asideTitle={purpose === 'register' ? 'Xác minh email của bạn' : 'Thêm một lớp bảo vệ'}
      asideText={
        purpose === 'register'
          ? `Nhập mã ${codeLength} số vừa gửi tới email để hoàn tất đăng ký. Bước này giúp chắc chắn email là của bạn.`
          : `Mã gồm ${codeLength} số được gửi tới email của bạn, để chắc chắn chỉ bạn mới đăng nhập được tài khoản.`
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Timer */}
        <div className="text-center md:text-left">
          <div className={cn('font-display text-2xl font-bold tabular-nums', timeLeft <= 60 ? 'text-red-300' : 'text-cyan-300')}>
            {formatTime(timeLeft)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {timeLeft === 0
              ? 'Mã OTP đã hết hạn. Bấm "Gửi lại OTP" để nhận mã mới.'
              : timeLeft <= 60
                ? 'OTP sắp hết hạn'
                : 'OTP hết hạn sau'}
          </div>
        </div>

        {/* OTP Input: boxes 48 px tall and at most 48 px wide; they share the row (flex-1, min-w-0) so a 320 px phone
            still fits six (about 43 px each, the gap shrinks to 4 px) and the 8-digit code the admin may set, never
            pushing the form sideways */}
        <div className="flex w-full justify-center gap-1 min-[360px]:gap-1.5 sm:gap-2 md:justify-start">
          {otp.map((digit, index) => (
            <Input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              aria-label={`Chữ số thứ ${index + 1}`}
              value={digit}
              onChange={(e) => handleOtpChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onPaste={handlePaste}
              className={cn(
                'h-12 w-auto min-w-0 max-w-12 flex-1 px-0 text-center font-display text-2xl font-bold md:text-2xl',
                digit && 'border-cyan-300/60',
                error && 'border-red-400/70 focus-visible:border-red-400/70 focus-visible:ring-red-400/25'
              )}
              disabled={isLoading || timeLeft === 0}
              autoComplete="one-time-code"
            />
          ))}
        </div>

        {error && <AuthAlert>{error}</AuthAlert>}

        <TurnstileBox containerRef={turnstile.containerRef} hasToken={!!turnstile.token} loadFailed={turnstile.loadFailed} skipped={turnstile.skipped} />

        <AuthSubmitButton
          label="Xác nhận mã"
          loadingLabel="Đang xác nhận mã..."
          isLoading={isLoading}
          disabled={timeLeft === 0 || otp.join('').length !== codeLength}
        />

        <div className="flex flex-col items-center border-t border-white/10 pt-2 md:flex-row md:justify-between">
          <Button
            type="button"
            variant="link"
            onClick={handleResend}
            disabled={!canResend || isResending}
            className={cn(AUTH_LINK_BUTTON_CLASS, !canResend && 'cursor-not-allowed text-slate-500')}
          >
            {isResending ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang gửi...
              </span>
            ) : canResend ? (
              'Gửi lại OTP'
            ) : (
              `Gửi lại sau ${resendCooldown} giây`
            )}
            {!canResend && <RefreshCw className="ml-1 h-3 w-3" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="h-11 text-sm text-slate-400 hover:bg-transparent hover:text-white"
          >
            Hủy bỏ
          </Button>
        </div>
      </form>
    </AuthDialogShell>
  );
}
