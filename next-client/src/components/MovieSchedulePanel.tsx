'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Clock, Calendar, Loader2 } from 'lucide-react';
import { getPublicSchedule, type PublicShowtime } from '@/lib/api/schedule';

// The parts of the day; each label has its own colour, the rest of the panel stays navy (design "Mẫu 1")
const HOUR_GROUPS = [
  { label: 'Buổi Sáng', icon: '🌅', startHour: 0, endHour: 12, labelClass: 'text-amber-300' },
  { label: 'Buổi Trưa', icon: '☀️', startHour: 12, endHour: 14, labelClass: 'text-yellow-300' },
  { label: 'Buổi Chiều', icon: '🌤️', startHour: 14, endHour: 18, labelClass: 'text-cyan-300' },
  { label: 'Buổi Tối', icon: '🌙', startHour: 18, endHour: 24, labelClass: 'text-purple-300' }
];

// ==== TIME CHIP LOOKS (as the home schedule section) ====
/** A showtime that has ended: faint and struck through */
const TIME_PAST = 'border border-white/[0.05] text-slate-500 line-through';
/** The showtime playing now: cyan to blue, filled */
const TIME_LIVE = 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white';
/** A showtime still to come: quiet */
const TIME_NEXT = 'border border-white/[0.12] bg-white/[0.03] text-slate-200';

// ==== MOVIE COLOURS ====
/** The colour dot of each film (picked by movie id % length, so films with ids next to each other sit next to each
 * other here): bright 300/400 shades that read on navy, one blue only (cyan), ordered so neighbouring colours are far
 * apart in hue */
const MOVIE_DOT_PALETTE = [
  'bg-cyan-300',
  'bg-orange-400',
  'bg-violet-400',
  'bg-lime-400',
  'bg-pink-400',
  'bg-emerald-400',
  'bg-red-400',
  'bg-yellow-300'
];

/** The colour dot of a movie (legend and rows) */
function dotClassForMovie(movieId: number) {
  return MOVIE_DOT_PALETTE[Math.abs(movieId) % MOVIE_DOT_PALETTE.length];
}

function nowInVietnam(): string {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh'
  });
}

interface MovieSchedulePanelProps {
  isOpen: boolean;
  onClose: () => void;
  branchId?: number | null;
  branchName?: string | null;
}

export default function MovieSchedulePanel({ isOpen, onClose, branchId, branchName }: MovieSchedulePanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<PublicShowtime[]>([]);
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [closesAt, setClosesAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [now, setNow] = useState(nowInVietnam);

  useEffect(() => {
    if (!isOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // Escape closes it, as every other dialog of the site
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setInterval(() => setNow(nowInVietnam()), 30000);
    setNow(nowInVietnam());
    return () => window.clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const data = await getPublicSchedule(branchId ?? undefined);
        if (cancelled) return;
        setItems(data.items);
        setOpensAt(data.opens_at);
        setClosesAt(data.closes_at);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, branchId]);

  const legend = useMemo(() => {
    const map = new Map<number, string>();
    for (const slot of items) {
      if (!map.has(slot.movie_id)) map.set(slot.movie_id, slot.movie_title);
    }
    return Array.from(map, ([id, title]) => ({ id, title }));
  }, [items]);

  const nextSlotId = useMemo(() => {
    const upcoming = items.find((slot) => slot.start_time > now);
    return upcoming?.id ?? null;
  }, [items, now]);

  const featuredSlot = useMemo(
    () => items.find((slot) => now >= slot.start_time && now < slot.end_time) ?? items.find((slot) => slot.id === nextSlotId) ?? null,
    [items, now, nextSlotId]
  );
  const isFeaturedLive = featuredSlot ? now >= featuredSlot.start_time && now < featuredSlot.end_time : false;

  const getSlotsForGroup = (startHour: number, endHour: number) =>
    items.filter((slot) => {
      const hour = Number(slot.start_time.slice(0, 2));
      return hour >= startHour && hour < endHour;
    });

  // Drawn on <body> through a portal: the header that renders this panel has a backdrop blur, and a blurred parent
  // pins position: fixed children to itself instead of the screen (the panel would hang above the page, out of view).
  // This component is loaded in the browser only (dynamic, ssr: false), so document is always there.
  return createPortal(
    <>
      {/* Backdrop z-[9990] & click to close (no blur: light on weak phones) */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 z-[9990] bg-black/70 transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Drawer Panel: a sheet from the bottom on phones, a 420 px panel on the right from lg */}
      <div
        ref={panelRef}
        // A dialog for screen readers; closed, it is out of the tab order and out of reach (invisible, not only see-through)
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-panel-title"
        aria-hidden={!isOpen}
        className={`
          fixed z-[9995]
          bottom-0 left-0 right-0 h-[85dvh] max-h-[85dvh]
          lg:bottom-auto lg:top-0 lg:left-auto lg:right-0 lg:h-screen lg:w-[420px] lg:max-h-screen
          transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]
          ${
            isOpen
              ? 'translate-y-0 lg:translate-x-0 opacity-100'
              : 'invisible translate-y-full lg:translate-y-0 lg:translate-x-full opacity-0 pointer-events-none'
          }
        `}
      >
        <div className="flex h-full flex-col overflow-hidden rounded-t-[24px] border-t border-white/10 bg-[#0B1430] bg-[radial-gradient(70%_35%_at_90%_0%,rgba(59,130,246,0.16),transparent_70%)] shadow-[0_-12px_40px_rgba(0,0,0,0.6)] lg:rounded-none lg:border-l lg:border-t-0">
          {/* Header */}
          <div className="shrink-0 border-b border-white/10 px-5 pb-4 pt-3 lg:pt-6">
            {/* Mobile Touch Drag Indicator */}
            <div className="mb-3 flex justify-center lg:hidden">
              <div className="h-1.5 w-12 rounded-full bg-white/25" />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
                  <h2 id="schedule-panel-title" className="font-display text-xl font-bold tracking-[-0.01em] text-white">Lịch chiếu phim</h2>
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate-400">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {opensAt && closesAt ? (
                    <>
                      Giờ mở cửa:&nbsp;
                      <span className="font-semibold text-cyan-300">
                        {opensAt} – {closesAt}
                      </span>
                    </>
                  ) : (
                    <span>Lặp lại hàng ngày</span>
                  )}
                </p>
                {branchName && <p className="mt-0.5 text-[13px] font-medium text-slate-300">{branchName}</p>}
              </div>
              <button
                onClick={onClose}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-slate-200 transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                aria-label="Đóng"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Schedule Slots Body (Purely View-only) */}
          <div className="schedule-scroll flex-1 touch-pan-y space-y-5 overflow-y-auto overscroll-contain px-4 py-4 lg:px-5">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                Đang tải lịch chiếu...
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-16 text-center">
                <p className="text-base font-semibold text-white">Chưa có lịch chiếu</p>
                <p className="mt-1 text-sm text-slate-400">
                  {branchName ? `${branchName} chưa đăng lịch chiếu. Vui lòng xem lại sau.` : 'Vui lòng chọn chi nhánh.'}
                </p>
              </div>
            ) : (
              <>
                {/* The showtime playing now (or the next one), its start time written large like the home schedule */}
                {featuredSlot && (
                  <div className="rounded-[20px] border border-sky-300/[0.18] bg-[linear-gradient(160deg,#1B2D62,#121E42)] p-5">
                    <div
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isFeaturedLive ? 'text-emerald-400' : 'text-blue-300'
                      }`}
                    >
                      {isFeaturedLive ? '● Đang chiếu' : 'Suất tiếp theo'}
                    </div>
                    <div className="mt-1 font-display text-[56px] font-bold leading-none tracking-[-0.03em] text-cyan-300 tabular-nums">
                      {featuredSlot.start_time}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClassForMovie(featuredSlot.movie_id)}`} />
                      <span className="min-w-0 truncate font-display text-lg font-bold text-white">{featuredSlot.movie_title}</span>
                    </div>
                    <div className="mt-0.5 text-[13px] text-slate-400 tabular-nums">
                      {featuredSlot.start_time} – {featuredSlot.end_time}
                    </div>
                  </div>
                )}

                {/* Legend */}
                {legend.length > 0 && (
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {legend.map((movie) => (
                      <span key={movie.id} className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                        <span className={`h-2.5 w-2.5 flex-shrink-0 rounded-full ${dotClassForMovie(movie.id)}`} />
                        {movie.title}
                      </span>
                    ))}
                  </div>
                )}

                {HOUR_GROUPS.map((group) => {
                  const slots = getSlotsForGroup(group.startHour, group.endHour);
                  if (!slots.length) return null;
                  return (
                    <div key={group.label}>
                      <div className="mb-2 flex items-center gap-2 border-b border-white/[0.07] pb-2">
                        <span className="text-sm" aria-hidden="true">
                          {group.icon}
                        </span>
                        <span className={`text-xs font-bold uppercase tracking-[0.12em] ${group.labelClass}`}>{group.label}</span>
                        <span className="ml-auto text-xs font-semibold text-slate-400">{slots.length} suất</span>
                      </div>

                      <div className="space-y-1.5">
                        {slots.map((slot) => {
                          const isLive = now >= slot.start_time && now < slot.end_time;
                          const isNext = !isLive && slot.id === nextSlotId;
                          const isPast = slot.end_time < now;
                          return (
                            <div
                              key={slot.id}
                              className={`flex w-full items-center gap-3 rounded-xl px-2 py-1.5 ${
                                isLive ? 'bg-cyan-400/[0.07]' : ''
                              }`}
                            >
                              <span
                                className={`flex h-9 w-[64px] shrink-0 items-center justify-center rounded-[10px] text-sm font-semibold tabular-nums ${
                                  isPast ? TIME_PAST : isLive ? TIME_LIVE : TIME_NEXT
                                }`}
                              >
                                {slot.start_time}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className={`h-2 w-2 shrink-0 rounded-full ${dotClassForMovie(slot.movie_id)}`} />
                                  <span
                                    className={`truncate text-sm font-semibold ${isPast ? 'text-slate-500' : 'text-slate-100'}`}
                                  >
                                    {slot.movie_title}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-2">
                                  <span className="text-xs leading-none text-slate-400 tabular-nums">
                                    {slot.start_time} – {slot.end_time}
                                  </span>
                                  {isLive && (
                                    <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-400">
                                      Đang chiếu
                                    </span>
                                  )}
                                  {isNext && (
                                    <span className="text-[10px] font-bold uppercase tracking-wide text-blue-300">
                                      Suất tiếp theo
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
            <div className="h-4" />
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
