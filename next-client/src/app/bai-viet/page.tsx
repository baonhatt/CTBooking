import { jsonLdString } from '@/lib/safe-html';
import type { Metadata } from 'next';
export const runtime = 'edge';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import { buildPostHref } from '@/lib/utils';
import UserLayout from '@/layouts/UserLayout';
import PostsSearchClient from '@/app/bai-viet/PostsSearchClient';
import PostsListClient, { POSTS_PAGE_SIZE } from '@/app/bai-viet/PostsListClient';

import { siteConfig } from '@/config/site';
import { cn } from '@/lib/utils';
import { HOME_CONTAINER, HOME_EYEBROW, PAGE_BOTTOM, PAGE_TITLE, PAGE_TOP } from '@/components/user/ui-kit';

const SITE_URL = siteConfig.domain;

export const metadata: Metadata = {
  title: 'Tin tức điện ảnh',
  description:
    'Tin tức phim ảnh, đánh giá phim mới và xu hướng công nghệ chiếu rạp tại Cinesphere.',
  alternates: { canonical: `${SITE_URL}/bai-viet` },
  openGraph: {
    title: 'Tin tức điện ảnh | Cinesphere Blog',
    description: 'Tin tức phim ảnh, đánh giá phim mới và xu hướng công nghệ chiếu rạp tại Cinesphere.',
    type: 'website',
    url: `${SITE_URL}/bai-viet`,
    locale: 'vi_VN',
    siteName: 'Cinesphere',
    images: [
      {
        url: '/og-default.jpg',
        width: 1200,
        height: 630,
        alt: 'Cinesphere Blog - Tin tức điện ảnh'
      }
    ]
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tin tức điện ảnh | Cinesphere Blog',
    description: 'Tin tức phim ảnh, đánh giá phim mới và xu hướng công nghệ chiếu rạp tại Cinesphere.',
    images: ['/og-default.jpg']
  }
};

// Server Component: the first page is full HTML at the edge, so search engines index it at once.
// No branch is known here, so it lists every post shown at some branch (the server leaves out posts not assigned to
// any branch), featured first. The list component then reloads it for the visitor's branch and pages it.
export default async function PostsPage() {
  let posts: PostItem[] = [];
  let total = 0;
  try {
    const res = await getPublicPosts({ page: 1, pageSize: POSTS_PAGE_SIZE, featured: true });
    posts = res.items ?? [];
    total = Number(res.total ?? posts.length);
  } catch {
    // Render trang trống nếu Worker lỗi tạm thời
  }

  const listSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Tin tức Cinesphere',
    description: 'Các bài viết, review phim và tin tức điện ảnh mới nhất tại Cinesphere.',
    url: `${SITE_URL}/bai-viet`,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: posts.map((post, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE_URL}${buildPostHref(post)}`,
        name: post.title
      }))
    }
  };

  return (
    <UserLayout>
      <div className={cn(PAGE_TOP, PAGE_BOTTOM)}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(listSchema) }} />
        <div className={HOME_CONTAINER}>
          {/* Header + Search: the title on the left, the search on the right from lg (under the title before) */}
          <header className="mb-8 flex flex-col gap-6 sm:mb-10 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className={cn(HOME_EYEBROW, 'text-cyan-300')}>Biên tập Cinesphere</p>
              <h1 className={cn(PAGE_TITLE, 'mt-2.5')}>Tin tức nổi bật</h1>
            </div>
            {/* Search: tách "use client" riêng để giữ phần còn lại là Server */}
            <PostsSearchClient />
          </header>

          {/* The list: server-rendered first page, then the visitor's branch with "Xem thêm" */}
          <PostsListClient initialPosts={posts} initialTotal={total} />
        </div>
      </div>
    </UserLayout>
  );
}
