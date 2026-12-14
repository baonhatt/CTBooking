'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Share2, Link2, Clock3 } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { HOME_BUTTON_QUIET, HOME_CARD } from '@/components/user/ui-kit';

/** A box of the sidebar: the site's card */
const SIDEBAR_BOX = cn(HOME_CARD, 'p-5');
/** The small capital heading of a box ("Chia sẻ", "Đã xem gần đây") */
const SIDEBAR_HEADING = 'flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-cyan-300';

type RecentViewedPost = {
  id: number;
  title: string;
  viewed_at: string;
};

function timeAgo(dateInput?: string) {
  if (!dateInput) return '';
  const t = new Date(dateInput).getTime();
  if (Number.isNaN(t)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} tháng trước`;
  const years = Math.floor(months / 12);
  return `${years} năm trước`;
}

interface PostSidebarProps {
  postId: number;
  postTitle: string;
  postUrl: string;
}

export default function PostSidebar({ postId, postTitle, postUrl }: PostSidebarProps) {
  const [copied, setCopied] = useState(false);
  const [recentPosts, setRecentPosts] = useState<RecentViewedPost[]>([]);

  useEffect(() => {
    try {
      const key = 'recent_viewed_post_titles';
      const raw = localStorage.getItem(key);
      const list = raw ? (JSON.parse(raw) as RecentViewedPost[]) : [];
      const nextItem: RecentViewedPost = {
        id: postId,
        title: postTitle,
        viewed_at: new Date().toISOString()
      };
      const next = [nextItem, ...list.filter((x) => x.id !== postId)].slice(0, 10);
      localStorage.setItem(key, JSON.stringify(next));
      setRecentPosts(next.filter((x) => x.id !== postId).slice(0, 10));
    } catch {
      setRecentPosts([]);
    }
  }, [postId, postTitle]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(postUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
      toast.success('Đã sao chép liên kết bài viết');
    } catch {
      toast.error('Không thể sao chép liên kết');
    }
  };

  return (
    // Beside the article from lg, staying in view while the article scrolls (the header is 84 px there); under it before
    <aside className="h-fit space-y-4 lg:sticky lg:top-[108px]">
      {/* Share */}
      <div className={SIDEBAR_BOX}>
        <p className={SIDEBAR_HEADING}>
          <Share2 className="h-3.5 w-3.5" /> Chia sẻ
        </p>
        {/* One button a line on phones and in the narrow sidebar, two side by side when the sidebar is full width */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
          <button
            type="button"
            className={cn(HOME_BUTTON_QUIET, 'w-full text-sm text-cyan-300 hover:text-cyan-200')}
            onClick={copyLink}
          >
            <Link2 className="h-4 w-4" />
            {copied ? 'Đã sao chép' : 'Sao chép liên kết'}
          </button>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(postUrl)}`}
            target="_blank"
            rel="noreferrer"
            className={cn(HOME_BUTTON_QUIET, 'w-full text-sm')}
          >
            Facebook
          </a>
        </div>
      </div>

      {/* Recently viewed: other posts read before on this device; hidden until there is one */}
      {recentPosts.length > 0 && (
        <div className={SIDEBAR_BOX}>
          <p className={SIDEBAR_HEADING}>
            <Clock3 className="h-3.5 w-3.5" /> Đã xem gần đây
          </p>
          <div className="mt-3 divide-y divide-white/[0.07]">
            {recentPosts.map((item) => (
              <Link key={item.id} href={`/bai-viet/${item.id}`} className="group block py-2.5 first:pt-1 last:pb-0">
                <p className="line-clamp-2 text-sm font-medium text-slate-200 transition-colors group-hover:text-cyan-300">
                  {item.title}
                </p>
                <p className="mt-1 text-xs text-slate-400">{timeAgo(item.viewed_at)}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
