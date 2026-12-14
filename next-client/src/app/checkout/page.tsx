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
import { HOME_CARD, PAGE_BOTTOM, PAGE_TOP } from '@/components/user/ui-kit';

/*
 * The payment result page (/success-payment only redirects here). It shows the order this browser saved and asks the
 * server only whether it is paid.
 *
 * In this file, in order:
 *   CONSTANTS  - how long a saved order is kept, when "processing" counts as slow
 *   HELPERS    - money and time text
 *   PARTS      - the status card, a titled card, a label/value row
 *   PAGE       - reading the order, confirming the payment, the branch details, then the layout (design "Mẫu 1"):
 *                the steps; the status card (icon and title in the state's colour, then the booking code or what
 *                happens next, then the branch); below it on lg two columns (order | receiver and the way back),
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

type StatusTone = 'success' | 'late' | 'error' | 'processing';

/*
 * The colours of each state: paid = emerald, waiting for the server = cyan, money arrived late = amber, failed = red.
 * The glow is a plain gradient at the top of the card (no blur), so it costs nothing on a weak phone.
 */
const STATUS_TONES: Record<StatusTone, { icon: string; glow: string; text: string }> = {
        success: {
                icon: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
                glow: 'bg-[radial-gradient(60%_70%_at_50%_0%,rgba(16,185,129,0.18),transparent_70%)]',
                text: 'text-emerald-100'
        },
        late: {
                icon: 'border-amber-400/40 bg-amber-500/15 text-amber-300',
                glow: 'bg-[radial-gradient(60%_70%_at_50%_0%,rgba(245,158,11,0.16),transparent_70%)]',
                text: 'text-amber-100'
        },
        error: {
                icon: 'border-red-400/40 bg-red-500/15 text-red-300',
                glow: 'bg-[radial-gradient(60%_70%_at_50%_0%,rgba(239,68,68,0.16),transparent_70%)]',
                text: 'text-red-100'
        },
        processing: {
                icon: 'border-cyan-300/40 bg-cyan-500/15 text-cyan-300',
                glow: 'bg-[radial-gradient(60%_70%_at_50%_0%,rgba(34,211,238,0.14),transparent_70%)]',
                text: 'text-slate-300'
        }
};

function StatusIcon({ tone }: { tone: StatusTone }) {
        if (tone === 'success') return <Check className="h-7 w-7" />;
        if (tone === 'late') return <Clock className="h-6 w-6" />;
        if (tone === 'error') return <X className="h-7 w-7" />;
        return <Loader2 className="h-6 w-6 animate-spin" />;
}

/**
 * The card at the top of the page: icon and title in the state's colour, the line under the title, then the state's
 * own part (the booking code, or what happens next) and, under a dashed line, the branch.
 */
function StatusCard({
        tone,
        title,
        lead,
        children,
        footer
}: {
        tone: StatusTone;
        title: string;
        lead?: ReactNode;
        children: ReactNode;
        footer: ReactNode;
}) {
        const colors = STATUS_TONES[tone];
        return (
                <section className={`${HOME_CARD} relative overflow-hidden`}>
                        <div className={`pointer-events-none absolute inset-0 ${colors.glow}`} aria-hidden="true" />
                        <div className="relative px-4 pb-6 pt-6 text-center sm:px-8 sm:pt-8">
                                <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full border ${colors.icon}`}>
                                        <StatusIcon tone={tone} />
                                </span>
                                <h1 className="mt-3 font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-white sm:text-[30px]">
                                        {title}
                                </h1>
                                {lead ? <p className={`mx-auto mt-1.5 max-w-[560px] text-sm leading-relaxed ${colors.text}`}>{lead}</p> : null}
                                <div className="mx-auto mt-5 max-w-[560px]">{children}</div>
                        </div>
                        <div className="relative border-t border-dashed border-white/15 px-4 py-4 sm:px-8">
                                <div className="mx-auto max-w-[560px]">{footer}</div>
                        </div>
                </section>
        );
}

/** A card with a sentence-case title after a short cyan bar */
function TitledCard({ title, children }: { title: string; children: ReactNode }) {
        return (
                <section className={`${HOME_CARD} overflow-hidden`}>
                        <div className="border-b border-white/10 px-4 py-3 sm:px-5 sm:py-4">
                                <h2 className="flex items-center gap-2.5 font-display text-base font-bold text-white sm:text-lg">
                                        <span className="h-6 w-1.5 shrink-0 rounded-full bg-gradient-to-b from-cyan-400 to-blue-500" />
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
                <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2 text-left text-sm">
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
                        <UserLayout hideFooter>
                                <section className={`flex min-h-screen items-center justify-center px-4 ${PAGE_TOP} ${PAGE_BOTTOM}`}>
                                        <div className={`${HOME_CARD} w-full max-w-md space-y-4 p-6 text-center sm:p-8`}>
                                                <h1 className="font-display text-xl font-bold text-white sm:text-2xl">Không tìm thấy đơn gần đây</h1>
                                                <p className="text-sm text-slate-300 leading-relaxed">
                                                        Thiết bị này không còn lưu đơn vừa đặt. Nếu đơn đã thanh toán, mã đặt vé đã được gửi tới email bạn dùng khi đặt vé;
                                                        nếu có đăng nhập, bạn cũng xem lại được ở mục Tài khoản. Cần hỗ trợ, vui lòng gọi hotline{' '}
                                                        <b className="text-white whitespace-nowrap">{hotline}</b>.
                                                </p>
                                                <div className="flex flex-col gap-2 pt-2">
                                                        <Button className="font-bold" onClick={() => router.push('/account')}>
                                                                Xem trong Tài khoản
                                                        </Button>
                                                        <Button variant="outline" onClick={() => router.push('/')}>
                                                                Về trang chủ
                                                        </Button>
                                                </div>
                                        </div>
                                </section>
                        </UserLayout>
                );
        }

        // ---- STATUS CARD, TOP: the state, its title and the line under it ----
        const statusTone: StatusTone = isSuccess ? 'success' : isLate ? 'late' : isError ? 'error' : 'processing';
        const statusTitle = isSuccess
                ? 'Thanh toán thành công'
                : isLate
                        ? 'Đã nhận tiền – chờ xác nhận'
                        : isError
                                ? 'Thanh toán thất bại'
                                : 'Đang xác nhận thanh toán...';
        const statusLead = isSuccess ? (
                <>
                        Mã đặt vé đã gửi tới{' '}
                        {order?.email ? (
                                <b className="inline-block max-w-full font-semibold text-white">
                                        <EmailText email={String(order.email)} />
                                </b>
                        ) : (
                                'email của bạn'
                        )}{' '}
                        — xem cả thư rác nếu chưa thấy.
                </>
        ) : isLate || isError ? null : (
                'Vui lòng giữ trang này mở.'
        );

        // ---- STATUS CARD, MIDDLE: the code (paid) or what happens next (other states) ----
        const codePart = (
                <div className="space-y-3">
                        <p className="text-[13px] font-bold text-emerald-300 uppercase tracking-widest">Mã đặt vé</p>
                        {bookingCode ? (
                                <>
                                        <p className="rounded-2xl border-2 border-dashed border-emerald-400/50 bg-emerald-500/[0.06] px-2 py-4 text-[32px] leading-tight sm:text-[44px] code-text text-white break-all select-all">
                                                {bookingCode}
                                        </p>
                                        <Button
                                                type="button"
                                                variant="outline"
                                                onClick={copyBookingCode}
                                                className="h-11 px-5 border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/10 hover:text-emerald-100"
                                        >
                                                <Copy />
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
                                {order?.pay_txt_code ? <> và cung cấp nội dung chuyển khoản <b className="code-text text-white">{order.pay_txt_code}</b></> : null}.
                        </p>
                </div>
        );

        const failedPart = (
                <div className="space-y-3 text-sm leading-relaxed">
                        <p className="text-slate-200">Đơn hàng chưa được thanh toán, đã bị hủy hoặc đã hết hạn thanh toán.</p>
                        <p className="text-slate-300">
                                Nếu bạn đã chuyển khoản, vui lòng liên hệ hotline <b className="text-white whitespace-nowrap">{hotline}</b> và
                                cung cấp số tiền cùng nội dung chuyển khoản
                                {order?.pay_txt_code ? <> (<b className="code-text text-white">{order.pay_txt_code}</b>)</> : null}.
                        </p>
                        <Button type="button" onClick={() => router.push('/booking')} className="h-11 px-5 font-bold">
                                Đặt vé lại
                        </Button>
                </div>
        );

        // ---- STATUS CARD, BOTTOM: where to go ----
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
                                {/* A taller tap area on phones (the padding is taken back by the negative margin: the row keeps its height) */}
                                <a href={telHref(hotline)} className="-my-2 inline-block whitespace-nowrap py-2 text-cyan-300 hover:text-cyan-200">
                                        {hotline}
                                </a>
                        </InfoRow>
                </div>
        );

        // ---- ORDER: total of the order ----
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
                                                <p className="text-xs text-slate-400">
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
                                <span className="whitespace-nowrap font-display text-2xl md:text-[26px] font-bold text-white tabular-nums">
                                        {order ? (
                                                <>
                                                        {formatMoney(order.amount)}
                                                        <span className="ml-0.5 text-[0.85em] font-medium">₫</span>
                                                </>
                                        ) : (
                                                <span className="text-slate-400">---</span>
                                        )}
                                </span>
                        </div>
                </div>
        );

        // ---- ACTIONS: the way back to the ticket ----
        const accountPart = hasAccount ? (
                <div className="rounded-2xl border border-cyan-300/25 bg-cyan-500/[0.06] p-4">
                        <p className="mb-3 text-[13px] text-slate-300 leading-relaxed">Vé đã lưu trong tài khoản của bạn.</p>
                        <Button className="w-full font-bold" onClick={() => router.push('/account')}>
                                Xem vé của tôi
                        </Button>
                </div>
        ) : (
                <div className="rounded-2xl border border-cyan-300/25 bg-cyan-500/[0.06] p-4">
                        <p className="mb-3 text-[13px] text-slate-300 leading-relaxed">
                                Tạo tài khoản bằng email này để xem lại vé bất cứ lúc nào.
                        </p>
                        <Button className="w-full font-bold" onClick={() => router.push('/?register=1')}>
                                Tạo tài khoản
                        </Button>
                </div>
        );

        return (
                <UserLayout hideFooter>
                        <section className={`relative min-h-screen ${PAGE_TOP} ${PAGE_BOTTOM}`}>
                                <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ duration: 0.4 }}
                                        className="mx-auto w-full max-w-[1040px] px-4 sm:px-8 space-y-4 lg:space-y-5"
                                >
                                        {/* A paid order finishes every step; an order still waiting or refused stays on the payment step */}
                                        <BookingSteps current={isSuccess ? BOOKING_STEP_LABELS.length : BOOKING_STEP.payment} />

                                        {/* The state first, with the booking code big; the branch under it (what to bring, and where) */}
                                        <StatusCard tone={statusTone} title={statusTitle} lead={statusLead} footer={branchPart}>
                                                {isSuccess ? codePart : isLate ? latePart : isError ? failedPart : processingPart}
                                        </StatusCard>

                                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-5 lg:items-start">
                                                {/* Left: the order */}
                                                <TitledCard title="Chi tiết đơn">
                                                        <CheckoutOrderLines items={orderLines} />
                                                        {totalPart}
                                                </TitledCard>

                                                {/* Right: who receives the ticket, then the way back */}
                                                <div className="min-w-0 space-y-4 lg:space-y-5">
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

                                                        <Button variant="outline" className="w-full font-semibold" onClick={() => router.push('/')}>
                                                                Về trang chủ
                                                        </Button>

                                                        {isSuccess && (
                                                                <p className="text-center text-xs text-slate-400">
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
