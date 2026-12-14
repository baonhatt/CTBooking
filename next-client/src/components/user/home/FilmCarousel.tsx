'use client';

import { useMemo, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Film as FilmIcon, Clock, Star, Ticket, CalendarDays } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { getMovieById, getActiveMoviesToday } from '@/lib/api/movies';
import { getPublicSchedule, type PublicShowtime } from '@/lib/api/schedule';
import { useBranch } from '@/hooks/useBranch';
import { goToPackageSection } from '@/lib/package-choice';
import { optimizeCloudinaryUrl, generateCloudinarySrcSet, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDurationMinutes } from '@shared/duration';
import { movieStore } from '@/store/movieStore';
import { HOME_BUTTON_FILM, HOME_CARD_FLAT, HOME_CONTAINER, HOME_BAND_DEEP, HOME_EYEBROW, HOME_GLOW_FILMS, HOME_LEAD, HOME_SECTION_Y, HOME_TITLE, displayName } from '@/components/user/ui-kit';

// ==== FILM LIST LAYOUT ====
// Phones (below sm): one row of 150 px cards that scrolls sideways and snaps to a card; it runs to the right edge of the
// screen so the next card peeks in. From sm: a grid (3, 4, then 6 columns from lg); more films wrap to the next row.
// (The 4 px of padding on the phone row leave room for the keyboard focus ring, which the scroll box would cut off.)
const FILM_LIST =
  'mt-6 -ml-1 -mr-4 flex snap-x snap-mandatory scroll-pl-1 gap-3 overflow-x-auto pb-2 pl-1 pr-4 pt-1 scrollbar-hide ' +
  'sm:mx-0 sm:mt-7 sm:grid sm:grid-cols-3 sm:gap-[18px] sm:overflow-visible sm:p-0 md:grid-cols-4 lg:grid-cols-6';
/** One place in the list: a fixed 150 px on phones, a grid cell from sm */
const FILM_ITEM = 'w-[150px] flex-none snap-start sm:w-auto';

// ==== FILM POPUP LOOK ====
/** A small heading inside the popup ("Mô tả", the times) */
const POPUP_HEADING = 'text-xs font-bold uppercase tracking-[0.12em] text-cyan-300';
/** The genre under the title: one cyan chip */
const POPUP_GENRE_CHIP =
  'inline-flex max-w-full rounded-full bg-cyan-400/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-cyan-300 ring-1 ring-inset ring-cyan-300/25';
/** A time of the film today, like the home schedule: ended = faint and struck through, playing = cyan, to come = quiet */
const POPUP_TIME = 'rounded-[10px] px-3 py-1.5 text-sm font-semibold tabular-nums';
const POPUP_TIME_PAST = 'border border-white/[0.05] text-slate-500 line-through';
const POPUP_TIME_LIVE = 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white';
const POPUP_TIME_NEXT = 'border border-white/[0.12] bg-white/[0.03] text-slate-200';

/** The time now in Vietnam as "HH:MM", to compare with the showtimes (same as the home schedule section) */
function nowInVietnam(): string {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh'
  });
}

interface FilmCarouselProps {
  initialFilms?: any[];
  initialBranchId?: number;
  onSelectFilm?: () => void;
}

// The poster of one film. When its picture is missing or does not load, a plain panel with an icon takes its place,
// so the card never shows a broken-image mark
// sizes: how wide it shows (the cards by default; the popup passes its own, larger one)
function FilmPoster({
  film,
  isFirst,
  sizes = '(max-width: 639px) 150px, (max-width: 1023px) 34vw, 210px'
}: {
  film: any;
  isFirst: boolean;
  sizes?: string;
}) {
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
      sizes={sizes}
      alt={film.title}
      width={200}
      height={300}
      loading={isFirst ? 'eager' : 'lazy'}
      fetchPriority={isFirst ? 'high' : 'low'}
      decoding="async"
      onError={() => setHasFailed(true)}
      className="absolute inset-0 h-full w-full object-cover"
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
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[13px] font-semibold text-slate-200">
      <Icon className={cn('h-3.5 w-3.5', icon === 'star' ? 'fill-amber-400 text-amber-400' : 'text-cyan-300')} aria-hidden="true" />
      {text}
    </span>
  );
}

/** Card-shaped placeholders while the films load, the same size as the cards (no jump when they arrive) */
function FilmCardSkeletons() {
  return (
    <div className={cn(FILM_LIST, 'overflow-hidden')} aria-busy="true" aria-label="Đang tải danh sách phim">
      {[0, 1, 2, 3, 4, 5].map((slot) => (
        <div key={slot} className={cn(FILM_ITEM, 'flex flex-col gap-2.5')}>
          <div className="aspect-[2/3] w-full animate-pulse rounded-[18px] bg-white/[0.06]" />
          <div className="space-y-2">
            <div className="h-3 w-16 animate-pulse rounded bg-white/10" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-white/10" />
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
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  // The film details could not be loaded: the popup shows a retry instead of spinning forever
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [storeUpdateTrigger, setStoreUpdateTrigger] = useState(0);

  // (The popup's phone / PC layout is plain CSS breakpoints, so no width check in script is needed)
  useEffect(() => {
    setMounted(true);
  }, []);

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

  // The film's times today, read from the day's schedule only when the header or the schedule section already loaded
  // it (same query key and cache; enabled: false, so the popup never asks the server for it). None known: no times shown.
  const { data: cachedSchedule } = useQuery({
    queryKey: ['publicSchedule', selectedBranch?.id],
    queryFn: () => getPublicSchedule(selectedBranch?.id),
    enabled: false
  });
  const selectedShowtimes: PublicShowtime[] = movieDetails
    ? (cachedSchedule?.items || [])
        .filter((slot) => slot.movie_id === movieDetails.id)
        .sort((a, b) => a.start_time.localeCompare(b.start_time))
    : [];
  const timeNow = selectedShowtimes.length > 0 ? nowInVietnam() : '';

  // "Đặt vé ngay" in the film popup: the visitor has not chosen a package yet (a film is in several packages: 1 person,
  // groups, combos), so the button takes them to the package section to choose one, instead of picking one for them.
  const handleBookTicket = () => {
    setIsModalOpen(false);

    // After the popup has closed (its scroll lock is released), go to the packages; the film is remembered for the order
    const movieId = movieDetails?.id;
    setTimeout(() => goToPackageSection((url) => router.push(url), movieId), 100);
  };

  return (
    <section id="films" className={cn(HOME_SECTION_Y, HOME_BAND_DEEP, HOME_GLOW_FILMS)}>
      <div className={HOME_CONTAINER}>
        <p className={cn(HOME_EYEBROW, 'text-cyan-300')}>Thư Viện Phim Chiếu Rạp</p>
        <h2 className={HOME_TITLE}>
          Thư viện phim <span className="text-cyan-300">hologram 8K</span>
        </h2>
        <p className={HOME_LEAD}>
          Lướt để xem các phim đang chiếu. Chọn một phim để xem chi tiết, rồi bấm &quot;Đặt vé ngay&quot; để chọn gói vé.
        </p>

        {showSkeletons ? (
          <FilmCardSkeletons />
        ) : films.length > 0 ? (
          <ul className={FILM_LIST} aria-label="Phim đang chiếu">
            {films.map((film, index) => (
              <li key={film.id} className={FILM_ITEM}>
                {/* The whole card opens the film's details. Poster 2:3 with "Mở chi tiết" on it; under it the genre
                    (a film without one shows none, the line keeps its height) and the title */}
                <button
                  type="button"
                  onClick={() => handleOpen(film)}
                  className="group flex w-full flex-col gap-2.5 rounded-[18px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-[18px] bg-slate-950 ring-1 ring-white/[0.08] transition-shadow group-hover:ring-2 group-hover:ring-cyan-400/60">
                    <FilmPoster film={film} isFirst={index === 0} />
                    <span className="absolute bottom-2.5 left-2.5 rounded-full bg-black/60 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors group-hover:bg-cyan-500/90">
                      Mở chi tiết
                    </span>
                  </div>
                  <div>
                    <p
                      className="h-4 truncate text-[11px] font-bold uppercase leading-4 tracking-[0.12em] text-cyan-300"
                      aria-hidden={film.genre ? undefined : true}
                    >
                      {film.genre}
                    </p>
                    <h3 className="mt-1 line-clamp-2 text-base font-bold leading-snug text-slate-100 transition-colors group-hover:text-white sm:text-[17px]">
                      {displayName(film.title)}
                    </h3>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className={cn(HOME_CARD_FLAT, 'mt-7 flex w-full flex-col items-center px-6 py-14 text-center sm:py-20')}>
            <FilmIcon className="mb-4 h-10 w-10 text-cyan-400/70" aria-hidden="true" />
            <p className="mb-1.5 text-lg font-semibold text-white sm:text-xl">Chưa có phim đang chiếu</p>
            <p className="max-w-md text-sm leading-relaxed text-slate-400">
              Chi nhánh này hiện chưa có phim nào. Bạn có thể chọn chi nhánh khác hoặc quay lại sau.
            </p>
          </div>
        )}
      </div>

      {/* ==== FILM POPUP ====
          Navy dialog: poster left and the film's facts on the right from md; on phones a small poster on top (at most a
          third of the screen) so the title and facts show at once. The body scrolls, the "Đặt vé ngay" bar stays below. */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
          }}
          className="z-[9999] flex max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 md:max-h-[90dvh]"
        >
          {/* Loading or failed: the dialog still needs a title and a description for screen readers */}
          {!movieDetails && (
            <>
              <DialogTitle className="sr-only">Chi tiết phim</DialogTitle>
              <DialogDescription className="sr-only">Thông tin chi tiết về bộ phim</DialogDescription>
            </>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto p-5 pt-6 sm:p-7">
            {detailsFailed && !isLoadingDetails && !movieDetails ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <p className="mb-4 text-slate-300">Không tải được thông tin phim.</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (selectedMovieId) loadDetails(selectedMovieId);
                  }}
                >
                  Thử lại
                </Button>
              </div>
            ) : isLoadingDetails || !movieDetails ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-2 border-white/10 border-t-cyan-300"></div>
                <p className="text-slate-400">Đang tải thông tin phim...</p>
              </div>
            ) : (
              <div className="grid gap-5 md:grid-cols-[260px_minmax(0,1fr)] md:gap-7">
                {/* No picture: the same plain panel as the cards */}
                <div className="relative mx-auto aspect-[2/3] h-[min(32dvh,240px)] overflow-hidden rounded-2xl border border-white/10 bg-slate-950 md:sticky md:top-0 md:mx-0 md:h-auto md:w-full md:self-start">
                  <FilmPoster
                    film={{ poster: movieDetails.cover_image, title: movieDetails.title }}
                    isFirst
                    sizes="(max-width: 767px) 160px, 260px"
                  />
                </div>

                {/* Title, genre, facts, today's times and description: each shown only when it holds something */}
                <div className="min-w-0 space-y-5">
                  <div className="space-y-3 text-center md:pr-12 md:text-left">
                    <DialogTitle className="text-2xl leading-tight sm:text-[28px]">{displayName(movieDetails.title)}</DialogTitle>
                    {/* The genre as a chip; a film without a genre keeps a description for screen readers only */}
                    <DialogDescription className={cn(selectedGenre ? POPUP_GENRE_CHIP : 'sr-only')}>
                      {selectedGenre || 'Thông tin chi tiết về bộ phim'}
                    </DialogDescription>
                  </div>

                  {selectedFacts.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-2 md:justify-start">
                      {selectedFacts.map((fact) => (
                        <FactChip key={fact.key} icon={fact.icon} text={fact.text} />
                      ))}
                    </div>
                  )}

                  {selectedShowtimes.length > 0 && (
                    <div className="border-t border-white/10 pt-4">
                      <h3 className={POPUP_HEADING}>Giờ chiếu hôm nay</h3>
                      <ul className="mt-2.5 flex flex-wrap gap-2">
                        {selectedShowtimes.map((slot) => {
                          const isPast = slot.end_time < timeNow;
                          const isLive = timeNow >= slot.start_time && timeNow < slot.end_time;
                          return (
                            <li
                              key={slot.id}
                              title={isPast ? 'Suất đã kết thúc' : undefined}
                              className={cn(POPUP_TIME, isPast ? POPUP_TIME_PAST : isLive ? POPUP_TIME_LIVE : POPUP_TIME_NEXT)}
                            >
                              {slot.start_time}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {selectedDescription && (
                    <div className="border-t border-white/10 pt-4">
                      <h3 className={POPUP_HEADING}>Mô tả</h3>
                      <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-slate-300">{selectedDescription}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          {movieDetails && (
            <div className="flex shrink-0 border-t border-white/10 bg-cs-card-end px-5 py-4 sm:px-7 md:justify-end">
              <button type="button" onClick={handleBookTicket} className={cn(HOME_BUTTON_FILM, 'h-12 w-full md:w-auto md:px-7')}>
                <Ticket className="h-4 w-4" aria-hidden="true" />
                Đặt vé ngay
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
