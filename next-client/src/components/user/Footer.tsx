'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { MapPin, Phone, Mail, Facebook, Building2, Navigation, ChevronDown } from 'lucide-react';
import { useBranch } from '@/hooks/useBranch';
import { branchHotline, telHref } from '@/lib/branch-hotline';
import { cn, getVNYear } from '@/lib/utils';
import { HOME_CONTAINER, HOME_EYEBROW } from '@/components/user/ui-kit';

/*
 * The footer, on the deep band of the "Mẫu 1" design (ui-kit.ts): brand, contact, cinema location and company details
 * as four columns on a PC, stacked on a phone. No blurred glows or entrance animations: the content shows even before
 * the page's script runs, and costs nothing on weak phones.
 */

// ==== LOCAL CLASSES (only the footer uses them, so they stay here rather than in ui-kit.ts) ====
/** A column heading: the site's eyebrow in cyan; 24 px high from sm so it lines up with the CINESPHERE title */
const FOOTER_HEADING = `${HOME_EYEBROW} text-cyan-300`;
const FOOTER_HEADING_ROW = 'mb-4 flex min-h-[44px] items-center sm:mb-5 sm:h-6 sm:min-h-0';
/** The small square that holds a contact row's icon */
const FOOTER_ICON_BOX =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-cyan-300';
/** A social network button: 44 px, quiet until hovered */
const FOOTER_SOCIAL_BUTTON =
  'flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition-colors hover:border-cyan-300/40 hover:bg-white/[0.08] hover:text-cyan-300';
/** A contact link (phone, email): 44 px high to tap */
const FOOTER_CONTACT_LINK =
  'inline-flex min-h-[44px] items-center text-sm font-medium text-slate-200 transition-colors hover:text-cyan-300';

export default function Footer() {
  const [loadMap, setLoadMap] = useState(false);
  // The Google map paints its own grey canvas until its tiles arrive: it is shown only once the frame has loaded,
  // and until then the tidy placeholder underneath stays visible
  const [isMapReady, setIsMapReady] = useState(false);
  // Phone: the map and the company details are folded until their heading is pressed (always open from sm up)
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [isCompanyOpen, setIsCompanyOpen] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const { selectedBranch } = useBranch();
  // The home page has the phone "Đặt vé ngay" bar fixed at the bottom (MobileBookBar: 3rem high, 1rem above the edge):
  // on a phone the footer ends 4rem lower there, so the bar does not cover the copyright line
  const pathname = usePathname();
  const hasMobileBookBar = pathname === '/';
  // /booking keeps its total and pay button in a fixed bar at the bottom below lg (97 px with the safe area)
  const hasBookingPayBar = pathname === '/booking';

  // Parse branch settings
  const branchSettings = useMemo(() => {
    try {
      if (!selectedBranch?.settings) return {};
      return JSON.parse(selectedBranch.settings);
    } catch (e) {
      return {};
    }
  }, [selectedBranch]);

  // Determine the map src for the iframe
  const mapSrc = useMemo(() => {
    const mapCoords = branchSettings.map_coords?.trim();
    const mapQuery = branchSettings.map_query?.trim();

    // 1. If mapCoords is coordinates "lat,lng" (e.g. "10.7705748, 106.6699228")
    const coordMatch = mapCoords?.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (coordMatch) {
      return `https://maps.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}&hl=vi&z=16&output=embed`;
    }

    // 2. If it's a full Google Maps place/dir URL containing /place/ or !3d / !4d
    if (mapCoords && mapCoords.includes('google.com/maps')) {
      const placeMatch = mapCoords.match(/\/place\/([^\/\?]+)/);
      if (placeMatch) {
        return `https://maps.google.com/maps?q=${placeMatch[1]}&hl=vi&z=16&output=embed`;
      }
      const latMatch = mapCoords.match(/!3d(-?\d+\.\d+)/);
      const lngMatch = mapCoords.match(/!4d(-?\d+\.\d+)/);
      if (latMatch && lngMatch) {
        return `https://maps.google.com/maps?q=${latMatch[1]},${lngMatch[1]}&hl=vi&z=16&output=embed`;
      }
    }

    // 3. If it's already an embed link
    if (mapCoords && (mapCoords.includes('output=embed') || mapCoords.includes('/embed'))) {
      return mapCoords;
    }

    // 4. If mapQuery is provided and is NOT a URL, use it
    if (mapQuery && !mapQuery.startsWith('http://') && !mapQuery.startsWith('https://')) {
      return `https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&hl=vi&z=16&output=embed`;
    }

    // 5. Fallback sequence: Address + Branch Name -> Address -> Branch Name
    const address = selectedBranch?.address?.trim();
    const branchName = selectedBranch?.name?.trim();
    const fallbackQuery =
      address && branchName
        ? `${address}, ${branchName}`
        : address || branchName || 'Vạn Hạnh Mall, số 11 đường Sư Vạn Hạnh, Quận 10, Thành phố Hồ Chí Minh';

    return `https://maps.google.com/maps?q=${encodeURIComponent(fallbackQuery)}&hl=vi&z=16&output=embed`;
  }, [branchSettings, selectedBranch]);

  // A link that opens the branch in Google Maps (the app on a phone), for directions
  const directionsHref = useMemo(() => {
    const place = [selectedBranch?.address, selectedBranch?.name].filter(Boolean).join(', ') || 'Cinesphere';
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
  }, [selectedBranch]);

  // Another branch means another map: show the placeholder again until the new one has loaded
  useEffect(() => {
    setIsMapReady(false);
  }, [mapSrc]);

  useEffect(() => {
    if (!mapContainerRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setLoadMap(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(mapContainerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <footer
      className={cn(
        'relative border-t border-white/10 bg-cs-deep py-12 sm:py-16',
        hasMobileBookBar && 'pb-[6.5rem] sm:pb-16',
        hasBookingPayBar && 'pb-[7.5rem] lg:pb-16'
      )}
    >
      <div className={HOME_CONTAINER}>
        <div className="grid grid-cols-1 gap-x-8 gap-y-10 md:grid-cols-2 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] xl:gap-x-12">
          {/* Brand */}
          <div>
            <h3 className="font-display text-2xl font-bold leading-none tracking-[-0.01em] sm:h-6">
              <span className="bg-gradient-to-r from-cyan-300 to-blue-400 bg-clip-text text-transparent">
                CINESPHERE
              </span>
            </h3>
            <p className="mt-4 max-w-[320px] text-sm leading-relaxed text-slate-400 sm:mt-5">
              Phòng chiếu phim 8K công nghệ cao, mang đến trải nghiệm giải trí đa giác quan chân thực nhất.
            </p>
            <div className="mt-5 flex gap-3">
              <a
                href="https://www.facebook.com/profile.php?id=61584627810337"
                target="_blank"
                rel="noreferrer"
                className={FOOTER_SOCIAL_BUTTON}
                aria-label="Theo dõi chúng tôi trên Facebook"
              >
                <Facebook className="h-5 w-5" />
              </a>
              <a
                href="https://www.tiktok.com/@cinesphere.vn"
                target="_blank"
                rel="noreferrer"
                className={FOOTER_SOCIAL_BUTTON}
                aria-label="Theo dõi chúng tôi trên TikTok"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                </svg>
              </a>
            </div>
          </div>

          {/* Contact */}
          <div>
            <h4 className={FOOTER_HEADING_ROW}>
              <span className={FOOTER_HEADING}>LIÊN HỆ HỖ TRỢ KHÁCH HÀNG</span>
            </h4>
            <div className="space-y-2">
              {(branchSettings.company_name || (!selectedBranch?.settings && selectedBranch?.name)) && (
                <div className="flex items-start gap-3 pb-2">
                  <div className={FOOTER_ICON_BOX}>
                    <Building2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-sm font-semibold uppercase leading-snug text-white">
                      {branchSettings.company_name || 'Công ty TNHH CÔNG NGHỆ VR VIỆT NAM'}
                    </p>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
                      {branchSettings.company_address ||
                        'Vạn Hạnh Mall, số 11 đường Sư Vạn Hạnh, Quận 10, Thành phố Hồ Chí Minh'}
                    </p>
                  </div>
                </div>
              )}

              {(branchSettings.hotline ||
                selectedBranch?.phone ||
                (!selectedBranch?.settings && selectedBranch?.id)) && (
                <div className="flex items-center gap-3">
                  <div className={FOOTER_ICON_BOX}>
                    <Phone className="h-4 w-4" />
                  </div>
                  {/* The selected branch's hotline, else the site-wide number (lib/branch-hotline.ts) */}
                  <a href={telHref(branchHotline(selectedBranch))} className={cn(FOOTER_CONTACT_LINK, 'whitespace-nowrap')}>
                    {branchHotline(selectedBranch)}
                  </a>
                </div>
              )}

              {(selectedBranch?.email || (!selectedBranch?.settings && selectedBranch?.id)) && (
                <div className="flex items-center gap-3">
                  <div className={FOOTER_ICON_BOX}>
                    <Mail className="h-4 w-4" />
                  </div>
                  <a
                    href={`mailto:${selectedBranch?.email || 'cinesphere0629@gmail.com'}`}
                    className={cn(FOOTER_CONTACT_LINK, 'min-w-0 [overflow-wrap:anywhere]')}
                  >
                    {selectedBranch?.email || 'cinesphere0629@gmail.com'}
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Map: a card that always holds the address and the directions link; the map preview sits on top of it */}
          <div>
            <h4 className={FOOTER_HEADING_ROW}>
              <button
                type="button"
                onClick={() => setIsMapOpen((open) => !open)}
                aria-expanded={isMapOpen}
                className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left sm:min-h-0 sm:pointer-events-none sm:cursor-default"
              >
                <span className={FOOTER_HEADING}>VỊ TRÍ RẠP</span>
                <ChevronDown
                  className={cn('h-5 w-5 text-cyan-300 transition-transform sm:hidden', isMapOpen && 'rotate-180')}
                />
              </button>
            </h4>
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-cs-flat">
              <div
                ref={mapContainerRef}
                className={cn(
                  'relative h-44 w-full border-b border-white/10 bg-cs-field lg:h-40',
                  !isMapOpen && 'hidden sm:block'
                )}
              >
                {/* Placeholder under the map: a faint street grid and a pin, never an empty grey box */}
                <div
                  className={cn(
                    'absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center',
                    'bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:28px_28px]'
                  )}
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-cyan-300/10 text-cyan-300">
                    <MapPin className="h-5 w-5" />
                  </span>
                  <p className="text-xs text-slate-400">Đang tải bản đồ...</p>
                </div>
                {loadMap && (
                  <iframe
                    key={mapSrc}
                    src={mapSrc}
                    width="100%"
                    height="100%"
                    style={{ border: 0 }}
                    allowFullScreen
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    onLoad={() => setIsMapReady(true)}
                    className={cn(
                      'absolute inset-0 h-full w-full transition-opacity duration-300',
                      isMapReady ? 'opacity-100' : 'opacity-0'
                    )}
                    title={`Vị trí ${selectedBranch?.name || 'CINESPHERE'}`}
                  />
                )}
              </div>
              <div className="px-4 pb-1 pt-3.5">
                {(selectedBranch?.name || selectedBranch?.address) && (
                  <div className="flex items-start gap-2.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                    <div className="min-w-0">
                      {selectedBranch?.name && (
                        <p className="text-sm font-semibold leading-snug text-white">{selectedBranch.name}</p>
                      )}
                      {selectedBranch?.address && (
                        <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{selectedBranch.address}</p>
                      )}
                    </div>
                  </div>
                )}
                <a
                  href={directionsHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                >
                  <Navigation className="h-4 w-4" />
                  Chỉ đường tới rạp
                </a>
              </div>
            </div>
          </div>

          {/* Company Info (folded on a phone with `hidden`, so the text stays in the page for search engines) */}
          <div>
            <h4 className={FOOTER_HEADING_ROW}>
              <button
                type="button"
                onClick={() => setIsCompanyOpen((open) => !open)}
                aria-expanded={isCompanyOpen}
                className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left sm:min-h-0 sm:pointer-events-none sm:cursor-default"
              >
                <span className={FOOTER_HEADING}>THÔNG TIN CÔNG TY</span>
                <ChevronDown
                  className={cn('h-5 w-5 text-cyan-300 transition-transform sm:hidden', isCompanyOpen && 'rotate-180')}
                />
              </button>
            </h4>
            <div className={cn('space-y-3 text-[13px] leading-relaxed', !isCompanyOpen && 'hidden sm:block')}>
              {/* Render dynamic extra info if value exists */}
              {branchSettings.extra_info
                ?.filter((info: any) => info.value && info.value.trim() !== '')
                .map((info: any, idx: number) => (
                  <div key={idx}>
                    <p className="font-semibold text-slate-200">{info.label}:</p>
                    <p className="mt-0.5 text-slate-400">{info.value}</p>
                  </div>
                ))}

              {/* Fallback if no dynamic info is provided yet */}
              {(!branchSettings.extra_info ||
                branchSettings.extra_info.filter((info: any) => info.value).length === 0) &&
                !selectedBranch?.settings && (
                  <>
                    <div>
                      <p className="font-semibold text-slate-200">Người đại diện:</p>
                      <p className="mt-0.5 uppercase text-slate-400">TRẦN THỊ THUỲ DƯƠNG</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-200">Số ĐKKD:</p>
                      <p className="mt-0.5 text-slate-400">0319157654</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-200">Cấp tại:</p>
                      <p className="mt-0.5 text-slate-400">Phòng ĐKKD Sở KH&ĐT Tp. HCM</p>
                    </div>
                  </>
                )}
            </div>
          </div>
        </div>

        <div className="mt-10 border-t border-white/10 pt-6 text-center sm:mt-12">
          <p className="text-sm text-slate-400">© {getVNYear()} Bản quyền thuộc về Cinesphere.</p>
        </div>
      </div>
    </footer>
  );
}
