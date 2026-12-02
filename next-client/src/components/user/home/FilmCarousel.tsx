'use client';

import { useMemo, useState, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Film as FilmIcon, Play, Clock, Star, Ticket, CalendarDays } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { getMovieById, getActiveMoviesToday } from '@/lib/api/movies';
import { useBranch } from '@/hooks/useBranch';
import { goToPackageSection } from '@/lib/package-choice';
import { optimizeCloudinaryUrl, generateCloudinarySrcSet, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDurationMinutes } from '@shared/duration';
import { movieStore } from '@/store/movieStore';
import useEmblaCarousel from 'embla-carousel-react';
import type { EmblaCarouselType } from 'embla-carousel';

interface FilmCarouselProps {
  initialFilms?: any[];
  initialBranchId?: number;
  onSelectFilm?: () => void;
}

// The poster of one film. When its picture is missing or does not load, a plain panel with an icon takes its place,
// so the card never shows a broken-image mark
function FilmPoster({ film, isFirst }: { film: any; isFirst: boolean }) {
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed || !film.poster) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950">
        <FilmIcon className="h-14 w-14 text-slate-600" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={optimizeCloudinaryUrl(film.poster, 400)}
      srcSet={generateCloudinarySrcSet(film.poster, [300, 400, 600])}
      sizes="(max-width: 768px) 280px, 400px"
      alt={film.title}
      width={280}
      height={498}
      loading={isFirst ? 'eager' : 'lazy'}
      fetchPriority={isFirst ? 'high' : 'low'}
      decoding="async"
      onError={() => setHasFailed(true)}
      className="absolute object-cover inset-0 w-full h-full transition-transform duration-500 group-hover:scale-105"
    />
  );
}

// Genres come as an array (list and detail API) or, from older rows, as a JSON text. Card and popup both use this,
// so they always show the same thing. A film without a genre gives '' and shows no genre at all (never a stand-in label
// that reads like a genre).
function formatGenres(value: unknown): string {
  let genres: unknown = value;
  if (typeof value === 'string') {
    try {
      genres = JSON.parse(value);
    } catch {
      genres = value.trim() ? [value.trim()] : [];
    }
  }
  if (!Array.isArray(genres)) return '';
  const names = genres
    .map((genre: any) => (typeof genre === 'string' ? genre : genre?.name))
    .filter((name: unknown): name is string => typeof name === 'string' && name.trim() !== '');
  return names.join(' • ');
}

// ==== FILM DETAILS SHOWN ONLY WHEN THEY HOLD SOMETHING ====
// An empty field is left out (no stand-in text, never a 0).

/** The rating as "9.8", or null when there is none (missing, 0 or not a number) */
function ratingText(value: unknown): string | null {
  const rating = Number(value);
  return Number.isFinite(rating) && rating > 0 ? rating.toFixed(1) : null;
}

/** The running time as text, or null when there is none */
function durationText(value: unknown): string | null {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes > 0 ? formatDurationMinutes(minutes) : null;
}

/** The release date as dd/mm/yyyy (Vietnam time), or null when missing or not a date */
function releaseDateText(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
}

/** The small facts of the popup (rating, running time, release date), only those that are set */
function filmFacts(movie: any): Array<{ key: string; icon: 'star' | 'clock' | 'calendar'; text: string }> {
  const facts: Array<{ key: string; icon: 'star' | 'clock' | 'calendar'; text: string }> = [];
  const rating = ratingText(movie?.rating);
  const duration = durationText(movie?.duration_min);
  const release = releaseDateText(movie?.release_date);
  if (rating) facts.push({ key: 'rating', icon: 'star', text: `${rating} / 10` });
  if (duration) facts.push({ key: 'duration', icon: 'clock', text: duration });
  if (release) facts.push({ key: 'release', icon: 'calendar', text: `Khởi chiếu ${release}` });
  return facts;
}

/** One fact as a small chip */
function FactChip({ icon, text }: { icon: 'star' | 'clock' | 'calendar'; text: string }) {
  const Icon = icon === 'star' ? Star : icon === 'clock' ? Clock : CalendarDays;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-white sm:text-sm">
      <Icon className={cn('h-3.5 w-3.5 sm:h-4 sm:w-4', icon === 'star' ? 'fill-yellow-400 text-yellow-400' : 'text-cyan-400')} />
      {text}
    </span>
  );
}

/** Card-shaped placeholders while the films load, the same size as the cards (no jump when they arrive) */
function FilmCardSkeletons() {
  return (
    <div className="flex gap-4 overflow-hidden pb-4 sm:gap-6" aria-busy="true" aria-label="Đang tải danh sách phim">
      {[0, 1, 2, 3, 4].map((slot) => (
        <div key={slot} className="w-[220px] shrink-0 overflow-hidden rounded-3xl border border-white/10 bg-slate-900/60 sm:w-[260px] md:w-[280px]">
          <div className="aspect-[9/16] w-full animate-pulse bg-white/[0.06]" />
          <div className="space-y-2 px-4 py-3">
            <div className="h-3 w-20 animate-pulse rounded bg-white/10" />
            <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function FilmCarousel({ initialFilms = [], initialBranchId, onSelectFilm }: FilmCarouselProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [selectedMovieId, setSelectedMovieId] = useState<number | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  // The film details could not be loaded: the popup shows a retry instead of spinning forever
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [storeUpdateTrigger, setStoreUpdateTrigger] = useState(0);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [lastTapTime, setLastTapTime] = useState(0);

  useEffect(() => {
    setMounted(true);
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Embla Carousel setup with optimized options for mobile
  const [emblaRef, emblaApi] = useEmblaCarousel(
    {
      align: 'start',
      dragFree: false,
      containScroll: 'trimSnaps',
      slidesToScroll: 1,
      breakpoints: {
        '(min-width: 768px)': { slidesToScroll: 2 }
      }
    },
    []
  );

  const { selectedBranch } = useBranch();
  const isInitialBranch = !selectedBranch?.id || selectedBranch?.id === initialBranchId;
  const { data: activeFilms = (isInitialBranch ? initialFilms : []), isPending: isLoadingFilms } = useQuery({
    queryKey: ['activeMovies', selectedBranch?.id],
    queryFn: () => getActiveMoviesToday(selectedBranch?.id),
    initialData: isInitialBranch ? initialFilms : undefined,
    enabled: mounted,
    staleTime: 60 * 1000
  });

  const films = useMemo(() => {
    return activeFilms
      .filter((m: any) => m.id != null && typeof m.id === 'number')
      .map((m: any) => ({
        id: m.id,
        title: m.title,
        genre: formatGenres(m.genres),
        // No poster: FilmPoster shows its own plain panel (never an unrelated stock photo)
        poster: m.cover_image || null
      }));
  }, [activeFilms]);
  // Before the first render in the browser, and while another branch's films load: card-shaped placeholders
  // (not "Không có phim", which is only for a branch that really has none)
  const showSkeletons = !mounted || (isLoadingFilms && films.length === 0);

  // Update scroll buttons state
  const onSelect = useCallback((emblaApi: EmblaCarouselType) => {
    if (!emblaApi) return;
    setCanScrollPrev(emblaApi.canScrollPrev());
    setCanScrollNext(emblaApi.canScrollNext());
  }, []);


  // Setup Embla event listeners
  useEffect(() => {
    if (!emblaApi) return;
    onSelect(emblaApi);
    emblaApi.on('reInit', onSelect);
    emblaApi.on('select', onSelect);

    return () => {
      emblaApi.off('select', onSelect);
    };
  }, [emblaApi, onSelect]);

  const scrollPrev = useCallback(() => {
    emblaApi?.scrollPrev();
  }, [emblaApi]);

  const scrollNext = useCallback(() => {
    emblaApi?.scrollNext();
  }, [emblaApi]);

  // Loads one film's details into the store; used on open and by "Thử lại" in the popup
  const loadDetails = async (movieId: number) => {
    setDetailsFailed(false);
    setIsLoadingDetails(true);
    try {
      const details = await getMovieById(movieId);
      if (details) {
        movieStore.setMovie(details);
        setStoreUpdateTrigger((prev) => prev + 1);
      } else {
        // No details came back: without them the popup has nothing to show, same as an error
        setDetailsFailed(true);
      }
    } catch (error) {
      console.error(`Failed to fetch details for movie ${movieId}:`, error);
      setDetailsFailed(true);
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const handleOpen = async (film: any) => {
    if (!film.id || typeof film.id !== 'number') {
      return;
    }
    onSelectFilm?.();
    setSelectedMovieId(film.id);
    setDetailsFailed(false);
    setIsModalOpen(true);

    const cachedMovie = movieStore.getMovie(film.id);
    if (!cachedMovie) {
      await loadDetails(film.id);
    } else {
      setStoreUpdateTrigger((prev) => prev + 1);
    }
  };

  const movieDetails = useMemo(() => {
    if (!selectedMovieId) return null;
    return movieStore.getMovie(selectedMovieId);
  }, [selectedMovieId, storeUpdateTrigger]);
  // What the popup shows, each empty when the film has none (then it is left out)
  const selectedGenre = movieDetails ? formatGenres(movieDetails.genres) : '';
  const selectedFacts = movieDetails ? filmFacts(movieDetails) : [];
  const selectedDescription = typeof movieDetails?.description === 'string' ? movieDetails.description.trim() : '';

  // "Đặt vé ngay" in the film popup: the visitor has not chosen a package yet (a film is in several packages: 1 person,
  // groups, combos), so the button takes them to the package section to choose one, instead of picking one for them.
  const handleBookTicket = () => {
    setIsModalOpen(false);

    // After the popup has closed (its scroll lock is released), go to the packages; the film is remembered for the order
    const movieId = movieDetails?.id;
    setTimeout(() => goToPackageSection((url) => router.push(url), movieId), 100);
  };

  return (
    <section
      id="films"
      className="relative py-14 sm:py-20 bg-gradient-to-b from-[#050915] via-[#070b1e] to-[#050915] overflow-hidden"
    >
      <div className="absolute inset-0 opacity-60 neon-noise pointer-events-none" />
      <div className="absolute -left-20 -top-10 w-[500px] h-[500px] rounded-full bg-[radial-gradient(circle,_rgba(6,182,212,0.18)_0%,_transparent_70%)] pointer-events-none" />
      <div className="absolute right-0 bottom-0 w-[550px] h-[550px] rounded-full bg-[radial-gradient(circle,_rgba(217,70,239,0.15)_0%,_transparent_70%)] pointer-events-none" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 mb-8 sm:mb-12">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold uppercase tracking-widest backdrop-blur-md shadow-[0_0_20px_rgba(6,182,212,0.2)]">
              <Ticket className="w-4 h-4 text-cyan-400" />
              <span>Thư Viện Phim Chiếu Rạp</span>
            </div>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight">
              Thư viện phim{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-teal-300 to-blue-400">
                hologram 8K
              </span>
            </h2>
            <p className="text-slate-300 text-sm sm:text-base max-w-2xl leading-relaxed">
              Lướt để xem các phim đang chiếu. Chọn một phim để xem chi tiết, rồi bấm &quot;Đặt vé ngay&quot; để chọn gói vé.
            </p>
          </div>
          <div className="hidden md:flex items-center gap-3 self-end md:self-auto">
            <Button
              variant="ghost"
              className="w-10 h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 text-white hover:border-cyan-400/50 hover:shadow-[0_0_15px_rgba(6,182,212,0.3)] disabled:opacity-30 transition-all flex items-center justify-center p-0"
              onClick={scrollPrev}
              disabled={!canScrollPrev}
              aria-label="Xem phim trước đó"
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <Button
              variant="ghost"
              className="w-10 h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 text-white hover:border-cyan-400/50 hover:shadow-[0_0_15px_rgba(6,182,212,0.3)] disabled:opacity-30 transition-all flex items-center justify-center p-0"
              onClick={scrollNext}
              disabled={!canScrollNext}
              aria-label="Xem phim tiếp theo"
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
        </div>

        {showSkeletons ? (
          <FilmCardSkeletons />
        ) : films.length > 0 ? (
          <div ref={emblaRef} className="overflow-hidden pb-4 w-full">
            {/* Every card has the same width (220 / 260 / 280 px) and the same height: poster box, one genre line that
                keeps its place when empty, and a two-line title box */}
            <div className="flex -ml-4 sm:-ml-6 touch-pan-y">
              {films.map((film, index) => (
                <motion.div
                  key={film.id}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "0px 0px 200px 0px" }}
                  transition={{ delay: Math.min(index, 4) * 0.04, duration: 0.3 }}
                  className="flex-[0_0_auto] w-[236px] pl-4 sm:w-[284px] sm:pl-6 md:w-[304px]"
                >
                  <motion.button
                    onMouseEnter={() => setHoveredIndex(index)}
                    onMouseLeave={() => setHoveredIndex((prev) => (prev === index ? null : prev))}
                    onTouchStart={() => {
                      setHoveredIndex(index);
                      setLastTapTime(Date.now());
                    }}
                    onClick={() => {
                      handleOpen(film);
                    }}
                    className="group relative w-full rounded-3xl overflow-hidden border border-white/10 bg-slate-900 backdrop-blur-lg shadow-[0_0_30px_rgba(59,130,246,0.2)] hover:shadow-[0_0_40px_rgba(236,72,153,0.25)] transition-all duration-300"
                  >
                    {/* Posters are tall (1:2); a 9:16 box trims only ~5% top and bottom, so the title printed low on
                        the poster stays visible (a fixed 320px height cut a quarter off each end) */}
                    <div className="relative aspect-[9/16] w-full overflow-hidden will-change-transform bg-slate-950">
                      <FilmPoster film={film} isFirst={index === 0} />
                      {/* The poster stays clean (most posters carry their own title); "Mở chi tiết" appears at the bottom on
                          hover, and always on a touch screen, which has no hover - there in the top corner, off the title */}
                      <div
                        className={`absolute inset-0 flex items-end justify-start p-4 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 transition-opacity duration-300 [@media(hover:none)]:items-start [@media(hover:none)]:justify-end [@media(hover:none)]:bg-gradient-to-b [@media(hover:none)]:from-black/40 [@media(hover:none)]:p-3 [@media(hover:none)]:opacity-100 ${
                          hoveredIndex === index ? 'opacity-100' : 'group-hover:opacity-100'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-sm text-white backdrop-blur-sm">
                          <Play className="h-4 w-4 text-cyan-300" />
                          Mở chi tiết
                        </span>
                      </div>
                    </div>
                    {/* Genre and title under the poster, readable whatever the poster looks like. A film without a
                        genre shows none; the line keeps its height so every card stays the same size */}
                    <div className="px-4 pb-4 pt-3 text-left">
                      <p
                        className="h-4 truncate text-[11px] font-semibold uppercase leading-4 tracking-[0.16em] text-cyan-300/90"
                        aria-hidden={film.genre ? undefined : true}
                      >
                        {film.genre}
                      </p>
                      <h3 className="mt-1.5 line-clamp-2 min-h-[2.75rem] text-base font-semibold leading-snug text-white sm:min-h-[3.1rem] sm:text-lg">
                        {film.title}
                      </h3>
                    </div>
                  </motion.button>
                </motion.div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex w-full flex-col items-center rounded-3xl border border-white/10 bg-white/[0.03] px-6 py-14 text-center backdrop-blur-sm sm:py-20">
            <FilmIcon className="mb-4 h-10 w-10 text-cyan-400/70" aria-hidden="true" />
            <p className="mb-1.5 text-lg font-semibold text-white sm:text-xl">Chưa có phim đang chiếu</p>
            <p className="max-w-md text-sm leading-relaxed text-slate-400">
              Chi nhánh này hiện chưa có phim nào. Bạn có thể chọn chi nhánh khác hoặc quay lại sau.
            </p>
          </div>
        )}
      </div>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
          }}
          className={cn("max-w-3xl flex z-[9999] flex-col bg-gradient-to-br from-[#0b1226] via-[#0e1b3d] to-[#050915] border border-cyan-500/30 text-white p-0 shadow-[0_0_50px_rgba(59,130,246,0.3)] overflow-hidden", isMobile ? "max-h-[92dvh] w-[95vw] rounded-xl" : "max-h-[90dvh]")}
        >
          <div className="overflow-y-auto scrollbar-neon flex-1 px-6 pt-6 pb-4">
            {/* Chỉ hiện header title trên desktop */}
            {!isMobile && (
              <DialogHeader className="mb-4">
                <DialogTitle
                  className={cn(
                    'text-3xl font-bold mb-2',
                    !movieDetails && 'sr-only',
                    movieDetails &&
                      'text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-blue-400 to-fuchsia-400'
                  )}
                >
                  {movieDetails?.title || 'Chi tiết phim'}
                </DialogTitle>
                {/* The genre line under the title; a film without a genre keeps a description for screen readers only */}
                <DialogDescription className={cn('text-gray-300 text-sm', !selectedGenre && 'sr-only')}>
                  {selectedGenre || 'Thông tin chi tiết về bộ phim'}
                </DialogDescription>
              </DialogHeader>
            )}
            {/* sr-only DialogTitle cho accessibility khi ở mobile */}
            {isMobile && (
              <>
                <DialogTitle className="sr-only">{movieDetails?.title || 'Chi tiết phim'}</DialogTitle>
                <DialogDescription className="sr-only">{selectedGenre || 'Thông tin chi tiết về bộ phim'}</DialogDescription>
              </>
            )}
            <div className={cn(isMobile ? 'px-0 pt-2 pb-6' : 'px-0 pt-6 pb-4')}>
              <div className={cn('grid gap-6', !isMobile && 'md:grid-cols-2')}>
                {detailsFailed && !isLoadingDetails && !movieDetails ? (
                  <div className="col-span-full flex items-center justify-center py-12">
                    <div className="text-center">
                      <p className="text-gray-300 mb-4">Không tải được thông tin phim.</p>
                      <Button
                        variant="outline"
                        className="border-cyan-500/40 bg-transparent text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
                        onClick={() => {
                          if (selectedMovieId) loadDetails(selectedMovieId);
                        }}
                      >
                        Thử lại
                      </Button>
                    </div>
                  </div>
                ) : isLoadingDetails || !movieDetails ? (
                  <div className="col-span-full flex items-center justify-center py-12">
                    <div className="text-center">
                      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-cyan-400 mx-auto mb-4"></div>
                      <p className="text-gray-400">Đang tải thông tin phim...</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      className={cn(
                        'relative rounded-xl overflow-hidden border border-cyan-500/30 shadow-[0_0_30px_rgba(59,130,246,0.2)]',
                        isMobile ? 'aspect-[2/3] mx-auto w-[46%]' : 'aspect-[2/3]'
                      )}
                    >
                      {/* No picture: the same plain panel as the cards */}
                      <FilmPoster film={{ poster: movieDetails.cover_image, title: movieDetails.title }} isFirst />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent pointer-events-none" />
                    </div>

                    {/* Title (mobile), genre, facts and description: each shown only when it holds something */}
                    <div className="space-y-4">
                      {isMobile && (
                        <div>
                          <h2 className="text-xl font-bold leading-snug text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-blue-400 to-fuchsia-400">
                            {movieDetails.title}
                          </h2>
                          {selectedGenre && <p className="mt-0.5 text-sm text-gray-400">{selectedGenre}</p>}
                        </div>
                      )}

                      {selectedFacts.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {selectedFacts.map((fact) => (
                            <FactChip key={fact.key} icon={fact.icon} text={fact.text} />
                          ))}
                        </div>
                      )}

                      {selectedDescription && (
                        <div className={cn(!isMobile && selectedFacts.length > 0 && 'border-t border-white/10 pt-4')}>
                          <h3 className="text-base font-semibold text-cyan-300 mb-2 flex items-center gap-2">
                            <span className="w-1 h-4 bg-gradient-to-b from-cyan-400 to-blue-500 rounded-full"></span>
                            Mô tả
                          </h3>
                          <p className="whitespace-pre-line text-gray-300 leading-relaxed text-sm">{selectedDescription}</p>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
          {movieDetails && (
            <div
              className={cn(
                'flex gap-3 border-t border-white/10 bg-gradient-to-br from-[#0b1226] via-[#0e1b3d] to-[#050915] shrink-0 z-10',
                isMobile ? 'p-4' : 'px-6 py-4 justify-end'
              )}
            >
              <Button
                onClick={handleBookTicket}
                className="bg-gradient-to-r from-cyan-400 via-blue-600 to-fuchsia-500 hover:from-fuchsia-500 hover:via-cyan-400 hover:to-blue-600 text-white font-semibold shadow-[0_0_30px_rgba(59,130,246,0.4)] hover:shadow-[0_0_40px_rgba(236,72,153,0.6)] transition-all duration-300 hover:scale-105 w-full md:w-auto h-12"
              >
                <Ticket className="h-4 w-4 mr-2" />
                Đặt vé ngay
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
