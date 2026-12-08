'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel';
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
import { useBranch } from '@/hooks/useBranch';
import { useQuery } from '@tanstack/react-query';
import { getActiveTickets } from '@/lib/api/products';
import { cartStore } from '@/store/cartStore';
import { packageFeatures, preferredMovieIn } from '@/lib/package-choice';
import { Button } from '@/components/ui/button';
import { CheckCircle2, ShoppingCart, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

export default function PromotionShowcase({
  initialCombos = [],
  initialBranchId
}: {
  initialCombos?: any[];
  initialBranchId?: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showBranchConfirmDialog, setShowBranchConfirmDialog] = useState(false);
  const { selectedBranch, dontShowConfirm, toggleDontShowConfirm } = useBranch();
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
    <section
      id="promotions"
      className="relative py-14 sm:py-20 bg-gradient-to-b from-[#050915] via-[#0b1026] to-[#060915] border-t border-white/[0.06] overflow-hidden"
    >
      <div className="absolute inset-0 neon-noise pointer-events-none opacity-60" />
      <div className="absolute left-10 top-10 w-[550px] h-[550px] rounded-full bg-[radial-gradient(circle,_rgba(245,158,11,0.15)_0%,_transparent_70%)] pointer-events-none" />
      <div className="absolute right-0 bottom-0 w-[550px] h-[550px] rounded-full bg-[radial-gradient(circle,_rgba(6,182,212,0.16)_0%,_transparent_70%)] pointer-events-none" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="max-w-3xl mb-6 sm:mb-12 space-y-2 sm:space-y-3">
          <div className="inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs sm:text-xs font-bold uppercase tracking-widest backdrop-blur-md shadow-[0_0_20px_rgba(245,158,11,0.2)]">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Ưu Đãi Suất Chiếu</span>
          </div>
          <h2 className="text-2xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight">
            Chọn gói phù hợp
          </h2>
        </div>

        <div>
          <div className="flex flex-wrap gap-2.5 sm:gap-6">
            {combos.map((combo: (typeof combos)[0], index: number) => (
              <motion.div
                key={combo.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "0px 0px 200px 0px" }}
                transition={{
                  delay: Math.min(index, 4) * 0.04,
                  duration: 0.3
                }}
                className="h-auto w-[calc(50%-0.3125rem)] sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)] xl:w-[calc(25%-1.125rem)]"
              >
                <div className="h-full relative overflow-hidden rounded-xl sm:rounded-2xl p-3 sm:p-6 bg-[#1a2744] border border-white/[0.22] hover:border-amber-400/40 hover:shadow-[0_0_35px_rgba(245,158,11,0.2)] group transition-all duration-300 flex flex-col">
                  <div className="space-y-2 sm:space-y-4">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-extrabold uppercase tracking-wider">
                        Gói vé phim
                      </span>
                      <h3 className="text-sm sm:text-xl font-black text-white group-hover:text-amber-200 transition-colors mt-2 line-clamp-2 min-h-[2.5rem] sm:min-h-[3.5rem]">
                        {combo.name}
                      </h3>
                    </div>

                    {/* Only a package that has a description shows it: no space is kept for it on the others. The
                        price and the buttons sit together at the bottom, so a card without one has no blank between
                        its price and its buttons, and prices still line up across a row */}
                    {combo.description && (
                      <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">{combo.description}</p>
                    )}

                    {/* The package's features (at most three, so the cards stay a similar height) */}
                    {combo.features.length > 0 && (
                      <ul className="space-y-1">
                        {combo.features.slice(0, 3).map((feature: string, featureIndex: number) => (
                          <li key={featureIndex} className="flex items-start gap-1.5 text-xs text-slate-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <span className="line-clamp-2">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-auto pt-2 sm:pt-4 space-y-3 sm:space-y-4">
                    <div className="py-1.5 sm:py-2 border-y border-white/10">
                      <span className="text-xs sm:text-xs text-slate-400 block">Giá trọn gói</span>
                      <span className="text-base sm:text-2xl lg:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-orange-300 to-yellow-100">
                        {combo.price.toLocaleString('vi-VN')}₫
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleAddToCart(combo)}
                        title="Thêm gói vé vào giỏ hàng"
                        aria-label="Thêm gói vé vào giỏ hàng"
                        className="h-11 w-11 px-0 rounded-lg sm:rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-amber-300 hover:text-white border-white/15 transition-all shrink-0"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleBookCombo(combo)}
                        className="flex-1 h-11 rounded-lg sm:rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-600 hover:to-orange-600 text-white font-bold text-xs sm:text-xs shadow-[0_0_15px_rgba(245,158,11,0.25)] hover:scale-[1.02] active:scale-95 transition-all"
                      >
                        Đặt vé ngay
                      </Button>
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Branch confirmation dialog */}
      <AlertDialog open={showBranchConfirmDialog} onOpenChange={setShowBranchConfirmDialog}>
        <AlertDialogContent className="bg-[#0f172a] border-white/10 text-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-bold text-white">Xác nhận chi nhánh</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-300">
              Bạn đang đặt vé tại chi nhánh <span className="font-bold text-blue-400">{selectedBranch?.name}</span>.
              <br />
              <br />
              Nếu muốn đổi chi nhánh, hãy chọn lại chi nhánh ở đầu trang trước khi đặt vé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col items-stretch gap-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id="dont-show-branch-confirm-promo"
                checked={dontShowConfirm}
                onCheckedChange={(checked) => toggleDontShowConfirm(checked as boolean)}
              />
              <label htmlFor="dont-show-branch-confirm-promo" className="text-sm text-gray-300 cursor-pointer">
                Không nhắc lại lần sau
              </label>
            </div>
            <div className="flex gap-2 mt-2">
              <AlertDialogCancel className="bg-white/5 border-white/10 text-gray-300 hover:bg-white/10 hover:text-white flex-1">
                Hủy bỏ
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setShowBranchConfirmDialog(false);
                  const params = new URLSearchParams(searchParams.toString());
                  router.push(`/booking${params.toString() ? `?${params.toString()}` : ''}`);
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white flex-1"
              >
                Tiếp tục
              </AlertDialogAction>
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
