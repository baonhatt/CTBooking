'use client';
import type { ReactNode, RefObject } from 'react';
import { Check, Circle, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Small building blocks shared by the login, register, forgot-password and OTP dialogs and the reset-password page

// A text-style button under a form ("Quên mật khẩu?", "Đăng ký")
export const AUTH_LINK_BUTTON_CLASS = 'h-11 text-sm text-cyan-300 hover:text-cyan-200 hover:no-underline';

// ---------------------------------------------------------------------------------------------------------------
// SUBMIT BUTTON
// ---------------------------------------------------------------------------------------------------------------
interface AuthSubmitButtonProps {
  label: string;
  loadingLabel: string;
  isLoading: boolean;
  disabled?: boolean;
  type?: 'submit' | 'button';
  onClick?: () => void;
}

export function AuthSubmitButton({
  label,
  loadingLabel,
  isLoading,
  disabled,
  type = 'submit',
  onClick
}: AuthSubmitButtonProps) {
  return (
    <Button
      type={type}
      onClick={onClick}
      disabled={isLoading || disabled}
      // The default Button (the site's cyan → blue main action), 48 px like the fields above it
      className="h-12 w-full text-[15px]"
    >
      {isLoading ? (
        <span className="flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          {loadingLabel}
        </span>
      ) : (
        label
      )}
    </Button>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// MESSAGE BOX
// ---------------------------------------------------------------------------------------------------------------
export function AuthAlert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'warning' }) {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border px-3.5 py-2.5 text-[13px] font-medium leading-relaxed',
        // Error in the red of FIELD_ERROR (ui-kit); a warning in amber
        tone === 'error'
          ? 'border-red-400/30 bg-red-500/10 text-red-300'
          : 'border-amber-400/30 bg-amber-400/10 text-amber-200'
      )}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// SECURITY CHECK (CLOUDFLARE TURNSTILE)
// ---------------------------------------------------------------------------------------------------------------
interface TurnstileBoxProps {
  containerRef: RefObject<HTMLDivElement>;
  hasToken: boolean;
  loadFailed: boolean;
  // True on a local dev server, where no widget is drawn (see useTurnstile)
  skipped?: boolean;
}

// Keeps a fixed height, so the dialog does not jump when the widget appears; says what the grey button is waiting for
export function TurnstileBox({ containerRef, hasToken, loadFailed, skipped }: TurnstileBoxProps) {
  if (skipped) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-[65px] items-center justify-center">
        <div ref={containerRef} />
      </div>
      {loadFailed ? (
        <p role="alert" className="text-center text-xs text-amber-300">
          Không tải được bước kiểm tra bảo mật. Vui lòng kiểm tra kết nối mạng, tắt trình chặn quảng cáo rồi tải lại trang.
        </p>
      ) : (
        <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className={cn('h-3.5 w-3.5', hasToken ? 'text-emerald-400' : 'text-slate-500')} />
          {hasToken ? 'Đã xác minh bảo mật' : 'Đang kiểm tra bảo mật... Nếu thấy ô xác minh ở trên, hãy bấm vào ô đó.'}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// PASSWORD RULE CHECKLIST
// ---------------------------------------------------------------------------------------------------------------
// Shows the same three checks as PASSWORD_PATTERN (8 to 72 characters, a letter, a digit) as ticks while the customer
// types, so an all-green list always means the form accepts the password
export function PasswordChecklist({ password }: { password: string }) {
  const rules = [
    // Over 72 is rare (the fields stop at 50); the tick simply turns off instead of adding a fourth line
    { label: 'Ít nhất 8 ký tự', isMet: password.length >= 8 && password.length <= 72 },
    { label: 'Có chữ', isMet: /[A-Za-z]/.test(password) },
    { label: 'Có số', isMet: /\d/.test(password) }
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Yêu cầu mật khẩu">
      {rules.map((rule) => (
        <li
          key={rule.label}
          className={cn('flex items-center gap-1.5 text-xs transition-colors', rule.isMet ? 'text-emerald-400' : 'text-slate-400')}
        >
          {rule.isMet ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-3 w-3" />}
          {rule.label}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// STEP INDICATOR
// ---------------------------------------------------------------------------------------------------------------
export function AuthStepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2" aria-label="Các bước đăng ký">
      {steps.map((stepLabel, index) => {
        const isDone = index < current;
        const isCurrent = index === current;
        return (
          <li key={stepLabel} className="flex flex-1 items-center gap-2" aria-current={isCurrent ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors',
                isDone && 'bg-emerald-500 text-white',
                isCurrent && 'bg-cyan-400 text-cs-deep',
                !isDone && !isCurrent && 'bg-white/10 text-slate-400'
              )}
            >
              {isDone ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span className={cn('text-xs font-medium', isCurrent ? 'text-white' : 'text-slate-400')}>{stepLabel}</span>
            {index < steps.length - 1 && (
              <span className={cn('h-px flex-1 transition-colors', isDone ? 'bg-emerald-500/60' : 'bg-white/15')} />
            )}
          </li>
        );
      })}
    </ol>
  );
}
