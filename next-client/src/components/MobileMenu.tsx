import { Check, ChevronRight, LogOut, MapPin, Menu, Phone, ShoppingCart, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { branchHotline } from '@/lib/branch-hotline';
import { Sheet, SheetContent, SheetTrigger, SheetClose, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { ACCOUNT_LINKS, useOpenAccountPart } from '@/hooks/useAccountLinks';
import AccountAvatar, { HEADER_PILL } from '@/components/user/header/AccountAvatar';
import { HOME_BUTTON_FILM, HOME_BUTTON_QUIET } from '@/components/user/ui-kit';

interface MobileMenuProps {
  navItems: Array<{ label: string; target: string }>;
  effectiveDisable: boolean;
  scrollToSection: (id: string) => void;
  userName: string | null;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onLogin: () => void;
  onRegister: () => void;
  branches?: any[];
  selectedBranch?: any;
  selectBranch?: (branchId: number) => void;
  isBookingFlow?: boolean;
  totalCartCount?: number;
  onOpenCart?: () => void;
}

/*
 * The ☰ menu of phones and tablets (below xl): a full-height navy panel from the right. In order: a top bar (logo,
 * close), then the scrolling part (the links, the cart, the account links, the branch list, the hotline), then a footer
 * that always shows the account action (Đăng nhập / Đăng ký, or Đăng xuất) within the thumb's reach.
 */

// ==== CLASSES ====
/** A group of rows: one flat navy card with thin lines between the rows */
const MENU_GROUP = 'overflow-hidden rounded-2xl border border-white/10 bg-cs-flat divide-y divide-white/[0.06]';
/** One large tap row (52px) */
const MENU_ROW =
  'flex min-h-[52px] w-full items-center justify-between gap-3 px-4 text-left text-base font-semibold text-slate-100 transition-colors duration-150 hover:bg-white/[0.05] active:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-60';
/** The small capital heading above a group */
const MENU_HEADING = 'mb-2 flex items-center gap-1.5 px-1 text-xs font-bold uppercase tracking-[0.12em] text-slate-400';
/** The arrow at the end of a link row */
const ROW_ARROW = 'h-4 w-4 shrink-0 text-slate-500';

export function MobileMenu({
  navItems,
  effectiveDisable,
  scrollToSection,
  userName,
  onNavigate,
  onLogout,
  onLogin,
  onRegister,
  branches = [],
  selectedBranch = null,
  selectBranch = () => {},
  isBookingFlow = false,
  totalCartCount = 0,
  onOpenCart = () => {}
}: MobileMenuProps) {
  const openAccountPart = useOpenAccountPart();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button" aria-label="Mở menu điều hướng" className={cn(HEADER_PILL, 'h-8 w-8 p-0 sm:h-10 sm:w-10')}>
          <Menu className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="z-[60] flex h-[100dvh] w-full flex-col gap-0 border-l border-white/10 bg-cs-navy p-0 text-white touch-manipulation sm:max-w-[420px] [&>button]:hidden"
      >
        <SheetTitle className="sr-only">Menu di động</SheetTitle>
        <SheetDescription className="sr-only">Điều hướng nhanh các mục trong Cinesphere</SheetDescription>

        {/* Top bar: the same height as the site header on a phone */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-4">
          <div className="flex items-center gap-3" onClick={() => onNavigate('/')}>
            <img src="/icon.svg" alt="Cinesphere" className="h-9 w-9 cursor-pointer" />
          </div>

          <SheetClose className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40">
            <X className="h-5 w-5" />
            <span className="sr-only">Đóng</span>
          </SheetClose>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5">
          {/* Navigation items, then the cart with its count */}
          <nav className={MENU_GROUP}>
            {navItems.map((item) => (
              <SheetClose key={item.target} asChild>
                <button type="button" className={MENU_ROW} onClick={() => scrollToSection(item.target)}>
                  {item.label}
                  <ChevronRight className={ROW_ARROW} />
                </button>
              </SheetClose>
            ))}

            <SheetClose asChild>
              <button type="button" className={MENU_ROW} onClick={onOpenCart}>
                <span className="flex items-center gap-2.5">
                  <ShoppingCart className="h-5 w-5 text-cyan-300" />
                  Giỏ hàng
                </span>
                {totalCartCount > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-cyan-300 px-2 text-xs font-bold text-cs-navy">
                    {totalCartCount}
                  </span>
                )}
              </button>
            </SheetClose>
          </nav>

          {/* Signed in: who it is, then the two parts of the account page; "Đăng xuất" is in the footer */}
          {userName && (
            <section>
              <div className="mb-2 flex items-center gap-3 px-1">
                <AccountAvatar userName={userName} size="sm" />
                <span className="truncate text-[15px] font-semibold text-white">{userName}</span>
              </div>
              <div className={MENU_GROUP}>
                {ACCOUNT_LINKS.map((link) => (
                  <SheetClose asChild key={link.hash}>
                    <button type="button" className={MENU_ROW} onClick={() => openAccountPart(link.hash)}>
                      <span className="flex items-center gap-2.5">
                        <link.icon className="h-5 w-5 text-cyan-300" />
                        {link.label}
                      </span>
                      <ChevronRight className={ROW_ARROW} />
                    </button>
                  </SheetClose>
                ))}
              </div>
            </section>
          )}

          {/* Branch and hotline: what a customer reaches for most */}
          {branches.length > 1 && (
            <section>
              <p className={MENU_HEADING}>
                <MapPin className="h-3.5 w-3.5 text-cyan-300" /> Chi nhánh
              </p>
              <div className={MENU_GROUP}>
                {branches.map((branch: any) => {
                  const isSelected = selectedBranch?.id === branch.id;
                  return (
                    <SheetClose asChild key={branch.id}>
                      <button
                        type="button"
                        disabled={isBookingFlow}
                        aria-pressed={isSelected}
                        onClick={() => selectBranch(branch.id)}
                        className={cn(MENU_ROW, 'py-2.5 text-[15px]', isSelected && 'bg-cyan-300/10 text-cyan-200')}
                      >
                        <span className="leading-snug">{branch.name}</span>
                        {isSelected && <Check className="h-5 w-5 shrink-0 text-cyan-300" />}
                      </button>
                    </SheetClose>
                  );
                })}
              </div>
              {isBookingFlow && (
                <p className="mt-2 px-1 text-xs text-slate-400">Đang đặt vé nên chưa đổi được chi nhánh.</p>
              )}
            </section>
          )}

          <a
            href={`tel:${branchHotline(selectedBranch).replace(/[^0-9+]/g, '')}`}
            className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-white/10 bg-cs-flat px-4 text-base font-semibold text-cyan-300 transition-colors hover:bg-white/[0.05] hover:text-cyan-200"
          >
            <Phone className="h-4 w-4" />
            Hotline {branchHotline(selectedBranch)}
          </a>
        </div>

        {/* Account action: always in view at the bottom, above the phone's home bar */}
        <div className="shrink-0 border-t border-white/10 bg-cs-deep px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
          {userName ? (
            <SheetClose asChild>
              <button
                type="button"
                className={cn(HOME_BUTTON_QUIET, 'h-12 w-full border-red-400/30 text-base text-red-300 hover:bg-red-500/10')}
                onClick={onLogout}
              >
                <LogOut className="h-4 w-4" />
                Đăng xuất
              </button>
            </SheetClose>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <SheetClose asChild>
                <button type="button" className={cn(HOME_BUTTON_FILM, 'h-12 text-base')} onClick={onLogin}>
                  Đăng nhập
                </button>
              </SheetClose>
              <SheetClose asChild>
                <button type="button" className={cn(HOME_BUTTON_QUIET, 'h-12 text-base')} onClick={onRegister}>
                  Đăng ký
                </button>
              </SheetClose>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
