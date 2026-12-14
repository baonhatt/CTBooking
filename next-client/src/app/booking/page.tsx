'use client';

import { isValidPayCode, serverClockOffsetMs, localDeadlineMs, SAFETY_MARGIN_MS } from '@/lib/payment-flow';
import { packageFeatures } from '@/lib/package-choice';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PhoneInput from '@/components/PhoneInput';
import { isValidVnPhone, phone_digits, PHONE_INVALID_MESSAGE } from '@shared/phone';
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
import { cn, optimizeCloudinaryUrl } from '@/lib/utils';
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
import {
  FIELD_LABEL,
  HOME_BUTTON_FILM,
  HOME_BUTTON_QUIET,
  HOME_CARD,
  HOME_CARD_FLAT,
  HOME_CONTAINER,
  HOME_GLOW_FILMS,
  PAGE_BOTTOM,
  PAGE_LEAD,
  PAGE_TITLE,
  PAGE_TOP,
  displayName
} from '@/components/user/ui-kit';

// ==== LOOK OF THIS PAGE (on top of components/user/ui-kit.ts) ====
/** A card's title (h2), with room for a count chip or an icon next to it */
const CARD_HEADING = 'flex items-center gap-2.5 font-display text-lg font-bold leading-tight text-white';
/** The line under a field that says what is wrong: orange, as the toast tells the customer ("chữ màu cam") */
const FIELD_ERROR_ORANGE = 'mt-1.5 text-[13px] font-medium text-orange-300';
/** The frame of a field with an error, in the same orange */
const FIELD_INVALID = 'border-orange-400/60 focus-visible:border-orange-300/80 focus-visible:ring-orange-300/25';
/**
 * One selected package. One row (picture and text, then quantity, price, remove) where the card is wide: from sm on a
 * phone or tablet, and from xl next to the summary; stacked between lg and xl, where the left column is only ~550 px.
 */
const PACKAGE_ROW =
  'flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:gap-4 sm:p-4 lg:flex-col lg:items-stretch xl:flex-row xl:items-center';
/** The quantity / price / remove part of a package row: its own line with a rule above it when the row is stacked */
const PACKAGE_ROW_CONTROLS =
  'flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3 sm:shrink-0 sm:border-t-0 sm:pt-0 lg:border-t lg:pt-3 xl:border-t-0 xl:pt-0';
/** A - / + button of the quantity stepper: 44 px on every screen */
const QUANTITY_BUTTON =
  'flex h-11 w-11 items-center justify-center transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent';
/** The summary sticks below the 84 px header on PC, only on a screen tall enough to show all of it */
const SUMMARY_STICKY =
  '[@media(min-width:1024px)_and_(min-height:740px)]:sticky [@media(min-width:1024px)_and_(min-height:740px)]:top-[108px]';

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
  // Why the typed code was refused, shown under the field (as the other fields' errors), not in a toast far from it
  const [voucherError, setVoucherError] = useState('');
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
        // A saved phone may hold spaces or +84: the box keeps its digits only
        if (p?.phone) setPhone((prev) => prev || phone_digits(p.phone));
      }
    } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto clear form errors
  useEffect(() => {
    if (isValidVnPhone(phone) && formErrors.phone) {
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
    setVoucherError('');
  }, [movieSubtotal, vrSubtotal, activeBranchId]);

  const applyVoucher = async () => {
    const code = voucherCode.trim();
    if (!code) {
      setVoucherError('Vui lòng nhập mã giảm giá');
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
        setVoucherError('');
        setAppliedVoucher(res);
        toast.success('Áp mã thành công', {
          description: `Tiết kiệm ${Number(res.discount_amount || 0).toLocaleString('vi-VN')} ₫`
        });
      } else {
        setAppliedVoucher(null);
        setVoucherError(`Mã không hợp lệ: ${res?.message || 'vui lòng kiểm tra lại mã'}`);
      }
    } catch (err: any) {
      setAppliedVoucher(null);
      setVoucherError('Chưa kiểm tra được mã, vui lòng thử lại sau ít phút');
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
    } else if (!isValidVnPhone(phone)) {
      // The one phone rule (shared/phone.ts), the same the server checks
      errors.phone = PHONE_INVALID_MESSAGE;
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
    if (!isValidVnPhone(phone) || Boolean(phoneError)) {
      return 'số điện thoại hợp lệ (10-11 số, bắt đầu bằng 0)';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || Boolean(emailError)) return 'email nhận vé hợp lệ';
    if (!confirmChecked) return 'đánh dấu đồng ý điều khoản';
    return '';
  }, [selectedItems.length, name, phone, phoneError, email, emailError, confirmChecked]);

  // Scrolls to the field that still needs attention, so a tap on "pay" with a gap shows where it is
  const focusFirstProblem = () => {
    let targetId = '';
    if (!name.trim() || name.trim().length < 2) targetId = 'booking-name';
    else if (!isValidVnPhone(phone) || phoneError) targetId = 'booking-phone';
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

  // Cart items of another branch: told above the order (or in the empty-cart card), with a button to remove them
  const otherBranchWarning =
    otherBranchItems.length > 0 ? (
      <div className="flex flex-col gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-left sm:flex-row sm:items-center sm:p-4">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
        <p className="flex-1 text-[13px] leading-relaxed text-amber-100 sm:text-sm">
          Giỏ hàng có {otherBranchItems.length} gói chọn ở chi nhánh khác (
          {otherBranchItems.map((item) => item.name).join(', ')}). Các gói này không được tính vào đơn tại{' '}
          <b>{selectedBranch?.name}</b>.
        </p>
        <button
          type="button"
          onClick={removeOtherBranchItems}
          className={cn(HOME_BUTTON_QUIET, 'shrink-0 border-amber-400/40 text-sm text-amber-200 hover:bg-amber-400/15')}
        >
          Xóa khỏi giỏ
        </button>
      </div>
    ) : null;

  return (
    <UserLayout>
      <div className="relative text-slate-100 selection:bg-cyan-500/30">
        {/* One soft cyan glow at the top, as the home sections have (a plain gradient, no blur: free on weak phones) */}
        <div aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 top-0 h-[480px]', HOME_GLOW_FILMS)} />

        {/* Phone: room under the content for the fixed pay bar; without packages there is no bar */}
        <div className={cn('relative', HOME_CONTAINER, PAGE_TOP, hasSelectedItems ? 'pb-44 lg:pb-24' : PAGE_BOTTOM)}>
          {/* Where the customer is in the purchase; the first step opens the cart */}
          {hasSelectedItems && (
            <div className="mb-3 sm:mb-4">
              <BookingSteps current={BOOKING_STEP.details} onCartClick={openCart} />
            </div>
          )}

          {/* TITLE BAR: title with the branch line under it; "edit cart" on the right from md */}
          <div className="mb-6 flex items-end justify-between gap-6 border-b border-white/10 pb-5 sm:mb-8 sm:pb-6">
            <div className="min-w-0">
              <h1 className={PAGE_TITLE}>Xác nhận đơn hàng</h1>
              <p className={cn(PAGE_LEAD, 'max-w-[760px] text-sm sm:text-[15px]')}>
                Chi nhánh{' '}
                <span className="font-semibold text-cyan-300">{selectedBranch?.name || 'Cinesphere Mega Mall'}</span>
                {selectedBranch?.address ? ` · ${selectedBranch.address}` : ''}
                {branchHours ? ` · Mở cửa ${branchHours.opensAt} – ${branchHours.closesAt}` : ''}
              </p>
            </div>
            {hasSelectedItems && (
              <button type="button" onClick={openCart} className={cn(HOME_BUTTON_QUIET, 'hidden shrink-0 text-sm md:inline-flex')}>
                <ShoppingCart className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <span>Chỉnh sửa giỏ hàng</span>
              </button>
            )}
          </div>

          {isLoadingPage ? (
            <div className={cn(HOME_CARD, 'flex flex-col items-center justify-center gap-3 p-10 text-center')}>
              <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-cyan-300 border-t-transparent" />
              <p className="text-sm font-semibold text-slate-300">Đang tải đơn hàng...</p>
            </div>
          ) : !hasSelectedItems ? (
            /* EMPTY CART: one centred card with the two ways forward */
            <div className={cn(HOME_CARD, 'mx-auto max-w-[560px] space-y-6 p-6 text-center sm:p-10')}>
              {otherBranchWarning}
              <div>
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-400">
                  <ShoppingCart className="h-8 w-8" aria-hidden="true" />
                </div>
                <h2 className="mt-5 font-display text-xl font-bold text-white">Giỏ hàng của bạn đang trống</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-400">
                  Vui lòng chọn gói vé phim 8K hoặc gói trải nghiệm VR từ trang chủ để tiếp tục đặt vé.
                </p>
              </div>
              <div className="flex flex-col justify-center gap-3 sm:flex-row">
                <button type="button" onClick={() => router.push('/')} className={cn(HOME_BUTTON_FILM, 'px-6 text-sm')}>
                  Khám phá gói vé
                </button>
                <button type="button" onClick={openCart} className={cn(HOME_BUTTON_QUIET, 'px-6 text-sm')}>
                  Mở giỏ hàng
                </button>
              </div>
            </div>
          ) : (
            /* PC: the order and the form on the left, the summary with the pay button on the right (sticky).
               Phone: one column in the same order (packages, details, voucher, summary, notes); the pay button
               lives in the fixed bar at the bottom. */
            <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-8 xl:grid-cols-[minmax(0,1fr)_420px]">
              {/* ================= LEFT COLUMN: PACKAGES, CUSTOMER DETAILS, VOUCHER ================= */}
              <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">
                {/* 1. SELECTED PACKAGES */}
                <section className={cn(HOME_CARD, 'p-4 sm:p-6')} aria-labelledby="booking-packages-title">
                  <h2 id="booking-packages-title" className={CARD_HEADING}>
                    <span>Gói đã chọn</span>
                    <span className="rounded-full bg-cyan-300/10 px-2.5 py-0.5 font-sans text-xs font-bold text-cyan-300">
                      {selectedItems.length} gói
                    </span>
                  </h2>

                  <div className="mt-4 space-y-3">
                    {otherBranchWarning}
                    <ul className="space-y-3">
                      {selectedItems.map((item) => {
                        const lineTotal = item.price * item.quantity;
                        const isMovie = item.type === 'movie';

                        return (
                          <li key={item.id} className={cn(HOME_CARD_FLAT, PACKAGE_ROW)}>
                            {/* Picture, kind, name, unit price and features */}
                            <div className="flex min-w-0 flex-1 items-start gap-3.5">
                              <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-cs-deep">
                                {item.cover_image ? (
                                  <img
                                    src={optimizeCloudinaryUrl(item.cover_image, 160)}
                                    alt={item.name}
                                    className="h-full w-full object-cover"
                                    onError={(e) => {
                                      (e.target as HTMLImageElement).src =
                                        'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=400&q=80';
                                    }}
                                  />
                                ) : (
                                  <div
                                    className={cn(
                                      'flex h-full w-full items-center justify-center',
                                      isMovie ? 'bg-amber-400/10 text-amber-300' : 'bg-purple-500/15 text-purple-300'
                                    )}
                                  >
                                    {isMovie ? <Film className="h-7 w-7" /> : <Gamepad2 className="h-7 w-7" />}
                                  </div>
                                )}
                                {item.duration_min && (
                                  <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[11px] font-bold text-white">
                                    {formatDurationClock(item.duration_min)}
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 space-y-1.5">
                                <span
                                  className={cn(
                                    'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold',
                                    isMovie ? 'bg-amber-400/10 text-amber-300' : 'bg-purple-500/15 text-purple-200'
                                  )}
                                >
                                  {isMovie ? 'Áp dụng cho mọi suất chiếu' : item.vr_genre || 'Gói VR'}
                                </span>
                                <h3 className="font-display text-base font-bold leading-snug text-white sm:text-[17px]">
                                  {displayName(item.name)}
                                </h3>
                                <p className="text-[13px] text-slate-400">
                                  Đơn giá: <Money amount={item.price} />
                                </p>
                                {featuresOfItem(item).length > 0 && (
                                  <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
                                    {featuresOfItem(item).slice(0, 3).map((feature, featureIndex) => (
                                      <li key={featureIndex} className="flex items-center gap-1 text-[13px] text-slate-300">
                                        <CheckCircle2
                                          className={cn('h-3.5 w-3.5 shrink-0', isMovie ? 'text-amber-400' : 'text-purple-400')}
                                          aria-hidden="true"
                                        />
                                        <span>{feature}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>

                            {/* Quantity, line price and remove */}
                            <div className={PACKAGE_ROW_CONTROLS}>
                              <div className="flex items-center rounded-xl border border-white/[0.14] bg-white/[0.03]">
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
                                  className={cn(QUANTITY_BUTTON, 'rounded-l-xl text-slate-200')}
                                  disabled={item.quantity <= 1}
                                  title="Giảm số lượng"
                                  aria-label="Giảm số lượng"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="w-9 text-center font-display text-sm font-bold tabular-nums text-white">
                                  {item.quantity}
                                </span>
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
                                  className={cn(QUANTITY_BUTTON, 'rounded-r-xl text-cyan-300')}
                                  title="Tăng số lượng"
                                  aria-label="Tăng số lượng"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>

                              <div className="flex items-center gap-1">
                                <p className="min-w-[96px] text-right font-display text-base font-bold text-white sm:text-lg">
                                  <Money amount={lineTotal} />
                                </p>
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
                                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                                  title="Xóa gói này"
                                  aria-label="Xóa gói này"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  {/* MOVIES OF THE PACKAGE(S): a compact strip on every screen (a few small overlapping posters, the
                      count and a toggle; 3 posters and an icon-only toggle on phone so the line never wraps).
                      The toggle opens the full row of posters and the link to the full schedule. */}
                  {movieItems.length > 0 && availableMovies.length > 0 && (
                    <div className="mt-4 space-y-3 border-t border-white/10 pt-3">
                      <button
                        type="button"
                        onClick={() => setIsMoviesOpen(!isMoviesOpen)}
                        aria-expanded={isMoviesOpen}
                        aria-controls="booking-package-movies"
                        className="group flex min-h-[44px] w-full items-center justify-between gap-3 text-left"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="flex shrink-0 -space-x-2">
                            {availableMovies.slice(0, 6).map((m: any, movieIndex: number) => (
                              <img
                                key={m.id}
                                src={optimizeCloudinaryUrl(m.cover_image, 80)}
                                alt=""
                                loading="lazy"
                                className={cn(
                                  'h-11 w-8 rounded-md border-2 border-cs-card-end bg-cs-deep object-cover',
                                  movieIndex >= 3 && 'hidden sm:block'
                                )}
                              />
                            ))}
                          </span>
                          <span className="truncate text-sm font-bold text-white">
                            Phim trong gói <span className="font-semibold text-cyan-300">· {availableMovies.length} phim</span>
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-slate-300 transition-colors group-hover:text-cyan-300">
                          <span className="hidden sm:inline">{isMoviesOpen ? 'Thu gọn' : 'Xem danh sách'}</span>
                          <ChevronDown
                            aria-hidden="true"
                            className={cn('h-5 w-5 text-cyan-300 transition-transform duration-300', isMoviesOpen && 'rotate-180')}
                          />
                        </span>
                      </button>
                      <div id="booking-package-movies" className={isMoviesOpen ? 'space-y-2' : 'hidden'}>
                        <div className="flex snap-x gap-3 overflow-x-auto pb-2">
                          {availableMovies.map((m: any) => (
                            <div key={m.id} className="w-[84px] shrink-0 snap-start space-y-1.5 sm:w-24">
                              <div className="aspect-[2/3] overflow-hidden rounded-lg border border-white/10 bg-cs-deep">
                                <img
                                  src={optimizeCloudinaryUrl(m.cover_image, 200)}
                                  alt={m.title}
                                  loading="lazy"
                                  className="h-full w-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src =
                                      'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=400&q=80';
                                  }}
                                />
                              </div>
                              <p className="line-clamp-2 text-xs font-semibold leading-tight text-slate-200">{m.title}</p>
                            </div>
                          ))}
                        </div>
                        {/* Opening hours come from the showtimes, so a branch without showtimes has no schedule to show */}
                        {branchHours && (
                          <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('open-movie-schedule'))}
                            className="min-h-[44px] text-xs font-medium text-slate-300 transition-colors hover:text-cyan-300"
                          >
                            Xem lịch chiếu đầy đủ &rarr;
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* 2. CUSTOMER DETAILS (the main task of the page) */}
                <section className={cn(HOME_CARD, 'p-4 sm:p-6')} aria-labelledby="booking-details-title">
                  <h2 id="booking-details-title" className={CARD_HEADING}>
                    Thông tin nhận vé
                  </h2>

                  <div className="mt-4 space-y-4">
                    {authChecked && !userName && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-cyan-300/20 bg-cyan-300/[0.06] py-0.5 pl-3 pr-1 text-[13px] text-slate-300">
                        <span>Có tài khoản? Đăng nhập để tự điền thông tin và xem lại vé.</span>
                        <button
                          type="button"
                          onClick={() => window.dispatchEvent(new CustomEvent('open-login-dialog'))}
                          className="min-h-[44px] shrink-0 px-2 font-bold text-cyan-300 underline underline-offset-2"
                        >
                          Đăng nhập
                        </button>
                      </div>
                    )}
                    {/* Họ tên */}
                    <div>
                      <Label htmlFor="booking-name" className={FIELD_LABEL}>
                        Họ và tên <span className="text-cyan-300">*</span>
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
                        className={cn(formErrors.name && FIELD_INVALID)}
                      />
                      {formErrors.name && <p className={FIELD_ERROR_ORANGE}>{formErrors.name}</p>}
                    </div>

                    {/* Phone and email: one row from sm up, one column on phone */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      {/* SĐT */}
                      <div className="min-w-0">
                        <Label htmlFor="booking-phone" className={FIELD_LABEL}>
                          Số điện thoại <span className="text-cyan-300">*</span>
                        </Label>
                        <PhoneInput
                          id="booking-phone"
                          name="phone"
                          value={phone}
                          onValueChange={(digits) => {
                            setPhone(digits);
                            // A hint while typing; the full check (isValidVnPhone) runs before paying
                            if (digits && !digits.startsWith('0')) {
                              setPhoneError('Số điện thoại phải bắt đầu bằng số 0');
                            } else {
                              setPhoneError('');
                            }
                          }}
                          className={cn((phoneError || formErrors.phone) && FIELD_INVALID)}
                        />
                        {(phoneError || formErrors.phone) && (
                          <p className={FIELD_ERROR_ORANGE}>{phoneError || formErrors.phone}</p>
                        )}
                      </div>

                      {/* Email */}
                      <div className="min-w-0">
                        <Label htmlFor="booking-email" className={FIELD_LABEL}>
                          Email nhận mã đặt vé <span className="text-cyan-300">*</span>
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
                          className={cn((emailError || formErrors.email) && FIELD_INVALID)}
                        />
                        {(emailError || formErrors.email) && (
                          <p className={FIELD_ERROR_ORANGE}>{emailError || formErrors.email}</p>
                        )}
                        {!emailError && emailSuggestion && (
                          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-[13px] text-amber-300">
                            Có phải bạn muốn dùng
                            <button
                              type="button"
                              onClick={() => {
                                setEmail(emailSuggestion);
                                setEmailSuggestion(null);
                              }}
                              className="min-h-[44px] break-all font-bold underline"
                            >
                              {emailSuggestion}
                            </button>
                            ?
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* 3. VOUCHER */}
                <section className={cn(HOME_CARD, 'p-4 sm:p-6')}>
                  <h2 className={cn(CARD_HEADING, 'text-base sm:text-lg')}>
                    <Tag className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                    <label htmlFor="booking-voucher">Mã giảm giá (voucher)</label>
                  </h2>
                  <div className="mt-3">
                    {appliedVoucher ? (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="shrink-0 rounded-lg bg-emerald-400/20 p-1.5 text-emerald-300">
                            <Tag className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-bold text-white">
                              {appliedVoucher?.voucher_details?.code?.toUpperCase() || voucherCode.toUpperCase()}
                            </p>
                            <p className="text-[13px] font-bold text-emerald-300">
                              Đã giảm: <Money amount={voucherDiscount} sign="-" />
                            </p>
                            {appliedVoucher?.voucher_details?.description && (
                              <p className="mt-1 line-clamp-2 text-xs text-emerald-300/90" title={appliedVoucher.voucher_details.description}>
                                {appliedVoucher.voucher_details.description}
                              </p>
                            )}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="shrink-0 text-slate-300"
                          aria-label="Bỏ mã giảm giá"
                          onClick={() => {
                            setAppliedVoucher(null);
                            setVoucherCode('');
                            toast.info('Đã bỏ mã giảm giá');
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div>
                        <div className="flex gap-2">
                          <Input
                            id="booking-voucher"
                            type="text"
                            autoComplete="off"
                            autoCapitalize="characters"
                            placeholder="Nhập mã giảm giá"
                            value={voucherCode}
                            onChange={(e) => {
                              setVoucherCode(e.target.value.toUpperCase());
                              if (voucherError) setVoucherError('');
                            }}
                            onKeyDown={(e) => e.key === 'Enter' && applyVoucher()}
                            aria-invalid={voucherError ? true : undefined}
                            aria-describedby={voucherError ? 'booking-voucher-error' : undefined}
                            // The mono font only once a code is typed: it breaks the accented capitals of the placeholder
                            className={cn(
                              'font-bold uppercase placeholder:font-normal placeholder:normal-case',
                              voucherCode && 'code-text',
                              voucherError && FIELD_INVALID
                            )}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={applyVoucher}
                            disabled={voucherValidating || !voucherCode.trim()}
                            className="h-12 shrink-0 px-5 font-bold text-cyan-300 hover:text-cyan-200"
                          >
                            {voucherValidating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                            Áp dụng
                          </Button>
                        </div>
                        {voucherError && (
                          <p id="booking-voucher-error" role="alert" className={FIELD_ERROR_ORANGE}>
                            {voucherError}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* ================= RIGHT COLUMN: ORDER SUMMARY AND PAY (sticky on PC) =================
                  It spans both grid rows, so it stays below the fixed header for as long as the left column scrolls;
                  only on a screen tall enough to show the whole card (else it would hide its own button). */}
              <aside className={cn('min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1', SUMMARY_STICKY)}>
                <section className={cn(HOME_CARD, 'p-4 sm:p-6')} aria-labelledby="booking-summary-title">
                  <h2 id="booking-summary-title" className={CARD_HEADING}>
                    Thanh toán
                  </h2>

                  {/* ORDER LINES: each selected package by its own name, "<name> × <qty>", with its line price */}
                  <ul className="mt-4 space-y-2.5 text-sm">
                    {selectedItems.map((item) => (
                      <li key={item.id} className="flex items-start justify-between gap-3 text-slate-300">
                        <span className="flex min-w-0 items-start gap-2">
                          {item.type === 'movie' ? (
                            <Film className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                          ) : (
                            <Gamepad2 className="mt-0.5 h-4 w-4 shrink-0 text-purple-400" aria-hidden="true" />
                          )}
                          <span className="break-words">
                            {displayName(item.name)} <span className="whitespace-nowrap">× {item.quantity}</span>
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-white">
                          <Money amount={item.price * item.quantity} />
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* Voucher Discount */}
                  {voucherDiscount > 0 && (
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3 text-sm text-emerald-300">
                      <span className="flex items-center gap-2 font-semibold">
                        <Tag className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Giảm giá voucher ({appliedVoucher?.voucher_details?.code?.toUpperCase()})
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        <Money amount={voucherDiscount} sign="-" />
                      </span>
                    </div>
                  )}

                  {/* Total Final Price */}
                  <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/10 pt-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.1em] text-slate-400">Tổng thanh toán</p>
                      <p className="mt-0.5 text-xs text-slate-400">Đã bao gồm VAT</p>
                    </div>
                    <p className="text-right font-display text-[28px] font-bold leading-none text-white sm:text-[32px]">
                      <Money amount={totalPrice} />
                    </p>
                  </div>

                  {/* Refund Warning */}
                  <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                    <p className="text-[13px] leading-snug text-amber-200">
                      Vé đã thanh toán <strong className="text-amber-100">không hủy được và không hoàn tiền</strong>.
                    </p>
                  </div>

                  {/* Terms Agreement Checkbox */}
                  <div className="mt-4 flex items-start gap-3">
                    <Checkbox
                      id="agree-terms"
                      checked={confirmChecked}
                      onCheckedChange={(c) => setConfirmChecked(c === true)}
                      className="mt-1"
                    />
                    <label htmlFor="agree-terms" className="cursor-pointer select-none py-0.5 text-[13px] leading-relaxed text-slate-300">
                      Tôi đã kiểm tra kỹ thông tin đơn hàng và đồng ý: vé đã thanh toán không hủy, không hoàn tiền;
                      mã đặt vé dùng được trong {ticketExpiryDays} ngày; đưa mã cho nhân viên tại quầy để nhận vé.
                    </label>
                  </div>

                  {/* Action Submit Button (PC; the phone has it in the bottom bar) */}
                  <div className="mt-5 hidden lg:block">
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={handleCheckoutSubmit}
                      className={cn(HOME_BUTTON_FILM, 'h-14 w-full text-base')}
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span>Đang tạo đơn...</span>
                        </>
                      ) : (
                        <>
                          <span>Xác nhận &amp; thanh toán</span>
                          <ArrowRight className="h-5 w-5" />
                        </>
                      )}
                    </button>
                    {missingReason && (
                      <p className="mt-2 text-center text-[13px] font-medium text-amber-300">Còn thiếu: {missingReason}</p>
                    )}
                  </div>
                </section>
              </aside>

              {/* ================= NOTES: small text without a box (PC: under the left column) ================= */}
              <div className="space-y-2 px-1 lg:col-start-1 lg:row-start-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-200">
                  <ShieldCheck className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                  Lưu ý khi đến rạp
                </h3>
                <ul className="grid list-inside list-disc grid-cols-1 gap-y-1.5 text-[13px] text-slate-300 sm:text-sm">
                  <li>Vui lòng đến trước suất bạn muốn xem 10–15 phút.</li>
                  <li>Đưa mã đặt vé cho nhân viên tại quầy để nhận vé và vào xem.</li>
                  <li>Phòng chiếu trang bị hệ thống âm thanh vòm &amp; Hologram 8K.</li>
                </ul>
              </div>
            </div>
          )}
        </div>

        {/* PHONE PAY BAR: the total and the pay button, fixed at the bottom (above the home-screen bar on iPhones).
            The floating contact buttons only show on the home page, so nothing else sits in this corner here. */}
        {selectedItems.length > 0 && (
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-cs-deep px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-12px_32px_rgba(0,0,0,0.45)] lg:hidden">
            <div className="mx-auto max-w-[720px]">
              {missingReason && <p className="mb-2 text-center text-xs text-amber-300">Còn thiếu: {missingReason}</p>}
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold uppercase text-slate-400">
                    Tổng ({selectedItems.reduce((s, i) => s + i.quantity, 0)} gói)
                  </p>
                  <p className="font-display text-xl font-bold leading-tight text-white">
                    <Money amount={totalPrice} />
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleCheckoutSubmit}
                  className={cn(HOME_BUTTON_FILM, 'h-12 shrink-0 px-5 text-sm')}
                >
                  {isProcessing ? 'Đang tạo đơn...' : 'Xác nhận & thanh toán'}
                </button>
              </div>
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
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-lg">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
                Kiểm tra thông tin nhận vé
              </AlertDialogTitle>
              <AlertDialogDescription className="space-y-3 pt-2">
                <span className="block">Sau khi bạn thanh toán xong, mã đặt vé sẽ được gửi tới email này:</span>
                <span className="block break-all rounded-xl border border-white/10 bg-cs-field p-3 text-center text-sm font-bold text-cyan-300">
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
            <AlertDialogFooter className="gap-2 pt-3 sm:space-x-0">
              <AlertDialogCancel disabled={isProcessing} onClick={() => setShowEmailConfirmDialog(false)} className="mt-0 sm:mt-0">
                Đổi email khác
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={isProcessing}
                onClick={(e) => {
                  e.preventDefault();
                  if (isProcessing || isBookingSubmittingRef.current) return;
                  performBooking();
                }}
                className="px-5"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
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
