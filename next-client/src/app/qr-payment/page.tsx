'use client';

import { useEffect, useState, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
    Loader2,
    CheckCircle2,
    XCircle,
    Clock,
    AlertTriangle,
    ChevronRight,
    Copy,
    RefreshCcw,
    ArrowLeft,
    Check,
    Download,
    Info
} from 'lucide-react';
import { toast } from 'sonner';
import UserLayout from '@/layouts/UserLayout';
import BookingSteps, { BOOKING_STEP } from '@/components/user/BookingSteps';
import { buildUrl } from '@/lib/api/http';
import { getPublicBranches } from '@/lib/api/branches';
import { DEFAULT_HOTLINE, openingHoursText, readBranchHotline, SUPPORT_HOURS_TEXT } from '@/lib/branch-hotline';
import { getPublicSchedule } from '@/lib/api/schedule';
import { copyText } from '@/lib/clipboard';
import { fetchBookingStatus, cancelBookingByToken } from '@/lib/api/booking';
import {
    isValidPayCode,
    localDeadlineMs,
    secondsLeft,
    classifyPaymentStatus,
    nextPollDelayMs
} from '@/lib/payment-flow';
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
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { orderItemsOf } from '@/lib/order-items';
import { OrderLinesList, OrderTotals } from '@/components/user/OrderLines';
import { buildQrPngFile, saveQrFile } from '@/lib/save-qr-image';
import { PAGE_TOP } from '@/lib/page-layout';

/** The bank account a payment goes to, taken from the branch's own configuration. */
interface BankInfo {
    bankName: string;
    accountNumber: string;
    accountName: string;
    bankCode: string;
}

// The countdown turns red and warns when this many seconds are left
const LOW_TIME_SECONDS = 120;

const EMPTY_BANK_INFO: BankInfo = { bankName: '', accountNumber: '', accountName: '', bankCode: '' };

const BANK_NAME_TO_CODE: { [key: string]: string } = {
    'MB Bank': 'MB',
    MB: 'MB',
    Vietcombank: 'VCB',
    VCB: 'VCB',
    BIDV: 'BIDV',
    Vietinbank: 'CTG',
    VietinBank: 'CTG',
    Techcombank: 'TCB',
    TCB: 'TCB',
    ACB: 'ACB',
    Sacombank: 'STB',
    OCB: 'OCB',
    VPBank: 'VPB',
    TPBank: 'TPB',
    HDBank: 'HDB'
};

/**
 * Reads the bank account out of a branch's settings. Returns null unless the account is complete (bank, number and
 * holder). There is deliberately no built-in fallback account: a QR that sends money to the wrong account is worse
 * than no QR.
 */
function extractBankInfoFromSettings(settingsStrOrObj: any): BankInfo | null {
    if (!settingsStrOrObj) return null;
    try {
        const settings = typeof settingsStrOrObj === 'string' ? JSON.parse(settingsStrOrObj) : settingsStrOrObj;
        const pc = settings?.payment_config;
        if (!pc) return null;

        const bankName = (pc.bank_name || '').trim();
        const bankCode = (pc.bank_code || BANK_NAME_TO_CODE[bankName] || '').toUpperCase().trim();
        const accountNumber = (pc.account_number || '').trim();
        const accountName = (pc.account_name || '').trim();

        if (bankCode && accountNumber && accountName) {
            return { bankName: bankName || bankCode, bankCode, accountNumber, accountName };
        }
    } catch (e) {
        console.error('Error parsing branch payment config:', e);
    }
    return null;
}

function buildQrUrl(data: any, bank: BankInfo): string {
    const amount = data?.totalAmount || data?.amount || 0;
    // The transfer content is the payment reference the server gave this order. The SePay webhook matches on it.
    const description = `${data?.pay_txt_code} `;
    return `https://img.vietqr.io/image/${bank.bankCode}-${bank.accountNumber}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(description)}&accountName=${encodeURIComponent(bank.accountName)}`;
}

/** The branch's bank account: from the order data saved in this browser, or else from the branch's public page. */
async function resolveBankInfo(data: any): Promise<BankInfo | null> {
    const fromOrder = extractBankInfoFromSettings(data?.branch_settings);
    if (fromOrder) return fromOrder;
    if (!data?.branch_id) return null;
    try {
        const res = await fetch(buildUrl(`/api/branches/${data.branch_id}`), { cache: 'no-store' });
        if (!res.ok) return null;
        const json = await res.json();
        return extractBankInfoFromSettings(json?.branch?.settings);
    } catch {
        return null;
    }
}

/** The saved QR picture's file name, with the order's payment reference. */
function qrFileName(data: any): string {
    return `cinesphere-qr-${data?.pay_txt_code || 'thanh-toan'}.png`;
}

/** One line of the transfer details: what it is, its value and a copy button. */
interface CopyRowItem {
    label: string;
    value: string;
    copy: string;
    // Said in the "copied" toast and the button's label
    copyLabel: string;
    // Shown in the code font: what is typed character by character (account number, transfer content)
    code?: boolean;
    // The two lines a transfer must match exactly (amount and content) get a highlight
    highlight?: boolean;
}

/**
 * The copy rows. Desktop: one line each, label in a fixed column, value, small "Sao chép" button.
 * Phone: the label sits above the value so long values keep their width, and the button is a full touch target.
 */
function CopyRowList({
    rows,
    copiedText,
    onCopy,
    className = ''
}: {
    rows: CopyRowItem[];
    copiedText: string | null;
    onCopy: (row: CopyRowItem) => void;
    className?: string;
}) {
    return (
        <div className={`rounded-xl border border-white/10 overflow-hidden divide-y divide-white/[0.06] ${className}`}>
            {rows.map((row) => {
                const isCopied = copiedText === row.copy;
                return (
                    <div
                        key={row.label}
                        className={`grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[130px_minmax(0,1fr)_auto] items-center gap-x-3 px-3 sm:px-3.5 py-1 sm:py-1.5 min-h-[48px] ${row.highlight ? 'bg-emerald-500/[0.08]' : ''}`}
                    >
                        <span className="col-start-1 row-start-1 text-xs sm:text-[13px] text-gray-400">{row.label}</span>
                        <span
                            className={`col-start-1 row-start-2 sm:col-start-2 sm:row-start-1 min-w-0 break-words text-sm text-white ${row.code ? 'code-text' : 'font-semibold tabular-nums'}`}
                        >
                            {row.value}
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            aria-label={`Sao chép ${row.copyLabel}`}
                            onClick={() => onCopy(row)}
                            className="col-start-2 row-start-1 row-span-2 sm:col-start-3 sm:row-span-1 h-11 sm:h-9 min-w-[76px] px-3 gap-1 rounded-lg bg-transparent border-cyan-300/35 text-xs font-bold text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
                        >
                            {isCopied ? (
                                <>
                                    <Check className="text-emerald-400 animate-in zoom-in" />
                                    Đã chép
                                </>
                            ) : (
                                'Sao chép'
                            )}
                        </Button>
                    </div>
                );
            })}
        </div>
    );
}

/** A card title as on /booking: sentence case after a blue bar. */
function SectionTitle({ children }: { children: ReactNode }) {
    return (
        <span className="flex items-center gap-2.5 text-base font-bold text-white">
            <span className="w-1.5 h-6 shrink-0 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full" />
            <span>{children}</span>
        </span>
    );
}

export default function QRPaymentPage() {
    const router = useRouter();
    const [paymentData, setPaymentData] = useState<any>(null);
    // The page does not download the order from the server. What it shows (the order's lines from the create answer)
    // was saved in this browser when the order was placed. The server only hands out the payment status.
    const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
    const [copiedText, setCopiedText] = useState<string | null>(null);
    const [timeLeft, setTimeLeft] = useState<number>(0);
    const [isChecking, setIsChecking] = useState(false);
    const [isLoadingDetails, setIsLoadingDetails] = useState(true);
    const [showUnpaidDialog, setShowUnpaidDialog] = useState(false);
    const [showExpiredDialog, setShowExpiredDialog] = useState(false);
    const [showCancelDialog, setShowCancelDialog] = useState(false);
    // 'expired' = the 10 minutes ran out. 'closed' = the server says the order was cancelled or expired.
    const [closedReason, setClosedReason] = useState<'expired' | 'closed'>('expired');
    const [bankConfigMissing, setBankConfigMissing] = useState(false);
    const [bankInfo, setBankInfo] = useState<BankInfo>(EMPTY_BANK_INFO);
    const [qrFailed, setQrFailed] = useState(false);
    // Bottom edge of the fixed site header, so the countdown bar sticks right under it whatever its height is
    const [headerOffset, setHeaderOffset] = useState(85);
    // The branch's hotline read from the public branch list, when the saved order does not carry one
    const [listedHotline, setListedHotline] = useState('');
    // "Lưu ảnh QR" (phone): the PNG is built ahead, so the share sheet opens straight from the tap (Safari needs that)
    const qrFileRef = useRef<File | null>(null);
    const [isSavingQr, setIsSavingQr] = useState(false);

    const paymentDataRef = useRef<any>(null);
    // Set when the payment is over (paid, cancelled, expired): the countdown and the status checks stop.
    const finishedRef = useRef(false);
    const expiredHandledRef = useRef(false);

    // Prefetch trang đích để tránh lag sau khi thanh toán xong
    useEffect(() => {
        router.prefetch('/checkout');
        router.prefetch('/checkout');
        router.prefetch('/');
    }, [router]);

    const clearPaymentStorage = () => {
        localStorage.removeItem('qrPaymentData');
        localStorage.removeItem('qrPaymentEndTime');
    };

    const orderIdentity = () => {
        const data = paymentDataRef.current;
        return {
            data,
            bookingId: Number(data?.bookingId || data?.booking_id) || 0,
            orderToken: String(data?.order_token || '')
        };
    };

    /** Takes the customer to the success page. Callers make sure it runs only once. */
    const goToSuccess = () => {
        const data = paymentDataRef.current;
        if (data) {
            localStorage.setItem(
                'lastCheckoutOrder',
                JSON.stringify({
                    ...data,
                    payment_status: 'paid',
                    paidAt: new Date().toISOString()
                })
            );
        }
        localStorage.removeItem('pendingOrder');
        clearPaymentStorage();
        toast.success('Thanh toán thành công!');
        router.replace('/checkout');
    };

    const handleSuccess = () => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        goToSuccess();
    };

    /** The server says the order can no longer be paid (cancelled, failed or expired). */
    const handleClosed = () => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        clearPaymentStorage();
        setClosedReason('closed');
        setShowExpiredDialog(true);
    };

    /**
     * The countdown reached zero (15 seconds before the server's deadline). Runs once. The order is NOT cancelled
     * here: "cancelled" means the customer gave up, while a transfer the bank made in time but reports a little late
     * must still be confirmed. The server closes the order itself at the deadline. One last status check catches a
     * payment that just arrived.
     */
    const handleExpired = async () => {
        if (expiredHandledRef.current || finishedRef.current) return;
        expiredHandledRef.current = true;
        finishedRef.current = true;

        const { bookingId, orderToken } = orderIdentity();
        if (bookingId && orderToken) {
            const result = await fetchBookingStatus(bookingId, orderToken);
            if (result.ok && classifyPaymentStatus(result.data.payment_status) === 'paid') {
                goToSuccess();
                return;
            }
        }

        clearPaymentStorage();
        setClosedReason('expired');
        setShowExpiredDialog(true);
    };

    useEffect(() => {
        let isCancelled = false;
        let timerId: ReturnType<typeof setInterval> | undefined;

        let data: any = null;
        try {
            const saved = localStorage.getItem('qrPaymentData');
            data = saved ? JSON.parse(saved) : null;
        } catch {
            data = null;
        }

        if (!data) {
            router.replace('/booking');
            return;
        }

        // An order needs its payment reference and its order token. Without them the page cannot build a correct
        // transfer or read the payment status, so it asks the customer to start again.
        const payCode = data.pay_txt_code || data.orderId;
        const bookingId = data.bookingId || data.booking_id;
        const storedEnd = Number(localStorage.getItem('qrPaymentEndTime'));
        const deadlineMs =
            Number.isFinite(storedEnd) && storedEnd > 0
                ? storedEnd
                : localDeadlineMs(data.payment_expires_at, Number(data.server_clock_offset_ms) || 0);

        if (!bookingId || !data.order_token || !isValidPayCode(payCode) || !deadlineMs) {
            clearPaymentStorage();
            toast.error('Không tìm thấy đơn đang chờ thanh toán. Vui lòng đặt vé lại.');
            router.replace('/booking');
            return;
        }
        localStorage.setItem('qrPaymentEndTime', String(deadlineMs));

        const order = { ...data, pay_txt_code: payCode, orderId: payCode };
        setPaymentData(order);
        paymentDataRef.current = order;

        resolveBankInfo(order).then((bank) => {
            if (isCancelled) return;
            if (bank) {
                setBankInfo(bank);
                setQrCodeUrl(buildQrUrl(order, bank));
            } else {
                setBankConfigMissing(true);
            }
            setIsLoadingDetails(false);
        });

        const updateTimer = () => {
            const remaining = secondsLeft(deadlineMs);
            setTimeLeft(remaining);
            if (remaining <= 0) {
                if (timerId) clearInterval(timerId);
                handleExpired();
            }
        };

        updateTimer(); // Initial call
        timerId = setInterval(updateTimer, 1000);

        return () => {
            isCancelled = true;
            if (timerId) clearInterval(timerId);
        };
    }, [router]);

    useEffect(() => {
        const measure = () => {
            const header = document.querySelector('header');
            setHeaderOffset(header ? Math.round(header.getBoundingClientRect().bottom) : 85);
        };
        measure();
        const settleTimer = setTimeout(measure, 500);
        window.addEventListener('resize', measure);
        window.addEventListener('scroll', measure, { passive: true });
        return () => {
            clearTimeout(settleTimer);
            window.removeEventListener('resize', measure);
            window.removeEventListener('scroll', measure);
        };
    }, []);

    // Build the QR picture ahead on a phone, where the "Lưu ảnh QR" button shows
    useEffect(() => {
        qrFileRef.current = null;
        if (!qrCodeUrl || !window.matchMedia('(max-width: 639px)').matches) return;
        let isCancelled = false;
        buildQrPngFile(qrCodeUrl, qrFileName(paymentDataRef.current))
            .then((file) => {
                if (!isCancelled) qrFileRef.current = file;
            })
            .catch(() => {
                // Built again on the tap, which reports the failure
            });
        return () => {
            isCancelled = true;
        };
    }, [qrCodeUrl]);

    // The order's branch hotline, as on the result page: the saved order first, else the branch's public record
    const savedHotline = readBranchHotline(paymentData?.branch_phone, paymentData?.branch_settings);
    useEffect(() => {
        const branchId = Number(paymentData?.branch_id);
        if (!branchId || savedHotline) return;
        let isCancelled = false;
        getPublicBranches()
            .then((branches) => {
                if (isCancelled) return;
                const found = (branches?.items || []).find((branch: any) => Number(branch.id) === branchId);
                setListedHotline(readBranchHotline(found?.phone, found?.settings));
            })
            .catch(() => {
                // No branch list: the site-wide number is shown
            });
        return () => {
            isCancelled = true;
        };
    }, [paymentData?.branch_id, savedHotline]);
    const hotline = savedHotline || listedHotline || DEFAULT_HOTLINE;

    // The branch's opening hours (from its showtimes, as on the booking page), shown with the support line
    const [branchHours, setBranchHours] = useState<{ opensAt: string | null; closesAt: string | null }>({ opensAt: null, closesAt: null });
    useEffect(() => {
        const branchId = Number(paymentData?.branch_id);
        if (!branchId) return;
        let isCancelled = false;
        getPublicSchedule(branchId)
            .then((schedule) => {
                if (!isCancelled) setBranchHours({ opensAt: schedule.opens_at, closesAt: schedule.closes_at });
            })
            .catch(() => {
                // No schedule: the support line is shown without hours
            });
        return () => {
            isCancelled = true;
        };
    }, [paymentData?.branch_id]);

    // --- Auto polling: ask the server for the payment status until the payment is over ---
    useEffect(() => {
        const bookingId = Number(paymentData?.bookingId || paymentData?.booking_id) || 0;
        const orderToken = String(paymentData?.order_token || '');
        if (!bookingId || !orderToken) return;

        let isCancelled = false;
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        let consecutiveFailures = 0;

        const schedule = (delayMs: number) => {
            if (!isCancelled && !finishedRef.current) timeoutId = setTimeout(checkStatus, delayMs);
        };

        async function checkStatus() {
            if (isCancelled || finishedRef.current) return;

            // No checks while the tab is hidden. The visibility handler below checks again as soon as it is shown.
            if (typeof document !== 'undefined' && document.hidden) {
                schedule(nextPollDelayMs(0));
                return;
            }

            const result = await fetchBookingStatus(bookingId, orderToken);
            if (isCancelled || finishedRef.current) return;

            if (result.ok) {
                consecutiveFailures = 0;
                const outcome = classifyPaymentStatus(result.data.payment_status);
                if (outcome === 'paid') {
                    handleSuccess();
                    return;
                }
                if (outcome === 'closed') {
                    handleClosed();
                    return;
                }
            } else if (result.httpStatus === 404) {
                // The token no longer matches an order: there is nothing left to wait for
                handleClosed();
                return;
            } else {
                consecutiveFailures += 1;
                if (consecutiveFailures === 3) {
                    toast.warning('Chưa kết nối được để kiểm tra thanh toán. Trang đang tự thử lại...', { id: 'qr-offline' });
                }
            }

            schedule(nextPollDelayMs(consecutiveFailures));
        }

        const onVisibilityChange = () => {
            if (!document.hidden && !finishedRef.current) {
                if (timeoutId) clearTimeout(timeoutId);
                checkStatus();
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);

        checkStatus();

        return () => {
            isCancelled = true;
            if (timeoutId) clearTimeout(timeoutId);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [paymentData]);

    const formatTime = (seconds: number) => {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')} `;
    };

    const isLowTime = timeLeft > 0 && timeLeft <= LOW_TIME_SECONDS;
    const amountNumber = Number(paymentData?.totalAmount || paymentData?.amount || 0);
    const amountText = `${amountNumber.toLocaleString('vi-VN')} ₫`;

    const copyToClipboard = async (text: string, label: string) => {
        const copied = await copyText(text);
        if (copied) {
            setCopiedText(text);

            toast.success(`Đã sao chép ${label}`, {
                description: text,
                className: 'bg-[#0f172a] border-white/10 text-white',
                descriptionClassName: 'text-gray-400'
            });

            setTimeout(() => setCopiedText(null), 2000);
        } else {
            toast.error('Không sao chép được, hãy nhấn giữ vào nội dung để chọn');
        }
    };

    const handleSaveQr = async () => {
        if (!qrCodeUrl || isSavingQr) return;
        setIsSavingQr(true);
        try {
            const file = qrFileRef.current || (await buildQrPngFile(qrCodeUrl, qrFileName(paymentData)));
            qrFileRef.current = file;
            const outcome = await saveQrFile(file);
            if (outcome === 'downloaded') toast.success('Đã lưu ảnh QR');
        } catch {
            toast.error('Không lưu được ảnh, bạn nhấn giữ vào mã QR để lưu');
        } finally {
            setIsSavingQr(false);
        }
    };

    const handleCheckPayment = async () => {
        const { bookingId, orderToken } = orderIdentity();
        if (!bookingId || !orderToken) {
            toast.error('Không tìm thấy thông tin đơn hàng');
            return;
        }

        setIsChecking(true);
        const result = await fetchBookingStatus(bookingId, orderToken);
        setIsChecking(false);

        if (!result.ok) {
            toast.error(
                result.httpStatus === 404 ? 'Không tìm thấy đơn hàng' : 'Lỗi kết nối, vui lòng thử lại'
            );
            return;
        }

        const outcome = classifyPaymentStatus(result.data.payment_status);
        if (outcome === 'paid') {
            handleSuccess();
        } else if (outcome === 'closed') {
            handleClosed();
        } else {
            setShowUnpaidDialog(true);
        }
    };

    const openCancelDialog = () => {
        setShowCancelDialog(true);
    };

    const performCancelPayment = async () => {
        const { bookingId, orderToken } = orderIdentity();
        // Stop counting and checking: the customer chose to leave
        finishedRef.current = true;

        let httpStatus: number | null = 200;
        if (bookingId && orderToken) {
            ({ httpStatus } = await cancelBookingByToken(bookingId, orderToken));
        }

        // 409: it was paid after all
        if (httpStatus === 409) {
            toast.info('Đơn này đã được thanh toán nên không hủy được.');
            goToSuccess();
            return;
        }

        clearPaymentStorage();
        if (httpStatus === null) {
            toast.info('Chưa hủy được đơn vì mất kết nối. Đơn chưa thanh toán sẽ tự hết hạn khi hết giờ thanh toán.');
        } else {
            toast.info('Đã hủy đơn');
        }
        router.replace('/booking');
    };

    // The branch has no complete bank account: do not show a QR that could send money to the wrong place
    if (bankConfigMissing) {
        return (
            <UserLayout className="bg-[#050915]" hideFooter>
                <div className="relative min-h-screen">
                    <div className="relative z-10 max-w-md mx-auto px-4 pt-28 text-center text-white space-y-5">
                        <AlertTriangle className="w-12 h-12 text-amber-400 mx-auto" />
                        <h1 className="text-xl font-bold">Chưa thể thanh toán chuyển khoản</h1>
                        <p className="text-gray-300 leading-relaxed">
                            Chi nhánh này chưa có tài khoản nhận chuyển khoản nên chưa thể thanh toán bằng mã QR.
                            Vui lòng gọi hotline <span className="font-bold text-blue-400 whitespace-nowrap">{hotline}</span> để được hỗ trợ đặt vé.
                        </p>
                        <Button onClick={performCancelPayment} className="bg-red-600 hover:bg-red-500 text-white">
                            Hủy đơn và quay lại
                        </Button>
                    </div>
                </div>
            </UserLayout>
        );
    }

    // The transfer details. Amount and content come first: a transfer must match them exactly.
    const payCode = String(paymentData?.pay_txt_code || '');
    const keyRows: CopyRowItem[] = [
        { label: 'Số tiền', value: amountText, copy: String(amountNumber), copyLabel: 'số tiền', highlight: true },
        { label: 'Nội dung CK', value: payCode, copy: payCode, copyLabel: 'nội dung chuyển khoản', code: true, highlight: true }
    ];
    const accountRows: CopyRowItem[] = [
        { label: 'Số tài khoản', value: bankInfo.accountNumber || '—', copy: bankInfo.accountNumber, copyLabel: 'số tài khoản', code: true },
        { label: 'Ngân hàng', value: bankInfo.bankName || '—', copy: bankInfo.bankName, copyLabel: 'ngân hàng' },
        { label: 'Chủ tài khoản', value: bankInfo.accountName || '—', copy: bankInfo.accountName, copyLabel: 'chủ tài khoản' }
    ];
    const copyRow = (row: CopyRowItem) => copyToClipboard(row.copy, row.copyLabel);

    return (
        <UserLayout className="bg-[#050915]" hideFooter>
            <div className="relative min-h-screen pb-28 sm:pb-20">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(30,58,138,0.2),transparent_70%)] pointer-events-none" />

                {/* Phone: little room above the steps, so the QR card (QR, amount, content, warning) fits the first screen */}
                <div className={`relative z-10 max-w-5xl mx-auto px-4 ${PAGE_TOP}`}>
                    <div className="py-1 sm:py-4 px-1">
                        <BookingSteps current={BOOKING_STEP.payment} />
                    </div>

                    {/* Countdown, status and (from sm up) the two actions: sticks under the site header, always in sight */}
                    <div className="sticky z-50 mb-3 sm:mb-4 -mx-1 px-1" style={{ top: headerOffset }}>
                        <div className="bg-[#0f172a]/90 backdrop-blur-xl border border-white/15 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.5)]">
                            <div className="flex items-center gap-3">
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <Loader2 className="w-4 h-4 animate-spin text-blue-400 shrink-0" />
                                        <span className="truncate text-xs sm:text-sm font-bold text-gray-200">Đang chờ thanh toán...</span>
                                    </div>
                                    <p className="hidden md:block text-xs text-gray-500 mt-0.5">
                                        Hãy chuyển khoản trước khi hết giờ. Trang tự cập nhật khi nhận được tiền.
                                    </p>
                                </div>
                                <div
                                    className={`shrink-0 flex items-center gap-2 px-3 py-1 rounded-xl border ${isLowTime ? 'bg-red-500/10 border-red-500/30' : 'bg-white/5 border-white/15'}`}
                                >
                                    <span className="text-xs text-gray-400">Còn</span>
                                    <span
                                        className={`text-lg font-black tabular-nums ${isLowTime ? 'text-red-400 animate-pulse' : 'text-white'}`}
                                    >
                                        {formatTime(timeLeft)}
                                    </span>
                                </div>
                                {/* On a phone these two live in the fixed bar at the bottom */}
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={openCancelDialog}
                                    className="hidden sm:inline-flex h-11 px-4 shrink-0 rounded-xl bg-white/5 border border-white/15 text-sm font-bold text-gray-300 hover:bg-white/10 hover:text-red-400 active:scale-95"
                                >
                                    Hủy đơn
                                </Button>
                                <Button
                                    type="button"
                                    onClick={handleCheckPayment}
                                    disabled={isChecking}
                                    className="hidden sm:inline-flex h-11 px-5 shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-sm font-bold text-white shadow-none active:scale-95"
                                >
                                    {isChecking ? (
                                        <>
                                            <Loader2 className="animate-spin" />
                                            Đang kiểm tra...
                                        </>
                                    ) : (
                                        'Kiểm tra thanh toán'
                                    )}
                                </Button>
                            </div>
                            {isLowTime && (
                                <p className="text-xs text-red-300 mt-1">
                                    Sắp hết giờ. Nếu chưa chuyển, hãy chuyển ngay; chuyển sau khi hết giờ sẽ không được xác nhận tự động. Nếu đã chuyển, hãy giữ trang này mở để chờ xác nhận.
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6 lg:gap-8 items-start">
                        {/* LEFT: THE QR. On a phone this card also holds the amount, the content and a short warning. */}
                        <div className="lg:col-span-2">
                            <Card className="bg-[#1a2744] border-white/[0.22] text-white overflow-hidden shadow-2xl rounded-2xl">
                                <CardHeader className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-5">
                                    <CardTitle className="flex items-center justify-between gap-3 text-base leading-6">
                                        <SectionTitle>Quét mã VietQR</SectionTitle>
                                        <span className="sm:hidden text-lg font-black text-emerald-400 tabular-nums whitespace-nowrap">
                                            {amountText}
                                        </span>
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="px-4 pt-3 pb-4 sm:p-5">
                                    <div className="hidden sm:block text-center mb-4">
                                        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Số tiền cần chuyển</p>
                                        <p className="text-3xl font-black text-emerald-400 tabular-nums tracking-tight">{amountText}</p>
                                    </div>
                                    <div className="bg-white p-2 sm:p-3 rounded-2xl flex justify-center sm:border-4 sm:border-white/10 shadow-[0_0_40px_rgba(255,255,255,0.05)]">
                                        {qrFailed ? (
                                            <div className="h-[232px] sm:h-auto sm:aspect-square flex items-center justify-center text-center text-sm text-gray-700 p-4">
                                                Không tải được mã QR. Hãy chuyển khoản thủ công theo phần &quot;Thông tin chuyển khoản&quot; bên dưới.
                                            </div>
                                        ) : qrCodeUrl ? (
                                            // Phone: a fixed height keeps the card inside the first screen; desktop: the column's width
                                            <img
                                                src={qrCodeUrl}
                                                alt="Mã QR chuyển khoản VietQR"
                                                onError={() => setQrFailed(true)}
                                                className="h-[232px] w-auto sm:h-auto sm:w-full rounded-lg"
                                            />
                                        ) : (
                                            <div className="h-[232px] aspect-[540/640] sm:h-auto sm:w-full bg-gray-800 animate-pulse rounded-lg" />
                                        )}
                                    </div>

                                    {/* Phone: save the QR, to pick it in the banking app's "scan from image" */}
                                    {!qrFailed && (
                                        <div className="sm:hidden mt-2 flex items-center gap-3">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                onClick={handleSaveQr}
                                                disabled={!qrCodeUrl || isSavingQr}
                                                className="h-11 px-3 shrink-0 rounded-xl bg-transparent border-cyan-300/40 text-sm font-bold text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
                                            >
                                                {isSavingQr ? <Loader2 className="animate-spin" /> : <Download />}
                                                Lưu ảnh QR
                                            </Button>
                                            <span className="text-xs leading-4 text-gray-400">Mở app ngân hàng, chọn quét từ ảnh</span>
                                        </div>
                                    )}

                                    {/* Phone: the two lines a transfer must match, right under the QR */}
                                    <CopyRowList rows={keyRows} copiedText={copiedText} onCopy={copyRow} className="sm:hidden mt-2" />
                                    <p className="sm:hidden mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[13px] leading-[18px] text-amber-200">
                                        Chuyển đúng <b className="text-amber-100">{amountText}</b> trong một lần, giữ nguyên nội dung chuyển khoản.
                                    </p>

                                    {/* Desktop: the full warning */}
                                    <div className="hidden sm:flex mt-4 items-start gap-2.5 text-[13px] leading-relaxed text-amber-200/90 bg-amber-500/10 py-3 px-4 rounded-xl border border-amber-500/20">
                                        <Info className="w-4 h-4 mt-0.5 text-amber-400 shrink-0" />
                                        <span>
                                            Chuyển đúng <b className="text-amber-100">{amountText}</b> trong một lần và giữ nguyên nội dung chuyển khoản.
                                            Chuyển sai số tiền, chia nhiều lần hoặc chuyển sau khi hết giờ thì vé không được xác nhận tự động mà phải chờ
                                            nhân viên kiểm tra.
                                        </span>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>

                        {/* RIGHT: TRANSFER DETAILS, ORDER, HELP */}
                        <div className="lg:col-span-3 space-y-4 sm:space-y-6">
                            {/* For paying from a banking app on the same device: copy each line into the app */}
                            <Card className="bg-[#1a2744] border-white/[0.22] text-white overflow-hidden shadow-xl rounded-2xl">
                                <CardHeader className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-5">
                                    <CardTitle className="text-base leading-6">
                                        <SectionTitle>Thông tin chuyển khoản</SectionTitle>
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="p-4 sm:p-5 space-y-3">
                                    <p className="text-xs sm:text-[13px] text-gray-400">Chuyển bằng app ngân hàng: sao chép từng dòng rồi dán vào app.</p>
                                    {/* Desktop: all five lines. Phone: the amount and content are already in the QR card. */}
                                    <CopyRowList rows={[...keyRows, ...accountRows]} copiedText={copiedText} onCopy={copyRow} className="hidden sm:block" />
                                    <CopyRowList rows={accountRows} copiedText={copiedText} onCopy={copyRow} className="sm:hidden" />
                                </CardContent>

                                {/* Order details, folded */}
                                <Accordion type="multiple" defaultValue={[]} className="w-full border-t border-white/10">
                                    <AccordionItem value="order-details" className="border-b-0 px-4 sm:px-5">
                                        <AccordionTrigger className="hover:no-underline py-4">
                                            <SectionTitle>Chi tiết đơn hàng</SectionTitle>
                                        </AccordionTrigger>
                                        <AccordionContent className="pt-2 pb-5 space-y-4">
                                            {isLoadingDetails ? (
                                                <div className="py-8 flex flex-col items-center justify-center gap-3">
                                                    <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
                                                    <p className="text-sm font-medium text-gray-400">Đang tải chi tiết đơn hàng...</p>
                                                </div>
                                            ) : (
                                                <div className="space-y-5">
                                                    {/* The order's lines and totals, as saved by the booking page from the server's answer */}
                                                    <OrderLinesList items={orderItemsOf(paymentData)} />
                                                    <OrderTotals
                                                        items={orderItemsOf(paymentData)}
                                                        discountAmount={Number(paymentData?.voucher_discount_amount || 0)}
                                                        total={Number(paymentData?.totalAmount || paymentData?.amount || 0)}
                                                        voucherCode={paymentData?.voucher_code}
                                                        voucherDescription={paymentData?.voucher_details?.description}
                                                    />
                                                </div>
                                            )}
                                        </AccordionContent>
                                    </AccordionItem>
                                </Accordion>
                            </Card>

                            {/* HOW IT WORKS */}
                            <div className="bg-gradient-to-br from-blue-500/10 to-emerald-500/5 border border-white/10 rounded-2xl overflow-hidden shadow-lg">
                                <div className="p-4 space-y-4">
                                    <div className="flex gap-4 items-start">
                                        <div className="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center shrink-0 border border-blue-500/20 text-blue-400 font-black text-sm">
                                            1
                                        </div>
                                        <div className="text-sm text-gray-300 leading-relaxed pt-1">
                                            <strong className="text-white">Xác nhận tự động:</strong> khi bạn chuyển đúng số tiền, đúng nội dung và trước khi hết giờ,
                                            hệ thống xác nhận và gửi mã đặt vé qua email ngay khi nhận được tiền. Bạn không cần tải lại trang.
                                        </div>
                                    </div>
                                    <div className="flex gap-4 items-start">
                                        <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0 border border-emerald-500/20 text-emerald-400 font-black text-sm">
                                            2
                                        </div>
                                        <div className="text-sm text-gray-300 leading-relaxed pt-1">
                                            <strong className="text-white">Đã chuyển khoản mà chưa thấy xác nhận?</strong> Bấm{' '}
                                            <span className="text-emerald-400 font-bold">"Kiểm tra thanh toán"</span> để kiểm tra lại ngay.
                                        </div>
                                    </div>
                                </div>
                                <div className="bg-white/5 px-4 py-3 border-t border-white/5 flex items-center gap-2">
                                    <span className="text-xs text-gray-400 font-medium">
                                        {SUPPORT_HOURS_TEXT}
                                        {openingHoursText(branchHours.opensAt, branchHours.closesAt)}:
                                    </span>
                                    <a href={`tel:${hotline.replace(/[^0-9+]/g, '')}`} className="shrink-0 whitespace-nowrap text-sm text-blue-400 font-black tracking-tight">
                                        {hotline}
                                    </a>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* FIXED ACTION BAR - Phone (from sm up the two actions sit in the countdown bar) */}
            <div className="sm:hidden fixed bottom-0 left-0 right-0 px-4 pt-3 pb-5 bg-[#050915] border-t border-white/10 z-[60] flex items-center gap-3 shadow-[0_-10px_40px_rgba(0,0,0,0.8)]">
                <Button
                    onClick={openCancelDialog}
                    aria-label="Hủy đơn"
                    className="h-12 px-4 bg-white/5 border border-white/10 text-gray-300 hover:text-red-400 hover:bg-red-500/10 rounded-2xl transition-all duration-300 flex items-center justify-center gap-2 shrink-0 active:scale-95 shadow-none"
                >
                    <XCircle className="w-5 h-5" />
                    <span className="font-bold text-sm">Hủy đơn</span>
                </Button>

                <Button
                    onClick={handleCheckPayment}
                    disabled={isChecking}
                    className="flex-1 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white h-12 text-base font-bold rounded-2xl transition-all duration-300 shadow-none transform active:scale-95"
                >
                    {isChecking ? (
                        <>
                            <Loader2 className="w-6 h-6 mr-2 animate-spin" />
                            <span>Đang kiểm tra...</span>
                        </>
                    ) : (
                        <span>Kiểm tra thanh toán</span>
                    )}
                </Button>
            </div>

            {/* Unpaid Dialog */}
            <AlertDialog open={showUnpaidDialog} onOpenChange={setShowUnpaidDialog}>
                <AlertDialogContent className="bg-[#0f172a] border-white/10 text-white max-w-[400px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold text-amber-400 text-center">
                            Chưa nhận được thanh toán
                        </AlertDialogTitle>
                        <AlertDialogDescription className="text-gray-300 text-base leading-relaxed text-center">
                            Ngân hàng đôi khi cần 1-2 phút để báo tiền về. Trang sẽ tự cập nhật ngay khi nhận được tiền.
                            <br />
                            <br />
                            Nếu bạn đã chuyển khoản mà sau 5 phút vẫn chưa thấy xác nhận, vui lòng liên hệ hotline{' '}
                            <span className="font-bold text-blue-400 whitespace-nowrap">{hotline}</span> và cung cấp nội dung chuyển khoản.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogAction
                            onClick={() => setShowUnpaidDialog(false)}
                            className="w-full h-11 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-bold rounded-xl shadow-[0_4px_20px_rgba(16,185,129,0.3)] transition-all duration-300 transform active:scale-95"
                        >
                            Tiếp tục chờ
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Expired / closed dialog */}
            <AlertDialog open={showExpiredDialog} onOpenChange={() => { }}>
                <AlertDialogContent className="bg-[#0f172a] border-white/10 text-white max-w-[400px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold text-red-400 text-center">
                            {closedReason === 'expired' ? 'Hết thời gian thanh toán' : 'Đơn hàng không còn hiệu lực'}
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="text-gray-300 text-base leading-relaxed text-center space-y-3">
                                <p>
                                    {closedReason === 'expired'
                                        ? 'Đơn hàng của bạn đã hết hạn thanh toán (10 phút).'
                                        : 'Đơn hàng đã bị hủy hoặc đã hết hạn thanh toán.'}{' '}
                                    Vui lòng đặt vé lại nếu bạn muốn tiếp tục.
                                </p>
                                <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-sm text-left space-y-2">
                                    <p className="text-amber-300 font-bold">Nếu bạn đã chuyển khoản</p>
                                    <p>
                                        Đơn đã hết hạn nên hệ thống không tự xác nhận. Nhân viên sẽ đối chiếu khoản chuyển và xác nhận vé
                                        (hoặc hoàn tiền) cho bạn. Cần hỗ trợ nhanh, liên hệ hotline{' '}
                                        <span className="font-bold text-blue-400 whitespace-nowrap">{hotline}</span> và cung cấp thông tin dưới đây.
                                    </p>
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="min-w-0">
                                            Nội dung chuyển khoản:{' '}
                                            <span className="code-text text-white break-all">{paymentData?.pay_txt_code}</span>
                                        </p>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            aria-label="Sao chép nội dung chuyển khoản"
                                            onClick={() => copyToClipboard(String(paymentData?.pay_txt_code || ''), 'nội dung chuyển khoản')}
                                            className="h-11 w-11 min-h-[44px] min-w-[44px] p-0 shrink-0 border-white/20 bg-transparent text-gray-200"
                                        >
                                            <Copy className="w-5 h-5" />
                                        </Button>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="min-w-0">
                                            Số tiền: <span className="font-bold text-white">{amountText}</span>
                                        </p>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            aria-label="Sao chép số tiền"
                                            onClick={() => copyToClipboard(String(amountNumber), 'số tiền')}
                                            className="h-11 w-11 min-h-[44px] min-w-[44px] p-0 shrink-0 border-white/20 bg-transparent text-gray-200"
                                        >
                                            <Copy className="w-5 h-5" />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogAction
                            onClick={() => {
                                setShowExpiredDialog(false);
                                router.replace('/booking');
                            }}
                            className="w-full h-11 bg-gradient-to-r from-red-600 to-red-500 hover:from-red-500 hover:to-red-400"
                        >
                            Quay lại đặt vé
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
                <AlertDialogContent className="bg-[#0f172a] border-white/10 text-white max-w-[400px]">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="text-xl font-bold text-white text-center">Hủy đơn này?</AlertDialogTitle>
                        <AlertDialogDescription className="text-gray-300 text-center">
                            Đơn sẽ bị hủy và bạn quay lại trang đặt vé.
                            <br />
                            <span className="text-amber-300">Nếu bạn vừa chuyển khoản, hãy chọn &quot;Giữ đơn&quot; và chờ xác nhận.</span>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 bg-white/5 border-white/10 text-gray-300 hover:bg-white/10 hover:text-white">
                            Giữ đơn
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setShowCancelDialog(false);
                                performCancelPayment();
                            }}
                            className="h-11 bg-red-600 hover:bg-red-700 text-white"
                        >
                            Hủy đơn
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </UserLayout>
    );
}
