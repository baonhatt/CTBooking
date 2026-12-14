import { jsonLdString, addMissingImageAlt } from '@/lib/safe-html';
import type { Metadata } from 'next';
export const runtime = 'edge';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { ArrowLeft, CalendarDays, Clock, Eye } from 'lucide-react';
import UserLayout from '@/layouts/UserLayout';
import { getPostBySlugId, getPublicPosts, type PostItem } from '@/lib/api/posts';
import { buildPostHref, formatDate } from '@/lib/utils';
import PostSidebar from './PostSidebar';
import PostViewIncrementor from './PostViewIncrementor';
import BranchScoped from '@/components/user/posts/BranchScoped';
import { isPostAssigned } from '@/lib/post-branch';

import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';
import { HOME_BUTTON_QUIET, HOME_CARD, HOME_CONTAINER, PAGE_BOTTOM, PAGE_TOP } from '@/components/user/ui-kit';

const SITE_URL = siteConfig.domain;

// Average reading speed (words a minute) used for the "x phút đọc" label
const WORDS_PER_MINUTE = 200;

// How many related posts are shown under the article
const RELATED_POSTS = 3;

// ==== ARTICLE LOOK ====
/** The small category label ("Tin tức"), the same as on the cards of the news list */
const POST_CHIP = 'rounded-full bg-cyan-300/10 px-2.5 py-1 text-xs font-semibold text-cyan-300 ring-1 ring-inset ring-cyan-300/25';
/** The article's title: larger than a page title, it is the page's one subject */
const ARTICLE_TITLE = 'font-display text-[30px] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-[40px] lg:text-[44px]';
/**
 * The article body is HTML from the admin editor, so it is styled from its wrapper (the typography plugin is not
 * installed): 17 / 18 px text at line-height 1.75 in slate-200, white headings, cyan links, rounded pictures, quotes with
 * a cyan bar, tables with thin lines that scroll sideways on phones instead of widening the page.
 */
const ARTICLE_BODY = [
  'break-words text-[17px] leading-[1.75] text-slate-200 sm:text-[18px]',
  '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
  '[&_p]:my-5 [&_p]:text-slate-200',
  '[&_h1]:mb-4 [&_h1]:mt-12 [&_h1]:font-display [&_h1]:text-[28px] [&_h1]:font-bold [&_h1]:leading-tight [&_h1]:text-white',
  '[&_h2]:mb-4 [&_h2]:mt-12 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:leading-tight [&_h2]:text-white',
  '[&_h3]:mb-3 [&_h3]:mt-10 [&_h3]:font-display [&_h3]:text-xl [&_h3]:font-bold [&_h3]:leading-snug [&_h3]:text-white',
  '[&_h4]:mb-3 [&_h4]:mt-8 [&_h4]:text-lg [&_h4]:font-bold [&_h4]:text-white',
  '[&_strong]:font-semibold [&_strong]:text-white [&_b]:text-white',
  '[&_a]:text-cyan-300 [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-cyan-200',
  '[&_ol]:my-5 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-5 [&_ul]:list-disc [&_ul]:pl-6',
  '[&_li]:my-1.5 [&_li]:pl-1 [&_li]:text-slate-200 [&_li::marker]:text-cyan-300',
  '[&_img]:my-8 [&_img]:h-auto [&_img]:w-full [&_img]:rounded-2xl',
  '[&_figure]:my-8 [&_figure]:text-center [&_figure_img]:my-0 [&_figure_img]:w-full [&_figure_img]:rounded-2xl',
  '[&_figcaption]:mt-3 [&_figcaption]:text-sm [&_figcaption]:italic [&_figcaption]:text-slate-400',
  '[&_blockquote]:my-8 [&_blockquote]:rounded-r-xl [&_blockquote]:border-l-4 [&_blockquote]:border-cyan-300/70',
  '[&_blockquote]:bg-white/[0.04] [&_blockquote]:py-3 [&_blockquote]:pl-5 [&_blockquote]:pr-4 [&_blockquote]:italic [&_blockquote]:text-slate-300',
  '[&_table]:my-8 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:text-[15px]',
  '[&_th]:border [&_th]:border-white/10 [&_th]:bg-white/[0.06] [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-white',
  '[&_td]:border [&_td]:border-white/10 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top',
  '[&_hr]:my-10 [&_hr]:border-white/10',
  '[&_code]:rounded [&_code]:bg-white/[0.08] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[0.9em]',
  '[&_pre]:my-6 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-cs-deep [&_pre]:p-4',
  '[&_iframe]:my-8 [&_iframe]:aspect-video [&_iframe]:h-auto [&_iframe]:w-full [&_iframe]:rounded-2xl'
].join(' ');

// Minutes to read the article: the words of its HTML without the tags, never less than one
function estimateReadingMinutes(html: string): number {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(wordCount / WORDS_PER_MINUTE));
}

export async function generateStaticParams() {
  try {
    const pageSize = 100;
    let page = 1;
    let posts: Array<PostItem> = [];
    let total = 0;

    do {
      const res = await getPublicPosts({ page, pageSize });
      const fetchedItems = res.items ?? [];
      const filtered = fetchedItems.filter((p) => p.status === 'published' && isPostAssigned(p));
      posts = [...posts, ...filtered];
      total = res.total;
      page += 1;
      if (fetchedItems.length < pageSize) break;
    } while (posts.length < total);

    return posts.map((post) => ({ slug: post.slug ? `${post.slug}-${post.id}` : String(post.id) }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const post = await getPostBySlugId(params.slug).catch(() => null);

  if (!post || post.status !== 'published' || !isPostAssigned(post)) {
    return {
      title: 'Bài viết không tồn tại',
      robots: { index: false, follow: false }
    };
  }

  const canonicalUrl = post.canonical_url || `${SITE_URL}${buildPostHref(post)}`;
  const seoTitle = post.seo_title?.trim() || post.title;
  const description =
    post.meta_description?.trim() ||
    post.excerpt?.trim() ||
    `Đọc bài viết "${post.title}" tại Cinesphere - Rạp chiếu phim công nghệ hiện đại.`;
  const ogImage = post.og_image || post.featured_image || `${SITE_URL}/logo.svg`;

  return {
    title: seoTitle,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: seoTitle,
      description,
      type: 'article',
      url: canonicalUrl,
      publishedTime: post.published_at ? new Date(post.published_at).toISOString() : undefined,
      modifiedTime: post.updated_at ? new Date(post.updated_at).toISOString() : undefined,
      locale: 'vi_VN',
      siteName: 'Cinesphere',
      images: [{ url: ogImage, width: 1200, height: 630, alt: seoTitle }]
    },
    twitter: {
      card: 'summary_large_image',
      title: seoTitle,
      description,
      images: [ogImage]
    }
  };
}

export default async function PostDetailPage({ params }: { params: { slug: string } }) {
  const [post, allPostsRes] = await Promise.all([
    getPostBySlugId(params.slug).catch(() => null),
    // Three related posts are shown: one more in case the newest is this post itself
    getPublicPosts({ page: 1, pageSize: RELATED_POSTS + 1 }).catch(() => null)
  ]);

  // A post not assigned to any branch yet is not available anywhere
  if (!post || post.status !== 'published' || !isPostAssigned(post)) {
    notFound();
  }

  // The same post can be reached with any text before its id (an old slug, a typo, only the id). Send all of them to
  // the one real address with a permanent redirect, so search engines keep a single URL per post.
  const canonicalSlug = buildPostHref(post).replace('/bai-viet/', '');
  let requestedSlug = params.slug;
  try {
    requestedSlug = decodeURIComponent(params.slug);
  } catch {
    // a malformed address is simply redirected to the real one
  }
  if (requestedSlug !== canonicalSlug) {
    permanentRedirect(buildPostHref(post));
  }

  const relatedPosts = (allPostsRes?.items ?? [])
    .filter((p) => p.status === 'published' && isPostAssigned(p) && p.id !== post.id)
    .slice(0, RELATED_POSTS);

  const postUrl = `${SITE_URL}${buildPostHref(post)}`;
  const readingMinutes = estimateReadingMinutes(post.content || '');
  const publishedDate = new Date(post.published_at || post.created_at || Date.now());

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': post.schema_type || 'Article',
    headline: post.seo_title?.trim() || post.title,
    description: post.meta_description?.trim() || post.excerpt?.trim() || '',
    keywords: post.meta_keywords || '',
    image: post.og_image || post.featured_image || `${SITE_URL}/logo.svg`,
    datePublished: post.published_at
      ? new Date(post.published_at).toISOString()
      : post.created_at
        ? new Date(post.created_at).toISOString()
        : undefined,
    dateModified: post.updated_at
      ? new Date(post.updated_at).toISOString()
      : post.published_at
        ? new Date(post.published_at).toISOString()
        : undefined,
    author: { '@type': 'Organization', name: 'Cinesphere', url: SITE_URL },
    publisher: {
      '@type': 'Organization',
      name: 'Cinesphere',
      logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.svg` }
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl },
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: SITE_URL },
        { '@type': 'ListItem', position: 2, name: 'Tin tức', item: `${SITE_URL}/bai-viet` },
        { '@type': 'ListItem', position: 3, name: post.title, item: postUrl }
      ]
    }
  };

  return (
    <UserLayout>
      <PostViewIncrementor postId={post.id} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <div className={cn(PAGE_TOP, PAGE_BOTTOM)}>
        <div className={HOME_CONTAINER}>
          {/* The article and its sidebar: side by side from lg (sidebar 320 px), the sidebar under the article before */}
          <div className="mx-auto grid max-w-[1140px] grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
            <article className="min-w-0 lg:max-w-[760px]">
              {/* Back button */}
              <Link
                href="/bai-viet"
                className={cn(HOME_BUTTON_QUIET, '-ml-1 border-transparent bg-transparent px-3 text-sm text-slate-300 hover:text-white')}
              >
                <ArrowLeft className="h-4 w-4" />
                Quay lại danh sách bài viết
              </Link>

              {/* Cover: a plain picture above the title (covers often carry their own big text, so no title on top) */}
              {post.featured_image && (
                <div className="mt-5 aspect-[16/9] overflow-hidden rounded-[20px] border border-white/10 bg-cs-card">
                  <img src={post.featured_image} alt={post.title} className="h-full w-full object-cover object-center" />
                </div>
              )}

              <header className="mt-7">
                {/* Posts have no category of their own: the same label as every card of the news list */}
                <span className={POST_CHIP}>Tin tức</span>

                <h1 className={cn(ARTICLE_TITLE, 'mt-4')}>{post.title}</h1>

                {post.excerpt?.trim() && (
                  <p className="mt-4 text-[17px] italic leading-relaxed text-slate-300 sm:text-lg">
                    &ldquo;{post.excerpt.trim()}&rdquo;
                  </p>
                )}

                {/* Meta line: date, reading time, views */}
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-white/10 pb-6 text-[13px] font-medium text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                    {/* Same date style as the news list */}
                    {formatDate(publishedDate)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                    {readingMinutes} phút đọc
                  </span>
                  {(post.view_count ?? 0) >= 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <Eye className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                      {(post.view_count ?? 0).toLocaleString('vi-VN')} lượt xem
                    </span>
                  )}
                </div>
              </header>

              {/* The body: a reading column of at most 720 px */}
              <div
                className={cn(ARTICLE_BODY, 'mt-8 max-w-[720px]')}
                dangerouslySetInnerHTML={{
                  // The title goes into alt text, so it is escaped
                  __html: addMissingImageAlt(post.content || '', post.title)
                }}
              />
            </article>

            <PostSidebar postId={post.id} postTitle={post.title} postUrl={postUrl} />
          </div>

          {/* ── Related Posts ── */}
          {relatedPosts.length > 0 && (
            <section className="mx-auto mt-16 max-w-[1140px] border-t border-white/10 pt-10 sm:mt-20">
              <h2 className="font-display text-2xl font-bold tracking-[-0.01em] text-white sm:text-[28px]">Bài viết liên quan</h2>
              <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                {relatedPosts.map((item) => (
                  <BranchScoped key={item.id} scope={item}>
                    <Link
                      href={buildPostHref(item)}
                      className={cn(HOME_CARD, 'group flex h-full flex-col overflow-hidden transition-colors hover:border-cyan-300/30')}
                    >
                      {item.featured_image && (
                        <div className="aspect-[16/9] overflow-hidden">
                          <img
                            src={item.featured_image}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                          />
                        </div>
                      )}
                      <div className="flex flex-1 flex-col gap-2 p-5">
                        <p className="line-clamp-2 font-display text-lg font-bold leading-snug text-white transition-colors group-hover:text-cyan-300">
                          {item.title}
                        </p>
                        <p className="mt-auto text-[13px] text-slate-400">{formatDate(item.published_at || item.created_at)}</p>
                      </div>
                    </Link>
                  </BranchScoped>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </UserLayout>
  );
}
