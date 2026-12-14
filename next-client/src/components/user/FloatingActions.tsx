'use client';

import { useState, useMemo, useEffect, useSyncExternalStore } from 'react';
import { motion, AnimatePresence, useScroll, useSpring, useTransform, useMotionValueEvent } from 'framer-motion';
import { Phone, MessageCircle, Headset, X, ChevronUp } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';
import { branchHotline, telHref } from '@/lib/branch-hotline';
import { useCart } from '@/store/cartStore';

// Phones (below the sm breakpoint) show the back-to-top button only after a whole screen of scrolling, so it stays out
// of the cards' buttons near the top of the page; computers keep the short distance
const PHONE_MAX_WIDTH = 639;
const SCROLL_TOP_AFTER_PX = 200;

// The back-to-top button is see-through until pointed at or focused, so the content under it stays readable
const SCROLL_TOP_RESTING_OPACITY = 0.8;

// ==== WHAT THE BOOKING BAR AND THE TOASTER NEED TO KNOW ====
// The phone booking bar (home/MobileBookBar) and the toaster (app/providers) live in other trees, so two tiny module
// stores rather than a context:
// - the bar's state tells these buttons where to go: into the bar's row while it is shown, out of sight while the ticket
//   section is on screen (its cards have their own "Đặt vé ngay" buttons near the bottom right, which a round button
//   there would cover), their own corner otherwise;
// - the number of round buttons shown tells the bar how much room to keep free on its right, and the computer toaster
//   how high to sit above them;
// - the number of buttons in the open contact menu (Zalo, hotline) lifts the computer toaster further, so a toast never
//   covers them (the bar does not need it: on phones the menu opens upwards, above the bar).
function createStore<T>(initialValue: T) {
  let currentValue = initialValue;
  const listeners = new Set<() => void>();
  return {
    get: () => currentValue,
    set: (nextValue: T) => {
      if (nextValue === currentValue) return;
      currentValue = nextValue;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

/** 'shown': the bar is on screen; 'covering': hidden because the ticket section is on screen; 'off': anything else */
export type MobileBookBarState = 'shown' | 'covering' | 'off';

const bookBarStateStore = createStore<MobileBookBarState>('off');
const buttonCountStore = createStore(0);
const contactMenuCountStore = createStore(0);

/** Called by the phone booking bar whenever it shows or hides (the bar only exists below the sm breakpoint) */
export function setMobileBookBarState(state: MobileBookBarState) {
  bookBarStateStore.set(state);
}

function useMobileBookBarState(): MobileBookBarState {
  return useSyncExternalStore(bookBarStateStore.subscribe, bookBarStateStore.get, () => 'off' as const);
}

/** How many round buttons (back-to-top, contact; 44px each) are shown right now: 0 off the home page */
export function useFloatingButtonCount(): number {
  return useSyncExternalStore(buttonCountStore.subscribe, buttonCountStore.get, () => 0);
}

/** How many buttons the open contact menu shows above the round buttons: 0 while it is closed */
export function useContactMenuButtonCount(): number {
  return useSyncExternalStore(contactMenuCountStore.subscribe, contactMenuCountStore.get, () => 0);
}

export default function FloatingActions() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const pathname = usePathname();
  const { selectedBranch } = useBranch();
  const { isOpen: isCartOpen } = useCart();
  // Phones only (the bar is never shown from sm up): while the booking bar is shown the buttons sit in its row (right
  // end); while the ticket section is on screen they are out of sight, so they never cover a card's "Đặt vé ngay"
  const bookBarState = useMobileBookBarState();
  const isBookBarShown = bookBarState === 'shown';
  const isHiddenOnPhone = bookBarState === 'covering';

  // CHỈ HIỆN Ở TRANG CHỦ THEO YÊU CẦU CỦA USER
  const isHome = pathname === '/';

  // Lắng nghe cuộn trang mượt mà qua Framer Motion (Hardware Accelerated 60 FPS)
  const { scrollY, scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 250,
    damping: 30,
    restDelta: 0.001
  });

  const radius = 21;
  const circumference = 2 * Math.PI * radius; // ~131.95
  const strokeDashoffset = useTransform(smoothProgress, [0, 1], [circumference, 0]);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    const isPhone = window.innerWidth <= PHONE_MAX_WIDTH;
    setShowScrollTop(latest > (isPhone ? window.innerHeight : SCROLL_TOP_AFTER_PX));
  });

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Parse branch settings to get specific hotline
  const branchSettings = useMemo(() => {
    try {
      if (!selectedBranch?.settings) return {};
      return JSON.parse(selectedBranch.settings);
    } catch (e) {
      return {};
    }
  }, [selectedBranch]);

  // Nothing until the branch is known: "on" by default made the contact button flash on every page load, then vanish
  // once a branch with both buttons off arrived. A known branch that never saved these settings keeps them on.
  const isBranchKnown = Boolean(selectedBranch);
  const showZalo = isBranchKnown && (branchSettings.show_zalo_button ?? true);
  const showPhone = isBranchKnown && (branchSettings.show_phone_button ?? true);
  const showContactGroup = showZalo || showPhone;

  // The phone booking bar keeps exactly this many buttons' room free on its right; the computer toaster sits above them
  const floatingButtonCount = isHome && !isCartOpen ? Number(showScrollTop) + Number(showContactGroup) : 0;
  useEffect(() => buttonCountStore.set(floatingButtonCount), [floatingButtonCount]);
  useEffect(() => () => buttonCountStore.set(0), []);

  // The toaster also sits above the open contact menu
  const contactMenuButtonCount = floatingButtonCount > 0 && showContactGroup && isExpanded ? Number(showZalo) + Number(showPhone) : 0;
  useEffect(() => contactMenuCountStore.set(contactMenuButtonCount), [contactMenuButtonCount]);
  useEffect(() => () => contactMenuCountStore.set(0), []);

  // Nếu không phải trang chủ hoặc đang mở giỏ hàng thì không render
  if (!isHome || isCartOpen) return null;

  // The selected branch's hotline, else the site-wide number (lib/branch-hotline.ts)
  const hotline = branchHotline(selectedBranch);
  const zaloPhone = hotline.replace(/[^0-9+]/g, '');

  return (
    <div
      className={cn(
        'fixed bottom-6 right-6 z-[41] flex flex-col items-end gap-3 transition-[bottom,opacity,visibility] duration-300 max-sm:bottom-4 max-sm:right-4',
        // Same row as the bar's "Đặt vé ngay" button: 12 px from the bar's bottom edge centres the 44 px buttons on its 48 px one
        isBookBarShown && 'max-sm:bottom-[calc(0.75rem+env(safe-area-inset-bottom))] max-sm:flex-row max-sm:gap-2',
        // Faded out and taken out of the tab order (visibility) while the ticket cards are on screen
        isHiddenOnPhone && 'max-sm:pointer-events-none max-sm:invisible max-sm:opacity-0'
      )}
    >
      <AnimatePresence>
        {/* 1. NÚT MOVE TO TOP VỚI VÒNG TIẾN TRÌNH TRÒN (Cloudflare Style 60 FPS) */}
        {showScrollTop && (
          <motion.button
            key="scroll-to-top"
            onClick={scrollToTop}
            initial={{ opacity: 0, scale: 0.5, y: 15 }}
            animate={{ opacity: SCROLL_TOP_RESTING_OPACITY, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.5, y: 15 }}
            whileHover={{ scale: 1.05, opacity: 1 }}
            whileFocus={{ opacity: 1 }}
            whileTap={{ scale: 0.9, opacity: 1 }}
            aria-label="Về đầu trang"
            title="Về đầu trang"
            className="group relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-cs-card-end text-cyan-300 shadow-[0_4px_16px_rgba(0,0,0,0.35)] transition-colors hover:text-white"
          >
            {/* SVG Circular Progress Ring */}
            <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 48 48">
              <defs>
                <linearGradient id="cloudflare-progress-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#67e8f9" />
                  <stop offset="100%" stopColor="#2563eb" />
                </linearGradient>
              </defs>

              {/* Background Track Ring */}
              <circle
                cx="24"
                cy="24"
                r={radius}
                className="stroke-white/15"
                strokeWidth="3"
                fill="none"
              />

              {/* Active Progress Ring */}
              <motion.circle
                cx="24"
                cy="24"
                r={radius}
                stroke="url(#cloudflare-progress-grad)"
                strokeWidth="3"
                fill="none"
                strokeDasharray={circumference}
                style={{ strokeDashoffset }}
                strokeLinecap="round"
              />
            </svg>

            <ChevronUp className="w-5 h-5 group-hover:-translate-y-0.5 transition-transform z-10" />
          </motion.button>
        )}

        {/* 2. CỤM NÚT LIÊN HỆ (Thu gọn/Mở rộng) */}
        {showContactGroup && (
          <div className="relative flex flex-col items-end gap-2.5">
            {/* Các nút con hiện ra khi bấm mở rộng */}
            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.8 }}
                  className="flex flex-col gap-2.5 mb-0.5"
                >
                  {/* Nút Zalo */}
                  {showZalo && (
                    <motion.a
                      href={`https://zalo.me/${zaloPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#0068ff] text-white shadow-lg"
                      title="Chat Zalo"
                      aria-label="Chat Zalo"
                    >
                      <MessageCircle className="h-5 w-5" />
                    </motion.a>
                  )}

                  {/* Nút Hotline */}
                  {showPhone && (
                    <motion.a
                      href={telHref(hotline)}
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      className="flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-emerald-500 text-white shadow-lg"
                      title="Gọi hotline"
                      aria-label="Gọi hotline"
                    >
                      <Phone className="h-5 w-5" />
                    </motion.a>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Nút điều khiển (Bấm để hiện Zalo/Hotline) */}
            <motion.button
              onClick={() => setIsExpanded(!isExpanded)}
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.9 }}
              aria-label={isExpanded ? 'Đóng liên hệ' : 'Mở liên hệ'}
              className={cn(
                'flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-white/10 text-white shadow-[0_4px_16px_rgba(0,0,0,0.35)] transition-colors duration-300',
                isExpanded ? 'bg-cs-flat' : 'bg-cs-card-end hover:bg-cs-flat'
              )}
            >
              {isExpanded ? <X className="h-5 w-5" /> : <Headset className="h-5 w-5 text-purple-400" />}
            </motion.button>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
