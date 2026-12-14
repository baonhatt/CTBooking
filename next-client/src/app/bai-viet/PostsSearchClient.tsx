'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import Link from 'next/link';
import { useBranch } from '@/hooks/useBranch';
import { cn } from '@/lib/utils';
import { FIELD_INPUT } from '@/components/user/ui-kit';

// Wait this long after the last key before asking the server, so typing a word sends one request
const SEARCH_DELAY_MS = 300;
// Results shown in the dropdown
const SEARCH_RESULT_COUNT = 8;

/**
 * The posts whose title matches the search text, searched on the server among the posts of the visitor's
 * branch, the same rule as the list. An empty text gives no results and no request.
 */
function usePostSearch(searchText: string) {
  const { selectedBranch } = useBranch();
  const branchId = selectedBranch?.id ? Number(selectedBranch.id) : null;
  const [results, setResults] = useState<PostItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  // The last search failed (network or server), told apart from a real empty result
  const [searchFailed, setSearchFailed] = useState(false);
  // Bumped by "Thử lại" to run the same search again
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const trimmedText = searchText.trim();
    if (!trimmedText) {
      setResults([]);
      setSearchFailed(false);
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearchFailed(false);
    setIsSearching(true);
    const timer = setTimeout(() => {
      getPublicPosts({
        page: 1,
        pageSize: SEARCH_RESULT_COUNT,
        q: trimmedText,
        branchId,
        featured: true,
        signal: controller.signal
      })
        .then((response) => setResults(response.items ?? []))
        .catch((error) => {
          if (error?.name !== 'AbortError') {
            setResults([]);
            setSearchFailed(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchText, branchId, retryCount]);

  const retrySearch = () => setRetryCount((count) => count + 1);

  return { results, isSearching, searchFailed, retrySearch };
}

export default function PostsSearchClient() {
  const [q, setQ] = useState('');
  const { results: filtered, isSearching, searchFailed, retrySearch } = usePostSearch(q);

  return (
    <div className="relative z-20 w-full lg:w-[360px]">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Tìm tiêu đề bài viết..."
        className={cn(FIELD_INPUT, 'pl-11')}
      />

      {/* Search Results Dropdown */}
      {q.trim() && (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] overflow-hidden rounded-xl border border-white/10 bg-cs-field shadow-xl shadow-black/40">
          {isSearching && filtered.length === 0 ? (
            <div className="p-4 text-sm text-slate-400">Đang tìm...</div>
          ) : searchFailed ? (
            <div className="flex items-center justify-between gap-3 py-1 pl-4 pr-2 text-sm text-slate-400">
              <span>Không tải được kết quả, vui lòng thử lại.</span>
              <button
                type="button"
                onClick={retrySearch}
                className="min-h-[44px] flex-shrink-0 rounded-lg px-3 font-semibold text-cyan-300 hover:bg-white/[0.06]"
              >
                Thử lại
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-4 text-sm text-slate-400">Không có kết quả.</div>
          ) : (
            <div className="custom-scrollbar max-h-80 overflow-y-auto">
              {filtered.map((p) => (
                <Link
                  key={p.id}
                  href={`/bai-viet/${p.slug ? `${p.slug}-` : ''}${p.id}`}
                  className="flex min-h-[56px] items-center gap-3 border-b border-white/[0.06] px-3 py-2.5 transition-colors last:border-none hover:bg-white/[0.06]"
                  onClick={() => setQ('')}
                >
                  {p.featured_image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.featured_image}
                      alt={p.title}
                      className="h-12 w-16 flex-shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm font-semibold text-white">{p.title}</p>
                    {p.excerpt && <p className="line-clamp-1 text-xs text-slate-400">{p.excerpt}</p>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
