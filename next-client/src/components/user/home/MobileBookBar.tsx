'use client';

import { useEffect, useState } from 'react';
import { Ticket } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCart } from '@/store/cartStore';
import { scrollToElementId } from '@/lib/scroll';
import { HOME_BUTTON_FILM } from '@/components/user/ui-kit';
import { setMobileBookBarState, useFloatingButtonCount, type MobileBookBarState } from '@/components/user/FloatingActions';

// The section the button leads to; the films section is used when the branch has no ticket packages
const TARGET_IDS = ['promotions', 'films'];

function findTargetId(): string | undefined {
  return TARGET_IDS.find((id) => document.getElementById(id));
}

// Whether any of the sections with these ids is on the screen right now
function watchSections(ids: string[], onChange: (isVisible: boolean) => void): () => void {
  const visibleIds = new Set<string>();
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) visibleIds.add(entry.target.id);
      else visibleIds.delete(entry.target.id);
    });
    onChange(visibleIds.size > 0);
  });
  ids.forEach((id) => {
    const element = document.getElementById(id);
    if (element) observer.observe(element);
  });
  return () => observer.disconnect();
}

// The bar tells the floating buttons (FloatingActions) where to go through setMobileBookBarState, and reads how many
// of them are shown to keep exactly their room free on its right.
// Room kept free on the bar's right for 0, 1 or 2 round buttons: 16px edge + 44px per button + 8px gap each
const BAR_RIGHT_PADDING = ['pr-4', 'pr-[4.25rem]', 'pr-[7.5rem]'];

/**
 * On a phone, a "Đặt vé ngay" button stays at the bottom of the home page once the top of the page is behind the
 * customer. It hides while the hero (which has the same button) or the ticket section itself is on screen, and while the
 * cart is open. Its right end is kept free for the floating back-to-top and contact buttons shown in the same row.
 */
export default function MobileBookBar() {
  const { isOpen: isCartOpen } = useCart();
  const [isHeroVisible, setIsHeroVisible] = useState(true);
  const [isTargetVisible, setIsTargetVisible] = useState(false);

  useEffect(() => watchSections(['hero'], setIsHeroVisible), []);
  // Only the section the button leads to counts (the films section only when there is no ticket section)
  useEffect(() => {
    const targetId = findTargetId();
    return targetId ? watchSections([targetId], setIsTargetVisible) : undefined;
  }, []);

  const isShown = !isHeroVisible && !isTargetVisible && !isCartOpen;
  const barState: MobileBookBarState = isShown ? 'shown' : isTargetVisible && !isCartOpen ? 'covering' : 'off';
  const floatingButtonCount = useFloatingButtonCount();

  useEffect(() => setMobileBookBarState(barState), [barState]);
  // Leaving the home page takes the bar away, so the floating buttons go back to their own place
  useEffect(() => () => setMobileBookBarState('off'), []);

  const handleClick = () => {
    const targetId = findTargetId();
    if (targetId) scrollToElementId(targetId);
  };

  return (
    <div
      className={cn(
        // A navy panel across the bottom with a thin line on top; its right end is the floating buttons' room, as wide as
        // the buttons actually shown (none: the "Đặt vé ngay" button takes the whole width)
        'fixed inset-x-0 bottom-0 z-[40] border-t border-white/10 bg-cs-navy pb-[calc(0.625rem+env(safe-area-inset-bottom))] pl-4 pt-2.5 shadow-[0_-8px_24px_rgba(0,0,0,0.35)] transition-[transform,opacity,padding] duration-300 sm:hidden',
        BAR_RIGHT_PADDING[Math.min(floatingButtonCount, BAR_RIGHT_PADDING.length - 1)],
        isShown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0'
      )}
      aria-hidden={!isShown}
    >
      <button
        type="button"
        tabIndex={isShown ? 0 : -1}
        onClick={handleClick}
        className={cn(HOME_BUTTON_FILM, 'h-12 w-full text-sm')}
      >
        <Ticket className="h-4 w-4" />
        Đặt vé ngay
      </button>
    </div>
  );
}
