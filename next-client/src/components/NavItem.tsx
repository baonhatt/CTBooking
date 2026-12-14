'use client';
import { cn } from '@/lib/utils';

interface NavItemProps {
  label: string;
  target: string;
  isActive: boolean;
  disabled: boolean;
  onClick: () => void;
}

// A plain text link of the desktop header: the current section in cyan with a short bar under it
export function NavItem({ label, target, isActive, disabled, onClick }: NavItemProps) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-current={isActive ? 'true' : undefined}
      data-target={target}
      className={cn(
        'relative inline-flex h-11 items-center whitespace-nowrap px-1 text-[15px] font-semibold transition-colors duration-200',
        isActive ? 'text-cyan-300' : 'text-slate-200',
        disabled ? 'cursor-not-allowed opacity-50' : !isActive && 'hover:text-white'
      )}
    >
      {label}
      <span
        aria-hidden="true"
        className={cn(
          'absolute bottom-1 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full bg-cyan-300 transition-opacity duration-200',
          isActive ? 'opacity-100' : 'opacity-0'
        )}
      />
    </button>
  );
}
