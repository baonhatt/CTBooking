import { jsonLdString } from '@/lib/safe-html';
import type { Metadata } from 'next';
export const runtime = 'edge';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import { buildPostHref } from '@/lib/utils';
import UserLayout from '@/layouts/UserLayout';
import PostsSearchClient from '@/app/bai-viet/PostsSearchClient';
import PostsListClient, { POSTS_PAGE_SIZE } from '@/app/bai-viet/PostsListClient';

import { siteConfig } from '@/config/site';

const SITE_URL = siteConfig.domain;

export const metadata: Metadata = {
  title: 'Tin Tức Điện Ảnh',
  description:
    'Cập nhật tin tức phim ảnh, review đánh giá các siêu phẩm phòng vé và xu hướng công nghệ chiếu rạp mới nhất tại Cinesphere.',
  alternates: { canonical: `${SITE_URL}/bai-viet` },
  openGraph: {
    title: 'Tin Tức Điện Ảnh | Cinesphere Blog',
    description: 'Khám phá các tin tức điện ảnh độc quyền và review khách quan từ đội ngũ chuyên gia Cinesphere.',
    type: 'website',
    url: `${SITE_URL}/bai-viet`,
    locale: 'vi_VN',
    siteName: 'Cinesphere',
    images: [
      {
        url: '/og-default.jpg',
        width: 1200,
        height: 630,
        alt: 'Cinesphere Blog - Tin Tức Điện Ảnh'
      }
    ]
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tin Tức Điện Ảnh | Cinesphere Blog',
    description: 'Khám phá các tin tức điện ảnh độc quyền và review khách quan từ đội ngũ chuyên gia Cinesphere.',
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
    <UserLayout className="bg-[#050915]">
      <main className="pt-28 md:pt-36 pb-12 md:pb-24 bg-[#050915] min-h-screen font-sans">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(listSchema) }} />
        <section className="container mt-6 mx-auto px-4 md:px-6 lg:px-8">
          {/* Header + Search */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between border-b border-white/10 pb-6 mb-10">
            <div>
              <p className="text-[#7BB1FF] text-xs md:text-sm font-bold uppercase tracking-[0.15em] mb-2">
                Cinesphere Editorial
              </p>
              <h1 className="text-3xl md:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
                Tin Tức Nổi Bật
              </h1>
            </div>
            {/* Search: tách "use client" riêng để giữ phần còn lại là Server */}
            <PostsSearchClient />
          </div>
        </section>

        {/* The list: server-rendered first page, then the visitor's branch with "Xem thêm" */}
        <PostsListClient initialPosts={posts} initialTotal={total} />
      </main>
    </UserLayout>
  );
}
