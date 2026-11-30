'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import { buildPostHref, formatDate } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';

/*
 * The news list: three large featured cards, then the grid, with "Xem thêm" for the next page.
 *
 * In this file, in order:
 *   CONSTANTS     - page size (shared with the server page) and the fallback images
 *   DATA          - the posts of the visitor's branch, page by page, from the server
 *   CARDS         - the large card, the stacked cards and the grid card
 *   LIST          - the whole list
 *
 * SEO: the server page renders the first page of every post shown at some branch (no branch is known there), and this
 * component renders that same list first, so the HTML search engines read is complete and hydration matches. Once the
 * visitor's branch is known, the list is fetched again for that branch (the server filters and pages it).
 */

// ==================== CONSTANTS ====================

/** Posts per page: 3 featured cards and 12 in the grid (three rows of four on wide screens) */
export const POSTS_PAGE_SIZE = 15;
const FEATURED_CARD_COUNT = 3;
const FALLBACK_LARGE_IMAGE = 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=1200';
const FALLBACK_STACKED_IMAGE = 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?q=80&w=800';
const FALLBACK_GRID_IMAGE = 'https://images.unsplash.com/photo-1542204165-65bf26472b9b?q=80&w=800';

// ==================== DATA ====================

type PostsPage = { posts: PostItem[]; total: number; page: number };

/**
 * The posts of the visitor's branch. Starts from the server-rendered page; when the branch is known (or changes) the
 * first page is fetched for it; loadMore appends the next page.
 */
function useBranchPosts(initialPosts: PostItem[], initialTotal: number) {
  const { selectedBranch } = useBranch();
  const branchId = selectedBranch?.id ? Number(selectedBranch.id) : null;
  const [postsPage, setPostsPage] = useState<PostsPage>({ posts: initialPosts, total: initialTotal, page: 1 });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // The branch the list currently shows; a "load more" answer for another branch is dropped
  const shownBranchRef = useRef<number | null>(null);

  useEffect(() => {
    if (!branchId) return;
    const controller = new AbortController();
    shownBranchRef.current = branchId;
    getPublicPosts({ page: 1, pageSize: POSTS_PAGE_SIZE, branchId, featured: true, signal: controller.signal })
      .then((response) => {
        setPostsPage({ posts: response.items ?? [], total: Number(response.total ?? 0), page: 1 });
        setLoadError(false);
      })
      .catch(() => {
        // Aborted (branch changed) or the server failed: keep the list as it is
      });
    return () => controller.abort();
  }, [branchId]);

  const loadMore = async () => {
    if (isLoadingMore) return;
    const requestedBranch = shownBranchRef.current;
    const nextPage = postsPage.page + 1;
    setIsLoadingMore(true);
    try {
      const response = await getPublicPosts({
        page: nextPage,
        pageSize: POSTS_PAGE_SIZE,
        branchId: requestedBranch,
        featured: true
      });
      if (shownBranchRef.current !== requestedBranch) return;
      setPostsPage((previous) => {
        const knownIds = new Set(previous.posts.map((post) => post.id));
        const newPosts = (response.items ?? []).filter((post) => !knownIds.has(post.id));
        return { posts: [...previous.posts, ...newPosts], total: Number(response.total ?? previous.total), page: nextPage };
      });
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const hasMore = postsPage.posts.length < postsPage.total;
  return { posts: postsPage.posts, hasMore, isLoadingMore, loadError, loadMore };
}

// ==================== CARDS ====================

function LargePostCard({ post }: { post: PostItem }) {
  return (
    <div className="xl:col-span-2 group block cursor-pointer">
      <Link href={buildPostHref(post)}>
        <div className="relative aspect-[16/9] lg:aspect-[2/1] rounded-[1.25rem] overflow-hidden mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.featured_image ?? FALLBACK_LARGE_IMAGE}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-in-out"
            alt={post.title}
          />
          {post.is_featured && (
            <div className="absolute top-4 left-4 bg-[#00D2FF] text-[#0A192F] text-[11px] font-bold px-3 py-1.5 rounded uppercase tracking-wider">
              Nổi bật
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs sm:text-sm text-slate-400 mb-3">
          <span className="text-[#00D2FF] font-semibold">Cinesphere News</span>
          <span>•</span>
          <span>{formatDate(post.published_at ?? post.created_at)}</span>
        </div>
        <h2 className="text-white text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight mb-4 group-hover:text-[#7BB1FF] transition-colors duration-300">
          {post.title}
        </h2>
        <p className="text-slate-300 line-clamp-3 mb-5 text-sm sm:text-base">
          {post.excerpt ?? 'Nhấp vào để đọc nội dung toàn diện từ đội ngũ Cinesphere.'}
        </p>
        <span className="text-[#00D2FF] font-semibold text-sm flex items-center gap-2 group-hover:underline">
          Xem chi tiết →
        </span>
      </Link>
    </div>
  );
}

function StackedPostCard({ post }: { post: PostItem }) {
  return (
    <div className="group block flex-1">
      <Link href={buildPostHref(post)} className="flex flex-col h-full">
        <div className="relative aspect-[16/9] xl:aspect-[4/3] 2xl:aspect-[16/9] rounded-2xl overflow-hidden mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.featured_image ?? FALLBACK_STACKED_IMAGE}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-in-out"
            alt={post.title}
          />
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400 mb-2">
          <span className="text-[#00D2FF] font-semibold">Tin Tức</span>
          <span>•</span>
          <span>{formatDate(post.published_at ?? post.created_at)}</span>
        </div>
        <h3 className="text-white text-lg sm:text-xl font-bold leading-snug mb-3 group-hover:text-[#7BB1FF] transition-colors duration-300 line-clamp-2">
          {post.title}
        </h3>
        <p className="text-slate-400 text-sm line-clamp-2">
          {post.excerpt ?? 'Cập nhật diễn biến mới nhất tại hệ thống rạp Cinesphere.'}
        </p>
      </Link>
    </div>
  );
}

function GridPostCard({ post }: { post: PostItem }) {
  return (
    <article className="group block">
      <Link href={buildPostHref(post)} className="flex flex-col h-full">
        <div className="relative aspect-[16/10] rounded-[1rem] overflow-hidden mb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.featured_image ?? FALLBACK_GRID_IMAGE}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-in-out"
            alt={post.title}
          />
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-2">
          <span className="text-[#7BB1FF] font-medium">Review</span>
          <span>•</span>
          <span>{formatDate(post.published_at ?? post.created_at)}</span>
        </div>
        <h3 className="text-white text-base md:text-lg font-bold leading-snug mb-2 group-hover:text-[#00D2FF] transition-colors duration-300 line-clamp-2">
          {post.title}
        </h3>
      </Link>
    </article>
  );
}

function LoadMoreButton({ isLoading, hasError, onClick }: { isLoading: boolean; hasError: boolean; onClick: () => void }) {
  return (
    <div className="mt-10 flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={isLoading}
        className="min-h-[44px] px-6 rounded-xl border border-white/[0.22] bg-[#1a2744] hover:bg-[#22345a] text-sm font-bold text-white flex items-center gap-2 transition-colors disabled:opacity-60"
      >
        {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
        Xem thêm
      </button>
      {hasError && <p className="text-xs text-rose-400">Không tải được bài viết, vui lòng thử lại.</p>}
    </div>
  );
}

// ==================== LIST ====================

export default function PostsListClient({ initialPosts, initialTotal }: { initialPosts: PostItem[]; initialTotal: number }) {
  const { posts, hasMore, isLoadingMore, loadError, loadMore } = useBranchPosts(initialPosts, initialTotal);
  const featuredPosts = posts.slice(0, FEATURED_CARD_COUNT);
  const otherPosts = posts.slice(FEATURED_CARD_COUNT);

  if (posts.length === 0) {
    return (
      <section className="container my-6 mx-auto px-4 md:px-6 lg:px-8">
        <div className="text-slate-400 text-center py-20 border border-white/[0.22] rounded-2xl bg-[#1a2744]">
          Chưa có bài viết.
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="container my-6 mx-auto px-4 md:px-6 lg:px-8">
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 xl:gap-8">
          {featuredPosts[0] && <LargePostCard post={featuredPosts[0]} />}
          <div className="xl:col-span-1 flex flex-col gap-8 justify-between">
            {featuredPosts.slice(1).map((post) => (
              <StackedPostCard key={post.id} post={post} />
            ))}
          </div>
        </div>
      </section>

      {(otherPosts.length > 0 || hasMore) && (
        <section className="container mx-auto px-4 md:px-6 lg:px-8 mt-16 md:mt-24 pt-10 border-t border-white/10">
          <div className="mb-10">
            <h2 className="text-white text-2xl md:text-3xl font-bold tracking-tight">Góc Điện Ảnh Mới</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 lg:gap-8">
            {otherPosts.map((post) => (
              <GridPostCard key={post.id} post={post} />
            ))}
          </div>
          {hasMore && <LoadMoreButton isLoading={isLoadingMore} hasError={loadError} onClick={loadMore} />}
        </section>
      )}
    </>
  );
}
