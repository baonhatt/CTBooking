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

const SITE_URL = siteConfig.domain;

// Average reading speed (words a minute) used for the "x phút đọc" label
const WORDS_PER_MINUTE = 200;

// How many related posts are shown under the article
const RELATED_POSTS = 3;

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
    <UserLayout className="bg-[#050915]">
      <PostViewIncrementor postId={post.id} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <main className="pb-16">
        {/* Back button */}
        <div className="container mx-auto px-4 md:px-6 lg:px-8 pt-28 md:pt-36">
          <Link
            href="/bai-viet"
            className="inline-flex items-center gap-2 text-slate-300 hover:text-white hover:bg-white/10 bg-transparent px-3 py-2 rounded-md transition-colors text-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            Quay lại danh sách bài viết
          </Link>
        </div>

        {/* ── Hero Banner ── */}
        <section className="relative mt-4 min-h-[420px] w-full overflow-hidden md:min-h-[500px]">
          {post.featured_image ? (
            <img
              src={post.featured_image}
              alt={post.title}
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-b from-slate-800 to-slate-950" />
          )}
          {/* Darker behind the title: cover images often carry their own big text */}
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/75 to-black/40" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-transparent" />

          <div
            className="relative z-10 container mx-auto flex h-full min-h-[420px] flex-col justify-end px-4 pb-10 md:min-h-[500px] md:px-6 lg:px-8"
          >
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              {/* Posts have no category of their own: the same label as the news list's main card */}
              <span className="rounded-sm bg-yellow-400 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-black">
                Tin tức Cinesphere
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <CalendarDays className="h-4 w-4 text-cyan-400" />
                {/* Same date style as the news list */}
                {formatDate(publishedDate)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Clock className="h-4 w-4 text-cyan-400" />
                {readingMinutes} phút đọc
              </span>
            </div>

            <h1 className="text-white font-black leading-[1.1] tracking-tight text-3xl sm:text-4xl md:text-5xl lg:text-6xl max-w-4xl">
              {post.title}
            </h1>

            {post.excerpt?.trim() && (
              <p className="mt-5 text-slate-300 italic text-base md:text-lg max-w-3xl leading-relaxed">
                &ldquo;{post.excerpt.trim()}&rdquo;
              </p>
            )}

            {(post.view_count ?? 0) >= 0 && (
              <div className="mt-4 inline-flex items-center gap-1.5 text-slate-400 text-xs">
                <Eye className="w-4 h-4 text-cyan-400" />
                {(post.view_count ?? 0).toLocaleString('vi-VN')} lượt xem
              </div>
            )}
          </div>
        </section>

        {/* ── Article + Sidebar ── */}
        <div className="container mx-auto px-4 md:px-6 lg:px-8 mt-10">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
            <article className="lg:col-span-8">
              <div className="rounded-2xl md:rounded-3xl neon-border bg-white/5 p-6 md:p-10">
                <div
                  className="text-base leading-8 text-slate-200 md:text-[17px] [&_h1]:text-white [&_h1]:font-black [&_h1]:text-3xl [&_h1]:mt-8 [&_h2]:text-white [&_h2]:font-extrabold [&_h2]:text-2xl [&_h2]:mt-8 [&_h3]:text-white [&_h3]:font-bold [&_h3]:text-xl [&_h3]:mt-6 [&_p]:text-slate-200 [&_p]:mb-4 [&_strong]:text-white [&_a]:text-cyan-300 [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-4 [&_li]:text-slate-200 [&_li]:mb-1 [&_img]:rounded-xl [&_img]:my-6 [&_img]:w-full [&_blockquote]:border-l-4 [&_blockquote]:border-cyan-400 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-slate-300 [&_blockquote]:my-4 [&_figure]:my-6 [&_figure]:text-center [&_figure_img]:rounded-xl [&_figure_img]:w-full [&_figure_img]:my-0 [&_figcaption]:mt-2 [&_figcaption]:text-xs [&_figcaption]:text-slate-400 [&_figcaption]:italic"
                  dangerouslySetInnerHTML={{
                    // The title goes into alt text, so it is escaped
                    __html: addMissingImageAlt(post.content || '', post.title)
                  }}
                />
              </div>
            </article>

            <PostSidebar postId={post.id} postTitle={post.title} postUrl={postUrl} />
          </div>
        </div>

        {/* ── Related Posts ── */}
        {relatedPosts.length > 0 && (
          <section className="container mx-auto px-4 md:px-6 lg:px-8 mt-12">
            <div className="max-w-6xl mx-auto">
              <h3 className="text-white text-2xl font-black">Bài viết liên quan</h3>
              <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                {relatedPosts.map((item) => (
                  <BranchScoped key={item.id} scope={item}>
                  <Link
                    href={buildPostHref(item)}
                    className="block h-full rounded-2xl neon-border bg-white/5 hover:bg-white/[0.1] transition-colors p-4"
                  >
                    {item.featured_image && (
                      <img
                        src={item.featured_image}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-36 object-cover rounded-xl mb-3"
                      />
                    )}
                    <p className="text-white font-bold line-clamp-2">{item.title}</p>
                    <p className="text-slate-400 text-xs mt-2">
                      {formatDate(item.published_at || item.created_at)}
                    </p>
                  </Link>
                  </BranchScoped>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
    </UserLayout>
  );
}
