'use client';

import { formatDateTimeVN, formatDOB } from '@/lib/utils';
import { isValidPayCode, localDeadlineMs, serverClockOffsetMs } from '@/lib/payment-flow';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import UserLayout from '@/layouts/UserLayout';
import ProtectedRoute from '@/components/ProtectedRoute';
import { Lock, Mars, ReceiptText, ShieldCheck, User, UserCircle, Venus } from 'lucide-react';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import PhoneInput from '@/components/PhoneInput';
import { isValidVnPhone, PHONE_INVALID_MESSAGE } from '@shared/phone';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { copyText } from '@/lib/clipboard';
import { cancelBookingByToken } from '@/lib/api/booking';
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
import ChangePasswordDialog from '@/components/user/account/ChangePasswordDialog';
import TicketDetailDialog from '@/components/user/account/TicketDetailDialog';
import DobSelect from '@/components/user/account/DobSelect';
import { updateUserProfileApi, getAllUserTransactionsApi, getUserProfileByEmailApi } from '@/lib/api';
import { getCookie, setCookie } from '@/lib/cookies';
import {
    Pagination,
    PaginationContent,
    PaginationItem,
    PaginationLink,
    PaginationNext,
    PaginationPrevious
} from '@/components/ui/pagination';
import { type OrderItem, orderItemsOf } from '@/lib/order-items';
import OrderCard, { ORDER_FILTERS, type OrderFilterKey, orderFilterOf, orderStateOf } from '@/components/user/account/OrderCard';
import {
    FIELD_ERROR,
    FIELD_LABEL,
    HOME_CARD,
    HOME_CARD_FLAT,
    HOME_CONTAINER,
    PAGE_BOTTOM,
    PAGE_TITLE,
    PAGE_TOP
} from '@/components/user/ui-kit';
import { useOpenAccountPart } from '@/hooks/useAccountLinks';
import { nameInitial } from '@/components/user/header/AccountAvatar';

export interface UserTransactionItem {
    booking_id: number;
    booking_code: string;
    pay_txt_code: string;
    /** Proves the order is yours, so the payment page can read its status and cancel it. Only on unpaid orders. */
    order_token?: string | null;
    payment_expires_at?: string | null;
    branch_id?: number | null;
    quantity: number;
    amount: number;
    original_amount: number;
    discount_amount: number;
    voucher_code: string | null;
    voucher_details?: {
        scope?: string | null;
        applicable_ids?: unknown;
    } | null;
    method: string;
    payment_status: string;
    booking_type?: 'movie' | 'vr' | 'combo_vr';
    /** The lines of the order (packages as bought, their movies, each line's share of the voucher) */
    items?: OrderItem[];
    created_at: string;
    paid_at?: string;
    expiry_date?: string;
    is_used: boolean;
    updated_at?: string;
    branch_name?: string;
    branch_address?: string;
    isExpired?: boolean;
    remainingTimeLabel?: string;
}



/** The title of each part of the account page (the account menu uses the same names) */
const SECTION_TITLES: Record<'history' | 'info', string> = { history: 'Đơn hàng của tôi', info: 'Thông tin cá nhân' };

// ==== LOOK OF THIS PAGE (on top of src/components/user/ui-kit.ts) ====
/** A field with an error: the red of FIELD_ERROR on its frame */
const FIELD_INVALID = 'border-red-400/70 focus-visible:border-red-400/70 focus-visible:ring-red-400/25';
/** The heading line of a group of fields ("Thông tin chung", "Tài khoản & Bảo mật") */
const FORM_GROUP_HEAD = 'flex items-center gap-2 border-b border-white/10 pb-2.5';
const FORM_GROUP_TITLE = 'text-xs font-bold uppercase tracking-[0.12em] text-slate-200';
/** The state filters above the order list: 44 px pills, the chosen one in cyan */
const FILTER_CHIP =
    'inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40';
const FILTER_CHIP_ON = 'border-cyan-300/50 bg-cyan-300/15 text-white';
const FILTER_CHIP_OFF = 'border-white/15 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08] hover:text-white';
/** The page switch of the side card (PC) */
const SIDE_LINK =
    'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40';
const SIDE_LINK_ON = 'bg-cyan-300/10 text-white';
const SIDE_LINK_OFF = 'text-slate-300 hover:bg-white/[0.06] hover:text-white';
/** The pages under the order list (components/ui/pagination keeps its own look; only these classes change it here) */
const PAGER_STEP = 'h-11 rounded-xl';
const PAGER_ON = 'cursor-pointer text-slate-300 hover:bg-white/[0.08] hover:text-white';
const PAGER_OFF = 'pointer-events-none text-slate-500 opacity-50';
const PAGER_CURRENT = 'h-11 w-11 rounded-xl border-cyan-300/50 bg-cyan-300/15 text-white hover:bg-cyan-300/20 hover:text-white';

export default function Account() {
    const router = useRouter();
    const openAccountPart = useOpenAccountPart();
    const [profile, setProfile] = useState<{
        name: string;
        phone: string;
        email: string;
        gender?: string;
        dob?: string;
    }>(() => {
        if (typeof window !== 'undefined') {
            try {
                const raw = getCookie('userProfile') || localStorage.getItem('userProfile');
                if (raw) {
                    const p = JSON.parse(raw);
                    return {
                        name: p?.name || '',
                        phone: p?.phone || '',
                        email: p?.email || '',
                        gender: p?.gender || '',
                        dob: p?.dob || ''
                    };
                }
            } catch { }
        }
        return { name: '', phone: '', email: '', gender: '', dob: '' };
    });
    const [isPwdOpen, setIsPwdOpen] = useState(false);

    const [transactions, setTransactions] = useState<UserTransactionItem[]>([]);
    const [isLoadingTx, setIsLoadingTx] = useState(true);
    // True when the order list could not be loaded (so an empty list is not mistaken for "no orders")
    const [txError, setTxError] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    // Ticks once a second while an order waits for payment, to count its deadline down
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [cancelTarget, setCancelTarget] = useState<UserTransactionItem | null>(null);
    const [isCancelling, setIsCancelling] = useState(false);
    const [isSavingProfile, setIsSavingProfile] = useState(false);
    const [nameError, setNameError] = useState('');
    const [phoneError, setPhoneError] = useState('');
    // Server clock minus this browser's clock. A payment deadline is counted on the server's time.
    const [serverClockOffset, setServerClockOffset] = useState(0);
    const [isDetailOpen, setIsDetailOpen] = useState(false);
    const [selectedTx, setSelectedTx] = useState<UserTransactionItem | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [orderFilter, setOrderFilter] = useState<OrderFilterKey>('all');
    const [tab, setTab] = useState<'history' | 'info'>('history');
    // Ten compact orders a page (an order is one band of about 120px on a wide screen)
    const pageSize = 10;
    const PAYMENT_METHODS_DISPLAY: Record<string, string> = {
        vietqr: 'Chuyển khoản VietQR',
        card: 'Thẻ ngân hàng'
    };

    const handleCopy = async (text: string) => {
        if (await copyText(text)) {
            toast.success('Đã sao chép');
        } else {
            toast.error('Không sao chép được, hãy nhấn giữ vào mã để chọn');
        }
    };

    const handleContinuePayment = (t: any) => {
        try {
            // The payment reference (the transfer content) and the order token both come from the server.
            // Without them no correct transfer can be made, so the customer is asked to order again.
            if (!isValidPayCode(t.pay_txt_code) || !t.order_token) {
                toast.error('Không thể tiếp tục thanh toán đơn này. Vui lòng đặt vé lại.');
                return;
            }

            const deadlineMs = localDeadlineMs(t.payment_expires_at, serverClockOffset);
            if (deadlineMs === null) {
                toast.error('Không mở được trang thanh toán cho đơn này. Vui lòng đặt vé lại.');
                return;
            }
            if (Date.now() >= deadlineMs) {
                toast.error('Đơn này đã quá 10 phút nên không thanh toán được nữa. Vui lòng đặt vé lại.');
                return;
            }

            localStorage.setItem('qrPaymentEndTime', String(deadlineMs));
            localStorage.setItem('qrPaymentData', JSON.stringify({
                // booking_id as well: the success page asks the server for the ticket code with it
                bookingId: t.booking_id,
                booking_id: t.booking_id,
                // Who receives the ticket, shown on the success page (this order was placed with the account)
                name: profile.name || '',
                email: profile.email || '',
                phone: profile.phone || '',
                orderId: t.pay_txt_code,
                pay_txt_code: t.pay_txt_code,
                order_token: t.order_token,
                payment_expires_at: t.payment_expires_at,
                server_clock_offset_ms: serverClockOffset,
                amount: t.amount,
                totalAmount: t.amount,
                quantity: t.quantity,
                // The payment page lists the order's lines (packages, movies, discounts) from these
                items: orderItemsOf(t),
                original_total_price: t.original_amount,
                voucher_code: t.voucher_code,
                voucher_discount_amount: t.discount_amount,
                branch_id: t.branch_id,
                branch_name: t.branch_name || '',
                booking_type: t.booking_type || 'movie'
            }));

            router.push('/qr-payment');
        } catch (error) {
            console.error('Continue payment error:', error);
            toast.error('Đã có lỗi xảy ra, vui lòng thử lại.');
        }
    };

    useEffect(() => {
        const email = profile.email;
        if (!email) {
            setIsLoadingTx(false);
            return;
        }

        let isMounted = true;
        setIsLoadingTx(true);

        let txFailed = false;
        setTxError(false);
        // Parallel fetch profile details and transactions
        Promise.all([
            getUserProfileByEmailApi(email).catch(() => null),
            // Every page of the history: the route sends only 10 orders when no page size is given
            getAllUserTransactionsApi({ email, status: 'all' }).catch(() => {
                txFailed = true;
                return { items: [] };
            })
        ]).then(([data, txRes]) => {
            if (!isMounted) return;

            if (data) {
                const dobStr = formatDOB(data?.dob);
                setProfile((p) => ({
                    ...p,
                    name: data?.fullname || p.name || '',
                    phone: data?.phone || p.phone || '',
                    email: data?.email || p.email || '',
                    gender: (data?.gender as any) || p.gender || '',
                    dob: dobStr || p.dob || ''
                }));
            }

            setServerClockOffset(serverClockOffsetMs((txRes as any)?.server_now));

            const items = txRes?.items || [];
            const mapped =
                items.map((t: any) => ({
                    ...t,
                    poster: t?.poster || t?.cover_image || t?.coverImage || t?.poster_url,
                    date: (() => {
                        try {
                            const src = t?.paid_at || t?.created_at;
                            return src ? new Date(src) : null;
                        } catch {
                            return null;
                        }
                    })(),
                    dateDisplay: (() => {
                        try {
                            const dsrc = t?.paid_at || t?.created_at;
                            if (!dsrc) return '';
                            return formatDateTimeVN(dsrc);
                        } catch {
                            return '';
                        }
                    })(),
                    isExpired: (() => {
                        try {
                            if (!t.expiry_date) return false;
                            return new Date(t.expiry_date).getTime() < Date.now();
                        } catch {
                            return false;
                        }
                    })(),
                    remainingTimeLabel: (() => {
                        try {
                            if (!t.expiry_date || t.is_used || t.payment_status !== 'paid') return null;
                            const expiry = new Date(t.expiry_date).getTime();
                            const now = Date.now();
                            const diff = expiry - now;
                            if (diff <= 0) return 'Đã hết hạn';

                            const dayMs = 24 * 60 * 60 * 1000;
                            const hourMs = 60 * 60 * 1000;
                            const minMs = 60 * 1000;

                            if (diff >= dayMs) {
                                return `(còn ${Math.ceil(diff / dayMs)} ngày)`;
                            } else if (diff >= hourMs) {
                                return `(còn ${Math.floor(diff / hourMs)} giờ)`;
                            } else {
                                return `(còn ${Math.max(1, Math.floor(diff / minMs))} phút)`;
                            }
                        } catch {
                            return null;
                        }
                    })()
                })) || [];

            mapped.sort((a: any, b: any) => {
                const tA = a.date ? a.date.getTime() : 0;
                const tB = b.date ? b.date.getTime() : 0;
                return tB - tA;
            });

            setTransactions(mapped);
            setTxError(txFailed);
            setIsLoadingTx(false);
        });

        return () => {
            isMounted = false;
        };
    }, [profile.email, reloadKey]);

    useEffect(() => {
        setCurrentPage(1);
    }, [transactions]);

    useEffect(() => {
        const readHash = () => {
            const hash = (window.location.hash || '').replace('#', '').toLowerCase();
            if (hash === 'profile' || hash === 'info') setTab('info');
            else if (hash === 'transaction' || hash === 'history') setTab('history');
        };
        readHash();
        window.addEventListener('hashchange', readHash);
        return () => window.removeEventListener('hashchange', readHash);
    }, []);

    const hasWaitingOrder = useMemo(() => transactions.some((t) => t.payment_status === 'pending'), [transactions]);

    useEffect(() => {
        if (!hasWaitingOrder) return;
        const timerId = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(timerId);
    }, [hasWaitingOrder]);

    // Seconds left to pay an order, on the server's clock; null when the order carries no deadline
    const secondsLeftToPay = (t: UserTransactionItem): number | null => {
        const deadlineMs = localDeadlineMs(t.payment_expires_at, serverClockOffset);
        if (deadlineMs === null) return null;
        return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000));
    };

    const formatCountdown = (totalSeconds: number) =>
        `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;

    // The customer cancels an order that is still waiting for payment (the server checks the order is theirs)
    const handleCancelOrder = async () => {
        const target = cancelTarget;
        if (!target?.order_token) return;
        setIsCancelling(true);
        const { httpStatus } = await cancelBookingByToken(Number(target.booking_id), String(target.order_token));
        setIsCancelling(false);
        setCancelTarget(null);

        if (httpStatus === 200) {
            toast.success('Đã hủy đơn');
            setTransactions((previous) =>
                // Only the cancelled order (the list items carry booking_id, not id)
                previous.map((item) => (item.booking_id === target.booking_id ? { ...item, payment_status: 'cancelled' } : item))
            );
        } else if (httpStatus === 409) {
            toast.info('Đơn này đã được thanh toán');
            setReloadKey((value) => value + 1);
        } else if (httpStatus === 404) {
            toast.error('Không tìm thấy đơn này');
            setReloadKey((value) => value + 1);
        } else {
            toast.error('Chưa hủy được đơn, vui lòng thử lại. Nếu bạn không thanh toán, đơn cũng tự hết hạn khi hết 10 phút.');
        }
    };

    // One part per address (C19): the account menu and the page's own switch link to each by its hash. The title, the
    // breadcrumb and the browser tab name the part shown.
    const sectionTitle = SECTION_TITLES[tab];
    useEffect(() => {
        document.title = `${sectionTitle} | Cinesphere`;
    }, [sectionTitle]);

    // All orders are listed (paged below); the count above the list is the real number of orders
    const limitedTransactions = useMemo(() => {
        return transactions || [];
    }, [transactions]);

    // The filter each order belongs to. Not memoized: a waiting order moves to "Đã hủy" when its payment time runs out
    // (nowMs ticks every second while an order is waiting).
    const filterOfOrder = (t: UserTransactionItem) =>
        orderFilterOf(orderStateOf(t, t.payment_status === 'pending' ? secondsLeftToPay(t) : null));
    const filterCounts: Record<string, number> = {};
    limitedTransactions.forEach((t) => {
        const key = filterOfOrder(t);
        filterCounts[key] = (filterCounts[key] || 0) + 1;
    });
    const filteredTransactions =
        orderFilter === 'all' ? limitedTransactions : limitedTransactions.filter((t) => filterOfOrder(t) === orderFilter);

    useEffect(() => {
        setCurrentPage(1);
    }, [orderFilter]);

    const pagedTransactions = filteredTransactions.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    const totalPages = Math.ceil(filteredTransactions.length / pageSize) || 1;

    const groups = useMemo(() => {
        const toMonthKey = (t: any) => {
            try {
                const src = t?.paid_at || t?.created_at;
                if (!src) return 'Khác';
                const d = new Date(src);
                const formatter = new Intl.DateTimeFormat('vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    month: '2-digit',
                    year: 'numeric'
                });
                const parts = formatter.formatToParts(d);
                const getPart = (type: string) => parts.find(p => p.type === type)?.value || '';
                return `Tháng ${getPart('month')}/${getPart('year')}`;
            } catch {
                return 'Khác';
            }
        };
        const map = new Map<string, any[]>();
        pagedTransactions?.forEach((t) => {
            const key = toMonthKey(t);
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(t);
        });
        const arr = Array.from(map.entries()).map(([month, items]) => ({
            month,
            items
        }));
        return arr.sort((a, b) => {
            try {
                const parseDate = (str: string) => {
                    if (str === 'Khác') return 0;
                    const [_, datePart] = str.split(' ');
                    const [month, year] = datePart.split('/');
                    return new Date(Number(year), Number(month) - 1).getTime();
                };
                return parseDate(b.month) - parseDate(a.month);
            } catch {
                return 0;
            }
        });
    }, [pagedTransactions]);

    const getPoster = (tx: any | null) =>
        tx?.cover_image || tx?.coverImage || tx?.poster || tx?.poster_url || tx?.thumbnail || tx?.image || '';

    const handleSaveProfile = async () => {
        // Same rule as the server (users.ts): the error shows under the name field, not only in a toast
        const trimmedName = String(profile.name || '').trim();
        const nameProblem = !trimmedName
            ? 'Vui lòng nhập họ và tên'
            : trimmedName.length > 100
              ? 'Họ và tên tối đa 100 ký tự'
              : /[<>]/.test(trimmedName)
                ? 'Họ và tên không được chứa ký tự < hoặc >'
                : '';
        setNameError(nameProblem);
        // The phone may stay empty; a number follows the one phone rule (shared/phone.ts), the same the server checks
        const phoneProblem = String(profile.phone || '').trim() && !isValidVnPhone(profile.phone) ? PHONE_INVALID_MESSAGE : '';
        setPhoneError(phoneProblem);
        if (nameProblem || phoneProblem) return;
        setIsSavingProfile(true);
        try {
            await updateUserProfileApi({
                email: profile.email,
                name: profile.name,
                phone: profile.phone,
                gender: profile.gender,
                dob: profile.dob
            });
            const p = {
                email: profile.email,
                name: profile.name,
                phone: profile.phone,
                gender: profile.gender,
                dob: profile.dob
            };
            localStorage.setItem('userProfile', JSON.stringify(p));
            setCookie('userProfile', JSON.stringify(p), 60 * 60 * 24 * 30);
            toast.success('Cập nhật thành công');
        } catch (e: any) {
            const message = String(e?.message || '');
            if (/tên/i.test(message)) setNameError(message);
            if (/điện thoại/i.test(message)) setPhoneError(message);
            toast.error('Chưa lưu được thông tin, vui lòng thử lại', { description: message });
        } finally {
            setIsSavingProfile(false);
        }
    };

    // The two parts of the page, and the switch between them (side card on a wide screen, segmented bar on a phone). A
    // switch sets the address hash (useOpenAccountPart), which readHash above turns into the tab, the same way the
    // account menu opens each part.
    const sectionLinks = [
        { tab: 'history' as const, hash: '#transaction', icon: ReceiptText },
        { tab: 'info' as const, hash: '#profile', icon: UserCircle }
    ];

    const renderInfoSection = () => (
        <div className={`${HOME_CARD} space-y-6 p-4 sm:p-6`}>
          {/* The two sections stack up to lg, then stand side by side (one field per row) so the form and its
              save button fit a 768px-high laptop screen */}
          <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
            {/* Section 1: general details (the page title already says "Thông tin cá nhân") */}
            <div className="space-y-4">
                <div className={FORM_GROUP_HEAD}>
                    <User size={16} className="text-cyan-300" />
                    <h2 className={FORM_GROUP_TITLE}>Thông tin chung</h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-x-6 gap-y-4">
                    <div>
                        <Label htmlFor="profile-name" className={FIELD_LABEL}>Họ và tên</Label>
                        <Input
                            id="profile-name" autoComplete="name" className={nameError ? FIELD_INVALID : undefined}
                            value={profile.name}
                            aria-invalid={!!nameError}
                            aria-describedby={nameError ? 'profile-name-error' : undefined}
                            onChange={(e) => {
                                setNameError('');
                                setProfile((p) => ({
                                    ...p,
                                    name: e.target.value
                                }));
                            }}
                            placeholder="Nhập họ và tên"
                        />
                        {nameError && (
                            <p id="profile-name-error" className={FIELD_ERROR}>
                                {nameError}
                            </p>
                        )}
                    </div>

                    <div>
                        <Label className={FIELD_LABEL}>Ngày sinh</Label>
                        <DobSelect
                            value={profile.dob || ''}
                            onChange={(dob) => setProfile((p) => ({ ...p, dob }))}
                        />
                    </div>

                    <div>
                        <Label className={FIELD_LABEL}>Giới tính</Label>
                        <div className="flex gap-3">
                            {['male', 'female'].map((gender) => (
                                <button
                                    type="button" key={gender}
                                    aria-pressed={profile.gender === gender}
                                    onClick={() => setProfile((p) => ({ ...p, gender }))}
                                    className={`flex-1 h-12 rounded-xl border transition-colors flex items-center justify-center gap-2 text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40 ${profile.gender === gender
                                            ? 'border-cyan-300/60 bg-cyan-300/10 text-cyan-200'
                                            : 'border-white/15 bg-cs-field text-slate-300 hover:border-white/30 hover:text-white'
                                        }`}
                                >
                                    {gender === 'male' ? <Mars size={16} /> : <Venus size={16} />}
                                    {gender === 'male' ? 'Nam' : 'Nữ'}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Section 2: Liên hệ & Bảo mật */}
            <div className="space-y-4">
                <div className={FORM_GROUP_HEAD}>
                    <ShieldCheck size={16} className="text-cyan-300" />
                    <h2 className={FORM_GROUP_TITLE}>Tài khoản & Bảo mật</h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-x-6 gap-y-4">
                    <div>
                        <Label className={FIELD_LABEL}>Email (dùng để đăng nhập, không đổi được)</Label>
                        <div className="relative">
                            {/* Read-only: a quieter field than the ones the customer can change */}
                            <Input
                                className="bg-white/[0.04] border-white/10 text-slate-400 cursor-not-allowed pr-11"
                                value={profile.email}
                                readOnly
                            />
                            <Lock size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500" />
                        </div>
                    </div>

                    <div>
                        <Label htmlFor="profile-phone" className={FIELD_LABEL}>Số điện thoại</Label>
                        <PhoneInput
                            id="profile-phone"
                            className={phoneError ? FIELD_INVALID : undefined}
                            aria-invalid={!!phoneError}
                            aria-describedby={phoneError ? 'profile-phone-error' : undefined}
                            value={profile.phone}
                            onValueChange={(digits) => {
                                setProfile((p) => ({ ...p, phone: digits }));
                                if (phoneError) setPhoneError('');
                            }}
                        />
                        {phoneError && (
                            <p id="profile-phone-error" className={FIELD_ERROR}>
                                {phoneError}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-cs-flat py-2 pl-4 pr-2">
                    <p className="text-sm font-semibold text-white">Mật khẩu</p>
                    <Button type="button" variant="outline" onClick={() => setIsPwdOpen(true)}>
                        <Lock size={14} />
                        Đổi mật khẩu
                    </Button>
                </div>
            </div>
          </div>

            <div className="flex justify-end pt-4 border-t border-white/10">
                <Button onClick={handleSaveProfile} disabled={isSavingProfile} className="h-12 w-full px-10 text-[15px] sm:w-auto">
                    {isSavingProfile ? 'Đang lưu...' : 'Lưu thay đổi'}
                </Button>
            </div>
        </div>
    );

    const renderPagination = () => (
        <div className="mt-8">
            <Pagination>
                <PaginationContent className="flex-wrap justify-center">
                    <PaginationItem>
                        <PaginationPrevious
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            className={currentPage === 1 ? `${PAGER_STEP} ${PAGER_OFF}` : `${PAGER_STEP} ${PAGER_ON}`}
                        />
                    </PaginationItem>

                    {Array.from({ length: totalPages }).map((_, i) => (
                        <PaginationItem key={i}>
                            <PaginationLink
                                isActive={currentPage === i + 1}
                                onClick={() => setCurrentPage(i + 1)}
                                className={currentPage === i + 1 ? PAGER_CURRENT : `${PAGER_ON} border-transparent`}
                            >
                                {i + 1}
                            </PaginationLink>
                        </PaginationItem>
                    ))}

                    <PaginationItem>
                        <PaginationNext
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            className={currentPage === totalPages ? `${PAGER_STEP} ${PAGER_OFF}` : `${PAGER_STEP} ${PAGER_ON}`}
                        />
                    </PaginationItem>
                </PaginationContent>
            </Pagination>
        </div>
    );

    const renderHistorySection = () =>
        isLoadingTx ? (
            <div className={`${HOME_CARD_FLAT} flex items-center justify-center gap-3 px-4 py-10 text-sm text-slate-200`}>
                <div className="w-5 h-5 border-2 border-cyan-300 border-t-transparent rounded-full animate-spin" />
                Đang tải đơn hàng...
            </div>
        ) : txError ? (
            <div className="text-center py-10 px-4 bg-red-500/[0.06] border border-red-400/25 rounded-[20px] space-y-4">
                <div className="text-sm text-red-200">Không tải được danh sách đơn hàng. Vui lòng kiểm tra kết nối mạng rồi bấm &quot;Thử lại&quot;.</div>
                <Button type="button" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                    Thử lại
                </Button>
            </div>
        ) : limitedTransactions.length === 0 ? (
            <div className={`${HOME_CARD} text-center py-12 px-4 space-y-4`}>
                <div className="text-sm text-slate-300">Bạn chưa có đơn hàng nào.</div>
                <Button asChild className="px-6">
                    <Link href="/#promotions">Đặt vé ngay</Link>
                </Button>
                <div className="text-xs text-slate-400">
                    Vé đã mua bằng email này, kể cả khi chưa đăng nhập, sẽ hiện ở đây.
                </div>
            </div>
        ) : (
            <div className="space-y-5">
                {/* Filter by state: only the states this customer's orders have, each with its count ("Tất cả N"
                    is the number of orders). One scrolling row on phones. The rule of the automatic
                    confirmation is on the card of a waiting order (OrderCard). */}
                <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible" role="group" aria-label="Lọc đơn theo trạng thái">
                    {ORDER_FILTERS.filter(
                        (option) => option.key === 'all' || option.key === orderFilter || filterCounts[option.key] > 0
                    ).map((option) => (
                        <button
                            key={option.key}
                            type="button"
                            aria-pressed={orderFilter === option.key}
                            onClick={() => setOrderFilter(option.key)}
                            className={`${FILTER_CHIP} ${orderFilter === option.key ? FILTER_CHIP_ON : FILTER_CHIP_OFF}`}
                        >
                            {option.label}
                            <span className="tabular-nums opacity-70">{option.key === 'all' ? limitedTransactions.length : filterCounts[option.key]}</span>
                        </button>
                    ))}
                    <span className="hidden sm:block ml-auto text-xs text-slate-400">
                        Gồm cả vé mua bằng email này khi chưa đăng nhập
                    </span>
                </div>

                {groups.length === 0 ? (
                    <p className={`${HOME_CARD_FLAT} px-4 py-8 text-center text-sm text-slate-300`}>
                        Không có đơn nào ở mục này.
                    </p>
                ) : null}
                {groups.map((g, idx) => (
                    <div key={idx} className="space-y-3">
                        {/* Month label */}
                        <div className="flex items-center gap-3">
                            <span className="text-xs font-bold uppercase tracking-[0.12em] text-cyan-300">{g.month}</span>
                            <div className="h-px flex-1 bg-white/10" />
                        </div>
                        <div className="grid gap-3">
                            {g.items.map((t: any) => {
                                const secondsLeft = t.payment_status === 'pending' ? secondsLeftToPay(t) : null;
                                return (
                                    <OrderCard
                                        key={t.booking_id}
                                        order={t}
                                        state={orderStateOf(t, secondsLeft)}
                                        secondsLeft={secondsLeft}
                                        onCopy={handleCopy}
                                        onPay={() => handleContinuePayment(t)}
                                        onCancel={() => setCancelTarget(t)}
                                        onOpen={() => {
                                            setSelectedTx(t);
                                            setIsDetailOpen(true);
                                        }}
                                    />
                                );
                            })}
                        </div>
                    </div>
                ))}

                {totalPages > 1 && renderPagination()}
            </div>
        );

    // PC (lg+): the customer and the switch in a card on the left; it stays in view while the orders scroll
    const renderSideCard = () => (
        <aside className={`${HOME_CARD} hidden p-5 lg:sticky lg:top-[108px] lg:block`}>
            <div className="flex items-center gap-3 border-b border-white/10 pb-5">
                <span
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-cyan-300/15 font-display text-xl font-bold text-cyan-200 ring-1 ring-cyan-300/30"
                    aria-hidden="true"
                >
                    {nameInitial(profile.name)}
                </span>
                <div className="min-w-0">
                    <p className="truncate font-display text-base font-bold text-white">{profile.name}</p>
                    <p className="truncate text-sm text-slate-400">{profile.email}</p>
                </div>
            </div>
            <nav className="mt-4 space-y-1" aria-label="Tài khoản">
                {sectionLinks.map((link) => (
                    <button
                        key={link.tab}
                        type="button"
                        aria-current={tab === link.tab ? 'page' : undefined}
                        onClick={() => openAccountPart(link.hash)}
                        className={`${SIDE_LINK} ${tab === link.tab ? SIDE_LINK_ON : SIDE_LINK_OFF}`}
                    >
                        <link.icon size={18} className={tab === link.tab ? 'text-cyan-300' : 'text-slate-400'} />
                        {SECTION_TITLES[link.tab]}
                    </button>
                ))}
                {/* The password has no part of its own: it opens the same dialog as the button in "Thông tin cá nhân" */}
                <button type="button" onClick={() => setIsPwdOpen(true)} className={`${SIDE_LINK} ${SIDE_LINK_OFF}`}>
                    <Lock size={18} className="text-slate-400" />
                    Đổi mật khẩu
                </button>
            </nav>
        </aside>
    );

    // Phone and tablet: the switch as a segmented bar above the content
    const renderSegmentBar = () => (
        <nav className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-cs-deep/70 p-1 lg:hidden" aria-label="Tài khoản">
            {sectionLinks.map((link) => (
                <button
                    key={link.tab}
                    type="button"
                    aria-current={tab === link.tab ? 'page' : undefined}
                    onClick={() => openAccountPart(link.hash)}
                    className={`flex h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/40 ${
                        tab === link.tab ? 'bg-cs-card text-white shadow-[0_1px_0_rgba(255,255,255,0.06)_inset]' : 'text-slate-400 hover:text-white'
                    }`}
                >
                    <link.icon size={16} className={`shrink-0 ${tab === link.tab ? 'text-cyan-300' : ''}`} />
                    <span className="truncate">{SECTION_TITLES[link.tab]}</span>
                </button>
            ))}
        </nav>
    );

    return (
        <ProtectedRoute>
            <UserLayout hideFooter>
                <div className={`${HOME_CONTAINER} ${PAGE_TOP} ${PAGE_BOTTOM}`}>
                    <div className="flex items-center gap-2 text-sm text-slate-300 mb-2">
                        <Link href="/" className="inline-flex items-center min-h-[44px] text-cyan-300 hover:text-cyan-200">
                            Trang chủ
                        </Link>
                        <span className="text-slate-500">›</span>
                        <span className="text-white font-medium">{sectionTitle}</span>
                    </div>

                    <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-8">
                        {renderSideCard()}

                        <div className="min-w-0">
                            {renderSegmentBar()}
                            <h1 className={`${PAGE_TITLE} mb-5 sm:mb-6`}>{sectionTitle}</h1>
                            {/* The part of the address (#profile or the orders); the switch above and the account menu change it */}
                            <Tabs value={tab} className="w-full">
                                <TabsContent value="info" className="mt-0 outline-none">
                                    {renderInfoSection()}
                                </TabsContent>
                                <TabsContent value="history" className="mt-0 outline-none">
                                    {renderHistorySection()}
                                </TabsContent>
                            </Tabs>
                        </div>
                    </div>
                </div>

                <AlertDialog
                    open={Boolean(cancelTarget)}
                    onOpenChange={(open) => {
                        if (!open && !isCancelling) setCancelTarget(null);
                    }}
                >
                    <AlertDialogContent className="max-w-[400px]">
                        <AlertDialogHeader>
                            <AlertDialogTitle className="text-center">Hủy đơn này?</AlertDialogTitle>
                            <AlertDialogDescription className="text-center">
                                Đơn đang chờ thanh toán sẽ bị hủy và bạn cần đặt lại.
                                <span className="block mt-2 text-amber-300">
                                    Nếu bạn vừa chuyển khoản, hãy chọn &quot;Giữ đơn&quot; và chờ xác nhận.
                                </span>
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel disabled={isCancelling}>
                                Giữ đơn
                            </AlertDialogCancel>
                            <AlertDialogAction
                                disabled={isCancelling}
                                onClick={(event) => {
                                    event.preventDefault();
                                    handleCancelOrder();
                                }}
                                className="bg-red-600 hover:bg-red-500"
                            >
                                {isCancelling ? 'Đang hủy...' : 'Hủy đơn'}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>

                <ChangePasswordDialog open={isPwdOpen} onOpenChange={setIsPwdOpen} email={profile.email} />

                <TicketDetailDialog open={isDetailOpen} onOpenChange={setIsDetailOpen} tx={selectedTx} onCopy={handleCopy} />
            </UserLayout>
        </ProtectedRoute>
    );
}
