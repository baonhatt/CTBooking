'use client';

import { isValidPayCode, serverClockOffsetMs, localDeadlineMs, SAFETY_MARGIN_MS } from '@/lib/payment-flow';
import { packageFeatures } from '@/lib/package-choice';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import {
  getActiveTickets,
  getActiveMoviesToday,
  getVRPackages,
  VRPackageItem,
  createBookingApi,
  buildUrl,
  validateBookingApi,
  validateVrVoucher,
  validateVRBooking,
  createVRBooking
} from '@/lib/api';
import { optimizeCloudinaryUrl } from '@/lib/utils';
import UserLayout from '@/layouts/UserLayout';
import BookingSteps, { BOOKING_STEP } from '@/components/user/BookingSteps';
import { formatDurationClock } from '@shared/duration';
import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  X,
  Loader2,
  Gamepad2,
  Plus,
  Minus,
  Users,
  Clock,
  Sparkles,
  Film,
  Tag,
  ShoppingCart,
  Trash2,
  CheckCircle2,
  ShieldCheck,
  QrCode,
  Info,
  ChevronDown,
  AlertTriangle
} from 'lucide-react';
import { useBranch } from '@/hooks/useBranch';
import { getCookie } from '@/lib/cookies';
import { suggestEmailFix } from '@shared/email-hint';
import { useAuthState } from '@/hooks/useAuthState';
import { getPublicSchedule } from '@/lib/api/schedule';
import { useCart, cartStore } from '@/store/cartStore';
import { PAGE_TOP } from '@/lib/page-layout';

// Days a paid booking code stays valid when the branch sets none (server/lib/ticket-expiry.ts DEFAULT_TICKET_EXPIRY_DAYS)
const DEFAULT_TICKET_EXPIRY_DAYS = 10;

/**
 * The branch's ticket_expiry_days from its settings (a JSON text, or an already parsed object), read the way
 * server/lib/ticket-expiry.ts normalizeTicketExpiryDays reads it: a whole number of days from 1 to 365, else the default.
 */
function branchTicketExpiryDays(settings: unknown): number {
  let value: unknown;
  try {
    const parsed = typeof settings === 'string' ? (settings.trim() ? JSON.parse(settings) : null) : settings;
    value = (parsed as { ticket_expiry_days?: unknown } | null)?.ticket_expiry_days;
  } catch {
    // A broken settings text means "no number here"
    value = undefined;
  }
  let days = Number.NaN;
  if (typeof value === 'number') days = value;
  else if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= 365 ? days : DEFAULT_TICKET_EXPIRY_DAYS;
}

/**
 * An amount in VND the way this page shows money: the number in the text's own size and weight, the ₫ sign a bit
 * smaller and in normal weight right after it, never wrapped onto its own line. `sign` puts a minus in front (discounts).
 */
function Money({ amount, sign = '' }: { amount: number; sign?: '' | '-' }) {
  return (
    <span className="whitespace-nowrap">
      {sign}
      {Number(amount || 0).toLocaleString('vi-VN')}
      <span className="ml-0.5 text-[0.85em] font-medium">₫</span>
    </span>
  );
}

export default function BookingPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedBranch, isLoading: isLoadingBranch } = useBranch();
  // A guest sees "log in to fill in your details"; the check waits for the first render so a signed-in customer never sees it flash
  const { userName } = useAuthState();
  const [authChecked, setAuthChecked] = useState(false);
  useEffect(() => setAuthChecked(true), []);

  // How many days the booking code stays valid at this branch, told in the tick box before paying
  const ticketExpiryDays = branchTicketExpiryDays(selectedBranch?.settings);

  // Opening hours of the branch, shown with its address at the top
  const [branchHours, setBranchHours] = useState<{ opensAt: string; closesAt: string } | null>(null);
  useEffect(() => {
    const branchId = Number(selectedBranch?.id);
    if (!branchId) {
      setBranchHours(null);
      return;
    }
    let isCancelled = false;
    getPublicSchedule(branchId)
      .then((schedule) => {
        if (isCancelled) return;
        setBranchHours(
          schedule.opens_at && schedule.closes_at ? { opensAt: schedule.opens_at, closesAt: schedule.closes_at } : null
        );
      })
      .catch(() => {
        if (!isCancelled) setBranchHours(null);
      });
    return () => {
      isCancelled = true;
    };
  }, [selectedBranch?.id]);
  const {
    items: allCartItems,
    selectedItems: cartSelectedItems,
    updateQuantity,
    removeItem,
    openCart
  } = useCart(selectedBranch?.id);

  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [phoneError, setPhoneError] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [emailError, setEmailError] = useState<string>('');
  // "Did you mean gmail.com?" for a mistyped provider; it never blocks the order
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const paymentMethod = 'vietqr' as const;
  const [isProcessing, setIsProcessing] = useState(false);
  const isBookingSubmittingRef = useRef(false);
  const [formErrors, setFormErrors] = useState<{ [key: string]: string }>({});
  const [voucherCode, setVoucherCode] = useState<string>('');
  const [voucherValidating, setVoucherValidating] = useState(false);
  const [appliedVoucher, setAppliedVoucher] = useState<any>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [showEmailConfirmDialog, setShowEmailConfirmDialog] = useState(false);
  const [showPaymentConfirmDialog, setShowPaymentConfirmDialog] = useState(false);
  const [directBookingItem, setDirectBookingItem] = useState<any | null>(null);
  // Movies of the package: a compact strip of small posters on every screen; a tap opens the full list
  const [isMoviesOpen, setIsMoviesOpen] = useState(false);

  // Prefetch target routes
  useEffect(() => {
    router.prefetch('/qr-payment');
    router.prefetch('/checkout');
    router.prefetch('/');
  }, [router]);

  // The branch of the order: ONE source for the packages shown, the voucher check, the validation and the order.
  // useBranch already makes a valid ?branch_id= in the URL the selected branch (and falls back to the saved or default
  // branch when that id is unknown or hidden), so everything reads the selected branch and waits until it is known.
  const activeBranchId: number | undefined = selectedBranch?.id ? Number(selectedBranch.id) : undefined;

  const { data: ticketsData, isLoading: isLoadingTickets } = useQuery({
    queryKey: ['activeTickets', activeBranchId],
    queryFn: ({ signal }) => getActiveTickets(activeBranchId, { signal }),
    enabled: Boolean(activeBranchId),
    staleTime: 60000
  });

  // Fetch active movies today for this branch
  const { data: branchMoviesData } = useQuery({
    queryKey: ['activeMoviesToday', activeBranchId],
    queryFn: () => getActiveMoviesToday(activeBranchId),
    enabled: Boolean(activeBranchId),
    staleTime: 60000
  });

  const branchMovies = useMemo(() => branchMoviesData || [], [branchMoviesData]);

  const { data: vrPackagesData, isLoading: isLoadingVrPackages } = useQuery({
    queryKey: ['vrPackages', activeBranchId],
    queryFn: ({ signal }) => getVRPackages(activeBranchId, { signal }),
    enabled: Boolean(activeBranchId),
    staleTime: 60000
  });

  const vrPackages = useMemo(() => {
    const rawList = Array.isArray(vrPackagesData)
      ? vrPackagesData
      : Array.isArray(vrPackagesData?.items)
        ? vrPackagesData.items
        : Array.isArray((vrPackagesData as any)?.data)
          ? (vrPackagesData as any).data
          : Array.isArray((vrPackagesData as any)?.data?.items)
            ? (vrPackagesData as any).data.items
            : [];
    return rawList.filter((item: any) => item && item.is_active !== false && item.is_active !== 0);
  }, [vrPackagesData]);

  const ticketPackages = useMemo(() => {
    return (ticketsData?.items || []).map((t: any) => ({
      id: t.id,
      name: t.name,
      description: t.description || '',
      price: Number(t.price || 0),
      features: packageFeatures(t.features),
      type: t.type || '',
      display_order: t.display_order || 0,
      movies: t.movies || []
    }));
  }, [ticketsData]);

  // Load direct booking item if available (from sessionStorage or searchParams)
  useEffect(() => {
    const isDirect = searchParams.get('direct') === '1';

    if (!isDirect) {
      setDirectBookingItem(null);
      try {
        sessionStorage.removeItem('directBookingItem');
      } catch {}
      return;
    }

    try {
      const rawDirect = sessionStorage.getItem('directBookingItem');
      if (rawDirect) {
        const parsed = JSON.parse(rawDirect);
        if (parsed?.packageId) {
          // Đồng bộ chi nhánh nếu item lưu từ chi nhánh khác
          if (activeBranchId && parsed.branchId && Number(parsed.branchId) !== Number(activeBranchId)) {
            parsed.branchId = activeBranchId;
            parsed.movies = [];
          }
          setDirectBookingItem(parsed);
          return;
        }
      }
    } catch {}

    const pkgId = searchParams.get('package_id') || searchParams.get('ticket_package_id');
    const vrPkgId = searchParams.get('vr_package_id');
    const qtyParam = Number(searchParams.get('qty') || 1);

    if (vrPkgId && vrPackages.length > 0) {
      const foundVr = vrPackages.find((v: any) => Number(v.id) === Number(vrPkgId));
      if (foundVr) {
        setDirectBookingItem({
          packageId: foundVr.id,
          type: 'vr',
          name: foundVr.name,
          price: Number(foundVr.price || 0),
          cover_image: foundVr.cover_image,
          duration_min: foundVr.duration_min,
          vr_genre: foundVr.vr_genre,
          quantity: Math.max(1, qtyParam),
          branchId: activeBranchId
        });
      }
    } else if (pkgId && ticketPackages.length > 0) {
      const foundPkg = ticketPackages.find((t: any) => Number(t.id) === Number(pkgId));
      if (foundPkg) {
        setDirectBookingItem({
          packageId: foundPkg.id,
          type: 'movie',
          name: foundPkg.name,
          price: Number(foundPkg.price || 0),
          movies: foundPkg.movies,
          quantity: Math.max(1, qtyParam),
          branchId: activeBranchId
        });
      }
    } else if (ticketPackages.length > 0 && searchParams.get('movie_id')) {
      const movieIdParam = searchParams.get('movie_id');
      const foundPkg = ticketPackages.find((t: any) =>
        (t.movies || []).some((m: any) => Number(m.id) === Number(movieIdParam))
      ) || ticketPackages[0];

      if (foundPkg) {
        setDirectBookingItem({
          packageId: foundPkg.id,
          type: 'movie',
          name: foundPkg.name,
          price: Number(foundPkg.price || 0),
          movies: foundPkg.movies,
          quantity: Math.max(1, qtyParam),
          branchId: activeBranchId
        });
      }
    }
  }, [searchParams, vrPackages, ticketPackages, activeBranchId]);

  // Cart items added at another branch: their packages and prices belong to that branch, so they are left out of
  // this order and the customer is told (with a button to remove them) instead of paying for them here.
  function isFromOtherBranch(item: { branchId?: number }) {
    return Boolean(activeBranchId && item.branchId && Number(item.branchId) !== Number(activeBranchId));
  }

  const selectedItems = useMemo(() => {
    if (directBookingItem) {
      return [
        {
          id: `direct_${directBookingItem.type}_${directBookingItem.packageId}`,
          packageId: directBookingItem.packageId,
          type: directBookingItem.type,
          name: directBookingItem.name,
          price: Number(directBookingItem.price || 0),
          quantity: directBookingItem.quantity || 1,
          selected: true,
          cover_image: directBookingItem.cover_image,
          duration_min: directBookingItem.duration_min,
          vr_genre: directBookingItem.vr_genre,
          movies: directBookingItem.movies || [],
          features: directBookingItem.features || [],
          branchId: directBookingItem.branchId
        }
      ];
    }
    return cartSelectedItems.filter((item) => !isFromOtherBranch(item));
  }, [directBookingItem, cartSelectedItems, activeBranchId]);

  // Cart items of another branch, shown in a warning above the order
  const otherBranchItems = useMemo(
    () => (directBookingItem ? [] : cartSelectedItems.filter((item) => isFromOtherBranch(item))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [directBookingItem, cartSelectedItems, activeBranchId]
  );
  const removeOtherBranchItems = () => {
    otherBranchItems.forEach((item) => removeItem(item.id));
    toast.success('Đã xóa các gói của chi nhánh khác khỏi giỏ hàng');
  };

  // The features of a selected item: from the package as loaded for this branch, else the copy saved in the cart
  const featuresOfItem = (item: { type: string; packageId: number; features?: unknown }) => {
    const loadedPackage =
      item.type === 'vr'
        ? vrPackages.find((pkg: any) => Number(pkg.id) === Number(item.packageId))
        : ticketPackages.find((pkg: any) => Number(pkg.id) === Number(item.packageId));
    return packageFeatures(loadedPackage ? loadedPackage.features : item.features);
  };

  const movieItems = useMemo(() => selectedItems.filter((i) => i.type === 'movie'), [selectedItems]);
  const vrItems = useMemo(() => selectedItems.filter((i) => i.type === 'vr'), [selectedItems]);
  const movieSubtotal = useMemo(() => movieItems.reduce((s, i) => s + i.price * i.quantity, 0), [movieItems, selectedItems]);
  const vrSubtotal = useMemo(() => vrItems.reduce((s, i) => s + i.price * i.quantity, 0), [vrItems, selectedItems]);

  // Movies of the selected movie packages. The server already sends each package with the movies it offers at the
  // chosen branch (tickets-active?branch_id=), so nothing is filtered by branch here. The branch's movie list is only
  // used to show fuller movie details when it has the same movie.
  const availableMovies = useMemo(() => {
    const branchMovieMap = new Map<number, any>();
    branchMovies.forEach((m: any) => {
      if (m?.id) branchMovieMap.set(Number(m.id), m);
    });

    const moviesMap = new Map<number, any>();
    movieItems.forEach((item) => {
      const pkg = ticketPackages.find((p: any) => p.id === item.packageId);
      // The package as loaded for this branch wins over the copy saved in the cart (it may be from another branch)
      const list = pkg ? pkg.movies || [] : item.movies || [];
      list.forEach((m: any) => {
        if (!m?.id) return;
        const mid = Number(m.id);
        moviesMap.set(mid, branchMovieMap.get(mid) || m);
      });
    });

    return Array.from(moviesMap.values());
  }, [movieItems, ticketPackages, branchMovies]);

  // No movie selection needed – single-room rotating model, just show info

  // Load user profile if saved – run once on mount only
  useEffect(() => {
    try {
      const profRaw = getCookie('userProfile') || localStorage.getItem('userProfile');
      if (profRaw) {
        const p = JSON.parse(profRaw);
        if (p?.email) setEmail((prev) => prev || p.email);
        if (p?.name) setName((prev) => prev || p.name);
        if (p?.phone) setPhone((prev) => prev || p.phone);
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto clear form errors
  useEffect(() => {
    if (phone.length === 10 && phone.startsWith('0') && /^\d+$/.test(phone) && formErrors.phone) {
      setFormErrors((prev) => ({ ...prev, phone: '' }));
    }
  }, [phone, formErrors.phone]);

  useEffect(() => {
    if (
      email &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
      formErrors.email
    ) {
      setFormErrors((prev) => ({ ...prev, email: '' }));
    }
  }, [email, formErrors.email]);

  const resolveImageUrl = (u: string | undefined | null) => {
    if (!u) return '';
    if (u.startsWith('http')) return u;
    return buildUrl(u);
  };

  // Pricing Calculations
  const totalMovieCount = movieItems.reduce((s, i) => s + i.quantity, 0);
  const totalVrCount = vrItems.reduce((s, i) => s + i.quantity, 0);
  const originalTotalPrice = movieSubtotal + vrSubtotal;
  const voucherDiscount = Number(appliedVoucher?.discount_amount || 0);
  const totalPrice = Math.max(0, originalTotalPrice - voucherDiscount);

  // Reset the voucher when the cart or the branch changes (a voucher is checked against one branch's order)
  useEffect(() => {
    setAppliedVoucher(null);
    setVoucherCode('');
  }, [movieSubtotal, vrSubtotal, activeBranchId]);

  const applyVoucher = async () => {
    const code = voucherCode.trim();
    if (!code) {
      toast.error('Vui lòng nhập mã giảm giá');
      return;
    }
    try {
      setVoucherValidating(true);
      const vr_items = vrItems.map((i) => ({ vr_package_id: i.packageId, quantity: i.quantity }));
      const movie_items = movieItems.map((i) => ({ package_id: i.packageId, quantity: i.quantity, price: i.price }));
      const booking_type = movieItems.length > 0 && vrItems.length > 0 ? 'all' : movieItems.length > 0 ? 'movie' : 'vr';

      const res = await validateVrVoucher({
        code,
        vr_items,
        movie_items,
        branch_id: activeBranchId,
        booking_type,
        order_total_before: originalTotalPrice,
        // the per-customer limit: the server takes the signed-in account, else this email
        email: email.trim() || undefined
      });

      if (res?.valid) {
        setAppliedVoucher(res);
        toast.success('Áp mã thành công', {
          description: `Tiết kiệm ${Number(res.discount_amount || 0).toLocaleString('vi-VN')} ₫`
        });
      } else {
        setAppliedVoucher(null);
        toast.error('Mã không hợp lệ', {
          description: res?.message || 'Vui lòng kiểm tra lại mã'
        });
      }
    } catch (err: any) {
      setAppliedVoucher(null);
      toast.error('Chưa kiểm tra được mã', {
        description: 'Vui lòng thử lại sau ít phút'
      });
    } finally {
      setVoucherValidating(false);
    }
  };

  const validateForm = () => {
    const errors: { [key: string]: string } = {};

    if (selectedItems.length === 0) {
      errors.cart = 'Giỏ hàng của bạn đang trống. Vui lòng chọn ít nhất 1 gói.';
    }


    if (!name.trim()) {
      errors.name = 'Vui lòng nhập họ và tên';
    } else if (name.trim().length < 2) {
      errors.name = 'Họ và tên phải có ít nhất 2 ký tự';
    }

    if (!phone.trim()) {
      errors.phone = 'Vui lòng nhập số điện thoại';
    } else if (phone.length !== 10) {
      errors.phone = 'Số điện thoại phải có 10 số';
    } else if (!phone.startsWith('0')) {
      errors.phone = 'Số điện thoại phải bắt đầu bằng số 0';
    } else if (phoneError) {
      errors.phone = phoneError;
    }

    if (!email.trim()) {
      errors.email = 'Vui lòng nhập email nhận vé';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Email không hợp lệ';
    } else if (emailError) {
      errors.email = emailError;
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // The first thing still missing, in the order of the form; '' when the order can be placed
  const missingReason = useMemo(() => {
    if (selectedItems.length === 0) return '';
    if (!name.trim() || name.trim().length < 2) return 'họ và tên';
    if (!phone.trim() || phone.length !== 10 || !phone.startsWith('0') || Boolean(phoneError)) {
      return 'số điện thoại 10 số, bắt đầu bằng 0';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || Boolean(emailError)) return 'email nhận vé hợp lệ';
    if (!confirmChecked) return 'đánh dấu đồng ý điều khoản';
    return '';
  }, [selectedItems.length, name, phone, phoneError, email, emailError, confirmChecked]);

  // Scrolls to the field that still needs attention, so a tap on "pay" with a gap shows where it is
  const focusFirstProblem = () => {
    let targetId = '';
    if (!name.trim() || name.trim().length < 2) targetId = 'booking-name';
    else if (!phone.trim() || phone.length !== 10 || !phone.startsWith('0') || phoneError) targetId = 'booking-phone';
    else if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || emailError) targetId = 'booking-email';
    else if (!confirmChecked) targetId = 'agree-terms';
    const element = targetId ? document.getElementById(targetId) : null;
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element.focus({ preventScroll: true });
  };

  const handleCheckoutSubmit = () => {
    if (isProcessing) return;
    if (selectedItems.length === 0) {
      toast.error('Giỏ hàng trống', {
        description: 'Vui lòng chọn gói trước khi thanh toán'
      });
      return;
    }
    if (!validateForm()) {
      toast.error('Vui lòng hoàn tất thông tin', {
        description: 'Kiểm tra lại các ô đang báo lỗi (chữ màu cam)'
      });
      focusFirstProblem();
      return;
    }
    if (!confirmChecked) {
      toast.error('Chưa xác nhận điều khoản', {
        description: 'Vui lòng đánh dấu ô đồng ý điều khoản đặt vé'
      });
      focusFirstProblem();
      return;
    }

    setShowEmailConfirmDialog(true);
  };

  const performBooking = async () => {
    if (isProcessing || isBookingSubmittingRef.current) return;
    isBookingSubmittingRef.current = true;
    setIsProcessing(true);
    // Set once the order exists and the next page is opening: the buttons stay on "Đang tạo đơn..." until then
    let isLeavingPage = false;
    try {
      const vr_items: VRPackageItem[] = vrItems.map((i) => ({
        vr_package_id: i.packageId,
        quantity: i.quantity
      }));

      let canonicalTotal = totalPrice;
      let booking: any = null;

      // IF ONLY VR
      if (movieItems.length === 0 && vrItems.length > 0) {
        const validation = await validateVRBooking({
          email,
          emailBook: email,
          phone,
          name,
          vr_items,
          voucher_code: appliedVoucher ? voucherCode.trim() : undefined,
          branch_id: activeBranchId,
          paymentMethod
        });

        if (validation?.status && validation.status !== 200) {
          throw new Error(validation?.message || 'Thông tin đặt vé chưa hợp lệ, vui lòng kiểm tra lại.');
        }
        canonicalTotal = Number(validation.total_price ?? totalPrice);

        const res = await createVRBooking({
          email,
          emailBook: email,
          phone,
          name,
          vr_items,
          voucher_code: appliedVoucher ? voucherCode.trim() : undefined,
          branch_id: activeBranchId,
          paymentMethod
        });
        if (res?.error || !res?.booking) {
          throw new Error(res?.error || 'Chưa tạo được đơn VR, vui lòng thử lại.');
        }
        booking = res.booking;
      } else {
        // HAS MOVIE TICKETS (and optionally VR)
        const mainMoviePkg = movieItems[0];
        const movie_items = movieItems.map(m => ({ package_id: m.packageId, quantity: m.quantity, price: m.price }));
        const validation = await validateBookingApi({
          email,
          emailBook: email,
          phone,
          name,
          ticketCount: totalMovieCount,
          ticketPackageId: mainMoviePkg.packageId,
          movie_items,
          vr_items,
          voucher_code: appliedVoucher ? voucherCode.trim() : undefined,
          branch_id: activeBranchId
        });

        if (!validation?.status) {
          throw new Error(validation?.message || 'Thông tin đặt vé chưa hợp lệ, vui lòng kiểm tra lại.');
        }
        canonicalTotal = Number(validation.totalPrice ?? totalPrice);

        const res = await createBookingApi({
          email,
          emailBook: email,
          phone,
          name,
          ticketCount: totalMovieCount,
          paymentMethod,
          totalPrice: canonicalTotal,
          ticketPackageId: mainMoviePkg.packageId,
          movie_items,
          vr_items,
          voucher_code: appliedVoucher ? voucherCode.trim() : undefined,
          branch_id: activeBranchId
        });
        booking = res.booking;
      }

      // The payment reference, the order token and the deadline all come from the server
      if (!booking || !isValidPayCode(booking.pay_txt_code) || !booking.order_token) {
        throw new Error('Chưa tạo được nội dung chuyển khoản cho đơn. Vui lòng thử lại.');
      }
      const orderId: string = booking.pay_txt_code;
      const serverOffsetMs = serverClockOffsetMs(booking.server_now);
      const paymentDeadlineMs =
        localDeadlineMs(booking.payment_expires_at, serverOffsetMs) ?? Date.now() + 10 * 60 * 1000 - SAFETY_MARGIN_MS;

      const summary = {
        orderId,
        pay_txt_code: orderId,
        order_token: booking.order_token,
        payment_expires_at: booking.payment_expires_at,
        server_clock_offset_ms: serverOffsetMs,
        // The order's lines as the server stored them (packages, their movies, each line's share of the voucher):
        // the payment and result pages list these instead of rebuilding the order from the cart
        items: Array.isArray(booking.items) ? booking.items : [],
        name,
        phone,
        email,
        emailBook: email,
        quantity: movieItems.length > 0 ? totalMovieCount : totalVrCount,
        amount: canonicalTotal,
        original_total_price: Number(booking.original_total_price ?? originalTotalPrice),
        booking_type: movieItems.length === 0 ? 'vr' : vr_items.length > 0 ? 'combo_vr' : 'movie',
        method: paymentMethod,
        branch_id: activeBranchId,
        branch_name: selectedBranch?.name,
        voucher_code: appliedVoucher?.voucher_details?.code || null,
        voucher_discount_amount: Number(booking.voucher_discount_amount ?? voucherDiscount)
      };

      // Clear purchased items from Cart or direct booking item
      try {
        if (directBookingItem) {
          sessionStorage.removeItem('directBookingItem');
        } else {
          // Only what was bought: selected items of another branch stay in the cart for that branch
          selectedItems.forEach((item) => removeItem(item.id));
        }
      } catch {}

      localStorage.setItem(
        'pendingOrder',
        JSON.stringify({
          ...summary,
          booking_id: booking?.id
        })
      );

      localStorage.setItem(
        'qrPaymentData',
        JSON.stringify({
          ...summary,
          booking_id: booking?.id,
          totalAmount: canonicalTotal,
          branch_settings: selectedBranch?.settings
        })
      );
      // A 0đ order (100% voucher) was paid by the server at once: straight to the result page, no QR
      if (String(booking.payment_status || '').toLowerCase() === 'paid') {
        localStorage.setItem(
          'lastCheckoutOrder',
          JSON.stringify({
            ...summary,
            booking_id: booking?.id,
            bookingId: booking?.id,
            totalAmount: canonicalTotal,
            booking_code: booking.booking_code || null,
            payment_status: 'paid',
            paidAt: new Date().toISOString()
          })
        );
        localStorage.removeItem('pendingOrder');
        localStorage.removeItem('qrPaymentData');
        isLeavingPage = true;
        router.push('/checkout');
        return;
      }

      // The countdown ends on the server's deadline (moved onto this browser's clock), not on the browser's own idea of 10 minutes
      localStorage.setItem('qrPaymentEndTime', String(paymentDeadlineMs));
      isLeavingPage = true;
      router.push('/qr-payment');
      return;
    } catch (err: any) {
      console.error('Booking failed:', err);
      setShowEmailConfirmDialog(false);
      toast.error('Đặt vé thất bại', {
        description: err?.message || 'Chưa đặt được vé. Vui lòng thử lại; nếu vẫn lỗi, hãy gọi hotline.'
      });
    } finally {
      if (!isLeavingPage) {
        setIsProcessing(false);
        isBookingSubmittingRef.current = false;
      }
    }
  };

  const isLoadingPage = isLoadingBranch || isLoadingTickets || isLoadingVrPackages;
  // An empty cart shows only the empty block with its two buttons: no step bar, no "0 dịch vụ", no "edit cart" button
  const hasSelectedItems = selectedItems.length > 0;

  return (
    <UserLayout>
      <div className="min-h-screen bg-[#050915] relative overflow-x-clip text-slate-100 selection:bg-cyan-500/30">
        {/* Ambient Background Lights */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div className="hidden sm:block absolute top-10 left-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[140px]" />
          <div className="hidden sm:block absolute top-[500px] right-10 w-96 h-96 bg-purple-600/15 rounded-full blur-[160px]" />
          <div className="hidden sm:block absolute top-[1200px] right-1/3 w-80 h-80 bg-cyan-500/10 rounded-full blur-[130px]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/80" />
          <div className="absolute inset-0 neon-noise opacity-20" />
        </div>

        <div className={`relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${PAGE_TOP} pb-44 lg:pb-20`}>
          {/* Where the customer is in the purchase; the first step opens the cart */}
          {hasSelectedItems && (
            <div className="pb-4">
              <BookingSteps current={BOOKING_STEP.details} onCartClick={openCart} />
            </div>
          )}

          {/* TITLE BAR: title, branch line and "edit cart" on one row on desktop; stacked on phone
              (md: the title takes its own row, the branch line and the button share the next one) */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-5 sm:mb-6 pb-4 sm:pb-5 border-b border-white/10">
            <h1 className="w-full lg:w-auto shrink-0 text-xl sm:text-3xl font-black text-white tracking-wide">
              Xác nhận đơn hàng
            </h1>
            <p className="flex-1 min-w-0 text-xs sm:text-sm text-slate-400 leading-relaxed">
              Chi nhánh{' '}
              <span className="text-cyan-300 font-semibold">{selectedBranch?.name || 'Cinesphere Mega Mall'}</span>
              {selectedBranch?.address ? ` · ${selectedBranch.address}` : ''}
              {branchHours ? ` · Mở cửa ${branchHours.opensAt} – ${branchHours.closesAt}` : ''}
            </p>
            {hasSelectedItems && (
              <Button
                variant="outline"
                onClick={openCart}
                className="hidden md:flex ml-auto shrink-0 h-11 text-xs px-5 border-white/15 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white rounded-xl font-bold items-center justify-center gap-2 transition-all"
              >
                <ShoppingCart className="w-4 h-4 text-cyan-400" />
                <span>Chỉnh sửa giỏ hàng</span>
              </Button>
            )}
          </div>

          {isLoadingPage ? (
            <Card className="bg-[#1a2744] border border-white/[0.22] text-white p-8 text-center rounded-2xl">
              <div className="flex flex-col items-center justify-center gap-3">
                <div className="w-8 h-8 border-3 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm font-semibold text-slate-300">Đang tải đơn hàng...</p>
              </div>
            </Card>
          ) : (
            <div className="flex flex-col lg:grid lg:grid-cols-12 gap-6 lg:gap-8 lg:items-start">
              {/* ================= LEFT COLUMN: SELECTED ITEMS & MOVIES (7 cols) ================= */}
              <div className="contents lg:block lg:col-span-7 lg:space-y-6">
                {/* 1. ORDER ITEMS LIST CARD */}
                <Card className="order-1 lg:order-none bg-[#1a2744] border border-white/[0.22] rounded-2xl overflow-hidden shadow-2xl">
                  <CardHeader className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-6">
                    <div className="text-base sm:text-lg font-bold text-white flex items-center justify-between">
                      <h2 className="flex items-center gap-2.5 text-base sm:text-lg font-bold text-white">
                        <span className="w-1.5 h-6 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full" />
                        <span>Gói đã chọn</span>
                        {hasSelectedItems && (
                          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                            {selectedItems.length} gói
                          </span>
                        )}
                      </h2>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 sm:p-6 space-y-4">
                    {otherBranchItems.length > 0 && (
                      <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                        <p className="text-xs sm:text-sm text-amber-100 flex-1">
                          Giỏ hàng có {otherBranchItems.length} gói chọn ở chi nhánh khác (
                          {otherBranchItems.map((item) => item.name).join(', ')}). Các gói này không được tính vào đơn tại{' '}
                          <b>{selectedBranch?.name}</b>.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={removeOtherBranchItems}
                          className="h-10 shrink-0 border-amber-500/40 bg-transparent hover:bg-amber-500/15 text-amber-200 text-xs font-bold rounded-xl"
                        >
                          Xóa khỏi giỏ
                        </Button>
                      </div>
                    )}
                    {selectedItems.length === 0 ? (
                      <div className="py-12 px-4 text-center space-y-4 bg-white/[0.02] border border-dashed border-white/10 rounded-2xl">
                        <div className="p-4 w-16 h-16 mx-auto rounded-2xl bg-white/5 border border-white/10 text-slate-400 flex items-center justify-center">
                          <ShoppingCart className="w-8 h-8 opacity-60" />
                        </div>
                        <div>
                          <h4 className="font-bold text-white text-base">Giỏ hàng của bạn đang trống</h4>
                          <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                            Vui lòng chọn gói vé phim 8K hoặc gói trải nghiệm VR từ trang chủ để tiếp tục đặt vé.
                          </p>
                        </div>
                        <div className="flex items-center justify-center gap-3 pt-2">
                          <Button
                            onClick={() => router.push('/')}
                            className="bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-bold text-xs h-10 px-5 rounded-xl"
                          >
                            Khám phá gói vé
                          </Button>
                          <Button
                            variant="outline"
                            onClick={openCart}
                            className="border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs h-10 px-5 rounded-xl font-bold"
                          >
                            Mở giỏ hàng
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="divide-y divide-white/10 space-y-4">
                        {selectedItems.map((item) => {
                          const lineTotal = item.price * item.quantity;
                          const isMovie = item.type === 'movie';

                          return (
                            <div
                              key={item.id}
                              className="pt-4 first:pt-0 flex flex-col sm:flex-row gap-3 sm:gap-4 items-start sm:items-center justify-between"
                            >
                              {/* Item Left: Image & Details */}
                              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl overflow-hidden shrink-0 relative bg-slate-950 border border-white/10 flex items-center justify-center shadow-md">
                                  {item.cover_image ? (
                                    <img
                                      src={optimizeCloudinaryUrl(item.cover_image, 160)}
                                      alt={item.name}
                                      className="w-full h-full object-cover"
                                      onError={(e) => {
                                        (e.target as HTMLImageElement).src =
                                          'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=400&q=80';
                                      }}
                                    />
                                  ) : (
                                    <div
                                      className={`w-full h-full flex items-center justify-center ${
                                        isMovie
                                          ? 'bg-gradient-to-br from-blue-900/60 to-cyan-900/60 text-cyan-400'
                                          : 'bg-gradient-to-br from-purple-900/60 to-pink-900/60 text-purple-400'
                                      }`}
                                    >
                                      {isMovie ? <Film className="w-7 h-7" /> : <Gamepad2 className="w-7 h-7" />}
                                    </div>
                                  )}
                                  {item.duration_min && (
                                    <span className="absolute bottom-1 right-1 bg-black/80 backdrop-blur-xs text-xs font-bold text-white px-1 py-0.2 rounded">
                                      {formatDurationClock(item.duration_min)}
                                    </span>
                                  )}
                                </div>

                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="font-extrabold text-white text-sm sm:text-base leading-snug">
                                      {item.name}
                                    </h4>
                                    <span
                                      className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                                        isMovie
                                          ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                                          : 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                                      }`}
                                    >
                                      {isMovie ? 'Áp dụng cho mọi suất chiếu' : item.vr_genre || 'Gói VR'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-400 flex items-center gap-2">
                                    <span>
                                      Đơn giá: <Money amount={item.price} />
                                    </span>
                                  </p>
                                  {featuresOfItem(item).length > 0 && (
                                    <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                                      {featuresOfItem(item).slice(0, 3).map((feature, featureIndex) => (
                                        <li key={featureIndex} className="flex items-center gap-1 text-xs text-slate-300">
                                          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                                          <span>{feature}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              </div>

                              {/* Item Right: Quantity & Line Price */}
                              <div className="flex items-center justify-between sm:justify-end gap-5 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5">
                                {/* Quantity Controls */}
                                <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-xl p-1 shadow-inner">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (directBookingItem) {
                                        const newQty = Math.max(1, directBookingItem.quantity - 1);
                                        const updated = { ...directBookingItem, quantity: newQty };
                                        setDirectBookingItem(updated);
                                        try {
                                          sessionStorage.setItem('directBookingItem', JSON.stringify(updated));
                                        } catch {}
                                      } else {
                                        updateQuantity(item.id, item.quantity - 1);
                                      }
                                    }}
                                    className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors disabled:opacity-30"
                                    disabled={item.quantity <= 1}
                                    title="Giảm số lượng"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="w-8 text-center text-xs font-black text-white">{item.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (directBookingItem) {
                                        const newQty = directBookingItem.quantity + 1;
                                        const updated = { ...directBookingItem, quantity: newQty };
                                        setDirectBookingItem(updated);
                                        try {
                                          sessionStorage.setItem('directBookingItem', JSON.stringify(updated));
                                        } catch {}
                                      } else {
                                        updateQuantity(item.id, item.quantity + 1);
                                      }
                                    }}
                                    className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 flex items-center justify-center transition-colors shadow-xs"
                                    title="Tăng số lượng"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                {/* Total Line Money */}
                                <div className="text-right min-w-[100px]">
                                  <p className="text-sm sm:text-base font-black text-white">
                                    <Money amount={lineTotal} />
                                  </p>
                                </div>

                                {/* Trash Button */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (directBookingItem) {
                                      setDirectBookingItem(null);
                                      try {
                                        sessionStorage.removeItem('directBookingItem');
                                      } catch {}
                                    } else {
                                      removeItem(item.id);
                                    }
                                  }}
                                  className="w-11 h-11 shrink-0 flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                  title="Xóa gói này"
                                  aria-label="Xóa gói này"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* MOVIES OF THE PACKAGE(S): a compact strip on every screen (a few small overlapping posters, the
                        count and a toggle; 3 posters and an icon-only toggle on phone so the line never wraps).
                        The toggle opens the full row of posters and the link to the full schedule. */}
                    {movieItems.length > 0 && availableMovies.length > 0 && (
                      <div className="pt-3 border-t border-white/10 space-y-3">
                        <button
                          type="button"
                          onClick={() => setIsMoviesOpen(!isMoviesOpen)}
                          aria-expanded={isMoviesOpen}
                          aria-controls="booking-package-movies"
                          className="group w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span className="flex -space-x-2 shrink-0">
                              {availableMovies.slice(0, 6).map((m: any, movieIndex: number) => (
                                <img
                                  key={m.id}
                                  src={optimizeCloudinaryUrl(m.cover_image, 80)}
                                  alt=""
                                  loading="lazy"
                                  className={`w-8 h-11 rounded-md object-cover border-2 border-[#1a2744] bg-slate-950 ${
                                    movieIndex >= 3 ? 'hidden sm:block' : ''
                                  }`}
                                />
                              ))}
                            </span>
                            <span className="text-sm font-bold text-white truncate">
                              Phim trong gói <span className="text-cyan-300 font-semibold">· {availableMovies.length} phim</span>
                            </span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 text-xs font-medium text-slate-300 group-hover:text-cyan-300 transition-colors">
                            <span className="hidden sm:inline">{isMoviesOpen ? 'Thu gọn' : 'Xem danh sách'}</span>
                            <ChevronDown
                              aria-hidden="true"
                              className={`w-5 h-5 text-cyan-300 transition-transform duration-300 ${isMoviesOpen ? 'rotate-180' : ''}`}
                            />
                          </span>
                        </button>
                        <div id="booking-package-movies" className={isMoviesOpen ? 'space-y-2' : 'hidden'}>
                          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
                            {availableMovies.map((m: any) => (
                              <div key={m.id} className="w-[84px] sm:w-24 shrink-0 snap-start space-y-1.5">
                                <div className="aspect-[2/3] rounded-lg overflow-hidden border border-white/[0.22] bg-slate-950">
                                  <img
                                    src={optimizeCloudinaryUrl(m.cover_image, 200)}
                                    alt={m.title}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                    onError={(e) => {
                                      (e.target as HTMLImageElement).src =
                                        'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=400&q=80';
                                    }}
                                  />
                                </div>
                                <p className="text-xs font-semibold text-slate-200 leading-tight line-clamp-2">{m.title}</p>
                              </div>
                            ))}
                          </div>
                          {/* Opening hours come from the showtimes, so a branch without showtimes has no schedule to show */}
                          {branchHours && (
                            <button
                              type="button"
                              onClick={() => window.dispatchEvent(new CustomEvent('open-movie-schedule'))}
                              className="min-h-[44px] text-xs text-slate-300 hover:text-cyan-300 transition-colors font-medium"
                            >
                              Xem lịch chiếu đầy đủ &rarr;
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* 2. CUSTOMER INFO CARD (left column on desktop: the form is the main task) */}
                {selectedItems.length > 0 && (
                <>
                <Card className="order-2 lg:order-none bg-[#1a2744] border border-white/[0.22] rounded-2xl overflow-hidden shadow-2xl">
                  <CardHeader className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-5">
                    <CardTitle className="text-base font-bold text-white flex items-center gap-2.5">
                      <span className="w-1.5 h-6 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full" />
                      <span>Thông tin nhận vé</span>
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="p-4 sm:p-5 space-y-4">
                    {authChecked && !userName && (
                      <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/20 px-3 py-1 text-xs text-slate-300 flex items-center justify-between gap-3">
                        <span>Có tài khoản? Đăng nhập để tự điền thông tin và xem lại vé.</span>
                        <button
                          type="button"
                          onClick={() => window.dispatchEvent(new CustomEvent('open-login-dialog'))}
                          className="shrink-0 min-h-[44px] px-2 font-bold text-cyan-300 underline"
                        >
                          Đăng nhập
                        </button>
                      </div>
                    )}
                    {/* Họ tên */}
                    <div className="space-y-1.5">
                      <Label htmlFor="booking-name" className="text-xs font-semibold text-slate-300">
                        Họ và tên <span className="text-cyan-400">*</span>
                      </Label>
                      <Input
                        id="booking-name"
                        name="name"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (formErrors.name && e.target.value.trim().length >= 2) {
                            setFormErrors((prev) => ({ ...prev, name: '' }));
                          }
                        }}
                        placeholder="Ví dụ: Nguyễn Văn A"
                        className={`h-11 bg-[#0e1730] border-white/[0.2] placeholder:text-slate-400 focus:border-cyan-400 text-base md:text-sm rounded-xl ${
                          formErrors.name ? 'border-orange-500/50' : ''
                        }`}
                      />
                      {formErrors.name && (
                        <p className="text-orange-400 text-xs animate-pulse">{formErrors.name}</p>
                      )}
                    </div>

                    {/* Phone and email: one row from sm up, one column on phone */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-3">
                      {/* SĐT */}
                      <div className="space-y-1.5 min-w-0">
                        <Label htmlFor="booking-phone" className="text-xs font-semibold text-slate-300">
                          Số điện thoại <span className="text-cyan-400">*</span>
                        </Label>
                        <Input
                          id="booking-phone"
                          name="phone"
                          type="tel"
                          autoComplete="tel"
                          value={phone}
                          maxLength={10}
                          inputMode="numeric"
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!/^\d*$/.test(val)) return;
                            setPhone(val);
                            if (val && !val.startsWith('0')) {
                              setPhoneError('Số điện thoại phải bắt đầu bằng số 0');
                            } else {
                              setPhoneError('');
                            }
                          }}
                          placeholder="VD: 0912345678"
                          className={`h-11 bg-[#0e1730] border-white/[0.2] placeholder:text-slate-400 focus:border-cyan-400 text-base md:text-sm rounded-xl ${
                            phoneError || formErrors.phone ? 'border-orange-500/50' : ''
                          }`}
                        />
                        {(phoneError || formErrors.phone) && (
                          <p className="text-orange-400 text-xs animate-pulse">{phoneError || formErrors.phone}</p>
                        )}
                      </div>

                      {/* Email */}
                      <div className="space-y-1.5 min-w-0">
                        <Label htmlFor="booking-email" className="text-xs font-semibold text-slate-300">
                          Email nhận mã đặt vé <span className="text-cyan-400">*</span>
                        </Label>
                        <Input
                          id="booking-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={email}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEmail(val);
                            if (!val) {
                              setEmailError('');
                              setEmailSuggestion(null);
                            } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
                              setEmailError('Email không hợp lệ');
                              setEmailSuggestion(null);
                            } else {
                              setEmailError('');
                              setEmailSuggestion(suggestEmailFix(val));
                            }
                          }}
                          placeholder="you@email.com"
                          className={`h-11 bg-[#0e1730] border-white/[0.2] placeholder:text-slate-400 focus:border-cyan-400 text-base md:text-sm rounded-xl ${
                            emailError || formErrors.email ? 'border-orange-500/50' : ''
                          }`}
                        />
                        {(emailError || formErrors.email) && (
                          <p className="text-orange-400 text-xs animate-pulse">{emailError || formErrors.email}</p>
                        )}
                        {!emailError && emailSuggestion && (
                          <p className="text-xs text-amber-300 flex flex-wrap items-center gap-x-1">
                            Có phải bạn muốn dùng
                            <button
                              type="button"
                              onClick={() => {
                                setEmail(emailSuggestion);
                                setEmailSuggestion(null);
                              }}
                              className="min-h-[44px] font-bold underline break-all"
                            >
                              {emailSuggestion}
                            </button>
                            ?
                          </p>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                </>
                )}
              </div>

              {/* ================= RIGHT COLUMN: PAYMENT (sticky on desktop) & NOTES (5 cols) =================
                  The payment card is alone in the first grid row next to the left column, so on desktop it stays
                  below the fixed site header for as long as the left column scrolls; the notes sit in the second
                  row under it and never push it off the screen. */}
              {selectedItems.length > 0 && (
              <>
              <div className="contents lg:block lg:col-span-5 [@media(min-width:1024px)_and_(min-height:740px)]:sticky [@media(min-width:1024px)_and_(min-height:740px)]:top-28">
                {/* 2. PAYMENT CARD: voucher + order summary + terms (one box) */}
                <Card className="order-3 lg:order-none bg-[#1a2744] border border-white/[0.22] rounded-2xl overflow-hidden shadow-2xl">
                  <CardHeader className="bg-white/[0.06] border-b border-white/[0.14] py-3 px-4 sm:py-4 sm:px-5">
                    <CardTitle className="text-base font-bold text-white flex items-center gap-2.5">
                      <span className="w-1.5 h-6 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full" />
                      <span>Thanh toán</span>
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="p-4 sm:p-5 space-y-3.5 text-xs sm:text-sm">
                    <div className="pb-4 border-b border-white/10">
                    {/* Voucher */}
                    <div className="space-y-2">
                      <Label className="text-xs font-semibold text-slate-300">Mã giảm giá (voucher)</Label>
                      {appliedVoucher ? (
                        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-1.5 bg-emerald-500/20 rounded-lg text-emerald-400 shrink-0">
                              <Tag className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">
                                {appliedVoucher?.voucher_details?.code?.toUpperCase() || voucherCode.toUpperCase()}
                              </p>
                              <p className="text-xs text-emerald-300 font-bold">
                                Đã giảm: <Money amount={voucherDiscount} sign="-" />
                              </p>
                              {appliedVoucher?.voucher_details?.description && (
                                <p className="text-xs text-emerald-400 mt-1 line-clamp-2" title={appliedVoucher.voucher_details.description}>
                                  {appliedVoucher.voucher_details.description}
                                </p>
                              )}
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-slate-400 hover:text-white hover:bg-white/10 h-11 w-11 p-0"
                            aria-label="Bỏ mã giảm giá"
                            onClick={() => {
                              setAppliedVoucher(null);
                              setVoucherCode('');
                              toast.info('Đã bỏ mã giảm giá');
                            }}
                          >
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <Input
                            type="text"
                            autoComplete="off"
                            autoCapitalize="characters"
                            placeholder="Nhập mã giảm giá"
                            value={voucherCode}
                            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                            onKeyDown={(e) => e.key === 'Enter' && applyVoucher()}
                            // The mono font only once a code is typed: it breaks the accented capitals of the placeholder
                            className={`h-11 bg-[#0e1730] border-white/[0.2] text-white placeholder:text-slate-400 placeholder:font-normal placeholder:normal-case uppercase font-bold text-base md:text-sm rounded-xl ${
                              voucherCode ? 'code-text' : ''
                            }`}
                          />
                          <Button
                            type="button"
                            onClick={applyVoucher}
                            disabled={voucherValidating || !voucherCode.trim()}
                            className="h-11 px-4 bg-white/5 border border-white/10 hover:bg-white/10 text-cyan-300 hover:text-cyan-200 font-bold text-xs rounded-xl shrink-0 transition-all duration-300"
                          >
                            {voucherValidating ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                            Áp dụng
                          </Button>
                        </div>
                      )}
                    </div>
                    </div>

                    {/* ORDER LINES: each selected package by its own name, "<name> × <qty>", with its line price */}
                    {selectedItems.map((item) => (
                      <div key={item.id} className="flex justify-between items-start gap-3 text-slate-300">
                        <span className="flex items-start gap-1.5 min-w-0">
                          {item.type === 'movie' ? (
                            <Film className="w-3.5 h-3.5 mt-0.5 shrink-0 text-cyan-400" />
                          ) : (
                            <Gamepad2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-purple-400" />
                          )}
                          <span className="break-words">
                            {item.name} × {item.quantity}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold text-white">
                          <Money amount={item.price * item.quantity} />
                        </span>
                      </div>
                    ))}

                    {/* Voucher Discount */}
                    {voucherDiscount > 0 && (
                      <div className="flex justify-between items-center text-emerald-400 pt-2 border-t border-white/5">
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Tag className="w-3.5 h-3.5" />
                          Giảm giá voucher ({appliedVoucher?.voucher_details?.code?.toUpperCase()})
                        </span>
                        <span className="shrink-0 font-bold">
                          <Money amount={voucherDiscount} sign="-" />
                        </span>
                      </div>
                    )}

                    {/* Total Final Price */}
                    <div className="pt-3 border-t border-white/10 flex justify-between items-end">
                      <div>
                        <p className="text-xs uppercase tracking-wider text-slate-400 font-bold">Tổng thanh toán</p>
                        <p className="text-xs text-slate-500">Đã bao gồm VAT</p>
                      </div>
                      <div className="text-right">
                        <p className="text-2xl sm:text-3xl font-black bg-gradient-to-r from-cyan-300 via-cyan-400 to-blue-400 bg-clip-text text-transparent drop-shadow-[0_0_20px_rgba(6,182,212,0.35)]">
                          <Money amount={totalPrice} />
                        </p>
                      </div>
                    </div>

                    {/* Refund Warning */}
                    <div className="pt-4 mt-2 border-t border-white/10">
                      <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-2.5 shadow-inner">
                        <Info className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <p className="text-xs text-amber-400/90 leading-snug">
                          Vé đã thanh toán <strong className="text-amber-300">không hủy được và không hoàn tiền</strong>.
                        </p>
                      </div>
                    </div>

                    {/* Terms Agreement Checkbox */}
                    <div>
                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="agree-terms"
                          checked={confirmChecked}
                          onCheckedChange={(c) => setConfirmChecked(c === true)}
                          className="mt-0.5 h-5 w-5 border-white/30 data-[state=checked]:bg-cyan-500 data-[state=checked]:border-cyan-500"
                        />
                        <label
                          htmlFor="agree-terms"
                          className="text-xs leading-relaxed text-slate-400 cursor-pointer select-none py-1"
                        >
                          Tôi đã kiểm tra kỹ thông tin đơn hàng và đồng ý: vé đã thanh toán không hủy, không hoàn tiền;
                          mã đặt vé dùng được trong {ticketExpiryDays} ngày; đưa mã cho nhân viên tại quầy để nhận vé.
                        </label>
                      </div>
                    </div>

                    {/* Action Submit Button */}
                    <div className="pt-2 hidden lg:block">
                      <Button
                        type="button"
                        disabled={isProcessing}
                        onClick={handleCheckoutSubmit}
                        className="w-full h-14 bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600 hover:from-cyan-300 hover:via-blue-400 hover:to-purple-500 text-black font-extrabold text-base rounded-xl shadow-[0_0_25px_rgba(6,182,212,0.35)] hover:shadow-[0_0_35px_rgba(6,182,212,0.5)] transition-all duration-300 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100 disabled:shadow-none"
                      >
                        {isProcessing ? (
                          <span className="flex items-center justify-center gap-2 text-white">
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Đang tạo đơn...</span>
                          </span>
                        ) : (
                          <span className="flex items-center justify-center gap-2">
                            <span>Xác nhận &amp; thanh toán</span>
                            <ArrowRight className="w-5 h-5" />
                          </span>
                        )}
                      </Button>
                      {missingReason && (
                        <p className="text-xs text-amber-400/90 text-center mt-2 font-medium">
                          Còn thiếu: {missingReason}
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* 3. NOTES: always visible, small text without a box (desktop: right column, second grid row) */}
              <div className="order-4 lg:order-none lg:col-start-8 lg:col-span-5 px-1 space-y-2">
                <h4 className="text-slate-200 font-bold text-xs sm:text-sm flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-400" />
                  Lưu ý khi đến rạp
                </h4>
                <ul className="grid grid-cols-1 gap-y-1.5 text-xs sm:text-sm text-slate-300 list-inside list-disc">
                  <li>Vui lòng đến trước suất bạn muốn xem 10–15 phút.</li>
                  <li>Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem.</li>
                  <li>Phòng chiếu trang bị hệ thống âm thanh vòm &amp; Hologram 8K.</li>
                </ul>
              </div>
              </>
              )}
            </div>
          )}
        </div>

        {/* Sticky Bottom Action Bar on Mobile */}
        {selectedItems.length > 0 && (
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-[#16223d] border-t border-white/[0.22] shadow-[0_-12px_32px_rgba(0,0,0,0.55)]">
            {missingReason && (
              <p className="text-xs text-amber-300 text-center mb-2">Còn thiếu: {missingReason}</p>
            )}
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-slate-400 uppercase font-bold truncate">
                  Tổng ({selectedItems.reduce((s, i) => s + i.quantity, 0)} gói)
                </p>
                <p className="text-lg font-black text-cyan-300 leading-tight">
                  <Money amount={totalPrice} />
                </p>
              </div>
              <Button
                type="button"
                disabled={isProcessing}
                onClick={handleCheckoutSubmit}
                className="px-5 h-12 shrink-0 bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 text-black font-extrabold text-sm rounded-xl shadow-lg active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none"
              >
                {isProcessing ? 'Đang tạo đơn...' : 'Xác nhận & thanh toán'}
              </Button>
            </div>
          </div>
        )}

        {/* EMAIL CONFIRMATION MODAL */}
        <AlertDialog
          open={showEmailConfirmDialog}
          onOpenChange={(isOpen) => {
            // No closing (Esc, outside click) while the order is being created
            if (!isProcessing) setShowEmailConfirmDialog(isOpen);
          }}
        >
          <AlertDialogContent className="bg-slate-900 border border-white/15 text-white max-w-md rounded-2xl p-6">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-lg font-bold flex items-center gap-2 text-white">
                <CheckCircle2 className="w-5 h-5 text-cyan-400" />
                Kiểm tra thông tin nhận vé
              </AlertDialogTitle>
              <AlertDialogDescription className="text-slate-300 text-sm leading-relaxed space-y-3 pt-2">
                <span className="block">Sau khi bạn thanh toán xong, mã đặt vé sẽ được gửi tới email này:</span>
                <span className="block p-3 rounded-xl bg-white/5 border border-white/10 font-bold text-cyan-300 text-sm break-all text-center">
                  {email}
                </span>
                <span className="block text-xs text-slate-400">
                  Vui lòng đảm bảo email trên là chính xác để không bỏ lỡ mã đặt vé.
                </span>
                {/* The payment rule, said before the order exists, so the 10-minute countdown is no surprise */}
                <span className="block">
                  Sau khi tạo đơn, bạn có 10 phút để chuyển khoản đúng số tiền trong một lần.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="flex flex-col-reverse sm:flex-row gap-2 pt-3">
              <AlertDialogCancel
                disabled={isProcessing}
                onClick={() => setShowEmailConfirmDialog(false)}
                className="border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 text-sm rounded-xl font-bold h-11 px-4 disabled:opacity-50"
              >
                Đổi email khác
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={isProcessing}
                onClick={(e) => {
                  e.preventDefault();
                  if (isProcessing || isBookingSubmittingRef.current) return;
                  performBooking();
                }}
                className="bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 text-black font-extrabold text-sm rounded-xl h-11 px-5 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tạo đơn...</span>
                  </>
                ) : (
                  <span>Đúng, tiến hành thanh toán</span>
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </UserLayout>
  );
}
