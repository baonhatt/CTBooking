import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { ADMIN_CARD } from '@/components/admin/common/adminTokens';
import { branch_option_label } from '@/components/admin/common/BranchFilterSelect';
import type { ShowtimesToday, ShowtimesTodayBranch } from '@/lib/api/dashboard';
import { DASHBOARD_HINT } from './DashboardCard';

// ============================================================
// DASHBOARD: "LỊCH CHIẾU HÔM NAY" (under the "Hôm nay" cards)
//   In this file, in order: the line of one branch, the total, the card.
//   A slim card over the whole width: the total at the left, one chip per branch at the right (they wrap). With one
//   branch there are no chips; the total says its opening hours instead.
//   The schedule repeats every day, so these are the showtimes of the schedule itself, counted like the website
//   shows them (see getShowtimesTodayImpl). Opens /showtimes when the staff member may view it.
// ============================================================

type ShowtimesTodayCardProps = {
  showtimes: ShowtimesToday | null;
  isLoading: boolean;
  canOpenShowtimes: boolean;
};

const CHIP_CLASS = 'inline-flex max-w-full items-baseline gap-1.5 rounded-lg border px-2.5 py-1 text-xs';
const NOT_SHOWN_TITLE = 'Suất của phim đang ngừng, đã xóa hoặc không còn chiếu ở chi nhánh này: khách không thấy';

/** Whether customers can book at the branch today */
function isRunning(branch: ShowtimesTodayBranch) {
  return branch.is_active && branch.is_open;
}

/* ---------- One branch ---------- */

/** What follows the name of a branch: its count, or why it has none */
function branchStateText(branch: ShowtimesTodayBranch) {
  if (!branch.is_active) return 'đang ẩn';
  if (!branch.is_open) return 'đóng cửa';
  if (branch.slots === 0) return 'không có suất';
  return `${branch.slots} suất · còn ${branch.remaining}`;
}

function BranchChip({ branch }: { branch: ShowtimesTodayBranch }) {
  const isEmpty = isRunning(branch) && branch.slots === 0;
  const tone = !isRunning(branch)
    ? 'border-slate-200 bg-slate-50 text-slate-400'
    : isEmpty
      ? 'border-amber-200 bg-amber-50 text-amber-800'
      : 'border-slate-200 bg-white text-slate-600';
  return (
    <span className={cn(CHIP_CLASS, tone)} title={branch.branch_name}>
      <span className="min-w-0 truncate font-semibold">{branch_option_label(branch.branch_name)}</span>
      <span className="shrink-0 tabular-nums">{branchStateText(branch)}</span>
      {branch.not_shown > 0 && (
        <span className="shrink-0 font-medium text-amber-700" title={NOT_SHOWN_TITLE}>
          · {branch.not_shown} suất khách không thấy
        </span>
      )}
    </span>
  );
}

/* ---------- The total ---------- */

/** The line under the total: what is left today, and the hours when there is a single branch */
function totalHint(showtimes: ShowtimesToday) {
  const running = showtimes.branches.filter(isRunning);
  if (showtimes.branches.length > 0 && running.length === 0) {
    return showtimes.branches.length === 1 ? 'Chi nhánh đang ẩn hoặc đóng cửa' : 'Các chi nhánh đang ẩn hoặc đóng cửa';
  }
  if (showtimes.total.slots === 0) return 'Chưa có suất nào trong lịch chiếu';
  const left = showtimes.total.remaining > 0 ? `còn ${showtimes.total.remaining} suất chưa chiếu` : 'đã chiếu hết suất hôm nay';
  const single = showtimes.branches.length === 1 ? showtimes.branches[0] : null;
  const hours = single?.first_start && single.last_end ? ` · ${single.first_start}–${single.last_end}` : '';
  return `${left}${hours}`;
}

function TotalBlock({ showtimes }: { showtimes: ShowtimesToday }) {
  const single = showtimes.branches.length === 1 ? showtimes.branches[0] : null;
  return (
    <div className="min-w-0">
      <p className="text-xl font-bold tabular-nums text-slate-900">
        {showtimes.total.slots} <span className="text-sm font-semibold text-slate-500">suất</span>
      </p>
      <p className={cn('mt-0.5', DASHBOARD_HINT)}>{totalHint(showtimes)}</p>
      {single && single.not_shown > 0 && (
        <p className="mt-0.5 text-xs font-medium text-amber-700" title={NOT_SHOWN_TITLE}>
          {single.not_shown} suất khách không thấy
        </p>
      )}
    </div>
  );
}

/* ---------- The card ---------- */

export function ShowtimesTodayCard({ showtimes, isLoading, canOpenShowtimes }: ShowtimesTodayCardProps) {
  const navigate = useNavigate();
  const hasChips = Boolean(showtimes && showtimes.branches.length > 1);

  const content = (
    <>
      <div className="flex shrink-0 flex-col gap-1 lg:w-56">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-600">Lịch chiếu hôm nay</p>
          {canOpenShowtimes && <span className="shrink-0 text-xs font-semibold text-blue-600 lg:hidden">Mở →</span>}
        </div>
        {!showtimes ? (
          isLoading ? <Skeleton className="mt-1 h-7 w-24 rounded-lg" /> : <p className={DASHBOARD_HINT}>Chưa tải được</p>
        ) : (
          <TotalBlock showtimes={showtimes} />
        )}
      </div>
      {hasChips && (
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          {showtimes!.branches.map((branch) => (
            <BranchChip key={branch.branch_id} branch={branch} />
          ))}
        </div>
      )}
      {canOpenShowtimes && (
        <span className="ml-auto hidden shrink-0 self-start text-xs font-semibold text-blue-600 lg:inline">Mở lịch chiếu →</span>
      )}
    </>
  );

  const className = cn(ADMIN_CARD, 'flex w-full min-w-0 flex-col gap-3 p-4 text-left lg:flex-row lg:items-center lg:gap-5');
  if (!canOpenShowtimes) return <div className={className}>{content}</div>;
  return (
    <button
      type="button"
      onClick={() => navigate('/showtimes')}
      aria-label={`Lịch chiếu hôm nay: ${showtimes?.total.slots ?? 0} suất. Bấm để mở lịch chiếu.`}
      className={cn(
        className,
        'transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40'
      )}
    >
      {content}
    </button>
  );
}
