'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';
import { useQuery } from '@tanstack/react-query';
import { getActiveTickets } from '@/lib/api/products';
import { cartStore } from '@/store/cartStore';
import { packageFeatures, preferredMovieIn } from '@/lib/package-choice';
import { CheckCircle2, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import {
  HOME_BUTTON_FILM,
  HOME_BUTTON_QUIET,
  HOME_CARD,
  HOME_CONTAINER,
  HOME_EYEBROW,
  HOME_GLOW_PACKAGES,
  HOME_SECTION_Y,
  HOME_TITLE,
  displayName
} from '@/components/user/ui-kit';

export default function PromotionShowcase({
  initialCombos = [],
  initialBranchId
}: {
  initialCombos?: any[];
  initialBranchId?: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedBranch } = useBranch();
  const isInitialBranch = !selectedBranch?.id || selectedBranch?.id === initialBranchId;

  // Thêm useQuery để tự động refetch khi branch thay đổi
  const { data: ticketsRes } = useQuery({
    queryKey: ['activeTickets', selectedBranch?.id],
    queryFn: () => getActiveTickets(selectedBranch?.id),
    initialData: isInitialBranch ? { items: initialCombos, total: initialCombos.length } : undefined,
    staleTime: 60 * 1000
  });

  const combosData = ticketsRes?.items ?? (isInitialBranch ? initialCombos : []);

  useEffect(() => {
    router.prefetch('/booking');
  }, [router]);

  const combos = combosData
    .map((t: any) => ({
      id: t.id,
      name: t.name,
      price: Number(t.price || 0),
      type: t.type || '',
      description: typeof t.description === 'string' ? t.description.trim() : '',
      display_order: t.display_order || 0,
      features: packageFeatures(t.features),
      movies: t.movies || []
    }))
    .sort((a: any, b: any) => a.display_order - b.display_order);

  const handleAddToCart = (combo: (typeof combos)[0]) => {
    cartStore.addItem({
      packageId: combo.id,
      type: 'movie',
      name: combo.name,
      price: combo.price,
      movies: combo.movies,
      features: combo.features,
      quantity: 1,
      branchId: selectedBranch?.id
    });

    toast.success('Đã thêm vào giỏ hàng!', {
      description: `${combo.name} • ${combo.price.toLocaleString('vi-VN')}₫`,
      action: {
        label: 'Xem giỏ',
        onClick: () => cartStore.openCart()
      }
    });
  };

  const handleBookCombo = (combo: (typeof combos)[0]) => {
    try {
      sessionStorage.setItem(
        'directBookingItem',
        JSON.stringify({
          packageId: combo.id,
          type: 'movie',
          name: combo.name,
          price: combo.price,
          movies: combo.movies,
          features: combo.features,
          quantity: 1,
          branchId: selectedBranch?.id,
          // The film the visitor came from (film popup or showtime list), when this package includes it
          preferredMovieId: preferredMovieIn(combo.movies)
        })
      );
    } catch {}

    const params = new URLSearchParams(searchParams ? searchParams.toString() : '');
    if (selectedBranch?.id && !params.has('branch_id')) {
      params.set('branch_id', String(selectedBranch.id));
    }
    params.set('direct', '1');
    router.push(`/booking${params.toString() ? `?${params.toString()}` : ''}`);
  };

  if (combos.length === 0) {
    return null;
  }

  return (
    <section id="promotions" className={cn(HOME_SECTION_Y, HOME_GLOW_PACKAGES)}>
      <div className={HOME_CONTAINER}>
        <p className={cn(HOME_EYEBROW, 'text-amber-400')}>Ưu Đãi Suất Chiếu</p>
        <h2 className={HOME_TITLE}>Chọn gói phù hợp</h2>

        {/* One column on phones, two up to 1279 px (4 packages read 2 + 2, never 3 + 1), four from 1280 px */}
        <ul className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {combos.map((combo: (typeof combos)[0]) => (
            <li key={combo.id} className={cn(HOME_CARD, 'flex flex-col gap-3 p-[22px] transition-colors hover:border-amber-400/30')}>
              {/* Only what the admin entered is shown: no price per person or "best value" label worked out by the page,
                  which would mislead when a name gives the wrong number of people */}
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-amber-400">Gói vé phim</span>

              <h3 className="line-clamp-2 text-[19px] font-bold leading-[1.3] text-white">{displayName(combo.name)}</h3>

              {/* Only a package that has a description shows it: no space is kept for it on the others. The price
                  row sits at the bottom of the card, so prices still line up across a row */}
              {combo.description && (
                <p className="line-clamp-3 text-[13px] leading-relaxed text-slate-400">{combo.description}</p>
              )}

              {/* The package's features (at most three, so the cards stay a similar height) */}
              {combo.features.length > 0 && (
                <ul className="space-y-1">
                  {combo.features.slice(0, 3).map((feature: string, featureIndex: number) => (
                    <li key={featureIndex} className="flex items-start gap-1.5 text-[13px] text-slate-300">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                      <span className="line-clamp-2">{feature}</span>
                    </li>
                  ))}
                </ul>
              )}

              {/* Price on the left, the buttons on the right; when the card is too narrow for both on one line, the
                  buttons move under the price, still on the right */}
              <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-1">
                <div className="shrink-0">
                  <span className="block text-xs text-slate-400">Giá trọn gói</span>
                  <span className="block font-display text-[30px] font-bold leading-tight text-white">
                    {combo.price.toLocaleString('vi-VN')}₫
                  </span>
                </div>

                <div className="flex grow justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddToCart(combo)}
                    title="Thêm gói vé vào giỏ hàng"
                    aria-label="Thêm gói vé vào giỏ hàng"
                    className={cn(HOME_BUTTON_QUIET, 'w-11 shrink-0 px-0 text-amber-300 hover:text-white')}
                  >
                    <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBookCombo(combo)}
                    className={cn(HOME_BUTTON_FILM, 'h-[46px] whitespace-nowrap text-sm')}
                  >
                    Đặt vé ngay
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
