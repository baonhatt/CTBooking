'use client';

import { Play, Pause } from 'lucide-react';
import { useState, useEffect, useRef, useMemo } from 'react';
import { optimizeCloudinaryVideoUrl, getCloudinaryThumbnail } from '@/lib/utils';
import { HOME_CONTAINER, HOME_EYEBROW, HOME_TITLE } from '@/components/user/ui-kit';

/*
 * The Cinesphere technology section (#technology): one big box with the intro on the left, the four reasons on the
 * right and the videos in a grid under both. A video shows its thumbnail until it is clicked, then plays in place;
 * only one video plays at a time and a video that leaves the screen pauses.
 *
 * In this file, in order: texts, video tile, section.
 */

// ==== TEXTS ====
const SECTION_ID = 'tech-section';
/** Fired when a video starts, so every other video on the page pauses */
const VIDEO_PLAY_EVENT = 'cinesphere-video-play';
/** Name of the main video for screen readers when the admin gave none (nothing is written on the tile then) */
const MAIN_VIDEO_TITLE = 'Cinesphere Technology Experience';
const VIDEOS_ID = 'technology-videos';

const REASONS = [
  {
    title: 'Đắm chìm không giới hạn',
    text: 'Màn hình đa diện bao quanh tái tạo những khung cảnh vĩ đại, từ vũ trụ bao la đến những thành phố tương lai.'
  },
  {
    title: 'Siêu định dạng 8K+',
    text: 'Thước phim CG siêu phân giải, chân thực đến khó tin, không cần đeo thiết bị hỗ trợ.'
  },
  {
    title: 'Xuyên không trong chớp mắt',
    text: 'Chỉ một cái chạm, bối cảnh thay đổi tức thì, từ rừng nguyên sinh đến những thiên hà xa xôi.'
  },
  {
    title: 'Thánh địa check-in nghệ thuật',
    text: 'Studio hoàn hảo để có những thước phim TikTok và bức ảnh nghệ thuật đậm phong cách riêng.'
  }
];

// ==== VIDEO TILE ====
type VideoTileProps = {
  /** Id sent with the play event (tech-section-main, tech-section-carousel-N) */
  playId: string;
  src: string;
  thumbnail: string;
  /** For screen readers and the picture's alt text */
  title: string;
  /** Text written on the tile: only a title the admin gave, never a made-up one ("Video giới thiệu số 1") */
  caption?: string;
  description?: string;
  isMain?: boolean;
  /** Size and place in the grid */
  className: string;
};

function VideoTile({ playId, src, thumbnail, title, caption, description, isMain = false, className }: VideoTileProps) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);

  // Another video started: pause this one
  useEffect(() => {
    const handleOtherPlay = (event: Event) => {
      const otherId = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!otherId || otherId === playId) return;
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
    };
    window.addEventListener(VIDEO_PLAY_EVENT, handleOtherPlay);
    return () => window.removeEventListener(VIDEO_PLAY_EVENT, handleOtherPlay);
  }, [playId]);

  // Scrolled off the screen: pause
  useEffect(() => {
    const tile = tileRef.current;
    if (!tile) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting && videoRef.current && !videoRef.current.paused) videoRef.current.pause();
        });
      },
      { threshold: 0 }
    );
    observer.observe(tile);
    return () => observer.disconnect();
  }, []);

  const announcePlay = () => {
    window.dispatchEvent(new CustomEvent(VIDEO_PLAY_EVENT, { detail: { id: playId } }));
  };

  const togglePlay = () => {
    if (!hasStarted) {
      // The video mounts with autoPlay only now, after the click
      setHasStarted(true);
      setIsPlaying(true);
      announcePlay();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
      announcePlay();
    } else {
      video.pause();
    }
  };

  const playSize = isMain ? 'h-[68px] w-[68px]' : 'h-11 w-11';
  const playIconSize = isMain ? 'h-6 w-6' : 'h-4 w-4';
  const playIcon = (
    <span
      className={`inline-flex items-center justify-center rounded-full border border-white/35 bg-black/35 transition-colors group-hover:bg-black/55 ${playSize}`}
    >
      <Play className={`${playIconSize} ml-0.5 text-white`} fill="white" aria-hidden="true" />
    </span>
  );

  return (
    <div
      ref={tileRef}
      className={`group relative overflow-hidden border border-sky-300/20 bg-[#18264F] ${
        isMain ? 'rounded-[20px]' : 'rounded-[14px]'
      } ${className}`}
    >
      {hasStarted ? (
        <div className="absolute inset-0 bg-black">
          {src ? (
            <video
              ref={videoRef}
              src={src}
              className="h-full w-full object-cover"
              playsInline
              preload={isMain ? 'auto' : 'metadata'}
              loop
              autoPlay
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => setIsBuffering(false)}
              onCanPlay={() => setIsBuffering(false)}
              onLoadedData={() => setIsBuffering(false)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-slate-900/40">
              <p className="font-medium italic text-slate-300">Sẽ sớm cập nhật</p>
            </div>
          )}
          {isBuffering && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50">
              <div className="h-12 w-12 animate-spin rounded-full border-4 border-cyan-500/20 border-t-cyan-500" />
            </div>
          )}
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="absolute inset-0 z-20 flex items-center justify-center"
          >
            {!isPlaying && playIcon}
            {isMain && isPlaying && !isBuffering && (
              <span className="absolute right-4 top-4 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/60">
                <Pause className="h-5 w-5 text-white" aria-hidden="true" />
              </span>
            )}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={`Phát video: ${title}`}
          className="absolute inset-0 flex h-full w-full items-center justify-center"
        >
          <img
            src={thumbnail || '/placeholder-video.jpg'}
            alt={title}
            className="absolute inset-0 h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
            loading="lazy"
          />
          <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
          <span className="relative">{playIcon}</span>
          {isMain && (
            <span className="absolute left-3.5 top-3 rounded-md bg-black/45 px-2 py-1 text-[11px] font-bold tracking-[0.12em] text-white">
              VIDEO
            </span>
          )}
        </button>
      )}
      {!(hasStarted && isPlaying) && (caption || description) && (
        <div
          className={`pointer-events-none absolute bottom-0 left-0 right-0 z-30 text-left ${
            isMain ? 'px-3.5 pb-3' : 'px-2.5 pb-2'
          }`}
        >
          <p className={`line-clamp-1 text-white ${isMain ? 'text-[13px] font-bold sm:text-sm' : 'text-xs font-semibold'}`}>
            {caption}
          </p>
          {description && (
            <p className="mt-0.5 hidden text-xs text-slate-200 lg:line-clamp-1">{description}</p>
          )}
        </div>
      )}
    </div>
  );
}

// ==== SECTION ====
export default function TechnologyBanner({
  initialMainItem = null,
  initialListItems = []
}: {
  initialMainItem?: any;
  initialListItems?: any[];
}) {
  const mainVideoUrl: string | undefined = initialMainItem?.url;
  const mainVideo = useMemo(
    () => ({
      src: mainVideoUrl ? optimizeCloudinaryVideoUrl(mainVideoUrl, 720, 'auto:low') || '' : '',
      thumbnail: mainVideoUrl ? getCloudinaryThumbnail(mainVideoUrl, 720) || '' : ''
    }),
    [mainVideoUrl]
  );

  const listVideos = useMemo(() => {
    return initialListItems.map((item: any, itemIndex: number) => {
      const src = optimizeCloudinaryVideoUrl(item.url as string, 480) || '';
      const rawThumbnail = getCloudinaryThumbnail(item.url as string, 300) || '';
      const isVideoThumbnail = /\.(mp4|webm|mov|ogg)$/i.test(rawThumbnail) || rawThumbnail.includes('/video/upload/');
      return {
        src,
        thumbnail: isVideoThumbnail
          ? getCloudinaryThumbnail(src || rawThumbnail, 360) || ''
          : rawThumbnail || getCloudinaryThumbnail(src, 360) || '',
        title: item.title || `Video giới thiệu số ${itemIndex + 1}`,
        caption: item.title || '',
        description: item.description || ''
      };
    });
  }, [initialListItems]);

  // Phone: the intro shows 3 lines until "Xem thêm" is pressed (a bigger screen always shows all of it)
  const [isIntroOpen, setIsIntroOpen] = useState(false);

  const hasMain = Boolean(initialMainItem);
  const listCount = listVideos.length;
  const hasVideos = hasMain || listCount > 0;

  // Grid by what there is: main 2x2 next to 3+ videos, main beside a column of 1-2 videos, main alone full width
  let gridClass = 'grid-cols-2 lg:grid-cols-4';
  let mainClass = 'col-span-2 aspect-video lg:row-span-2 lg:aspect-auto';
  if (hasMain && listCount === 0) {
    gridClass = 'grid-cols-1';
    mainClass = 'aspect-video lg:aspect-[21/9]';
  } else if (hasMain && listCount === 1) {
    gridClass = 'grid-cols-2 lg:grid-cols-[2fr_1fr]';
    mainClass = 'col-span-2 aspect-video lg:col-span-1';
  } else if (hasMain && listCount === 2) {
    gridClass = 'grid-cols-2 lg:grid-cols-[2fr_1fr]';
    mainClass = 'col-span-2 aspect-video lg:col-span-1 lg:row-span-2 lg:aspect-auto';
  }

  return (
    <section id="technology" className={`${HOME_CONTAINER} py-12 sm:py-20`}>
      <div
        className="flex flex-wrap gap-9 rounded-[28px] border border-white/10 p-6 sm:p-14"
        style={{
          background: 'radial-gradient(60% 90% at 100% 0%, rgba(37,99,235,0.35), transparent 70%), #142250'
        }}
      >
        <div className="flex min-w-0 flex-[1_1_320px] flex-col items-start">
          <p className={`${HOME_EYEBROW} text-cyan-300`}>CINESPHERE EXPERIENCE</p>
          <h2 className={HOME_TITLE}>Chạm tới vô cực cùng vũ trụ đa chiều 8K</h2>
          <p
            className={`mt-4 text-[15px] leading-[1.7] text-[#A5B0C8] sm:line-clamp-none ${
              isIntroOpen ? '' : 'line-clamp-3'
            }`}
          >
            Chào mừng bạn đến với huyễn cảnh không gian, nơi những giới hạn về vật lý bị xóa nhòa để nhường chỗ cho
            những trải nghiệm thị giác đỉnh cao. Không đơn thuần là một phòng chiếu phim, đây là &quot;cánh cửa thần
            kỳ&quot; đưa bạn bước vào những chiều không gian mà thực tại chưa bao giờ chạm tới.
          </p>
          {!isIntroOpen && (
            <button
              type="button"
              onClick={() => setIsIntroOpen(true)}
              className="mt-1 min-h-[44px] text-[15px] font-semibold text-cyan-300 hover:text-cyan-200 sm:hidden"
            >
              Xem thêm →
            </button>
          )}
          {hasVideos && (
            <a
              href={`#${VIDEOS_ID}`}
              className="mt-4 inline-flex min-h-[48px] items-center rounded-xl bg-[#E6ECF5] px-[22px] text-[15px] font-bold text-[#060A18] transition-colors hover:bg-white"
            >
              Khám phá không gian Cinesphere
            </a>
          )}
        </div>

        <div className="min-w-0 flex-[1_1_420px]">
          <h3 className="mb-3.5 text-lg font-bold text-white">Vì sao bạn không thể bỏ lỡ?</h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5 sm:gap-3.5">
            {REASONS.map((reason, reasonIndex) => (
              <li
                key={reason.title}
                className="flex gap-3 rounded-[18px] border border-white/[0.07] bg-white/[0.04] px-3.5 py-3 sm:block sm:p-[18px]"
              >
                {/* Phones: the number on the left of a tight row; from sm: the number on top of a card. Same text */}
                <p className="w-6 shrink-0 font-display text-sm font-bold leading-6 text-cyan-300 sm:w-auto sm:leading-normal">
                  {String(reasonIndex + 1).padStart(2, '0')}
                </p>
                <div className="min-w-0">
                  <p className="text-[15px] font-bold leading-6 text-white sm:mt-1.5 sm:text-base sm:leading-snug">
                    {reason.title}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-[1.55] text-slate-400 sm:mt-1.5 sm:leading-[1.6]">{reason.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div id={VIDEOS_ID} className="min-w-0 flex-[1_1_100%] scroll-mt-24">
          {hasVideos ? (
            <div className={`grid gap-3 ${gridClass}`}>
              {hasMain && (
                <VideoTile
                  playId={`${SECTION_ID}-main`}
                  src={mainVideo.src}
                  thumbnail={mainVideo.thumbnail}
                  title={initialMainItem?.title || MAIN_VIDEO_TITLE}
                  caption={initialMainItem?.title || ''}
                  isMain
                  className={mainClass}
                />
              )}
              {listVideos.map((video, videoIndex) => (
                <VideoTile
                  key={`${video.src}-${videoIndex}`}
                  playId={`${SECTION_ID}-carousel-${videoIndex}`}
                  src={video.src}
                  thumbnail={video.thumbnail}
                  title={video.title}
                  caption={video.caption}
                  description={video.description}
                  className="aspect-video"
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/5 py-16">
              <p className="italic text-slate-300">Thư viện video đang được cập nhật</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
