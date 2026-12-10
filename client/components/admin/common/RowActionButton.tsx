import React from 'react';
import { Archive, Copy, ExternalLink, Eye, KeyRound, Lock, LockOpen, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

// One icon + one colour + one label per action, used in every table.
export type RowAction =
  | 'view'
  | 'open'
  | 'edit'
  | 'delete'
  | 'archive'
  | 'restore'
  | 'copy'
  | 'resetPassword'
  | 'lock'
  | 'unlock';

const ACTION_STYLE: Record<RowAction, { icon: React.ElementType; label: string; color: string }> = {
  view: { icon: Eye, label: 'Xem chi tiết', color: 'text-blue-600 hover:bg-blue-50 hover:border-blue-200' },
  // Opens the file / page itself in a new tab (a media file), not a detail inside the admin
  open: { icon: ExternalLink, label: 'Mở trong tab mới', color: 'text-blue-600 hover:bg-blue-50 hover:border-blue-200' },
  edit: { icon: Pencil, label: 'Chỉnh sửa', color: 'text-amber-600 hover:bg-amber-50 hover:border-amber-200' },
  delete: { icon: Trash2, label: 'Xóa', color: 'text-red-600 hover:bg-red-50 hover:border-red-200' },
  archive: { icon: Archive, label: 'Lưu trữ', color: 'text-slate-600 hover:bg-slate-100 hover:border-slate-300' },
  restore: { icon: RotateCcw, label: 'Khôi phục', color: 'text-emerald-600 hover:bg-emerald-50 hover:border-emerald-200' },
  copy: { icon: Copy, label: 'Nhân bản', color: 'text-teal-600 hover:bg-teal-50 hover:border-teal-200' },
  resetPassword: { icon: KeyRound, label: 'Đặt lại mật khẩu', color: 'text-slate-600 hover:bg-slate-100 hover:border-slate-300' },
  lock: { icon: Lock, label: 'Khóa tài khoản', color: 'text-red-600 hover:bg-red-50 hover:border-red-200' },
  unlock: { icon: LockOpen, label: 'Mở khóa tài khoản', color: 'text-emerald-600 hover:bg-emerald-50 hover:border-emerald-200' },
};

interface RowActionButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  action: RowAction;
  // Overrides the default tooltip / accessible name, e.g. "Xóa voucher", or the reason a disabled button is locked
  label?: string;
}

export function RowActionButton({ action, label, className, disabled, ...props }: RowActionButtonProps) {
  const style = ACTION_STYLE[action];
  const Icon = style.icon;
  const text = label ?? style.label;
  const button = (
    <button
      type="button"
      aria-label={text}
      title={disabled ? undefined : text}
      disabled={disabled}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent bg-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        style.color,
        // A disabled button gets no mouse events, so the wrapper below has to receive them for the tooltip
        disabled && 'pointer-events-none',
        className
      )}
      {...props}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabled ? (
          // The tooltip of a disabled button (the reason it is locked) opens on this wrapper, by mouse or by Tab
          <span
            tabIndex={0}
            className="inline-flex cursor-not-allowed rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
            onClick={(event) => event.stopPropagation()}
          >
            {button}
          </span>
        ) : (
          button
        )}
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

// Wrapper that lays row actions out the same way everywhere (right aligned, 4px gap)
export function RowActions({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center justify-end gap-1">{children}</div>;
}
