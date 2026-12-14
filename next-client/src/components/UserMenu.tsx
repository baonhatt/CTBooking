'use client';
import { LogOut, Settings, LayoutDashboard, ChevronDown } from 'lucide-react';
import { ACCOUNT_LINKS, useOpenAccountPart } from '@/hooks/useAccountLinks';
import AccountAvatar, { HEADER_PILL, givenName } from '@/components/user/header/AccountAvatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

interface UserMenuProps {
  userName: string;
  tooltipPrefix?: string;
  extraMenuOptions: Array<{ label: string; action: () => void }>;
  onLogout: () => void;
  /** Phones: the trigger is the 32px avatar pill alone (no name, no arrow) */
  compact?: boolean;
}

// One 44px+ row of the account menu: an icon in a small tinted square, then the label
const MENU_ITEM_CLASS =
  'flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-slate-200 outline-none transition-colors duration-150 focus:bg-white/[0.06] focus:text-white';
const MENU_ICON_CLASS = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg';
const MENU_LABEL_CLASS = 'text-[14px] font-semibold';

export function UserMenu({ userName, tooltipPrefix, extraMenuOptions, onLogout, compact = false }: UserMenuProps) {
  const openAccountPart = useOpenAccountPart();

  const getIconForLabel = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes('admin') || l.includes('quản trị') || l.includes('dashboard')) {
      return <LayoutDashboard className="h-4 w-4" />;
    }
    return <Settings className="h-4 w-4" />;
  };

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            {compact ? (
              // Phones: the same 32px navy pill as the cart, with the given name's initial
              <button
                type="button"
                aria-label={`Tài khoản của ${userName || 'bạn'}`}
                className={cn(HEADER_PILL, 'h-8 w-8 p-0.5')}
              >
                <AccountAvatar userName={userName} size="xs" />
              </button>
            ) : (
              <button
                type="button"
                aria-label={`Tài khoản của ${userName || 'bạn'}`}
                className={cn(HEADER_PILL, 'group h-10 gap-2 pl-1 pr-2.5')}
              >
                {/* Signed in: the same navy pill as the cart, with the initial and the given name (see AccountAvatar) */}
                <AccountAvatar userName={userName} size="sm" />
                <span className="max-w-[110px] truncate">{givenName(userName) || 'Tài khoản'}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition-transform duration-200 group-hover:text-white group-data-[state=open]:rotate-180" />
              </button>
            )}
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="center"
          className="rounded-lg border border-white/10 bg-cs-toast px-3 py-1.5 text-xs text-white shadow-xl"
        >
          {(tooltipPrefix || 'Chào') + ', ' + (userName || 'bạn')}
        </TooltipContent>
      </Tooltip>

      <DropdownMenuContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="z-[100] w-[260px] max-w-[calc(100vw-2rem)] rounded-2xl border border-white/10 bg-cs-card-end p-1.5 text-white shadow-[0_20px_50px_rgba(0,0,0,0.55)]"
      >
        <DropdownMenuLabel className="flex select-none items-center gap-3 px-2.5 py-3">
          <AccountAvatar userName={userName} size="md" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-cyan-300">Tài khoản cá nhân</span>
            <span className="truncate text-[15px] font-bold leading-tight text-white">{userName}</span>
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator className="mx-1 my-1 bg-white/[0.08]" />

        <div className="space-y-0.5">
          {ACCOUNT_LINKS.map((link) => (
            <DropdownMenuItem key={link.hash} onClick={() => openAccountPart(link.hash)} className={MENU_ITEM_CLASS}>
              <div className={cn(MENU_ICON_CLASS, 'bg-cyan-300/10 text-cyan-300')}>
                <link.icon className="h-4 w-4" />
              </div>
              <span className={MENU_LABEL_CLASS}>{link.label}</span>
            </DropdownMenuItem>
          ))}

          {extraMenuOptions.map((opt, idx) => (
            <DropdownMenuItem
              key={`extra-${idx}`}
              onClick={opt.action}
              className={MENU_ITEM_CLASS}
            >
              <div className={cn(MENU_ICON_CLASS, 'bg-purple-400/10 text-purple-300')}>
                {getIconForLabel(opt.label)}
              </div>
              <span className={MENU_LABEL_CLASS}>{opt.label}</span>
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator className="mx-1 my-1 bg-white/[0.08]" />

        <DropdownMenuItem
          onClick={onLogout}
          className={cn(MENU_ITEM_CLASS, 'text-red-300 focus:bg-red-500/10 focus:text-red-200')}
        >
          <div className={cn(MENU_ICON_CLASS, 'bg-red-500/10 text-red-300')}>
            <LogOut className="h-4 w-4" />
          </div>
          <span className={MENU_LABEL_CLASS}>Đăng xuất</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
