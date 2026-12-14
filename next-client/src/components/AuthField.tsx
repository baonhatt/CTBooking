'use client';
import { useState } from 'react';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { FIELD_ERROR, FIELD_LABEL } from '@/components/user/ui-kit';

interface AuthFieldProps {
  id: string;
  label: string;
  type?: 'text' | 'email' | 'password' | 'tel';
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  error?: string;
  // Shown under the field while there is no error (for example the password rule)
  hint?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'numeric';
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  // A small icon at the left of the input
  icon?: LucideIcon;
}

/**
 * One labelled field of the login, register and password dialogs: the site's 48 px input (components/ui/input), a label
 * tied to it (a tap on the label focuses the field), the right autofill hints, an error or hint line, and for passwords
 * a 48 px show/hide button.
 */
export function AuthField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  onBlur,
  name,
  error,
  hint,
  autoComplete,
  inputMode,
  maxLength,
  placeholder,
  disabled,
  icon: Icon
}: AuthFieldProps) {
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const messageId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div className="relative">
        {Icon && <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />}
        <Input
          id={id}
          name={name || id}
          type={isPassword && showPassword ? 'text' : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          autoComplete={autoComplete}
          inputMode={inputMode}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          autoCapitalize={type === 'email' || isPassword ? 'none' : undefined}
          spellCheck={type === 'email' || isPassword ? false : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={messageId}
          className={cn(
            Icon && 'pl-11',
            isPassword && 'pr-12',
            error && 'border-red-400/70 focus-visible:border-red-400/70 focus-visible:ring-red-400/25'
          )}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center rounded-r-xl text-slate-400 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiển thị mật khẩu'}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        )}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className={FIELD_ERROR}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export default AuthField;
