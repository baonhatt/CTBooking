'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { getPublicPosts, type PostItem } from '@/lib/api/posts';
import Link from 'next/link';
import { useBranch } from '@/hooks/useBranch';

// Wait this long after the last key before asking the server, so typing a word sends one request
const SEARCH_DELAY_MS = 300;
// Results shown in the dropdown
const SEARCH_RESULT_COUNT = 8;

/**
 * The posts matching the search text, searched on the server (title and text) among the posts of the visitor's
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
    <div className="mt-6 lg:mt-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-4 lg:gap-8 relative z-20">
      <div className="relative w-full sm:w-64 lg:w-80 group">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm tiêu đề bài viết..."
          className="w-full pl-10 bg-[#0e1730] border border-white/[0.2] text-white placeholder:text-slate-400 h-11 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#00D2FF]"
        />

        {/* Search Results Dropdown */}
        {q.trim() && (
          <div className="absolute top-12 left-0 right-0 bg-[#06101f] border border-white/10 rounded-lg shadow-xl shadow-cyan-500/10 overflow-hidden">
            {isSearching && filtered.length === 0 ? (
              <div className="p-4 text-sm text-slate-400">Đang tìm...</div>
            ) : searchFailed ? (
              <div className="p-4 text-sm text-slate-400 flex items-center justify-between gap-3">
                <span>Không tải được kết quả, vui lòng thử lại.</span>
                <button
                  type="button"
                  onClick={retrySearch}
                  className="flex-shrink-0 text-[#00D2FF] font-medium hover:underline"
                >
                  Thử lại
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-4 text-sm text-slate-400">Không có kết quả.</div>
            ) : (
              <div className="max-h-80 overflow-y-auto custom-scrollbar">
                {filtered.map((p) => (
                  <Link
                    key={p.id}
                    href={`/bai-viet/${p.slug ? `${p.slug}-` : ''}${p.id}`}
                    className="flex items-center gap-3 p-3 hover:bg-white/5 border-b border-white/5 last:border-none transition-colors"
                    onClick={() => setQ('')}
                  >
                    {p.featured_image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.featured_image}
                        alt={p.title}
                        className="w-12 h-12 rounded object-cover flex-shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white line-clamp-1">{p.title}</p>
                      {p.excerpt && <p className="text-xs text-slate-400 line-clamp-1">{p.excerpt}</p>}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
