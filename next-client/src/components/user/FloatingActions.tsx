'use client';

import { useState, useMemo } from 'react';
import { motion, AnimatePresence, useScroll, useSpring, useTransform, useMotionValueEvent } from 'framer-motion';
import { Phone, MessageCircle, Headset, X, ChevronUp } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';
import { branchHotline, telHref } from '@/lib/branch-hotline';
import { useCart } from '@/store/cartStore';

export default function FloatingActions() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const pathname = usePathname();
  const { selectedBranch } = useBranch();
  const { isOpen: isCartOpen } = useCart();

  // CHỈ HIỆN Ở TRANG CHỦ THEO YÊU CẦU CỦA USER
  const isHome = pathname === '/';

  // Lắng nghe cuộn trang mượt mà qua Framer Motion (Hardware Accelerated 60 FPS)
  const { scrollY, scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 250,
    damping: 30,
    restDelta: 0.001
  });

  const radius = 21;
  const circumference = 2 * Math.PI * radius; // ~131.95
  const strokeDashoffset = useTransform(smoothProgress, [0, 1], [circumference, 0]);

  useMotionValueEvent(scrollY, 'change', (latest) => {
    setShowScrollTop(latest > 200);
  });

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Parse branch settings to get specific hotline
  const branchSettings = useMemo(() => {
    try {
      if (!selectedBranch?.settings) return {};
      return JSON.parse(selectedBranch.settings);
    } catch (e) {
      return {};
    }
  }, [selectedBranch]);

  // Nếu không phải trang chủ hoặc đang mở giỏ hàng thì không render
  if (!isHome || isCartOpen) return null;

  // The selected branch's hotline, else the site-wide number (lib/branch-hotline.ts)
  const hotline = branchHotline(selectedBranch);
  const zaloPhone = hotline.replace(/[^0-9+]/g, '');

  const showZalo = branchSettings.show_zalo_button ?? true;
  const showPhone = branchSettings.show_phone_button ?? true;
  const showContactGroup = showZalo || showPhone;

  return (
    <div className="fixed bottom-6 right-5 sm:right-6 z-[40] flex flex-col gap-3 items-end">
      <AnimatePresence>
        {/* 1. NÚT MOVE TO TOP VỚI VÒNG TIẾN TRÌNH TRÒN (Cloudflare Style 60 FPS) */}
        {showScrollTop && (
          <motion.button
            key="scroll-to-top"
            onClick={scrollToTop}
            initial={{ opacity: 0, scale: 0.5, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.5, y: 15 }}
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            aria-label="Về đầu trang"
            title="Về đầu trang"
            className="relative w-12 h-12 rounded-full bg-slate-950/90 hover:bg-slate-900 backdrop-blur-md text-cyan-400 hover:text-white shadow-[0_4px_25px_rgba(6,182,212,0.4)] flex items-center justify-center transition-all cursor-pointer group"
          >
            {/* SVG Circular Progress Ring */}
            <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none" viewBox="0 0 48 48">
              <defs>
                <linearGradient id="cloudflare-progress-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#22d3ee" />
                  <stop offset="50%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#f97316" />
                </linearGradient>
              </defs>

              {/* Background Track Ring */}
              <circle
                cx="24"
                cy="24"
                r={radius}
                className="stroke-white/15"
                strokeWidth="3"
                fill="none"
              />

              {/* Active Progress Ring */}
              <motion.circle
                cx="24"
                cy="24"
                r={radius}
                stroke="url(#cloudflare-progress-grad)"
                strokeWidth="3"
                fill="none"
                strokeDasharray={circumference}
                style={{ strokeDashoffset }}
                strokeLinecap="round"
              />
            </svg>

            <ChevronUp className="w-5 h-5 group-hover:-translate-y-0.5 transition-transform z-10" />
          </motion.button>
        )}

        {/* 2. CỤM NÚT LIÊN HỆ (Thu gọn/Mở rộng) */}
        {showContactGroup && (
          <div className="relative flex flex-col items-end gap-2.5">
            {/* Các nút con hiện ra khi bấm mở rộng */}
            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.8 }}
                  className="flex flex-col gap-2.5 mb-0.5"
                >
                  {/* Nút Zalo */}
                  {showZalo && (
                    <motion.a
                      href={`https://zalo.me/${zaloPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      className="w-12 h-12 rounded-full bg-[#0068ff] text-white flex items-center justify-center shadow-lg border border-white/20"
                      title="Chat Zalo"
                      aria-label="Chat Zalo"
                    >
                      <MessageCircle className="w-6 h-6" />
                    </motion.a>
                  )}

                  {/* Nút Hotline */}
                  {showPhone && (
                    <motion.a
                      href={telHref(hotline)}
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-lg border border-white/20"
                      title="Gọi hotline"
                      aria-label="Gọi hotline"
                    >
                      <Phone className="w-6 h-6" />
                    </motion.a>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Nút điều khiển (Bấm để hiện Zalo/Hotline) */}
            <motion.button
              onClick={() => setIsExpanded(!isExpanded)}
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              aria-label={isExpanded ? 'Đóng liên hệ' : 'Mở liên hệ'}
              className={cn(
                'w-12 h-12 rounded-full flex items-center justify-center shadow-lg border border-white/20 transition-colors duration-300 cursor-pointer',
                isExpanded ? 'bg-gray-800 text-white' : 'bg-slate-900/80 backdrop-blur-md text-white hover:bg-slate-800'
              )}
            >
              {isExpanded ? <X className="w-6 h-6" /> : <Headset className="w-6 h-6 text-purple-400" />}
            </motion.button>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
