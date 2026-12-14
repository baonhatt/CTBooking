'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingCart,
  X,
  Plus,
  Minus,
  Trash2,
  Ticket,
  Gamepad2,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Film
} from 'lucide-react';
import { useCart, CartItem } from '@/store/cartStore';
import { Checkbox } from '@/components/ui/checkbox';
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
import { cn, optimizeCloudinaryUrl } from '@/lib/utils';
import { HOME_BUTTON_FILM, HOME_BUTTON_VR, HOME_CARD, displayName } from '@/components/user/ui-kit';
import { useBranch } from '@/hooks/useBranch';
import { formatDurationMinutes } from '@shared/duration';
import { shortBranchName } from '@/components/user/header/BranchSelector';

export default function CartDrawer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedBranch } = useBranch();
  const {
    items,
    isOpen,
    closeCart,
    totalItemsCount,
    selectedItems,
    selectedCount,
    selectedSubtotal,
    isAllSelected,
    updateQuantity,
    removeItem,
    toggleSelect,
    selectAll,
    clearAll
  } = useCart(selectedBranch?.id);

  const drawerRef = useRef<HTMLDivElement>(null);
  // "Xóa toàn bộ giỏ hàng" asks first (removing one package does not: it is one click to add back)
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Close drawer on ESC key. An Esc that closes the clear-cart question leaves the cart open: the dialog handles it
  // first and marks it (defaultPrevented), and by the time this listener runs the dialog state may already read closed
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !e.defaultPrevented) {
        closeCart();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, closeCart]);

  // The question never outlives the cart
  useEffect(() => {
    if (!isOpen) setConfirmClearOpen(false);
  }, [isOpen]);

  // Lock body scroll when drawer is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const formatMoney = (n: number) => new Intl.NumberFormat('vi-VN').format(n);

  const handleProceedToBooking = () => {
    if (selectedItems.length === 0) return;

    // Clear any previous direct booking single item from sessionStorage
    try {
      sessionStorage.removeItem('directBookingItem');
    } catch (e) {
      console.error('Error clearing direct booking item', e);
    }

    // Check if there are movie tickets or VR packages in selected items
    const selectedMovieItem = selectedItems.find((i) => i.type === 'movie');
    const selectedVrItems = selectedItems.filter((i) => i.type === 'vr');

    if (selectedMovieItem) {
      try {
        localStorage.setItem(
          'selectedTicketPackage',
          JSON.stringify({
            id: selectedMovieItem.packageId,
            name: selectedMovieItem.name,
            price: selectedMovieItem.price,
            movies: selectedMovieItem.movies,
            type: 'COMBO'
          })
        );
        localStorage.setItem('selectedTicketCount', String(selectedMovieItem.quantity));
      } catch (e) {
        console.error('Error storing selected ticket', e);
      }
    }

    if (selectedVrItems.length > 0) {
      try {
        const vrQtyMap: Record<number, number> = {};
        selectedVrItems.forEach((it) => {
          vrQtyMap[it.packageId] = it.quantity;
        });
        localStorage.setItem('selectedVrQuantities', JSON.stringify(vrQtyMap));
      } catch (e) {
        console.error('Error storing selected vr items', e);
      }
    }

    closeCart();

    const params = new URLSearchParams(searchParams.toString());
    params.delete('direct');
    params.delete('package_id');
    params.delete('ticket_package_id');
    params.delete('vr_package_id');
    params.delete('qty');

    if (selectedBranch?.id) {
      params.set('branch_id', String(selectedBranch.id));
    }
    if (!selectedMovieItem && selectedVrItems.length > 0) {
      params.set('type', 'vr');
    } else {
      params.set('type', 'movie');
    }

    router.push(`/booking?${params.toString()}`);
  };

  return (
    <>
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex justify-end touch-manipulation">
          {/* Backdrop: the black/70 of the site's sheets and dialogs, no blur (cheap on weak phones) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={closeCart}
            className="fixed inset-0 cursor-pointer bg-black/70"
          />

          {/* Drawer Panel: the navy of ui/sheet; header and footer stay put, only the list scrolls */}
          <motion.div
            ref={drawerRef}
            // A dialog for screen readers, named by its title
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-drawer-title"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-white/10 bg-cs-card-end text-white shadow-[0_24px_60px_rgba(0,0,0,0.55)] sm:rounded-l-2xl"
          >
            {/* HEADER: title, count and branch; clear and close on the right */}
            <div className="flex items-center justify-between gap-3 border-b border-white/10 py-3 pl-4 pr-3 sm:py-4 sm:pl-5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-300/25 bg-cyan-300/10 text-cyan-300">
                  <ShoppingCart className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 id="cart-drawer-title" className="truncate font-display text-lg font-bold tracking-[-0.01em] text-white sm:text-xl">
                      Giỏ hàng của bạn
                    </h2>
                    <span className="shrink-0 rounded-full bg-cyan-300/15 px-2 py-0.5 text-xs font-bold text-cyan-300">
                      {totalItemsCount}
                    </span>
                  </div>
                  {/* Each branch has its own cart: say whose this is */}
                  <p className="truncate text-xs text-slate-400">
                    {selectedBranch ? `Giỏ của chi nhánh ${shortBranchName(selectedBranch.name)}` : 'Chọn các gói để tiến hành đặt vé'}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {items.length > 0 && (
                  <button
                    onClick={() => setConfirmClearOpen(true)}
                    title="Xóa toàn bộ giỏ hàng"
                    aria-label="Xóa toàn bộ giỏ hàng"
                    className="flex h-11 w-11 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={closeCart}
                  aria-label="Đóng giỏ hàng"
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-cs-navy/70 text-slate-200 transition-colors hover:bg-cs-navy hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Select All Bar (Shopee Style) */}
            {items.length > 0 && (
              <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-4 text-[13px] sm:px-5">
                <label className="flex min-h-[44px] cursor-pointer select-none items-center gap-2.5 text-slate-300 hover:text-white">
                  <Checkbox checked={isAllSelected} onCheckedChange={(checked) => selectAll(Boolean(checked))} />
                  <span className="font-semibold">Chọn tất cả ({items.length} gói)</span>
                </label>

                <span className="text-slate-400">
                  Đã chọn: <strong className="text-cyan-300">{selectedCount}</strong> gói
                </span>
              </div>
            )}

            {/* Cart Items List */}
            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center space-y-4 p-6 text-center text-slate-400">
                  <div className="flex h-20 w-20 items-center justify-center rounded-3xl border border-white/10 bg-white/[0.04] text-slate-400">
                    <ShoppingCart className="h-10 w-10 stroke-[1.5]" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="mb-1 font-display text-lg font-bold text-white">Giỏ hàng đang trống</h3>
                    <p className="max-w-xs text-sm leading-relaxed text-slate-400">
                      Bạn chưa chọn gói vé nào. Hãy khám phá các suất chiếu 8K và trải nghiệm VR đỉnh cao ngay!
                    </p>
                  </div>
                  <div className="flex w-full max-w-xs flex-col gap-2 pt-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => {
                        closeCart();
                        const el = document.getElementById('promotions');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                        else router.push('/#promotions');
                      }}
                      className={cn(HOME_BUTTON_FILM, 'flex-1 text-sm')}
                    >
                      <Ticket className="h-4 w-4" aria-hidden="true" /> Gói vé phim
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeCart();
                        const el = document.getElementById('vr');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                        else router.push('/#vr');
                      }}
                      className={cn(HOME_BUTTON_VR, 'flex-1 text-sm')}
                    >
                      <Gamepad2 className="h-4 w-4" aria-hidden="true" /> Trải nghiệm VR
                    </button>
                  </div>
                </div>
              ) : (
                items.map((item: CartItem) => {
                  const isMovie = item.type === 'movie';
                  const itemTotal = item.price * item.quantity;

                  return (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      // The home package cards: amber for film packages, purple for VR; a chosen package shows its colour
                      // on the frame, one left out of the order is dimmed
                      className={cn(
                        HOME_CARD,
                        'relative rounded-2xl p-3.5 transition-[border-color,opacity] duration-200',
                        item.selected
                          ? isMovie
                            ? 'border-amber-400/40'
                            : 'border-purple-400/45'
                          : 'opacity-70 hover:opacity-100'
                      )}
                    >
                      <div className="flex items-start gap-3">
                        {/* Checkbox */}
                        <label className="-ml-3 flex h-11 w-11 shrink-0 cursor-pointer items-start justify-center pt-3.5">
                          <Checkbox
                            aria-label={`Chọn ${item.name}`}
                            checked={item.selected}
                            onCheckedChange={() => toggleSelect(item.id)}
                          />
                        </label>

                        {/* Thumbnail / Icon Badge */}
                        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-cs-deep">
                          {item.cover_image ? (
                            <img
                              src={optimizeCloudinaryUrl(item.cover_image, 160)}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div
                              className={cn(
                                'flex h-full w-full items-center justify-center',
                                isMovie ? 'bg-amber-400/10 text-amber-300' : 'bg-purple-500/15 text-purple-300'
                              )}
                            >
                              {isMovie ? <Film className="h-6 w-6" /> : <Gamepad2 className="h-6 w-6" />}
                            </div>
                          )}
                          <span
                            className={cn(
                              'absolute inset-x-0 bottom-0 py-0.5 text-center text-[11px] font-extrabold uppercase tracking-wider',
                              isMovie ? 'bg-amber-400 text-cs-navy' : 'bg-purple-600 text-white'
                            )}
                          >
                            {isMovie ? 'Vé 8K' : 'Gói VR'}
                          </span>
                        </div>

                        {/* Details */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="line-clamp-2 break-words pt-0.5 font-display text-[15px] font-bold leading-snug text-white">
                              {displayName(item.name)}
                            </h4>
                            <button
                              onClick={() => removeItem(item.id)}
                              className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                              title="Xóa"
                              aria-label={`Xóa ${item.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="mt-1 flex items-center gap-2">
                            {isMovie ? (
                              <span className="text-xs font-semibold text-amber-300">Hologram 8K đa chiều</span>
                            ) : (
                              <span className="text-xs font-semibold text-purple-300">
                                {formatDurationMinutes(item.duration_min) ? `${formatDurationMinutes(item.duration_min)} • ` : ''}Thực tế ảo
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Price & quantity: a row of their own under the picture, the full width of the card, so the
                          price stays on one line on a phone (inside the text column it had only ~70px) */}
                      <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
                        <div className="min-w-0 whitespace-nowrap tabular-nums">
                          {/* The unit price only when it differs from the line total (more than one) */}
                          {item.quantity > 1 && (
                            <span className="text-xs text-slate-400">
                              {formatMoney(item.price)} ₫ × {item.quantity}
                            </span>
                          )}
                          <div className="font-display text-lg font-bold leading-tight text-white">{formatMoney(itemTotal)} ₫</div>
                        </div>

                        {/* Quantity buttons */}
                        <div className="flex items-center rounded-xl border border-white/[0.14] bg-white/[0.03]">
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            aria-label={`Giảm số lượng ${item.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-l-xl text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-9 text-center font-display text-sm font-bold tabular-nums text-white">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            aria-label={`Tăng số lượng ${item.name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-r-xl text-cyan-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            {/* Shopee-style Sticky Checkout Footer: outside the scrolling list, so it is always in view */}
            {items.length > 0 && (
              <div className="space-y-3 border-t border-white/10 bg-cs-deep px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-5 sm:rounded-bl-2xl">
                {/* The number chosen is at the top ("Đã chọn: N gói"): not repeated here */}
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>Thanh toán chuyển khoản, mã đặt vé gửi qua email</span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block text-xs font-bold uppercase tracking-[0.1em] text-slate-400">
                      Tổng thanh toán:
                    </span>
                    <span className="block whitespace-nowrap font-display text-2xl font-bold leading-tight text-white">
                      {formatMoney(selectedSubtotal)} ₫
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleProceedToBooking}
                    disabled={selectedCount === 0}
                    className={cn(HOME_BUTTON_FILM, 'group h-12 shrink-0 px-5 text-sm sm:px-6 sm:text-base')}
                  >
                    <span>Tiến hành đặt vé</span>
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>

    {/* Over the drawer (z-[100]), so the dialog and its backdrop use z-[110] */}
    <AlertDialog open={confirmClearOpen} onOpenChange={setConfirmClearOpen}>
      <AlertDialogContent overlayClassName="z-[110]" className="z-[110] max-w-[400px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-center">Xóa toàn bộ giỏ hàng?</AlertDialogTitle>
          <AlertDialogDescription className="text-center">
            {items.length} gói trong giỏ sẽ bị xóa.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Giữ lại</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              clearAll();
              setConfirmClearOpen(false);
            }}
            className="bg-red-600 hover:bg-red-500"
          >
            Xóa hết
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
