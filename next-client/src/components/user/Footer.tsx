'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { MapPin, Phone, Mail, Facebook, Building2, Navigation, ChevronDown } from 'lucide-react';
import { useBranch } from '@/hooks/useBranch';
import { branchHotline, telHref } from '@/lib/branch-hotline';
import { cn, getVNYear } from '@/lib/utils';

export default function Footer() {
  const [loadMap, setLoadMap] = useState(false);
  // Phone: the map and the company details are folded until their heading is pressed (always open from sm up)
  const [isMapOpen, setIsMapOpen] = useState(false);
  const [isCompanyOpen, setIsCompanyOpen] = useState(false);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const { selectedBranch } = useBranch();
  // The home page has the phone "Đặt vé ngay" bar fixed at the bottom (MobileBookBar: 3rem high, 1rem above the edge):
  // on a phone the footer ends 4rem lower there, so the bar does not cover the copyright line
  const hasMobileBookBar = usePathname() === '/';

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
        'relative bg-gradient-to-b from-[#060915] to-black border-t border-white/10 py-10 md:py-16 overflow-hidden',
        hasMobileBookBar && 'pb-[6.5rem] sm:pb-10'
      )}
    >
      <div className="absolute inset-0 neon-noise opacity-30 pointer-events-none" />
      <div className="hidden sm:block absolute left-0 top-0 w-96 h-96 bg-purple-500/10 blur-[120px]" />
      <div className="hidden sm:block absolute right-0 bottom-0 w-96 h-96 bg-cyan-500/10 blur-[120px]" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mb-12">
          {/* Brand */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h3 className="text-2xl md:text-3xl font-extrabold mb-4">
              <span className="bg-gradient-to-r from-cyan-300 to-blue-400 bg-clip-text text-transparent">
                CINESPHERE
              </span>
            </h3>
            <p className="text-gray-300 mb-6 leading-relaxed text-sm">
              Phòng chiếu phim 8K công nghệ cao, mang đến trải nghiệm giải trí đa giác quan chân thực nhất.
            </p>
            <div className="flex gap-4">
              <motion.a
                href="https://www.facebook.com/profile.php?id=61584627810337"
                target="_blank"
                rel="noreferrer"
                whileHover={{ scale: 1.1, y: -5 }}
                whileTap={{ scale: 0.95 }}
                className="w-12 h-12 rounded-full bg-white/5 backdrop-blur-md border border-white/20 flex items-center justify-center hover:border-cyan-400 hover:bg-cyan-500/20 transition-all duration-300"
                aria-label="Theo dõi chúng tôi trên Facebook"
              >
                <Facebook className="h-5 w-5 text-white" />
              </motion.a>
              <motion.a
                href="https://www.tiktok.com/@cinesphere.vn"
                target="_blank"
                rel="noreferrer"
                whileHover={{ scale: 1.1, y: -5 }}
                whileTap={{ scale: 0.95 }}
                className="w-12 h-12 rounded-full bg-white/5 backdrop-blur-md border border-white/20 flex items-center justify-center hover:border-cyan-400 hover:bg-cyan-500/20 transition-all duration-300"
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
                  className="h-5 w-5 text-white"
                >
                  <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
                </svg>
              </motion.a>
            </div>
          </motion.div>

          {/* Contact */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.1 }}
          >
            <h4 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
              <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                LIÊN HỆ HỖ TRỢ KHÁCH HÀNG
              </span>
            </h4>
            <div className="space-y-4">
              {(branchSettings.company_name || (!selectedBranch?.settings && selectedBranch?.name)) && (
                <div className="flex items-start gap-4 group">
                  <div className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/30 flex items-center justify-center flex-shrink-0 group-hover:bg-red-500/30 transition-colors">
                    <Building2 className="h-5 w-5 text-red-400" />
                  </div>
                  <div className="text-gray-300 text-sm">
                    <p className="font-semibold text-white mb-1 uppercase">
                      {branchSettings.company_name || 'Công ty TNHH CÔNG NGHỆ VR VIỆT NAM'}
                    </p>
                    <p className="text-xs leading-relaxed">
                      {branchSettings.company_address ||
                        'Vạn Hạnh Mall, số 11 đường Sư Vạn Hạnh, Quận 10, Thành phố Hồ Chí Minh'}
                    </p>
                  </div>
                </div>
              )}

              {(branchSettings.hotline ||
                selectedBranch?.phone ||
                (!selectedBranch?.settings && selectedBranch?.id)) && (
                <div className="flex items-center gap-4 group">
                  <div className="w-10 h-10 rounded-full bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center flex-shrink-0 group-hover:bg-cyan-500/30 transition-colors">
                    <Phone className="h-5 w-5 text-cyan-400" />
                  </div>
                  {/* The selected branch's hotline, else the site-wide number (lib/branch-hotline.ts) */}
                  <a
                    href={telHref(branchHotline(selectedBranch))}
                    className="inline-flex items-center min-h-[44px] whitespace-nowrap text-gray-300 hover:text-cyan-400 transition-colors font-medium text-sm"
                  >
                    {branchHotline(selectedBranch)}
                  </a>
                </div>
              )}

              {(selectedBranch?.email || (!selectedBranch?.settings && selectedBranch?.id)) && (
                <div className="flex items-center gap-4 group">
                  <div className="w-10 h-10 rounded-full bg-purple-500/20 border border-purple-500/30 flex items-center justify-center flex-shrink-0 group-hover:bg-purple-500/30 transition-colors">
                    <Mail className="h-5 w-5 text-purple-400" />
                  </div>
                  <a
                    href={`mailto:${selectedBranch?.email || 'cinesphere0629@gmail.com'}`}
                    className="inline-flex items-center min-h-[44px] text-gray-300 hover:text-purple-400 transition-colors font-medium text-sm break-all"
                  >
                    {selectedBranch?.email || 'cinesphere0629@gmail.com'}
                  </a>
                </div>
              )}
            </div>
          </motion.div>

          {/* Map */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
          >
            <h4 className="text-xl font-bold text-white mb-3 sm:mb-6">
              <button
                type="button"
                onClick={() => setIsMapOpen((open) => !open)}
                aria-expanded={isMapOpen}
                className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left sm:min-h-0 sm:pointer-events-none sm:cursor-default"
              >
                <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                  VỊ TRÍ RẠP
                </span>
                <ChevronDown
                  className={`h-5 w-5 text-cyan-300 transition-transform sm:hidden ${isMapOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </h4>
            <div className={isMapOpen ? '' : 'hidden sm:block'}>
            <div
              ref={mapContainerRef}
              className="relative w-full h-64 rounded-lg overflow-hidden border border-white/20 shadow-lg bg-white/5"
            >
              {loadMap ? (
                <iframe
                  src={mapSrc}
                  width="100%"
                  height="100%"
                  style={{ border: 0 }}
                  allowFullScreen
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="w-full h-full"
                  title={`Vị trí ${selectedBranch?.name || 'CINESPHERE'}`}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
                  <MapPin className="h-8 w-8 text-purple-400/70" />
                  <p className="text-xs leading-relaxed text-gray-400">{selectedBranch?.address || 'Đang tải bản đồ...'}</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent pointer-events-none" />
            </div>
            <a
              href={directionsHref}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-purple-300 transition-colors hover:text-purple-200"
            >
              <Navigation className="h-4 w-4" />
              Chỉ đường tới rạp
            </a>
            </div>
          </motion.div>

          {/* Company Info */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.3 }}
          >
            <h4 className="text-xl font-bold text-white mb-3 sm:mb-6">
              <button
                type="button"
                onClick={() => setIsCompanyOpen((open) => !open)}
                aria-expanded={isCompanyOpen}
                className="flex w-full min-h-[44px] items-center justify-between gap-2 text-left sm:min-h-0 sm:pointer-events-none sm:cursor-default"
              >
                <span className="bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
                  THÔNG TIN CÔNG TY
                </span>
                <ChevronDown
                  className={`h-5 w-5 text-cyan-300 transition-transform sm:hidden ${isCompanyOpen ? 'rotate-180' : ''}`}
                />
              </button>
            </h4>
            <div className={`space-y-3 text-gray-300 text-sm ${isCompanyOpen ? '' : 'hidden sm:block'}`}>
              {/* Render dynamic extra info if value exists */}
              {branchSettings.extra_info
                ?.filter((info: any) => info.value && info.value.trim() !== '')
                .map((info: any, idx: number) => (
                  <div key={idx}>
                    <p className="font-semibold text-white mb-1">{info.label}:</p>
                    <p className="text-xs uppercase">{info.value}</p>
                  </div>
                ))}

              {/* Fallback if no dynamic info is provided yet */}
              {(!branchSettings.extra_info ||
                branchSettings.extra_info.filter((info: any) => info.value).length === 0) &&
                !selectedBranch?.settings && (
                  <>
                    <div>
                      <p className="font-semibold text-white mb-1">Người đại diện:</p>
                      <p className="text-xs uppercase">TRẦN THỊ THUỲ DƯƠNG</p>
                    </div>
                    <div>
                      <p className="font-semibold text-white mb-1">Số ĐKKD:</p>
                      <p className="text-xs">0319157654</p>
                    </div>
                    <div>
                      <p className="font-semibold text-white mb-1">Cấp tại:</p>
                      <p className="text-xs">Phòng ĐKKD Sở KH&ĐT Tp. HCM</p>
                    </div>
                  </>
                )}
            </div>
          </motion.div>
        </div>

        <div className="border-t border-white/10 pt-8 text-center">
          <p className="text-gray-400 text-sm">
            © {getVNYear()} Bản quyền thuộc về Cinesphere.
          </p>
        </div>
      </div>
    </footer>
  );
}
