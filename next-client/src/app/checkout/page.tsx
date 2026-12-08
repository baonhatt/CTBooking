'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { motion } from 'framer-motion';
import { Check, Clock, Copy, Loader2, X } from 'lucide-react';
import UserLayout from '@/layouts/UserLayout';
import BookingSteps, { BOOKING_STEP, BOOKING_STEP_LABELS } from '@/components/user/BookingSteps';
import { toast } from 'sonner';
import { copyText } from '@/lib/clipboard';
import { getPublicBranches } from '@/lib/api/branches';
import { getPublicSchedule } from '@/lib/api/schedule';
import { fetchBookingStatus } from '@/lib/api';
import { classifyPaymentStatus } from '@/lib/payment-flow';
import { useAuthState } from '@/hooks/useAuthState';
import { voucherScopeLabel } from '@shared/booking-invoice';
import { discountKindOfItems, orderItemsOf } from '@/lib/order-items';
import { CheckoutOrderLines } from '@/components/user/CheckoutOrderLines';
import { DEFAULT_HOTLINE, openingHoursText, readBranchHotline, telHref } from '@/lib/branch-hotline';
import { PAGE_TOP } from '@/lib/page-layout';

/*
 * The payment result page (/success-payment only redirects here). It shows the order this browser saved and asks the
 * server only whether it is paid.
 *
 * In this file, in order:
 *   CONSTANTS  - how long a saved order is kept, when "processing" counts as slow
 *   HELPERS    - money and time text
 *   PARTS      - the status banner, a titled card, a label/value row
 *   PAGE       - reading the order, confirming the payment, the branch details, then the layout:
 *                banner on top; on lg two columns (code card with the branch | order, receiver, way back);
 *                on a phone one column in that same order
 */

// ==================== CONSTANTS ====================

// The result page reads the order this browser saved. A paid order is kept for a day, so a refresh or a trip to the
// home page does not lose it, and a shared device does not keep customer details for long.
const SAVED_ORDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// After this long on "processing", the page tells the customer what to do and offers a re-check
const SLOW_PROCESSING_MS = 60 * 1000;

// ==================== HELPERS ====================

function isSavedOrderStale(saved: any): boolean {
        const paidTime = Date.parse(saved?.paidAt || '');
        return Number.isFinite(paidTime) && Date.now() - paidTime > SAVED_ORDER_MAX_AGE_MS;
}

const formatMoney = (amount: number | string) => new Intl.NumberFormat('vi-VN').format(Number(amount || 0));

/** "09:07 07/12/2026" in the browser's time; '' for a missing or broken time */
function formatTimeAndDate(value: unknown): string {
        const date = new Date(String(value || ''));
        if (!value || Number.isNaN(date.getTime())) return '';
        const pad = (part: number) => String(part).padStart(2, '0');
        return `${pad(date.getHours())}:${pad(date.getMinutes())} ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** "17/12/2026"; '' for a missing or broken date */
function formatDate(value: unknown): string {
        const date = new Date(String(value || ''));
        if (!value || Number.isNaN(date.getTime())) return '';
        return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// ==================== PARTS ====================

type BannerTone = 'success' | 'late' | 'error' | 'processing';

const BANNER_TONES: Record<BannerTone, { box: string; dot: string; text: string }> = {
        success: { box: 'border-emerald-500/40 from-emerald-500/20 to-emerald-500/5', dot: 'bg-emerald-500', text: 'text-emerald-200' },
        late: { box: 'border-amber-500/40 from-amber-500/20 to-amber-500/5', dot: 'bg-amber-500', text: 'text-amber-200' },
        error: { box: 'border-rose-500/40 from-rose-500/20 to-rose-500/5', dot: 'bg-rose-500', text: 'text-rose-200' },
        processing: { box: 'border-slate-400/30 from-slate-400/15 to-slate-400/5', dot: 'bg-slate-500', text: 'text-slate-300' }
};

/** The full-width status line at the top of the page */
function StatusBanner({ tone, title, children }: { tone: BannerTone; title: string; children?: ReactNode }) {
        const colors = BANNER_TONES[tone];
        return (
                <div className={`flex items-center gap-3 sm:gap-4 rounded-2xl border bg-gradient-to-r px-4 py-3 sm:px-5 sm:py-4 ${colors.box}`}>
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${colors.dot}`}>
                                {tone === 'success' ? (
                                        <Check className="h-6 w-6" />
                                ) : tone === 'late' ? (
                                        <Clock className="h-5 w-5" />
                                ) : tone === 'error' ? (
                                        <X className="h-6 w-6" />
                                ) : (
                                        <Loader2 className="h-5 w-5 animate-spin" />
                                )}
                        </span>
                        <div className="min-w-0">
                                <h1 className="text-lg sm:text-xl font-bold text-white">{title}</h1>
                                {children ? <p className={`mt-0.5 text-[13px] leading-relaxed ${colors.text}`}>{children}</p> : null}
                        </div>
                </div>
        );
}

const CARD_CLASS = 'bg-[#1a2744] border border-white/[0.22] rounded-2xl overflow-hidden shadow-2xl';

/** A card with a sentence-case title and the blue bar, as on /booking */
function TitledCard({ title, children }: { title: string; children: ReactNode }) {
        return (
                <section className={CARD_CLASS}>
                        <div className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-5">
                                <h2 className="flex items-center gap-2.5 text-base sm:text-lg font-bold text-white">
                                        <span className="w-1.5 h-6 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full" />
                                        <span>{title}</span>
                                </h2>
                        </div>
                        <div className="p-4 sm:px-5">{children}</div>
                </section>
        );
}

/**
 * An email that wraps, when it must, right after the "@" (never in the middle of a word); only a part longer than
 * the whole line is cut anywhere, as a last resort.
 */
function EmailText({ email }: { email: string }) {
        const atIndex = email.lastIndexOf('@');
        if (atIndex <= 0) return <span className="[overflow-wrap:anywhere]">{email}</span>;
        return (
                <span className="[overflow-wrap:anywhere]">
                        {email.slice(0, atIndex + 1)}
                        <wbr />
                        {email.slice(atIndex + 1)}
                </span>
        );
}

/** One label/value row (branch, receiver) */
function InfoRow({ label, children }: { label: string; children: ReactNode }) {
        return (
                <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2 text-sm">
                        <span className="text-slate-400">{label}</span>
                        <div className="min-w-0 font-semibold text-white">{children}</div>
                </div>
        );
}

// ==================== PAGE ====================

interface BranchInfo {
        address?: string;
        hotline?: string;
        opensAt?: string | null;
        closesAt?: string | null;
}

export default function Checkout() {
        const router = useRouter();
        const searchParams = useSearchParams();
        const [order, setOrder] = useState<any>(null);
        const [status, setStatus] = useState<string>('');
        const [bookingCode, setBookingCode] = useState<string | null>(null);
        // The name in the saved profile: someone is signed in on this browser (updated on login and logout)
        const { userName } = useAuthState(true);
        const [noOrder, setNoOrder] = useState<boolean>(false);
        const [branchInfo, setBranchInfo] = useState<BranchInfo>({});
        const [slowProcessing, setSlowProcessing] = useState<boolean>(false);
        const [codeFailed, setCodeFailed] = useState<boolean>(false);
        // The server says the money arrived after the order closed (payment_received_late)
        const [receivedLate, setReceivedLate] = useState<boolean>(false);
        const [recheckKey, setRecheckKey] = useState<number>(0);

        useEffect(() => {
                // The query string of a payment redirect is not trusted. The status always comes from the server (below).
                let pending: any = null;

                const pendingJson = localStorage.getItem('pendingOrder');
                if (pendingJson) {
                        try {
                                pending = JSON.parse(pendingJson);
                        } catch {
                                pending = null;
                        }
                }
                // No order waiting for payment: the last paid order saved on this browser
                if (!pending) {
                        const lastJson = localStorage.getItem('lastCheckoutOrder');
                        if (lastJson) {
                                try {
                                        pending = JSON.parse(lastJson);
                                } catch {
                                        pending = null;
                                }
                        }
                }

                // An old paid order is dropped from this browser
                if (pending && pending.payment_status === 'paid' && isSavedOrderStale(pending)) {
                        try {
                                localStorage.removeItem('lastCheckoutOrder');
                        } catch { }
                        pending = null;
                }

                if (!pending) {
                        setNoOrder(true);
                        return;
                }

                const merged = { ...pending };
                setOrder(merged);
                setBookingCode(merged.booking_code ? String(merged.booking_code) : null);

                // "Thành công" is shown only for an order already confirmed as paid: the payment page saves that after the
                // server said so. An order that was just placed starts as "processing" until the server confirms it (below).
                if (merged.payment_status === 'paid') {
                        setStatus('success');
                } else if (merged.payment_status === 'failed') {
                        setStatus('failed');
                } else {
                        setStatus('processing');
                }
        }, [searchParams]);

        // Confirm the payment with the server. Only the payment state is read; the details shown on this page come from
        // what this browser saved when the order was placed. The ticket code is in the email (and the account history).
        useEffect(() => {
                if (!order?.booking_id || !order?.order_token) return;
                // A paid order that already has its code (and knows whether it has an account) needs no second look
                if (order.payment_status === 'paid' && order.booking_code && typeof order.has_account === 'boolean') return;

                let isCancelled = false;
                (async () => {
                        const result = await fetchBookingStatus(Number(order.booking_id), String(order.order_token));
                        if (isCancelled) return;

                        if (!result.ok) {
                                // The order is gone for this token. Any other error leaves the page on "processing".
                                if (result.httpStatus === 404 && order.payment_status !== 'paid') setStatus('failed');
                                if (order.payment_status === 'paid') setCodeFailed(true);
                                return;
                        }

                        const outcome = classifyPaymentStatus(result.data.payment_status);
                        if (outcome === 'paid') {
                                const serverCode = result.data.booking_code ? String(result.data.booking_code) : null;
                                const paidOrder = {
                                        ...order,
                                        payment_status: 'paid',
                                        paidAt: order.paidAt || new Date().toISOString(),
                                        booking_code: serverCode || order.booking_code || null,
                                        ...(typeof result.data.has_account === 'boolean' ? { has_account: result.data.has_account } : {}),
                                        ...(result.data.expiry_date ? { expiry_date: result.data.expiry_date } : {})
                                };
                                setStatus('success');
                                setOrder(paidOrder);
                                setBookingCode(paidOrder.booking_code);
                                setCodeFailed(!paidOrder.booking_code);
                                try {
                                        localStorage.setItem('lastCheckoutOrder', JSON.stringify(paidOrder));
                                        localStorage.removeItem('pendingOrder');
                                } catch { }
                        } else if (outcome === 'closed') {
                                setStatus('failed');
                                setReceivedLate(result.data.payment_received_late === true);
                        } else if (localStorage.getItem('qrPaymentData')) {
                                // Not paid yet and the QR page can still be used: go back to it
                                router.replace('/qr-payment');
                        }
                })();

                return () => {
                        isCancelled = true;
                };
        }, [order?.booking_id, recheckKey]);

        // "Still processing" for a long time: tell the customer what to do
        useEffect(() => {
                setSlowProcessing(false);
                if (status !== 'processing') return;
                const timer = setTimeout(() => setSlowProcessing(true), SLOW_PROCESSING_MS);
                return () => clearTimeout(timer);
        }, [status, recheckKey]);

        // Branch address, hotline and opening hours (the saved order only holds the branch name)
        useEffect(() => {
                const branchId = Number(order?.branch_id);
                if (!branchId) return;
                let isCancelled = false;
                (async () => {
                        try {
                                const [branches, schedule] = await Promise.all([getPublicBranches(), getPublicSchedule(branchId)]);
                                if (isCancelled) return;
                                const found = (branches?.items || []).find((branch: any) => Number(branch.id) === branchId);
                                setBranchInfo({
                                        address: found?.address || undefined,
                                        hotline: readBranchHotline(found?.phone, found?.settings) || undefined,
                                        opensAt: schedule.opens_at,
                                        closesAt: schedule.closes_at
                                });
                        } catch { }
                })();
                return () => {
                        isCancelled = true;
                };
        }, [order?.branch_id]);

        // The hotline saved with the order, else the branch's current one, else the site-wide number
        const hotline =
                readBranchHotline(order?.branch_phone, order?.branch_settings) || branchInfo.hotline || DEFAULT_HOTLINE;
        const branchAddress = order?.branch_address || branchInfo.address || '';

        const copyBookingCode = async () => {
                if (!bookingCode) return;
                if (await copyText(bookingCode)) {
                        toast.success('Đã sao chép mã đặt vé');
                } else {
                        toast.error('Không sao chép được, hãy nhấn giữ vào mã đặt vé để chọn');
                }
        };

        const recheck = () => {
                setCodeFailed(false);
                setRecheckKey((value) => value + 1);
        };

        // The order's lines (packages as bought, their movies, each line's share of the voucher), saved from the
        // server's answer when the order was placed
        const orderLines = orderItemsOf(order);
        const isSuccess = status === 'success' || order?.payment_status === 'paid';
        const isError = status === 'failed' || order?.payment_status === 'failed';
        // Closed order whose money arrived afterwards: shown as "awaiting confirmation" (amber), not as a failure (red)
        const isLate = isError && receivedLate;
        // The way back to the ticket follows the ticket email: an order of an account gets "Xem vé của tôi", a guest
        // order an invitation to sign up with the same email. The status reply of a paid order says which it is
        // (has_account, the same rule as the email); until it has answered, "signed in on this browser" stands for it.
        const hasAccount =
                typeof order?.has_account === 'boolean' ? order.has_account : Boolean(userName) || Boolean(order?.user_id);
        // "Dùng được tới": only when the order has a ticket expiry (saved by this browser or sent by the status reply)
        const expiryText = formatDate(order?.expiryDate || order?.expiry_date);
        const paidTimeText = formatTimeAndDate(order?.paidAt);
        const hasDiscount =
                Number(order?.voucher_discount_amount || 0) > 0 ||
                Number(order?.original_total_price || 0) > Number(order?.amount || 0);

        if (noOrder) {
                return (
                        <UserLayout className="bg-[#050915] border-none" hideFooter>
                                <section className="min-h-screen flex items-center justify-center pt-28 md:pt-32 pb-10 px-4">
                                        <div className="w-full max-w-md text-center space-y-4 bg-[#1a2744] border border-white/[0.22] rounded-2xl p-6">
                                                <h1 className="text-xl font-bold text-white">Không tìm thấy đơn gần đây</h1>
                                                <p className="text-sm text-slate-300 leading-relaxed">
                                                        Thiết bị này không còn lưu đơn vừa đặt. Nếu đơn đã thanh toán, mã đặt vé đã được gửi tới email bạn dùng khi đặt vé;
                                                        nếu có đăng nhập, bạn cũng xem lại được ở mục Tài khoản. Cần hỗ trợ, vui lòng gọi hotline{' '}
                                                        <b className="text-white whitespace-nowrap">{hotline}</b>.
                                                </p>
                                                <div className="flex flex-col gap-2 pt-2">
                                                        <Button className="h-11 bg-blue-600 hover:bg-blue-700 text-white" onClick={() => router.push('/account')}>
                                                                Xem trong Tài khoản
                                                        </Button>
                                                        <Button variant="outline" className="h-11" onClick={() => router.push('/')}>
                                                                Về trang chủ
                                                        </Button>
                                                </div>
                                        </div>
                                </section>
                        </UserLayout>
                );
        }

        // ---- STATUS BANNER ----
        const banner = isSuccess ? (
                <StatusBanner tone="success" title="Thanh toán thành công">
                        Mã đặt vé đã gửi tới{' '}
                        {order?.email ? (
                                <b className="inline-block max-w-full font-semibold text-white">
                                        <EmailText email={String(order.email)} />
                                </b>
                        ) : (
                                'email của bạn'
                        )}{' '}
                        — xem cả thư rác nếu chưa thấy.
                </StatusBanner>
        ) : isLate ? (
                <StatusBanner tone="late" title="Đã nhận tiền – chờ xác nhận" />
        ) : isError ? (
                <StatusBanner tone="error" title="Thanh toán thất bại" />
        ) : (
                <StatusBanner tone="processing" title="Đang xác nhận thanh toán...">
                        Vui lòng giữ trang này mở.
                </StatusBanner>
        );

        // ---- LEFT CARD, TOP: the code (paid) or what happens next (other states) ----
        const codePart = (
                <div className="text-center space-y-3">
                        <p className="text-[13px] font-bold text-emerald-300 uppercase tracking-widest">Mã đặt vé</p>
                        {bookingCode ? (
                                <>
                                        <p className="rounded-xl border-2 border-dashed border-emerald-400/50 bg-emerald-500/5 px-2 py-4 text-3xl md:text-4xl code-text text-white break-all select-all">
                                                {bookingCode}
                                        </p>
                                        <Button
                                                type="button"
                                                variant="outline"
                                                onClick={copyBookingCode}
                                                className="h-11 px-5 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10"
                                        >
                                                <Copy className="w-4 h-4 mr-2" />
                                                Sao chép mã
                                        </Button>
                                        <p className="text-[13px] text-slate-300 leading-relaxed text-balance">
                                                Đưa mã này cho nhân viên tại quầy để nhận vé và vào xem.
                                                {expiryText ? (
                                                        <>
                                                                <br />
                                                                Dùng được tới {expiryText}.
                                                        </>
                                                ) : null}
                                        </p>
                                </>
                        ) : codeFailed ? (
                                <>
                                        <p className="text-sm text-slate-300 leading-relaxed">
                                                Chưa hiển thị được mã. Bạn xem mã trong email hoặc bấm &quot;Thử lại&quot;.
                                        </p>
                                        <Button type="button" variant="outline" onClick={recheck} className="h-11 px-5">
                                                Thử lại
                                        </Button>
                                </>
                        ) : (
                                <p className="text-sm text-slate-400">Đang lấy mã đặt vé...</p>
                        )}
                </div>
        );

        const processingPart = (
                <div className="space-y-3 text-sm leading-relaxed">
                        <p className="text-slate-200">
                                Hệ thống đang xác nhận thanh toán của bạn. Mã đặt vé sẽ hiện ở đây khi thanh toán được xác nhận.
                        </p>
                        {slowProcessing && (
                                <>
                                        <p className="text-amber-300">
                                                Xác nhận đang lâu hơn bình thường. Nếu bạn đã chuyển khoản, hãy giữ lại nội dung chuyển khoản
                                                và liên hệ hotline <b className="text-white whitespace-nowrap">{hotline}</b>.
                                        </p>
                                        <Button type="button" variant="outline" onClick={recheck} className="h-11 px-5">
                                                Kiểm tra lại
                                        </Button>
                                </>
                        )}
                </div>
        );

        const latePart = (
                <div className="space-y-3 text-sm leading-relaxed">
                        <p className="text-slate-200">
                                Chúng tôi đã nhận chuyển khoản của bạn sau khi đơn hết hạn thanh toán. Nhân viên sẽ đối chiếu và
                                xác nhận vé (hoặc hoàn tiền) trong giờ mở cửa của rạp{openingHoursText(branchInfo.opensAt, branchInfo.closesAt)}.
                                Vé sẽ được gửi tới email của bạn khi xác nhận xong.
                        </p>
                        <p className="text-slate-300">
                                Cần hỗ trợ ngay, vui lòng gọi hotline <b className="text-white whitespace-nowrap">{hotline}</b>
                                {order?.pay_txt_code ? <> và cung cấp nội dung chuyển khoản <b className="text-white">{order.pay_txt_code}</b></> : null}.
                        </p>
                </div>
        );

        const failedPart = (
                <div className="space-y-3 text-sm leading-relaxed">
                        <p className="text-slate-200">Đơn hàng chưa được thanh toán, đã bị hủy hoặc đã hết hạn thanh toán.</p>
                        <p className="text-slate-300">
                                Nếu bạn đã chuyển khoản, vui lòng liên hệ hotline <b className="text-white whitespace-nowrap">{hotline}</b> và
                                cung cấp số tiền cùng nội dung chuyển khoản
                                {order?.pay_txt_code ? <> (<b className="text-white">{order.pay_txt_code}</b>)</> : null}.
                        </p>
                        <Button type="button" variant="outline" onClick={() => router.push('/booking')} className="h-11 px-5">
                                Đặt vé lại
                        </Button>
                </div>
        );

        // ---- LEFT CARD, BOTTOM: where to go ----
        const branchPart = (
                <div className="space-y-3">
                        {(order?.branch_name || branchAddress) && (
                                <InfoRow label="Chi nhánh">
                                        {order?.branch_name ? <p>{order.branch_name}</p> : null}
                                        {branchAddress ? <p className="font-medium text-slate-400 leading-snug">{branchAddress}</p> : null}
                                </InfoRow>
                        )}
                        {branchInfo.opensAt && branchInfo.closesAt && (
                                <InfoRow label="Giờ mở cửa">
                                        {branchInfo.opensAt} – {branchInfo.closesAt}
                                </InfoRow>
                        )}
                        <InfoRow label="Hotline">
                                <a href={telHref(hotline)} className="whitespace-nowrap hover:text-blue-300">
                                        {hotline}
                                </a>
                        </InfoRow>
                </div>
        );

        // ---- RIGHT: total of the order ----
        const paymentNote = [Number(order?.amount || 0) > 0 ? 'Chuyển khoản VietQR' : '', paidTimeText].filter(Boolean);
        const totalPart = (
                <div className="mt-4 border-t border-white/10 pt-3 space-y-2">
                        {hasDiscount && (
                                <div className="space-y-1 text-[13px]">
                                        <div className="flex justify-between gap-3 text-slate-400">
                                                <span>Tạm tính</span>
                                                <span className="whitespace-nowrap tabular-nums line-through">
                                                        {formatMoney(order?.original_total_price || Number(order?.amount || 0) + Number(order?.voucher_discount_amount || 0))} ₫
                                                </span>
                                        </div>
                                        {Number(order?.voucher_discount_amount || 0) > 0 && (
                                                <div className="flex justify-between gap-3 font-semibold text-emerald-400">
                                                        <span className="min-w-0">
                                                                {voucherScopeLabel(discountKindOfItems(orderLines))}
                                                                {order?.voucher_code_snapshot || order?.voucher_code
                                                                        ? ` (${order.voucher_code_snapshot || order.voucher_code})`
                                                                        : ''}
                                                        </span>
                                                        <span className="whitespace-nowrap tabular-nums">-{formatMoney(order?.voucher_discount_amount || 0)} ₫</span>
                                                </div>
                                        )}
                                </div>
                        )}
                        <div className="flex items-end justify-between gap-3">
                                <div className="min-w-0">
                                        <p className="whitespace-nowrap font-bold text-slate-300">Tổng thanh toán</p>
                                        {isSuccess && paymentNote.length > 0 && (
                                                <p className="text-xs text-slate-500">
                                                        {paymentNote.length > 1 ? (
                                                                <>
                                                                        {paymentNote[0]} · <span className="whitespace-nowrap">{paymentNote[1]}</span>
                                                                </>
                                                        ) : (
                                                                <span className="whitespace-nowrap">{paymentNote[0]}</span>
                                                        )}
                                                </p>
                                        )}
                                </div>
                                <span className="whitespace-nowrap text-2xl md:text-[26px] font-bold text-white tabular-nums">
                                        {order ? (
                                                <>
                                                        {formatMoney(order.amount)}
                                                        <span className="ml-0.5 text-[0.85em] font-medium">₫</span>
                                                </>
                                        ) : (
                                                <span className="text-slate-500">---</span>
                                        )}
                                </span>
                        </div>
                </div>
        );

        // ---- RIGHT: the way back to the ticket ----
        const accountPart = hasAccount ? (
                <div className="rounded-2xl border border-blue-500/40 bg-blue-500/10 p-4">
                        <p className="mb-3 text-[13px] text-slate-300 leading-relaxed">Vé đã lưu trong tài khoản của bạn.</p>
                        <Button className="h-11 w-full bg-blue-600 hover:bg-blue-700 text-white font-bold" onClick={() => router.push('/account')}>
                                Xem vé của tôi
                        </Button>
                </div>
        ) : (
                <div className="rounded-2xl border border-blue-500/40 bg-blue-500/10 p-4">
                        <p className="mb-3 text-[13px] text-slate-300 leading-relaxed">
                                Tạo tài khoản bằng email này để xem lại vé bất cứ lúc nào.
                        </p>
                        <Button className="h-11 w-full bg-blue-600 hover:bg-blue-700 text-white font-bold" onClick={() => router.push('/?register=1')}>
                                Tạo tài khoản
                        </Button>
                </div>
        );

        return (
                <UserLayout className="bg-[#050915] border-none" hideFooter>
                        <section className={`relative min-h-screen ${PAGE_TOP} pb-12 overflow-hidden`}>
                                {/* Soft background glow, kept inside the page width (no horizontal overflow on a phone) */}
                                <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                                        <div className="absolute top-0 left-0 w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full" />
                                        <div className="absolute bottom-0 right-0 w-[40%] h-[40%] bg-purple-600/10 blur-[120px] rounded-full" />
                                </div>

                                <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.4 }}
                                        className="relative z-10 mx-auto w-full max-w-[1000px] px-4 space-y-4 lg:space-y-5"
                                >
                                        {/* A paid order finishes every step; an order still waiting or refused stays on the payment step */}
                                        <BookingSteps current={isSuccess ? BOOKING_STEP_LABELS.length : BOOKING_STEP.payment} />

                                        {banner}

                                        <div className="grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)] gap-4 lg:gap-5 lg:items-start">
                                                {/* Left: what to bring to the counter, and where */}
                                                <section className={CARD_CLASS}>
                                                        <div className="p-4 sm:p-5">
                                                                {isSuccess ? codePart : isLate ? latePart : isError ? failedPart : processingPart}
                                                        </div>
                                                        <div className="border-t border-dashed border-white/15 p-4 sm:px-5">{branchPart}</div>
                                                </section>

                                                {/* Right: the order, who receives the ticket, the way back */}
                                                <div className="min-w-0 space-y-4 lg:space-y-5">
                                                        <TitledCard title="Chi tiết đơn">
                                                                <CheckoutOrderLines items={orderLines} />
                                                                {totalPart}
                                                        </TitledCard>

                                                        <TitledCard title="Người nhận vé">
                                                                <div className="space-y-2">
                                                                        <InfoRow label="Họ tên">{order?.name || '---'}</InfoRow>
                                                                        <InfoRow label="Email">
                                                                                {order?.email ? <EmailText email={String(order.email)} /> : '---'}
                                                                        </InfoRow>
                                                                        {order?.phone ? <InfoRow label="Điện thoại">{order.phone}</InfoRow> : null}
                                                                </div>
                                                        </TitledCard>

                                                        {isSuccess && accountPart}

                                                        <Button variant="outline" className="h-11 w-full font-semibold" onClick={() => router.push('/')}>
                                                                Về trang chủ
                                                        </Button>

                                                        {isSuccess && (
                                                                <p className="text-center text-xs text-slate-500">
                                                                        Vé đã thanh toán không hủy được và không hoàn tiền.
                                                                </p>
                                                        )}
                                                </div>
                                        </div>
                                </motion.div>
                        </section>
                </UserLayout>
        );
}
