'use client';
import { LogOut, Settings, LayoutDashboard, UserCircle, ChevronDown, ReceiptText } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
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
}

// The two parts of the account page, opened by the hash the page reads (account/page.tsx, readHash)
const ACCOUNT_PAGE = '/account';
const ACCOUNT_LINKS = [
  { label: 'Đơn hàng của tôi', hash: '#transaction', icon: ReceiptText },
  { label: 'Thông tin cá nhân', hash: '#profile', icon: UserCircle }
];

const MENU_ITEM_CLASS =
  'flex items-center gap-3.5 px-3 py-3 rounded-xl cursor-pointer text-white/80 hover:text-white focus:bg-white/5 focus:text-white transition-all duration-200 group border border-transparent focus:border-white/5';

export function UserMenu({ userName, tooltipPrefix, extraMenuOptions, onLogout }: UserMenuProps) {
  const router = useRouter();
  const pathname = usePathname();

  // On the account page already, only the hash changes: setting it fires "hashchange", which the page listens to and
  // switches the tab (a router push to the same page would change the address without that event). From any other
  // page the router opens the account page, which reads the hash when it loads.
  const openAccountPart = (hash: string) => {
    if (pathname === ACCOUNT_PAGE) {
      if (window.location.hash !== hash) window.location.hash = hash;
      return;
    }
    router.push(`${ACCOUNT_PAGE}${hash}`);
  };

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
            <button
              aria-label={`Tài khoản của ${userName || 'bạn'}`}
              className={cn(HEADER_PILL, 'group h-9 pl-1.5 pr-2.5 outline-none focus-visible:border-cyan-400/60')}
            >
              {/* Signed in: the same glass pill as the cart, with the initial and the given name (see AccountAvatar) */}
              <AccountAvatar userName={userName} size="xs" />
              <span className="max-w-[110px] truncate">{givenName(userName) || 'Tài khoản'}</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition-transform duration-200 group-data-[state=open]:rotate-180" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="center"
          className="bg-neutral-900/90 backdrop-blur-md border border-white/10 text-white text-xs py-1.5 px-3 rounded-lg shadow-xl"
        >
          {(tooltipPrefix || 'Chào') + ', ' + (userName || 'bạn')}
        </TooltipContent>
      </Tooltip>

      <DropdownMenuContent
        side="bottom"
        align="end"
        className="bg-[#0a0a0a]/95 backdrop-blur-2xl border border-white/10 p-1.5 min-w-[240px] shadow-[0_20px_50px_rgba(0,0,0,0.5)] animate-in fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 rounded-2xl z-[100]"
      >
        <DropdownMenuLabel className="px-4 py-4 select-none">
          <div className="flex flex-col gap-1">
            <span className="text-xs uppercase tracking-[0.12em] font-bold text-blue-500/90">
              Tài khoản cá nhân
            </span>
            <span className="text-base font-bold text-white leading-tight truncate">{userName}</span>
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator className="bg-white/5 mx-1" />

        <div className="p-1.5 space-y-1">
          {ACCOUNT_LINKS.map((link) => (
            <DropdownMenuItem key={link.hash} onClick={() => openAccountPart(link.hash)} className={MENU_ITEM_CLASS}>
              <div className="w-9 h-9 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-400 group-hover:scale-105 transition-transform duration-300">
                <link.icon className="h-5 w-5" />
              </div>
              <span className="text-[15px] font-semibold tracking-wide">{link.label}</span>
            </DropdownMenuItem>
          ))}

          {extraMenuOptions.map((opt, idx) => (
            <DropdownMenuItem
              key={`extra-${idx}`}
              onClick={opt.action}
              className={MENU_ITEM_CLASS}
            >
              <div className="w-9 h-9 rounded-lg bg-purple-500/10 flex items-center justify-center text-purple-400 group-hover:scale-105 transition-transform duration-300">
                {getIconForLabel(opt.label)}
              </div>
              <span className="text-[15px] font-semibold tracking-wide">{opt.label}</span>
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator className="bg-white/5 mx-1" />

        <div className="p-1.5">
          <DropdownMenuItem
            onClick={onLogout}
            className="flex items-center gap-3.5 px-3 py-3 rounded-xl cursor-pointer text-red-400 focus:bg-red-500/5 focus:text-red-400 transition-all duration-200 group border border-transparent focus:border-red-500/5"
          >
            <div className="w-9 h-9 rounded-lg bg-red-500/10 flex items-center justify-center text-red-500 group-hover:scale-105 transition-transform duration-300">
              <LogOut className="h-5 w-5" />
            </div>
            <span className="text-[15px] font-semibold tracking-wide">Đăng xuất</span>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
