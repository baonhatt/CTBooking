'use client';

import { useMemo, useState, useEffect, useRef } from 'react';
import { LazyMotion, domAnimation, m, AnimatePresence } from 'framer-motion';
import { Play, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useQuery } from '@tanstack/react-query';
import { movieStore } from '@/store/movieStore';
import { getMovieById, getActiveMoviesToday } from '@/lib/api/movies';
import { getVRPackages } from '@/lib/api/vr-packages';
import { optimizeCloudinaryUrl, optimizeCloudinaryVideoUrl, getCloudinaryThumbnail, cn } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';
import useImageAspect from '@/hooks/useImageAspect';
import { HOME_BUTTON_FILM, HOME_CONTAINER } from '@/components/user/ui-kit';

import { scrollToElementId } from '@/lib/scroll';

// ==== HERO LOOK (design "Mẫu 1 – Vũ trụ tối") ====
/** Section background: blue and purple glows on deep navy (plain CSS gradients, no blur) */
const HERO_BACKGROUND =
  'radial-gradient(60% 80% at 78% 30%, rgba(37,99,235,0.45), transparent 70%), ' +
  'radial-gradient(40% 60% at 95% 85%, rgba(168,85,247,0.35), transparent 70%)';
/** Room above the text: the fixed header (56 / 68 / 84 px) plus 36 / 56 / 64 px */
const HERO_TOP = 'pt-[92px] sm:pt-[124px] lg:pt-[148px]';
/** Room above the branch banners: the fixed header plus 16 / 24 / 24 px */
const HERO_BANNER_TOP = 'pt-[72px] sm:pt-[92px] lg:pt-[108px]';
/**
 * The banner frame: the width of the page content; the height follows the shape of the branch's FIRST banner, so the
 * whole picture shows, up to that of a 16:9 picture (684 px at 1216 wide). A taller picture is shown whole too, smaller,
 * with dark sides. The frame keeps that height from one slide to the next: a banner of another shape is shown whole
 * inside it (never cropped). The admin branch form recommends 16:9 banners, all of the same shape.
 */
const HERO_BANNER_MAX_RATIO = 9 / 16;
/** Room between the banners and the text */
const HERO_TOP_UNDER_BANNER = 'pt-8 sm:pt-12 lg:pt-14';
/** "Đặt vé ngay" and "Trải nghiệm VR" in the hero: taller than the shared buttons */
const HERO_BUTTON_SIZE = 'h-[52px] flex-1 whitespace-nowrap rounded-[14px] px-4 text-base sm:flex-none sm:px-[26px]';
/** "Trải nghiệm VR": purple tinted outline (local: the shared HOME_BUTTON_VR is a filled gradient) */
const HERO_BUTTON_VR =
  'inline-flex cursor-pointer items-center justify-center gap-2 border border-purple-300/45 bg-purple-500/[0.18] ' +
  'font-semibold text-purple-50 transition-colors hover:bg-purple-500/30';

const HERO_FEATURES = [
  { title: 'Âm thanh đa tầng', desc: 'Định vị 360° bao quanh không gian' },
  { title: 'Hiệu ứng vũ trụ', desc: 'Hào quang, photon, tinh vân huyền ảo' },
  { title: 'Độ phân giải 8K', desc: 'Màn hình đa chiều siêu nét đỉnh cao' }
];

export default function HeroSection({
  initialMovies = [],
  heroMedia = null,
  initialBranchId
}: {
  initialMovies?: any[];
  heroMedia?: any;
  initialBranchId?: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const router = useRouter();
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [storeUpdateTrigger, setStoreUpdateTrigger] = useState(0);
  const SECTION_ID = 'hero-main';
  const { selectedBranch } = useBranch();

  // Prefetch booking page để tránh lag khi user bấm đặt vé
  useEffect(() => {
    router.prefetch('/booking');
    router.prefetch('/vr');
  }, [router]);

  const [isDesktopHero, setIsDesktopHero] = useState(false);
  useEffect(() => {
    setIsDesktopHero(window.matchMedia('(min-width: 1024px)').matches);
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setIsDesktopHero(mq.matches);
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const heroVideoSrc = useMemo(
    () => optimizeCloudinaryVideoUrl(heroMedia?.url, isDesktopHero ? 720 : 480, 'auto:low'),
    [heroMedia, isDesktopHero]
  );
  // The thumbnail fills the right-hand panel (about 560 px wide on PC, up to 700 px on tablets). One width for every
  // screen, so the picture is not fetched twice when the desktop check flips after the first render.
  const heroVideoThumbnail = useMemo(() => getCloudinaryThumbnail(heroMedia?.url, 960), [heroMedia]);
  // A video that is not on Cloudinary has no still picture: the panel then shows its gradient only
  const [isThumbnailBroken, setIsThumbnailBroken] = useState(false);
  useEffect(() => {
    setIsThumbnailBroken(false);
  }, [heroVideoThumbnail]);

  const isInitialBranch = !selectedBranch?.id || selectedBranch?.id === initialBranchId;
  const { data: movies = isInitialBranch ? initialMovies : [] } = useQuery({
    queryKey: ['activeMovies', selectedBranch?.id],
    queryFn: () => getActiveMoviesToday(selectedBranch?.id),
    initialData: isInitialBranch ? initialMovies : undefined,
    staleTime: 60 * 1000
  });

  const { data: vrRes } = useQuery({
    queryKey: ['vrPackages', selectedBranch?.id],
    queryFn: () => getVRPackages(selectedBranch?.id),
    // Wait for the branch: asking before it is known fetches the packages of every branch for nothing
    enabled: !!selectedBranch?.id,
    staleTime: 60 * 1000
  });
  const hasVRPackages = vrRes?.items && vrRes.items.length > 0;

  // Extract and memoize branch banners
  const branchBanners = useMemo<string[]>(() => {
    if (!selectedBranch?.banner_images) return [];
    try {
      if (Array.isArray(selectedBranch.banner_images)) {
        return selectedBranch.banner_images.filter((url) => typeof url === 'string' && url.trim().length > 0);
      }
      const parsed = JSON.parse(selectedBranch.banner_images);
      if (Array.isArray(parsed)) {
        return parsed.filter((url) => typeof url === 'string' && url.trim().length > 0);
      }
    } catch {
      if (typeof selectedBranch.banner_images === 'string' && selectedBranch.banner_images.startsWith('http')) {
        return [selectedBranch.banner_images];
      }
    }
    return [];
  }, [selectedBranch]);

  const activeBanners = branchBanners;
  const hasBanners = branchBanners.length > 0;

  // Ảnh nền hero: poster phim mới nhất (theo ngày phát hành, rồi theo id) của chi nhánh đang chọn.
  // Chỉ dùng khi chi nhánh chưa có banner.
  const latestMovieCover = useMemo<string>(() => {
    const withCover = (Array.isArray(movies) ? movies : []).filter((movie: any) => movie?.cover_image);
    if (withCover.length === 0) return '';
    const sorted = [...withCover].sort((a: any, b: any) => {
      const dateDiff = String(b.release_date || '').localeCompare(String(a.release_date || ''));
      return dateDiff !== 0 ? dateDiff : Number(b.id || 0) - Number(a.id || 0);
    });
    return sorted[0].cover_image as string;
  }, [movies]);

  // Height / width of the first banner, measured on the same picture the frame shows (so it is fetched once); until it
  // is known the frame is 16:9
  const firstBannerAspect = useImageAspect(
    branchBanners[0] ? optimizeCloudinaryUrl(branchBanners[0], isDesktopHero ? 1600 : 768, 'auto:good') || branchBanners[0] : ''
  );
  const bannerFrameRatio = firstBannerAspect > 0 ? Math.min(firstBannerAspect, HERO_BANNER_MAX_RATIO) : HERO_BANNER_MAX_RATIO;

  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);
  const [slideDirection, setSlideDirection] = useState(1);
  const [isCarouselHovered, setIsCarouselHovered] = useState(false);

  // Reset index when branch changes
  useEffect(() => {
    setCurrentBannerIndex(0);
  }, [selectedBranch?.id]);

  // Preload only next banner image at responsive resolution
  useEffect(() => {
    if (!activeBanners || activeBanners.length <= 1) return;
    const nextIndex = (currentBannerIndex + 1) % activeBanners.length;
    const nextUrl = activeBanners[nextIndex];
    if (nextUrl) {
      const img = new Image();
      const targetWidth = isDesktopHero ? 1600 : 768;
      img.src = optimizeCloudinaryUrl(nextUrl, targetWidth, 'auto:good') || nextUrl;
    }
  }, [activeBanners, currentBannerIndex, isDesktopHero]);

  // Auto carousel slide timer (4.5s)
  useEffect(() => {
    if (isCarouselHovered || activeBanners.length <= 1) return;
    const interval = setInterval(() => {
      setSlideDirection(1);
      setCurrentBannerIndex((prev) => (prev + 1) % activeBanners.length);
    }, 4500);
    return () => clearInterval(interval);
  }, [isCarouselHovered, activeBanners.length]);

  const handlePrevBanner = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSlideDirection(-1);
    setCurrentBannerIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
  };

  const handleNextBanner = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSlideDirection(1);
    setCurrentBannerIndex((prev) => (prev + 1) % activeBanners.length);
  };

  const handleBannerClick = () => {
    // Below the fixed header, like the menu; the films when the branch has no packages
    if (!scrollToElementId('promotions')) scrollToElementId('films');
  };

  const movieDetails = useMemo(() => {
    if (!selectedMovieId) return null;
    return movieStore.getMovie(selectedMovieId);
  }, [selectedMovieId, storeUpdateTrigger]);

  const slideVariants = {
    enter: (direction: number) => ({
      x: direction > 0 ? '100%' : '-100%',
      opacity: 0,
      scale: 0.95
    }),
    center: {
      x: 0,
      opacity: 1,
      scale: 1,
      transition: {
        x: { type: 'spring' as const, stiffness: 300, damping: 30 },
        opacity: { duration: 0.4 },
        scale: { duration: 0.4 }
      }
    },
    exit: (direction: number) => ({
      x: direction > 0 ? '-100%' : '100%',
      opacity: 0,
      scale: 0.95,
      transition: {
        x: { type: 'spring' as const, stiffness: 300, damping: 30 },
        opacity: { duration: 0.3 }
      }
    })
  };

  return (
    <LazyMotion features={domAnimation} strict>
      <section
        id="hero"
        className="relative overflow-hidden bg-[#0B1430] text-white"
        style={{ backgroundImage: HERO_BACKGROUND }}
      >
        {/* Nền ảnh phim mới nhất (chỉ khi chi nhánh chưa có banner): ảnh tĩnh, mờ, dưới lớp gradient tối để chữ dễ đọc */}
        {branchBanners.length === 0 && latestMovieCover && (
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <img
              src={optimizeCloudinaryUrl(latestMovieCover, isDesktopHero ? 1280 : 640, 'auto:low') || latestMovieCover}
              alt=""
              className="h-full w-full object-cover object-[center_30%] opacity-50"
              loading="eager"
              decoding="async"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B1430]/50 via-[#0B1430]/40 to-[#0B1430]" />
            <div className="absolute inset-0 hidden bg-gradient-to-r from-[#0B1430]/90 via-[#0B1430]/35 to-transparent lg:block" />
            {/* The glows again, above the picture, so the section keeps its colour */}
            <div className="absolute inset-0" style={{ backgroundImage: HERO_BACKGROUND, opacity: 0.45 }} />
          </div>
        )}

        {/* ==== BRANCH BANNERS: a strip the width of the page, right under the header (the client's wish, 14/12:
            the branch's offers come first). Without banners the hero starts with the text ==== */}
        {hasBanners && (
          <div className={cn(HOME_CONTAINER, 'relative z-10', HERO_BANNER_TOP)}>
              <div
                className={cn(
                  'group relative w-full cursor-pointer overflow-hidden rounded-[20px] border border-sky-300/20 bg-slate-950',
                  'shadow-[0_24px_60px_rgba(0,0,0,0.45)] sm:rounded-[24px]'
                )}
                style={{ aspectRatio: `${1 / bannerFrameRatio}` }}
                onClick={handleBannerClick}
                onMouseEnter={() => setIsCarouselHovered(true)}
                onMouseLeave={() => setIsCarouselHovered(false)}
              >
                {/* Active slide, swipeable */}
                <AnimatePresence initial={false} custom={slideDirection} mode="popLayout">
                  <m.div
                    key={currentBannerIndex}
                    custom={slideDirection}
                    variants={slideVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={1}
                    onDragEnd={(e, { offset, velocity }) => {
                      const swipe = Math.abs(offset.x) * velocity.x;
                      if (swipe < -10000) {
                        handleNextBanner();
                      } else if (swipe > 10000) {
                        handlePrevBanner();
                      }
                    }}
                    className="absolute inset-0 flex h-full w-full items-center justify-center bg-slate-950"
                  >
                    <img
                      src={
                        optimizeCloudinaryUrl(
                          activeBanners[currentBannerIndex],
                          isDesktopHero ? 1600 : 768,
                          'auto:good'
                        ) || activeBanners[currentBannerIndex]
                      }
                      alt={`Cinesphere Banner ${currentBannerIndex + 1}`}
                      className="h-full w-full object-contain object-center"
                      loading="eager"
                      fetchPriority="high"
                    />
                    {/* No dark layer over the picture: the badge, arrows and dots have their own dark backgrounds */}
                  </m.div>
                </AnimatePresence>

                {/* One badge: the banner shows the branch's offers. The branch name is already in the header. */}
                <div className="pointer-events-none absolute left-4 top-3.5 z-20 hidden items-center gap-2 whitespace-nowrap rounded-full border border-sky-300/40 bg-[#06263a]/90 px-3 py-1.5 sm:left-5 sm:top-4 sm:flex">
                  <span className="h-2 w-2 rounded-full bg-sky-300" />
                  <span className="text-xs font-black uppercase tracking-wider text-sky-200">✨ ƯU ĐÃI CHI NHÁNH</span>
                </div>

                {/* Side arrows */}
                {activeBanners.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={handlePrevBanner}
                      aria-label="Banner trước"
                      className="absolute left-3 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:border-sky-300 hover:bg-black/85 sm:left-5 sm:flex sm:h-12 sm:w-12"
                    >
                      <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6" />
                    </button>

                    <button
                      type="button"
                      onClick={handleNextBanner}
                      aria-label="Banner tiếp theo"
                      className="absolute right-3 top-1/2 z-30 hidden h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-black/60 text-white transition-colors hover:border-sky-300 hover:bg-black/85 sm:right-5 sm:flex sm:h-12 sm:w-12"
                    >
                      <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6" />
                    </button>
                  </>
                )}

                {/* Slide dots */}
                {activeBanners.length > 1 && (
                  <div className="pointer-events-auto absolute bottom-3 right-4 z-20 sm:bottom-4 sm:right-6">
                    <div className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-3 py-1.5">
                      {activeBanners.map((_, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSlideDirection(idx > currentBannerIndex ? 1 : -1);
                            setCurrentBannerIndex(idx);
                          }}
                          aria-label={`Chuyển đến banner ${idx + 1}`}
                          className={`h-1.5 cursor-pointer rounded-full transition-[width,background-color] duration-300 ${
                            idx === currentBannerIndex
                              ? 'w-5 bg-gradient-to-r from-cyan-400 to-blue-500'
                              : 'w-1.5 bg-white/30 hover:bg-white/60'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
          </div>
        )}

        {/* ==== HERO CONTENT: text and video, then the three features ==== */}
        <div className={cn(HOME_CONTAINER, 'relative z-10 pb-8 sm:pb-14', hasBanners ? HERO_TOP_UNDER_BANNER : HERO_TOP)}>
          <div
            className={cn(
              'grid items-center gap-8 lg:gap-10',
              heroMedia?.url && 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]'
            )}
          >
            {/* Left: brand, title, lead, actions */}
            <div className="flex max-w-[620px] flex-col gap-5">
              <p className="font-display text-sm font-bold tracking-[0.3em] text-sky-300">CINESPHERE</p>
              <h1 className="font-display text-[46px] font-bold leading-none tracking-[-0.03em] text-white sm:text-[64px] lg:text-[76px]">
                Huyễn cảnh không gian
              </h1>
              <p className="text-base leading-[1.65] text-[#B4C0D4] sm:text-lg">
                Từ một không gian nhỏ, mở ra cả thế giới vô biên. Mỗi suất chiếu là một hành trình nhập vai với độ phân
                giải 8K và âm thanh đa tầng bao quanh.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={cn(HOME_BUTTON_FILM, HERO_BUTTON_SIZE)}
                  onClick={() => scrollToElementId('promotions')}
                >
                  Đặt vé ngay
                </button>

                {hasVRPackages && (
                  <button
                    type="button"
                    className={cn(HERO_BUTTON_VR, HERO_BUTTON_SIZE)}
                    onClick={() => scrollToElementId('vr')}
                  >
                    Trải nghiệm VR
                  </button>
                )}

                {/* "Xem video 8K" only on phones, where the video picture on the right is left out. Next to the picture
                    it would open the same video twice. On phones it takes its own line, so the two buttons above keep
                    one line each */}
                {heroMedia?.url && (
                  <button
                    type="button"
                    className={cn(
                      'inline-flex h-[52px] basis-full cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-slate-100 transition-colors hover:text-white sm:hidden'
                    )}
                    onClick={() => setIsVideoModalOpen(true)}
                  >
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/30">
                      <Play className="ml-0.5 h-3 w-3 fill-white text-white" aria-hidden="true" />
                    </span>
                    Xem video 8K
                  </button>
                )}
              </div>
            </div>

            {/* Right: the hero video as a still picture that plays in the dialog on click (never autoplays). On
                phones it is left out: "Xem video 8K" just above opens the same video, and the films come a screen
                sooner */}
            {heroMedia?.url && (
              <button
                type="button"
                aria-label="Xem video 8K"
                onClick={() => setIsVideoModalOpen(true)}
                className="group relative hidden aspect-video w-full cursor-pointer items-center sm:flex justify-center overflow-hidden rounded-[24px] border border-sky-300/20 bg-[radial-gradient(circle_at_35%_35%,#38BDF8_0%,#1D4ED8_30%,#0B1030_70%)] shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
              >
                {heroVideoThumbnail && !isThumbnailBroken && (
                  <img
                    src={heroVideoThumbnail}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                    decoding="async"
                    onError={() => setIsThumbnailBroken(true)}
                  />
                )}
                <span className="absolute inset-0 bg-black/20 transition-colors group-hover:bg-black/10" />
                <span className="absolute left-3.5 top-3 rounded-md bg-black/55 px-2 py-1 text-[11px] font-bold tracking-[0.12em] text-white">
                  VIDEO
                </span>
                <span className="relative inline-flex h-[72px] w-[72px] items-center justify-center rounded-full border border-white/35 bg-white/[0.12] transition-colors group-hover:bg-white/20">
                  <Play className="ml-1 h-6 w-6 fill-white text-white" aria-hidden="true" />
                </span>
              </button>
            )}
          </div>

          {/* The three features: one strip of joined cells, the 1 px gaps draw the lines. All their text stays on
              phones too, in tighter cells, so the films come sooner */}
          <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-px overflow-hidden rounded-[20px] border border-white/[0.08] bg-white/[0.08] sm:mt-14 lg:mt-16">
            {HERO_FEATURES.map(({ title, desc }) => (
              <div key={title} className="bg-[#111C40]/90 px-4 py-3 sm:px-[22px] sm:py-5">
                <p className="text-[15px] font-bold text-white sm:text-base">{title}</p>
                <p className="mt-0.5 text-[13px] text-slate-400 sm:mt-1 sm:text-sm">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Video Preview Dialog: the shared navy dialog, the video in a black 16:9 box under the title; the title keeps
          room on the right for the close button. A darker backdrop (black/90) than other dialogs, like a cinema */}
      {heroMedia?.url && (
        <Dialog open={isVideoModalOpen} onOpenChange={setIsVideoModalOpen}>
          <DialogContent overlayClassName="bg-black/90" className="w-[calc(100%-1.5rem)] max-w-4xl gap-0 p-4 sm:p-6">
            <DialogHeader className="pr-12 text-left">
              <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl">
                <Play className="h-4 w-4 shrink-0 fill-cyan-300 text-cyan-300" aria-hidden="true" /> Video giới thiệu Cinesphere 8K
              </DialogTitle>
              <DialogDescription>Không gian điện ảnh siêu thực & thế giới thực tế ảo nhập vai</DialogDescription>
            </DialogHeader>
            <div className="mt-4 aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black">
              <video src={heroVideoSrc} controls autoPlay className="h-full w-full object-contain" />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </LazyMotion>
  );
}
