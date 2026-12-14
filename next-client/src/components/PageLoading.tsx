// The screen shown while a page loads (the loading.tsx files, ProtectedRoute): the page's navy and one small cyan
// spinner, nothing else that moves, so it stays light on weak phones.
export default function PageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-cs-navy">
      {/* role="status" so a screen reader says the page is loading */}
      <div className="flex flex-col items-center gap-4" role="status">
        <div className="relative h-10 w-10">
          <div className="absolute inset-0 rounded-full border-2 border-white/10" />
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-cyan-300" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Đang tải...</p>
      </div>
    </div>
  );
}
