'use client';

import { useMemo, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn, optimizeCloudinaryUrl } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  Gamepad2,
  Clock,
  Users,
  ShoppingCart,
  Zap,
  Sparkles,
  ShieldAlert,
  Award,
  Plus,
  Minus,
  CheckCircle2
} from 'lucide-react';
import {
  HOME_BUTTON_QUIET,
  HOME_BUTTON_VR,
  HOME_CARD_FLAT,
  HOME_CONTAINER,
  HOME_EYEBROW,
  HOME_LEAD,
  HOME_PRICE,
  HOME_SECTION_Y,
  HOME_TITLE,
  displayName
} from '@/components/user/ui-kit';

/**
 * "Đặt vé ngay" on a VR card: a purple outline that fills on hover. Seven filled pink buttons in one band were too loud;
 * the outline keeps the colour of VR while the price stays the first thing the eye meets.
 */
const VR_BOOK_BUTTON =
  'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-purple-400/60 bg-purple-500/10 font-bold text-purple-100 transition-colors hover:border-transparent hover:bg-gradient-to-r hover:from-purple-500 hover:to-pink-500 hover:text-white';
// ==== PACKAGE POPUP LOOK ====
/** The genre above the package name: one purple chip */
const VR_GENRE_CHIP =
  'inline-flex max-w-full rounded-full bg-purple-500/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-purple-200 ring-1 ring-inset ring-purple-400/30';
/** A small heading inside the popup ("Mô tả trải nghiệm", "Quyền lợi đi kèm") */
const VR_POPUP_HEADING = 'flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-purple-300';
/** - and + of the number of plays: 44 px to tap */
const VR_QTY_BUTTON =
  'flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] text-white transition-colors hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-35';
import { useBranch } from '@/hooks/useBranch';
import { useQuery } from '@tanstack/react-query';
import { getVRPackages } from '@/lib/api/vr-packages';
import { cartStore } from '@/store/cartStore';
import { toast } from 'sonner';

const packageHighlights = [
  'Kính thực tế ảo thế hệ mới Ultra HD độ phân giải cao',
  'Áo rung xúc giác (Haptic Vest) cảm nhận từng va chạm',
  'Hệ thống âm thanh vòm định vị 3D 360 độ siêu thực',
  'Phòng chơi biệt lập chuẩn an toàn, cảm biến không gian thực',
  'Nhân viên hướng dẫn kèm riêng suốt lượt chơi'
];

const safetyGuidelines = [
  'Không dành cho người có tiền sử động kinh, cao huyết áp hoặc bệnh tim mạch nặng.',
  'Trẻ em dưới 8 tuổi cần có sự giám hộ của phụ huynh.',
  'Hãy báo ngay cho nhân viên hướng dẫn nếu bạn thấy chóng mặt hoặc buồn nôn khi chơi.',
  'Luôn tuân thủ giới hạn khu vực chơi để tránh va chạm vật lý ngoài đời thực.'
];

// Shown when a package has no cover image yet (same picture the card already used when an image failed to load)
const VR_PLACEHOLDER_IMAGE = 'https://images.unsplash.com/photo-1593508512255-86ab42a8e620?auto=format&fit=crop&w=800&q=80';

// "2 người" / "1-4 người" from the admin's numbers; when they are empty, from the name ("... (2 NGƯỜI)").
// Returns '' when neither says it, so the badge is hidden instead of showing a wrong number.
function playersLabel(pkg: any): string {
  const fewest = Number(pkg.min_players) || Number(pkg.max_players);
  const most = Number(pkg.max_players) || fewest;
  if (fewest > 0) return fewest === most ? `${fewest} người` : `${fewest}-${most} người`;
  const fromName = String(pkg.name || '').match(/(\d+)\s*NGƯỜI/i);
  return fromName ? `${fromName[1]} người` : '';
}

/** Length, players and equipment of a package in the popup; `stacked`: one under another (PC, under the picture) */
function VrSpecs({ pkg, stacked, className }: { pkg: any; stacked?: boolean; className?: string }) {
  const specs = [
    { key: 'duration', label: 'Thời lượng', Icon: Clock, value: `${pkg.duration_min || 30} phút` },
    {
      key: 'players',
      label: 'Số người chơi',
      Icon: Users,
      value:
        pkg.min_players === pkg.max_players
          ? `${pkg.min_players || 1} người`
          : `${pkg.min_players || 1}-${pkg.max_players || 1} người`
    },
    { key: 'device', label: 'Thiết bị', Icon: Award, value: 'Haptic 9D' }
  ];
  return (
    <dl
      className={cn(
        'rounded-2xl border border-purple-400/20 bg-purple-500/[0.07]',
        stacked ? 'divide-y divide-white/[0.06]' : 'grid grid-cols-3 divide-x divide-white/[0.06]',
        className
      )}
    >
      {specs.map(({ key, label, Icon, value }) => (
        <div key={key} className={stacked ? 'flex items-center justify-between gap-3 px-4 py-3' : 'px-1.5 py-3 text-center'}>
          <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-400">{label}</dt>
          <dd className={cn('flex items-center gap-1.5 text-sm font-bold text-white', !stacked && 'mt-1 justify-center')}>
            <Icon className="h-3.5 w-3.5 shrink-0 text-purple-300" aria-hidden="true" />
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function VRShowcase({
  initialPackages = [],
  initialBranchId
}: {
  initialPackages?: any[];
  initialBranchId?: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedBranch } = useBranch();
  const isInitialBranch = !selectedBranch?.id || selectedBranch?.id === initialBranchId;
  const [selectedDetailPkg, setSelectedDetailPkg] = useState<any | null>(null);
  const [modalQty, setModalQty] = useState<number>(1);

  useEffect(() => {
    router.prefetch('/booking');
  }, [router]);

  // Reactive refetch when branch changes
  const { data: vrRes } = useQuery({
    queryKey: ['vrPackages', selectedBranch?.id],
    queryFn: () => getVRPackages(selectedBranch?.id),
    initialData: isInitialBranch ? { items: initialPackages } : undefined,
    staleTime: 60 * 1000
  });

  const packagesData: any[] = vrRes?.items ?? (isInitialBranch ? initialPackages : []);

  const resolveImageUrl = (u: string | undefined | null) => {
    if (!u) return '';
    if (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('data:')) return u;
    const base = process.env.NEXT_PUBLIC_SERVER_BASE_URL || '';
    return `${base}${u.startsWith('/') ? u : `/${u}`}`;
  };

  const formatMoney = (n: number) => {
    return Number(n || 0).toLocaleString('vi-VN') + '₫';
  };

  // Every package is shown, in the order set in the admin
  const filteredPackages = useMemo(
    () => [...packagesData].sort((a, b) => (a.display_order || 0) - (b.display_order || 0)),
    [packagesData]
  );

  const handleAddToCart = (pkg: any, quantity: number = 1) => {
    cartStore.addItem({
      packageId: pkg.id,
      type: 'vr',
      name: pkg.name,
      price: Number(pkg.price || 0),
      quantity: quantity,
      cover_image: pkg.cover_image,
      duration_min: pkg.duration_min,
      vr_genre: pkg.vr_genre,
      features: pkg.features || [],
      branchId: selectedBranch?.id
    });

    toast.success('Đã thêm vào giỏ hàng!', {
      description: `${pkg.name} (${quantity} lượt) • ${formatMoney(Number(pkg.price || 0) * quantity)}`,
      action: {
        label: 'Xem giỏ',
        onClick: () => cartStore.openCart()
      }
    });
  };

  const handleBookNow = (pkg: any, quantity: number = 1) => {
    try {
      sessionStorage.setItem(
        'directBookingItem',
        JSON.stringify({
          packageId: pkg.id,
          type: 'vr',
          name: pkg.name,
          price: Number(pkg.price || 0),
          quantity: quantity,
          cover_image: pkg.cover_image,
          duration_min: pkg.duration_min,
          vr_genre: pkg.vr_genre,
          features: pkg.features || [],
          branchId: selectedBranch?.id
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

  const openDetailModal = (pkg: any) => {
    setSelectedDetailPkg(pkg);
    setModalQty(1);
  };

  if (packagesData.length === 0) {
    return null;
  }

  return (
    <section
      id="vr"
      className="border-y border-white/[0.07] bg-[#16123F] bg-[radial-gradient(50%_70%_at_10%_20%,rgba(168,85,247,0.30),transparent_70%)]"
    >
      <div className={cn(HOME_CONTAINER, HOME_SECTION_Y)}>
        {/* Section Header */}
        <p className={cn(HOME_EYEBROW, 'text-purple-400')}>Thực Tế Ảo 8K / 9D Siêu Thực</p>
        <h2 className={HOME_TITLE}>
          Khám phá <span className="text-fuchsia-400">đa vũ trụ VR</span> đỉnh cao
        </h2>
        <p className={HOME_LEAD}>
          Đắm chìm trong các tựa game và phim nhập vai tương tác 360°. Trang bị kính thực tế ảo Ultra HD, áo rung xúc giác
          (Haptic Vest) cảm nhận va chạm sống động.
        </p>

        {/* VR packages. Phone: one column of short rows (image left) so 7 packages stay a short scroll; from sm: cards */}
        {filteredPackages.length > 0 && (
          <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(270px,1fr))]">
            {filteredPackages.map((pkg: any) => {
              const imageUrl = pkg.cover_image ? resolveImageUrl(pkg.cover_image) : VR_PLACEHOLDER_IMAGE;
              const players = playersLabel(pkg);

              return (
                <article
                  key={pkg.id}
                  className={cn(HOME_CARD_FLAT, 'group flex flex-col overflow-hidden transition-colors hover:border-purple-400/40')}
                >
                  {/* Package image: a 130 px band on top from sm, opens the details. Phones show no image: at that size
                      the dark arcade photos read as black boxes, and the text row is easier to scan */}
                  <div className="relative hidden h-[130px] w-full shrink-0 bg-slate-950 sm:block">
                    <button
                      type="button"
                      onClick={() => openDetailModal(pkg)}
                      aria-label={`Xem chi tiết ${pkg.name}`}
                      className="absolute inset-0 h-full w-full cursor-pointer overflow-hidden"
                    >
                      <img
                        src={optimizeCloudinaryUrl(imageUrl, 600)}
                        alt={pkg.name}
                        className="h-full w-full object-cover transition-opacity group-hover:opacity-90"
                        loading="lazy"
                        onError={(e) => {
                          const img = e.target as HTMLImageElement;
                          if (img.src !== VR_PLACEHOLDER_IMAGE) img.src = VR_PLACEHOLDER_IMAGE;
                        }}
                      />
                    </button>
                    {pkg.vr_genre && (
                      <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-purple-600/90 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-white">
                        {pkg.vr_genre}
                      </span>
                    )}
                  </div>

                  {/* Body: genre (phone), length and people, name, description and two features (from sm, as before),
                      then price, cart and booking */}
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-4 py-3.5 sm:gap-2.5 sm:px-[18px] sm:py-4">
                    <p className="flex flex-wrap gap-x-1.5 text-xs font-semibold text-violet-300">
                      {pkg.vr_genre && (
                        <>
                          <span className="uppercase tracking-wider sm:hidden">{pkg.vr_genre}</span>
                          <span aria-hidden="true" className="sm:hidden">
                            ·
                          </span>
                        </>
                      )}
                      <span>{pkg.duration_min || 30}p</span>
                      {players && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{players}</span>
                        </>
                      )}
                    </p>

                    {/* The button is a block 12 px taller than the text, its margin taking the extra back: a phone tap target
                        of 32 px or more without moving the card; the two-line clamp sits on the text inside it */}
                    <h3 className="text-[15px] font-bold leading-snug text-white transition-colors group-hover:text-purple-200 sm:text-base">
                      <button type="button" onClick={() => openDetailModal(pkg)} className="-my-1.5 block w-full cursor-pointer py-1.5 text-left">
                        <span className="line-clamp-2">{displayName(pkg.name)}</span>
                      </button>
                    </h3>

                    {/* Two lines are kept for the description even when empty, so cards in a row line up (as before) */}
                    <p className="hidden min-h-[2.5rem] text-xs leading-relaxed text-slate-400 sm:line-clamp-2">
                      {pkg.description || ''}
                    </p>
                    {Array.isArray(pkg.features) && pkg.features.length > 0 && (
                      <ul className="hidden space-y-1 sm:block">
                        {pkg.features.slice(0, 2).map((feature: string, featureIndex: number) => (
                          <li key={featureIndex} className="flex items-center gap-2 text-xs text-slate-300">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-purple-400" aria-hidden="true" />
                            <span className="line-clamp-1">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-auto flex flex-wrap items-end justify-between gap-2.5 pt-1.5">
                      <div className="min-w-0">
                        <span className="block text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400">
                          Giá 1 lượt
                        </span>
                        <span className={cn(HOME_PRICE, 'block whitespace-nowrap text-lg leading-tight sm:text-[22px]')}>
                          {formatMoney(Number(pkg.price || 0))}
                        </span>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => handleAddToCart(pkg, 1)}
                          title="Thêm vào giỏ hàng"
                          aria-label={`Thêm ${pkg.name} vào giỏ hàng`}
                          className={cn(HOME_BUTTON_QUIET, 'w-11 px-0 text-purple-200 hover:text-white')}
                        >
                          <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBookNow(pkg, 1)}
                          className={cn(VR_BOOK_BUTTON, 'whitespace-nowrap px-3.5 text-sm')}
                        >
                          Đặt vé ngay
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* ==== PACKAGE DETAIL POPUP ====
          Same build as the film popup: picture left (with the package's facts under it) and the text on the right from
          md; on phones the picture on top, at most a third of the screen. The body scrolls; the number of plays and the
          two buttons stay in the bar below. */}
      <Dialog open={!!selectedDetailPkg} onOpenChange={(open) => !open && setSelectedDetailPkg(null)}>
        <DialogContent
          aria-describedby={undefined}
          className="flex max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 md:max-h-[90dvh]"
        >
          {selectedDetailPkg && (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto p-5 pt-6 sm:p-7">
                <div className="grid gap-5 md:grid-cols-[280px_minmax(0,1fr)] md:gap-7">
                  {/* Picture, then (PC) the facts under it */}
                  <div className="space-y-4 md:sticky md:top-0 md:self-start">
                    <div className="relative mx-auto aspect-video max-h-[32dvh] w-full overflow-hidden rounded-2xl border border-white/10 bg-slate-950 md:aspect-[4/3] md:max-h-none">
                      {selectedDetailPkg.cover_image ? (
                        <img
                          src={resolveImageUrl(selectedDetailPkg.cover_image)}
                          alt={selectedDetailPkg.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#1E1850]">
                          <Gamepad2 className="h-12 w-12 text-purple-400" aria-hidden="true" />
                          <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Cinesphere VR</span>
                        </div>
                      )}
                    </div>
                    <VrSpecs pkg={selectedDetailPkg} stacked className="hidden md:block" />
                  </div>

                  {/* Genre, name, price, (phone) the facts, description, what is included, safety */}
                  <div className="min-w-0 space-y-5">
                    <div className="space-y-3 md:pr-12">
                      {selectedDetailPkg.vr_genre && (
                        <span className={VR_GENRE_CHIP}>{selectedDetailPkg.vr_genre}</span>
                      )}
                      <DialogTitle className="text-2xl leading-tight sm:text-[28px]">
                        {displayName(selectedDetailPkg.name)}
                      </DialogTitle>
                      <div>
                        <span className="block text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400">Giá 1 lượt</span>
                        <span className={cn(HOME_PRICE, 'block text-[28px] leading-tight')}>
                          {formatMoney(Number(selectedDetailPkg.price || 0))}
                        </span>
                      </div>
                    </div>

                    <VrSpecs pkg={selectedDetailPkg} className="md:hidden" />

                    {/* Description: only what the admin wrote */}
                    {selectedDetailPkg.description && (
                      <div className="border-t border-white/10 pt-4">
                        <h4 className={VR_POPUP_HEADING}>
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Mô tả trải nghiệm
                        </h4>
                        <p className="mt-2 text-[15px] leading-relaxed text-slate-300">{selectedDetailPkg.description}</p>
                      </div>
                    )}

                    {/* Package Highlights */}
                    <div className="border-t border-white/10 pt-4">
                      <h4 className={VR_POPUP_HEADING}>
                        <Zap className="h-3.5 w-3.5" aria-hidden="true" /> Quyền lợi đi kèm
                      </h4>
                      <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {(Array.isArray(selectedDetailPkg.features) && selectedDetailPkg.features.length > 0
                          ? selectedDetailPkg.features
                          : packageHighlights
                        ).map((feat: string, idx: number) => (
                          <li key={idx} className="flex items-start gap-2 text-sm leading-snug text-slate-300">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-purple-400" aria-hidden="true" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Safety Guidelines */}
                    <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.07] p-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.1em] text-amber-400">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Lưu ý an toàn sức khỏe
                      </h4>
                      <ul className="mt-2 list-inside list-disc space-y-1.5 text-[13px] leading-relaxed text-slate-300">
                        {safetyGuidelines.map((guide, idx) => (
                          <li key={idx}>{guide}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>

              {/* Number of plays and the two actions */}
              <div className="flex shrink-0 flex-col gap-3 border-t border-white/10 bg-cs-card-end px-5 py-4 sm:px-7 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-slate-300">Số lượt chơi:</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setModalQty(Math.max(1, modalQty - 1))}
                      disabled={modalQty <= 1}
                      aria-label="Giảm số lượt chơi"
                      className={VR_QTY_BUTTON}
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="w-9 text-center font-display text-lg font-bold tabular-nums text-white" aria-live="polite">
                      {modalQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setModalQty(modalQty + 1)}
                      aria-label="Tăng số lượt chơi"
                      className={VR_QTY_BUTTON}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <span className="ml-auto text-sm text-slate-400 md:ml-0">
                    ={' '}
                    <span className={cn(HOME_PRICE, 'text-base')}>
                      {formatMoney(Number(selectedDetailPkg.price || 0) * modalQty)}
                    </span>
                  </span>
                </div>

                <div className="flex w-full gap-2.5 md:w-auto">
                  <button
                    type="button"
                    onClick={() => {
                      handleAddToCart(selectedDetailPkg, modalQty);
                      setSelectedDetailPkg(null);
                    }}
                    className={cn(HOME_BUTTON_QUIET, 'h-12 flex-1 whitespace-nowrap px-3.5 text-sm md:flex-initial')}
                  >
                    <ShoppingCart className="h-4 w-4 text-purple-300" aria-hidden="true" />
                    Thêm vào giỏ hàng
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleBookNow(selectedDetailPkg, modalQty);
                      setSelectedDetailPkg(null);
                    }}
                    className={cn(HOME_BUTTON_VR, 'h-12 flex-1 whitespace-nowrap px-5 text-sm md:flex-initial')}
                  >
                    <Zap className="h-4 w-4" aria-hidden="true" />
                    Đặt vé ngay
                  </button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
