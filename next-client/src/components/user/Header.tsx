'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useBranch } from '@/hooks/useBranch';

// Components

// Assets

import { useActiveSection } from '@/hooks/useActiveSection';
import { useAuthHandlers } from '@/hooks/useAuthHandlers';
import { useAuthState } from '@/hooks/useAuthState';
import { useScrollDetect } from '@/hooks/useScrollDetect';
import { NavItem } from '@/components/NavItem';
import { UserMenu } from '@/components/UserMenu';
import { NAV_ITEMS } from '@/components/constants';
import { HeaderProps, ErrorModalState } from '@/components/filetypes/IType.model';
import { MobileMenu } from '@/components/MobileMenu';
import { hasStoredProfile } from '@/lib/customer-session';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '@/components/ui/alert-dialog';
import { ShoppingCart, UserRound } from 'lucide-react';
import { HEADER_PILL } from '@/components/user/header/AccountAvatar';
import { HOME_BUTTON_FILM, HOME_BUTTON_QUIET } from '@/components/user/ui-kit';
import { scrollToElementId } from '@/lib/scroll';
import { useHeaderEvents } from '@/hooks/useHeaderEvents';
import BranchSelector from '@/components/user/header/BranchSelector';
import { useCart } from '@/store/cartStore';
import { useQuery } from '@tanstack/react-query';
import { getVRPackages } from '@/lib/api/vr-packages';
import { getPublicSchedule } from '@/lib/api/schedule';
const LoginDialog = dynamic(() => import('@/components/LoginDialog'), { ssr: false });
const RegisterDialog = dynamic(() => import('@/components/RegisterDialog'), { ssr: false });
const ForgetPasswordDialog = dynamic(() => import('@/components/ForgetPasswordDialog'), { ssr: false });
const ErrorModal = dynamic(() => import('@/components/ErrorModal'), { ssr: false });
const MovieSchedulePanel = dynamic(() => import('@/components/MovieSchedulePanel'), { ssr: false });

export default function Header({
    onBookClick = () => { },
    disableNav = false,
    tooltipPrefix,
    extraMenuOptions = [],
    forceDark = false
}: HeaderProps) {
    const auth = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    // Custom hooks
    // The solid background starts almost at once, so content never shows through the clear header on its way up
    const isScrolled = useScrollDetect(8);
    const isPostsRoute = pathname === '/bai-viet' || pathname.startsWith('/bai-viet/');
    const isVrRoute = pathname === '/vr' || pathname.startsWith('/vr');
    const isBookingFlow = ['/booking', '/checkout', '/qr-payment', '/success-payment', '/vr-booking'].some((route) =>
        pathname.startsWith(route)
    );
    const { userName, setUserName } = useAuthState(false);
    const activeSection = useActiveSection(disableNav);
    const { handleLogout } = useAuthHandlers(setUserName);

    const { branches, selectedBranch, selectBranch } = useBranch();
    const { totalItemsCount, openCart } = useCart(selectedBranch?.id);

    const { data: vrRes } = useQuery({
        queryKey: ['vrPackages', selectedBranch?.id],
        queryFn: () => getVRPackages(selectedBranch?.id),
        // Wait for the branch: asking before it is known fetches the packages of every branch for nothing
        enabled: !!selectedBranch?.id,
        staleTime: 60 * 1000
    });
    const hasVRPackages = vrRes?.items && vrRes.items.length > 0;

    // Same query (and cache) as the home schedule section; a branch without showtimes gets no "Lịch chiếu" link
    const { data: scheduleRes } = useQuery({
        queryKey: ['publicSchedule', selectedBranch?.id],
        queryFn: () => getPublicSchedule(selectedBranch?.id),
        enabled: !!selectedBranch?.id,
        staleTime: 60 * 1000
    });
    const hasShowtimes = (scheduleRes?.items?.length || 0) > 0;

    const [isScheduleOpen, setIsScheduleOpen] = useState(false);
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    // Responsive scroll padding
    useEffect(() => {
        const updateScrollPadding = () => {
            const header = document.querySelector('header');
            if (header) {
                const headerHeight = header.offsetHeight;
                document.documentElement.style.scrollPaddingTop = `${headerHeight + 20}px`;
            }
        };

        updateScrollPadding();
        window.addEventListener('resize', updateScrollPadding);
        return () => window.removeEventListener('resize', updateScrollPadding);
    }, []);

    // Lock body scroll when any dialog is open
    useEffect(() => {
        const hasOpenDialog = document.querySelector('[role="dialog"][data-state="open"]');
        if (hasOpenDialog) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = 'unset';
        }
    }, []);

    // Login status
    const [isLoggedIn, setIsLoggedIn] = useState(false);

    useEffect(() => {
        // The session cookie is HttpOnly; the saved profile says who signed in (an expired session clears it)
        setIsLoggedIn(hasStoredProfile() || !!userName);
    }, [userName]);

    // Dialog states
    const [isLoginOpen, setIsLoginOpen] = useState(false);
    const [isRegisterOpen, setIsRegisterOpen] = useState(false);
    const [isForgetPassOpen, setIsForgetPassOpen] = useState(false);
    // Email put into the login dialog when it opens (right after registering)
    const [loginPrefillEmail, setLoginPrefillEmail] = useState('');
    const [pendingBranch, setPendingBranch] = useState<any>(null);
    const [showBranchConfirm, setShowBranchConfirm] = useState(false);
    const [errorModal, setErrorModal] = useState<ErrorModalState>({
        open: false,
        title: '',
        message: ''
    });

    // Page-wide events: the schedule panel, the login dialog (a 401 or a guarded page), the access-denied toast
    const openScheduleFromEvent = useCallback(() => setIsScheduleOpen(true), []);
    const openLoginFromEvent = useCallback((message?: string) => {
        setIsRegisterOpen(false);
        setIsForgetPassOpen(false);
        setTimeout(() => {
            setIsLoginOpen(true);
        }, 50);

        if (message) {
            import('sonner').then(({ toast }) => {
                toast.error(message, { id: 'session-expired-toast' });
            });
        }
    }, []);
    useHeaderEvents({ onOpenSchedule: openScheduleFromEvent, onOpenLogin: openLoginFromEvent });

    // Utilities
    const scrollToSection = (id: string) => {
        if (id === 'schedule') {
            // On the home page the schedule is a section; elsewhere it opens as a panel
            if (!scrollToElementId('schedule')) setIsScheduleOpen(true);
            return;
        }

        if (id === 'posts') {
            router.push('/bai-viet');
            return;
        }

        if (pathname !== '/') {
            router.push('/');
            setTimeout(() => scrollToElementId(id), 180);
            return;
        }

        scrollToElementId(id);
    };

    const openRegister = () => {
        setIsRegisterOpen(true);
        setIsLoginOpen(false);
    };

    // A click handler also passes its event here, so only a text counts as the email to fill in
    const openLogin = (prefillEmail?: unknown) => {
        setLoginPrefillEmail(typeof prefillEmail === 'string' ? prefillEmail : '');
        setIsLoginOpen(true);
        setIsRegisterOpen(false);
    };

    const openForgetPass = () => {
        setIsForgetPassOpen(true);
        setIsLoginOpen(false);
    };

    // Links such as /?login=1 (after a password reset), /?forgot=1 (an expired reset link) and /?register=1 (the ticket
    // email of a guest order) open the dialog, then the parameter is dropped from the address
    useEffect(() => {
        const wantsLogin = searchParams.get('login') === '1';
        const wantsForgot = searchParams.get('forgot') === '1';
        const wantsRegister = searchParams.get('register') === '1';
        if (!wantsLogin && !wantsForgot && !wantsRegister) return;
        if (!isLoggedIn) {
            if (wantsForgot) setIsForgetPassOpen(true);
            else if (wantsRegister) setIsRegisterOpen(true);
            else setIsLoginOpen(true);
        }
        const params = new URLSearchParams(searchParams.toString());
        params.delete('login');
        params.delete('forgot');
        params.delete('register');
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname);
    }, [searchParams]);

    const handleLogoClick = () => {
        const params = new URLSearchParams(searchParams.toString());
        const target = params.toString() ? `/?${params.toString()}` : '/';
        if (pathname === '/') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            router.push(target);
            window.scrollTo(0, 0);
        }
    };

    const handleBranchChange = (branchId: number) => {
        const branch = branches.find((b) => b.id === branchId);
        if (!branch) return;

        const sensitiveRoutes = ['/booking', '/checkout', '/qr-payment', '/vr-booking'];
        const isSensitive = sensitiveRoutes.some((route) => pathname.startsWith(route));

        if (isSensitive) {
            setPendingBranch(branch);
            setShowBranchConfirm(true);
        } else {
            selectBranch(branch);
        }
    };

    const confirmBranchChange = () => {
        if (pendingBranch) {
            selectBranch(pendingBranch);

            const sensitiveRoutes = ['/booking', '/checkout', '/qr-payment', '/vr-booking'];
            const isSensitive = sensitiveRoutes.some((route) => pathname.startsWith(route));

            if (isSensitive) {
                router.push(`/?branch_id=${pendingBranch.id}`);
            }

            setPendingBranch(null);
        }
        setShowBranchConfirm(false);
    };

    // VR and the schedule are only linked when the branch has them
    const navItems = NAV_ITEMS.filter(
        (item: any) => (item.target !== 'vr' || hasVRPackages) && (item.target !== 'schedule' || hasShowtimes)
    );

    return (
        <header
            className={cn(
                // One navy bar on every page (design "Mẫu 1"): the only element of the site with a backdrop blur, and a
                // light one. Its height (56 / 68 / 84 px on phone / sm / lg, set by the logo and the vertical padding)
                // is what PAGE_TOP and the scroll padding below count on: do not change it
                'fixed top-0 left-0 right-0 z-50 border-b border-white/10 backdrop-blur-md transition-shadow duration-300',
                forceDark ? 'bg-cs-navy/95' : 'bg-cs-navy/90',
                (forceDark || isScrolled) && 'shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
            )}
        >
            {/* As wide as the page content from lg (1280px, 32px sides), so the logo lines up with the titles */}
            <div className="mx-auto w-full max-w-[1280px] px-3 min-[360px]:px-4 sm:px-6 lg:px-8 py-3 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4">
                {/* Logo */}
                <div className="flex items-center gap-2 sm:gap-3 animate-fade-in shrink-0">
                    <img
                        onClick={handleLogoClick}
                        src="/logo.svg"
                        width={72}
                        height={72}
                        className="cursor-pointer h-8 sm:h-10 md:h-12 lg:h-14 w-auto drop-shadow-[0_0_12px_rgba(59,130,246,0.35)] transition-opacity duration-200 hover:opacity-90"
                        alt="Cinesphere logo"
                    />
                </div>

                {/* Desktop Main Navigation: from xl only. Its six labels need about 610px on one line, more than is
                    left beside the logo and the right-hand pills at 1024px, so below xl they live in the ☰ menu */}
                <nav className="hidden xl:flex items-center gap-5 2xl:gap-7 animate-fade-in delay-150">
                    {navItems.map((item: { label: string; target: string }) => {
                        const isItemActive =
                            item.target === 'posts'
                                ? isPostsRoute
                                : item.target === 'schedule'
                                    ? isScheduleOpen
                                    : pathname === '/'
                                        ? activeSection === item.target
                                        : item.target === 'vr'
                                            ? isVrRoute
                                            : false;
                        return (
                            <NavItem
                                key={item.target}
                                label={item.label}
                                target={item.target}
                                isActive={isItemActive}
                                disabled={disableNav}
                                onClick={() => scrollToSection(item.target)}
                            />
                        );
                    })}
                </nav>

                {/* Right Actions / Utilities Cluster. Below xl it may shrink (min-w-0): the branch pill is then the one
                    part that narrows, so the buttons never run past the right edge; from xl it keeps its width */}
                <div className="flex min-w-0 items-center justify-end gap-2 min-[360px]:gap-2.5 sm:gap-3.5 animate-fade-in delay-200 xl:shrink-0">
                    {/* Branch Selector Chip */}
                    {selectedBranch && branches.length > 1 && (
                        <BranchSelector
                            branches={branches}
                            selectedBranch={selectedBranch}
                            disabled={isBookingFlow}
                            onChange={handleBranchChange}
                        />
                    )}

                    {/* Shopping Cart Button */}
                    <button
                        type="button"
                        onClick={openCart}
                        aria-label="Giỏ hàng"
                        className={cn(HEADER_PILL, 'h-8 px-2.5 sm:h-10 sm:px-3.5')}
                    >
                        <ShoppingCart className="h-4 w-4 text-cyan-300" />
                        <span className="hidden sm:inline">Giỏ hàng</span>
                        {mounted && totalItemsCount > 0 && (
                            <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cyan-300 px-1 text-[11px] font-bold leading-none text-cs-navy">
                                {totalItemsCount}
                            </span>
                        )}
                    </button>

                    {/* Phone: the same 32px navy pill as the cart. Signed in = the given name's initial, opening the
                        account menu (Đơn hàng của tôi, Thông tin cá nhân, Đăng xuất); signed out = a person icon
                        ("Đăng nhập" written out on wider phones). */}
                    {isLoggedIn ? (
                        <div className="flex items-center sm:hidden">
                            <UserMenu
                                compact
                                userName={userName || 'User'}
                                tooltipPrefix={tooltipPrefix}
                                extraMenuOptions={extraMenuOptions}
                                onLogout={handleLogout}
                            />
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={openLogin}
                            aria-label="Đăng nhập"
                            className={cn(HEADER_PILL, 'sm:hidden h-8 min-w-8 px-2')}
                        >
                            <UserRound className="h-4 w-4 text-cyan-300" />
                            <span className="hidden min-[420px]:inline">Đăng nhập</span>
                        </button>
                    )}

                    {/* Desktop User Menu or Login Button */}
                    {isLoggedIn ? (
                        <div className="hidden sm:flex items-center">
                            <UserMenu
                                userName={userName || 'User'}
                                tooltipPrefix={tooltipPrefix}
                                extraMenuOptions={extraMenuOptions}
                                onLogout={handleLogout}
                            />
                        </div>
                    ) : (
                        <button
                            type="button"
                            className={cn(HEADER_PILL, 'hidden sm:inline-flex h-10 px-3.5')}
                            onClick={openLogin}
                        >
                            {/* Same navy pill as the cart: the page's main action stays "Đặt vé ngay", not this button */}
                            <UserRound className="h-4 w-4 text-cyan-300" />
                            Đăng nhập
                        </button>
                    )}

                    {/* Mobile Hamburger Menu */}
                    <div className="xl:hidden">
                        <MobileMenu
                            navItems={navItems}
                            effectiveDisable={disableNav}
                            scrollToSection={scrollToSection}
                            userName={userName}
                            onNavigate={router.push as any}
                            onLogout={handleLogout}
                            onLogin={() => setIsLoginOpen(true)}
                            onRegister={() => setIsRegisterOpen(true)}
                            branches={branches}
                            selectedBranch={selectedBranch}
                            selectBranch={handleBranchChange}
                            isBookingFlow={isBookingFlow}
                            totalCartCount={totalItemsCount}
                            onOpenCart={openCart}
                        />
                    </div>
                </div>
            </div>

            {isLoginOpen && (
                <LoginDialog
                    isOpen={isLoginOpen}
                    onOpenChange={setIsLoginOpen}
                    onRegister={openRegister}
                    onForgetPassword={openForgetPass}
                    initialEmail={loginPrefillEmail}
                    auth={auth}
                    setUserName={setUserName}
                    setErrorModal={setErrorModal}
                />
            )}

            {isRegisterOpen && (
                <RegisterDialog
                    isOpen={isRegisterOpen}
                    onOpenChange={setIsRegisterOpen}
                    onLogin={(registeredEmail) => openLogin(registeredEmail)}
                    auth={auth}
                    setUserName={setUserName}
                    setErrorModal={setErrorModal}
                />
            )}

            {isForgetPassOpen && (
                <ForgetPasswordDialog
                    isOpen={isForgetPassOpen}
                    onOpenChange={setIsForgetPassOpen}
                    onBackToLogin={() => {
                        setIsForgetPassOpen(false);
                        setIsLoginOpen(true);
                    }}
                    auth={auth}
                />
            )}

            {errorModal.open && (
                <ErrorModal
                    open={errorModal.open}
                    title={errorModal.title}
                    message={errorModal.message}
                    onOpenChange={(open) => setErrorModal((prev) => ({ ...prev, open }))}
                />
            )}

            {isScheduleOpen && (
                <MovieSchedulePanel
                    isOpen={isScheduleOpen}
                    onClose={() => setIsScheduleOpen(false)}
                    branchId={selectedBranch?.id}
                    branchName={selectedBranch?.name}
                />
            )}

            <AlertDialog open={showBranchConfirm} onOpenChange={setShowBranchConfirm}>
                <AlertDialogContent className="rounded-2xl border-white/10 bg-cs-card-end text-white sm:rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="font-display text-xl font-bold">Đổi chi nhánh?</AlertDialogTitle>
                        <AlertDialogDescription className="text-slate-300">
                            Bạn sẽ rời trang đặt vé hiện tại và quay về trang chủ.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className={cn(HOME_BUTTON_QUIET, 'h-auto hover:text-white')}>
                            Hủy bỏ
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmBranchChange}
                            className={cn(HOME_BUTTON_FILM, 'h-auto border-none')}
                        >
                            Đổi chi nhánh
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </header>
    );
}
