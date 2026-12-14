'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Newspaper } from 'lucide-react';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import { buildPostHref, cn, formatDate } from '@/lib/utils';
import { useBranch } from '@/hooks/useBranch';
import { HOME_BUTTON_QUIET, HOME_CARD } from '@/components/user/ui-kit';

/*
 * The news list: the first post as a large card with the next two beside it, then the grid, with "Xem thêm" for the
 * next page. Everything is one card look (HOME_CARD), 1 / 2 / 3 columns by width.
 *
 * In this file, in order:
 *   CONSTANTS     - page size (shared with the server page), the fallback images and the card classes
 *   DATA          - the posts of the visitor's branch, page by page, from the server
 *   CARDS         - the large card and the grid card
 *   LIST          - the whole list
 *
 * SEO: the server page renders the first page of every post shown at some branch (no branch is known there), and this
 * component renders that same list first, so the HTML search engines read is complete and hydration matches. Once the
 * visitor's branch is known, the list is fetched again for that branch (the server filters and pages it).
 */

// ==================== CONSTANTS ====================

/** Posts per page: 3 featured cards and 12 in the grid (four rows of three on wide screens) */
export const POSTS_PAGE_SIZE = 15;
const FEATURED_CARD_COUNT = 3;
const FALLBACK_LARGE_IMAGE = 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?q=80&w=1200';
const FALLBACK_STACKED_IMAGE = 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?q=80&w=800';
const FALLBACK_GRID_IMAGE = 'https://images.unsplash.com/photo-1542204165-65bf26472b9b?q=80&w=800';

/** A post card: the site's card, its cover clipped to the rounded corners, a cyan edge on hover */
const POST_CARD = cn(HOME_CARD, 'group flex h-full flex-col overflow-hidden transition-colors hover:border-cyan-300/30');
/** The small category label of a card ("Tin tức", "Review") */
const POST_CHIP = 'rounded-full bg-cyan-300/10 px-2.5 py-1 text-xs font-semibold text-cyan-300 ring-1 ring-inset ring-cyan-300/25';
/** The cover picture: a small zoom on hover only (no endless animation) */
const POST_COVER_IMAGE = 'h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]';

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

/** The category label and the date of a card */
function PostMeta({ label, post }: { label: string; post: PostItem }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-slate-400">
      <span className={POST_CHIP}>{label}</span>
      <span>{formatDate(post.published_at ?? post.created_at)}</span>
    </div>
  );
}

/**
 * The first post: two columns wide from sm, and two rows tall from lg so the next two cards sit beside it. Its cover
 * grows to fill that height on lg; below lg it keeps 16:9.
 */
function LargePostCard({ post }: { post: PostItem }) {
  return (
    <article className="sm:col-span-2 lg:row-span-2">
      <Link href={buildPostHref(post)} className={POST_CARD}>
        <div className="relative aspect-[16/9] overflow-hidden lg:aspect-auto lg:min-h-[300px] lg:flex-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={post.featured_image ?? FALLBACK_LARGE_IMAGE} className={cn(POST_COVER_IMAGE, 'absolute inset-0')} alt={post.title} />
          {post.is_featured && (
            <div className="absolute left-4 top-4 rounded-full bg-cyan-300 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0B1430]">
              Nổi bật
            </div>
          )}
        </div>
        <div className="flex flex-col gap-3 p-5 sm:p-7">
          <PostMeta label="Tin tức" post={post} />
          <h2 className="font-display text-2xl font-bold leading-tight tracking-[-0.01em] text-white transition-colors group-hover:text-cyan-300 sm:text-[30px]">
            {post.title}
          </h2>
          <p className="line-clamp-3 text-[15px] leading-relaxed text-slate-300">
            {post.excerpt ?? 'Bấm để đọc toàn bộ bài viết.'}
          </p>
          <span className="mt-1 flex items-center gap-2 text-sm font-semibold text-cyan-300 group-hover:underline">
            Xem chi tiết →
          </span>
        </div>
      </Link>
    </article>
  );
}

/**
 * A card of the grid (also the two next to the large card): 16:9 cover, label and date, the title and the excerpt on
 * two lines each. The two next to the large card keep their old label and fallback excerpt; the grid cards show the
 * excerpt only when the post has one.
 */
function GridPostCard({
  post,
  label,
  fallbackImage,
  fallbackExcerpt
}: {
  post: PostItem;
  label: string;
  fallbackImage: string;
  fallbackExcerpt?: string;
}) {
  const excerpt = post.excerpt ?? fallbackExcerpt;
  return (
    <article>
      <Link href={buildPostHref(post)} className={POST_CARD}>
        <div className="relative aspect-[16/9] overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={post.featured_image ?? fallbackImage} className={POST_COVER_IMAGE} alt={post.title} loading="lazy" />
        </div>
        <div className="flex flex-1 flex-col gap-2.5 p-5">
          <PostMeta label={label} post={post} />
          <h3 className="line-clamp-2 font-display text-lg font-bold leading-snug text-white transition-colors group-hover:text-cyan-300">
            {post.title}
          </h3>
          {excerpt && <p className="line-clamp-2 text-sm leading-relaxed text-slate-400">{excerpt}</p>}
        </div>
      </Link>
    </article>
  );
}

function LoadMoreButton({ isLoading, hasError, onClick }: { isLoading: boolean; hasError: boolean; onClick: () => void }) {
  return (
    <div className="mt-10 flex flex-col items-center gap-2">
      <button type="button" onClick={onClick} disabled={isLoading} className={cn(HOME_BUTTON_QUIET, 'px-6 text-sm disabled:opacity-60')}>
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        Xem thêm
      </button>
      {hasError && <p className="text-[13px] font-medium text-red-300">Không tải được bài viết, vui lòng thử lại.</p>}
    </div>
  );
}

// ==================== LIST ====================

/** One column on phones, two from sm, three from lg */
const POST_GRID = 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6';

export default function PostsListClient({ initialPosts, initialTotal }: { initialPosts: PostItem[]; initialTotal: number }) {
  const { posts, hasMore, isLoadingMore, loadError, loadMore } = useBranchPosts(initialPosts, initialTotal);
  const featuredPosts = posts.slice(0, FEATURED_CARD_COUNT);
  const otherPosts = posts.slice(FEATURED_CARD_COUNT);

  if (posts.length === 0) {
    return (
      <section className={cn(HOME_CARD, 'flex flex-col items-center gap-3 px-6 py-16 text-center text-[15px] text-slate-400')}>
        <Newspaper className="h-8 w-8 text-slate-500" aria-hidden="true" />
        Chưa có bài viết.
      </section>
    );
  }

  return (
    <>
      <section className={POST_GRID}>
        {featuredPosts[0] && <LargePostCard post={featuredPosts[0]} />}
        {featuredPosts.slice(1).map((post) => (
          <GridPostCard
            key={post.id}
            post={post}
            label="Tin tức"
            fallbackImage={FALLBACK_STACKED_IMAGE}
            fallbackExcerpt="Cập nhật diễn biến mới nhất tại hệ thống rạp Cinesphere."
          />
        ))}
      </section>

      {(otherPosts.length > 0 || hasMore) && (
        <section className="mt-14 border-t border-white/10 pt-10 sm:mt-20">
          <h2 className="mb-7 font-display text-2xl font-bold tracking-[-0.01em] text-white sm:text-[28px]">Góc điện ảnh mới</h2>
          <div className={POST_GRID}>
            {otherPosts.map((post) => (
              <GridPostCard key={post.id} post={post} label="Review" fallbackImage={FALLBACK_GRID_IMAGE} />
            ))}
          </div>
          {hasMore && <LoadMoreButton isLoading={isLoadingMore} hasError={loadError} onClick={loadMore} />}
        </section>
      )}
    </>
  );
}
