'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, ChevronRight, Film, Ticket } from 'lucide-react';
import { formatDurationMinutes } from '@shared/duration';
import { getPublicSchedule, type PublicShowtime } from '@/lib/api/schedule';
import { goToPackageSection } from '@/lib/package-choice';
import { useBranch } from '@/hooks/useBranch';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn, optimizeCloudinaryUrl } from '@/lib/utils';
import { HOME_BUTTON_FILM, HOME_CONTAINER, HOME_BAND_DEEP, HOME_EYEBROW, HOME_GLOW_SCHEDULE, HOME_SECTION_Y, HOME_TITLE } from '@/components/user/ui-kit';

// ==== SHOWTIME BUTTON LOOKS ====
/** A showtime that has ended: faint and struck through, not clickable */
const TIME_PAST = 'cursor-not-allowed border border-white/[0.05] bg-transparent text-slate-500 line-through';
/** The time the card shows now (playing / next, or the one the mouse is over): cyan to blue with a glow */
const TIME_NOW =
  'cursor-pointer bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow-[0_0_24px_rgba(6,182,212,0.45)]';
/** The time the visitor tapped: like TIME_NOW, plus a white ring so it reads as picked */
const TIME_PINNED = `${TIME_NOW} ring-2 ring-white/80 ring-offset-2 ring-offset-[#121E42]`;
/** The time playing right now while another one is shown in the card */
const TIME_LIVE = 'cursor-pointer border border-emerald-400/50 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20';
/** A time still to come */
const TIME_NEXT =
  'cursor-pointer border border-white/[0.12] bg-white/[0.03] text-slate-200 hover:bg-white/[0.08] hover:text-white';

function nowInVietnam(): string {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh'
  });
}

export default function MovieScheduleSection() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selectedBranch } = useBranch();
  const [now, setNow] = useState(nowInVietnam);
  // Branch and clock come from the browser, so the first render must match the server HTML; show them after mount
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(nowInVietnam()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Fetch Public Schedule. The header reads the same query and may already hold the answer when this section hydrates,
  // so until mounted the section always draws the loading box, exactly as the server did (no hydration mismatch).
  // Only a finished, empty answer after mount removes the section.
  const { data: scheduleData, isPending: isSchedulePending } = useQuery({
    queryKey: ['publicSchedule', selectedBranch?.id],
    queryFn: () => getPublicSchedule(selectedBranch?.id),
    staleTime: 60 * 1000
  });


  const isLoadingSchedule = !isMounted || isSchedulePending;
  const allItems: PublicShowtime[] = scheduleData?.items || [];
  const opensAt = scheduleData?.opens_at;
  const closesAt = scheduleData?.closes_at;

  function timeToMinutes(t: string): number {
    if (!t) return 0;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  }

  // Priority slot: đang chiếu → sắp chiếu gần nhất → suất cuối ngày (fallback)
  const prioritySlot = useMemo(() => {
    if (allItems.length === 0) return null;
    const sorted = [...allItems].sort((a, b) => a.start_time.localeCompare(b.start_time));
    const live = sorted.find((s) => now >= s.start_time && now < s.end_time);
    if (live) return live;
    const upcoming = sorted.find((s) => s.start_time > now);
    if (upcoming) return upcoming;
    return sorted[sorted.length - 1];
  }, [allItems, now]);

  const nextSlot = useMemo(() => {
    const sorted = [...allItems].sort((a, b) => a.start_time.localeCompare(b.start_time));
    return sorted.find((s) => s.start_time > now);
  }, [allItems, now]);

  // ── 3-MODE STATE ───────────────────────────────────────────────────────────
  // AUTO     : focusMode='auto'     → activeSlot = prioritySlot (đang/sắp chiếu)
  // PREVIEW  : hoveredSlotId set   → activeSlot = hovered slot (revert on leave)
  // SELECTED : focusMode='selected' → activeSlot = selectedSlotId (không auto-revert)
  // ---------------------------------------------------------------------------
  type FocusMode = 'auto' | 'selected';
  const [focusMode, setFocusMode] = useState<FocusMode>('auto');
  const [selectedSlotId, setSelectedSlotId] = useState<number | null>(null);
  const [hoveredSlotId, setHoveredSlotId] = useState<number | null>(null);

  // Derived: slot hiện tại đang được focus
  const activeSlot = useMemo(() => {
    // PREVIEW luôn được ưu tiên cao nhất (hover tạm)
    if (hoveredSlotId !== null) {
      const found = allItems.find((s) => s.id === hoveredSlotId);
      if (found) return found;
    }
    // SELECTED: user đã click chọn
    if (focusMode === 'selected' && selectedSlotId !== null) {
      const found = allItems.find((s) => s.id === selectedSlotId);
      if (found) return found;
    }
    // AUTO: luôn dùng priority slot
    return prioritySlot || allItems[0] || null;
  }, [allItems, hoveredSlotId, focusMode, selectedSlotId, prioritySlot]);

  // AUTO mode: khi prioritySlot thay đổi (now tick) → tự update nếu đang ở AUTO
  useEffect(() => {
    if (focusMode === 'auto' && prioritySlot) {
      setSelectedSlotId(null);
    }
  }, [prioritySlot, focusMode]);

  // Preload all movie covers into memory cache to eliminate any image loading flash/flicker
  useEffect(() => {
    if (!allItems || allItems.length === 0) return;
    const uniqueCovers = Array.from(new Set(allItems.map((s) => s.movie_cover_image).filter(Boolean)));
    uniqueCovers.forEach((cover) => {
      if (cover) {
        const img = new Image();
        img.src = optimizeCloudinaryUrl(cover, 300, 'auto:good') || cover;
      }
    });
  }, [allItems]);

  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);

  // PREVIEW: hover → set hoveredSlotId tạm thời (debounce nhẹ chống flicker)
  const handleSlotHover = (slotId: number) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => setHoveredSlotId(slotId), 60);
  };

  // PREVIEW end: mouse leave → clear hover → revert về AUTO hoặc SELECTED
  const handleSlotLeave = () => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setHoveredSlotId(null);
  };

  // SELECTED: click slot
  // - Nếu click lại slot đang selected → deselect, về AUTO
  // - Nếu click slot khác → chuyển SELECTED sang slot đó
  const handleSlotClick = (slotId: number) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    setHoveredSlotId(null);
    if (focusMode === 'selected' && selectedSlotId === slotId) {
      // Deselect → về AUTO
      setFocusMode('auto');
      setSelectedSlotId(null);
    } else {
      setFocusMode('selected');
      setSelectedSlotId(slotId);
    }
  };

  // Deselect về AUTO khi click bên ngoài section (reset)
  const handleSectionLeave = () => {
    if (focusMode === 'selected') return; // giữ nguyên khi đang SELECTED
    setHoveredSlotId(null);
  };

  useEffect(() => {
    return () => { if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current); };
  }, []);

  // "Đặt vé xem phim này": the ticket is not tied to the time, and the film is sold in several packages, so the
  // visitor goes to the package section to choose one; the film is remembered for the order (lib/package-choice.ts)
  const handleBookSlot = (slot: PublicShowtime) => {
    goToPackageSection((url) => router.push(url), slot.movie_id);
  };

  // A branch without showtimes has no schedule: the section is left out (the header hides its link the same way)
  if (!isLoadingSchedule && allItems.length === 0) return null;

  const isActiveSlotLive = activeSlot ? now >= activeSlot.start_time && now < activeSlot.end_time : false;

  return (
    <section id="schedule" className={cn(HOME_SECTION_Y, HOME_BAND_DEEP, HOME_GLOW_SCHEDULE)}>
      <div className={HOME_CONTAINER}>
        {/* Heading */}
        <div className={HOME_EYEBROW + ' text-cyan-300'}>Đồng Hồ Suất Chiếu Cinesphere</div>
        <h2 className={HOME_TITLE}>Lịch chiếu phim hàng ngày</h2>

        {isLoadingSchedule ? (
          <div className="mt-7 flex items-center justify-center gap-3 rounded-[24px] border border-white/[0.07] bg-[#121E42] py-16 text-sm text-slate-300 sm:py-20">
            <Clock className="h-5 w-5 animate-spin text-cyan-400 sm:h-6 sm:w-6" />
            <span>Đang tải lịch chiếu...</span>
          </div>
        ) : (
          <div className="mt-7 flex flex-wrap gap-4">
            {/* 1. NOW PLAYING CARD: branch, opening hours, the start time written large, the film of that time */}
            <div
              className={`flex min-w-0 flex-[1_1_320px] flex-col gap-[18px] rounded-[24px] border bg-[linear-gradient(160deg,#1B2D62,#121E42)] p-6 transition-colors ${
                focusMode === 'selected' ? 'border-cyan-300/50' : 'border-sky-300/[0.18]'
              }`}
            >
              <div>
                <div className="text-[15px] font-bold text-white">{(isMounted && selectedBranch?.name) || 'Cinesphere'}</div>
                <div className="mt-1 text-[13px] text-slate-400">
                  {opensAt && closesAt ? `Mở cửa: ${opensAt} – ${closesAt}` : 'Mở cửa hàng ngày'}
                </div>
              </div>

              {activeSlot ? (
                <>
                  <div className="font-display text-[64px] font-bold leading-none tracking-[-0.03em] text-cyan-300 tabular-nums sm:text-[104px]">
                    {activeSlot.start_time}
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="relative h-[112px] w-[84px] flex-none overflow-hidden rounded-[14px] border border-white/10 bg-slate-950">
                      {activeSlot.movie_cover_image ? (
                        <img
                          key={activeSlot.movie_id}
                          src={
                            optimizeCloudinaryUrl(activeSlot.movie_cover_image, 300, 'auto:good') ||
                            activeSlot.movie_cover_image
                          }
                          alt={activeSlot.movie_title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 text-slate-400">
                          <Film className="mb-1 h-6 w-6" />
                          <span className="text-[10px]">Cinesphere</span>
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="font-display text-[15px] font-bold text-white tabular-nums">
                        {activeSlot.start_time} – {activeSlot.end_time}
                      </div>
                      {isActiveSlotLive ? (
                        <div className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                          ● Đang chiếu
                        </div>
                      ) : activeSlot.id === nextSlot?.id ? (
                        <div className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-300">
                          Suất tiếp theo
                        </div>
                      ) : (
                        <div className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                          Sắp chiếu
                        </div>
                      )}
                      <h3 className="mt-1 line-clamp-2 break-words font-display text-[28px] font-bold leading-[1.15] text-white">
                        {activeSlot.movie_title}
                      </h3>
                      <div className="mt-1 text-[13px] text-slate-400">
                        {formatDurationMinutes(activeSlot.movie_duration_min) || '--'} • 8K / Âm vòm
                      </div>
                    </div>
                  </div>

                  {/* Book button (only when a time is picked): books this film, the ticket is not tied to the time */}
                  {focusMode === 'selected' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleBookSlot(activeSlot)}
                        className={HOME_BUTTON_FILM + ' text-sm'}
                      >
                        <Ticket className="h-4 w-4" />
                        Đặt vé xem phim này
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setFocusMode('auto'); setSelectedSlotId(null); }}
                        className="min-h-[44px] cursor-pointer px-2 text-sm text-slate-300 underline underline-offset-2 transition-colors hover:text-white"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* 2. TIMES CARD: every showtime of the day; tap one to see which film plays then */}
            <div className="flex min-w-0 flex-[2_1_520px] flex-col gap-3 rounded-[24px] border border-white/10 bg-[#121E42] p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-bold text-white">Tất cả các suất chiếu:</span>
                <span className="text-[13px] font-semibold text-cyan-300">{allItems.length} suất chiếu</span>
              </div>
              {/* A ticket is good for any showtime of the day: the times show what plays when, they do not reserve a time */}
              <p className="text-[13px] leading-[1.6] text-slate-400">
                Chạm một giờ chiếu để biết phim nào chiếu lúc đó. Vé không ghi giờ chiếu: bạn vào xem suất nào cũng được, không cần chọn giờ trước.
              </p>

              <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                {allItems.map((slot) => {
                  const isActiveDisplay = activeSlot?.id === slot.id;
                  const isPinned = focusMode === 'selected' && selectedSlotId === slot.id;
                  const isLive = now >= slot.start_time && now < slot.end_time;
                  const isPast = slot.end_time < now;

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => !isPast && handleSlotClick(slot.id)}
                      onMouseEnter={() => !isPast && handleSlotHover(slot.id)}
                      onMouseLeave={handleSlotLeave}
                      disabled={isPast}
                      aria-pressed={isPast ? undefined : isPinned}
                      title={isPast ? 'Suất đã kết thúc' : undefined}
                      className={`h-11 w-full rounded-[10px] text-center text-sm font-semibold tabular-nums transition-colors ${
                        isPast
                          ? TIME_PAST
                          : isPinned
                            ? TIME_PINNED
                            : isActiveDisplay
                              ? TIME_NOW
                              : isLive
                                ? TIME_LIVE
                                : TIME_NEXT
                      }`}
                    >
                      {slot.start_time}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
