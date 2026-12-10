import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '@/admin/layouts/AdminLayout';
import DashboardContent from '@/components/admin/content/DashboardContent';
import { getActionItemsCountApi } from '@/lib/api';
import {
  getDashboardPeriodMetrics,
  getDashboardRevenueSeries,
  getDashboardShowtimesToday,
  getDashboardTodayCards,
  type DashboardMetrics,
  type DashboardToday,
  type RevenueSeries,
  type ShowtimesToday
} from '@/lib/api/dashboard';
import type { ActionItemsCount } from '@/components/admin/dashboard/TodayCards';
import { useBranchOptions } from '@/components/admin/common/BranchFilterSelect';
import {
  periodValue,
  readDashboardFilters,
  saveDashboardFilters,
  type DashboardFilters
} from '@/components/admin/dashboard/dashboardPeriod';
import { useStaffStore } from '@/store/staffStore';
import { useStaffPermission } from '@/hooks/useStaffPermission';

// ============================================================
// DASHBOARD PAGE: loads the parts and hands them to DashboardContent
//   In this file, in order: the constants, the quiet refresh tick, the part loader, the page.
//   /today, /showtimes-today, action items   the "Hôm nay" row: the branch only; reloads by itself (see below)
//   /metrics  Top 5, top customers, tickets and orders, visit times: the branch and the "Kỳ xem"
//   /revenue-series  the revenue chart: the branch and the "Kỳ xem" (staff with the view_revenue right only)
//   The branch, the mode and the year are remembered in localStorage (dashboardPeriod.ts).
// ============================================================

/** How often the "Hôm nay" row reloads by itself while the tab is visible (orders and payments keep coming in) */
const TODAY_AUTO_REFRESH_MS = 3 * 60 * 1000;

/**
 * A number that goes up every intervalMs while the tab is visible. A hidden tab skips its ticks; when it is shown
 * again after a full interval, it ticks at once so the numbers are not old.
 */
function useVisibleTick(intervalMs: number) {
  const [tick, setTick] = useState(0);
  const lastTickAt = useRef(Date.now());

  useEffect(() => {
    const fire = () => {
      lastTickAt.current = Date.now();
      setTick((previous) => previous + 1);
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') fire();
    }, intervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastTickAt.current >= intervalMs) fire();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [intervalMs]);

  return tick;
}

/**
 * Runs a load when its inputs change; a newer load makes the answer of an older one be ignored.
 * A change of quietKey alone reloads quietly: isLoading stays false, so the cards keep their numbers (no skeleton,
 * no flicker) until the new ones arrive. updatedAt = when the last answer came.
 */
function useDashboardPart<T>(
  partName: string,
  load: (() => Promise<T>) | null,
  inputs: unknown[],
  onResult: (partName: string, failed: boolean) => void,
  quietKey = 0
) {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(load));
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const lastQuietKey = useRef(quietKey);

  useEffect(() => {
    if (!load) return;
    const isQuiet = lastQuietKey.current !== quietKey;
    lastQuietKey.current = quietKey;
    let isCancelled = false;
    if (!isQuiet) setIsLoading(true);
    load()
      .then((result) => {
        if (isCancelled) return;
        setData(result);
        setUpdatedAt(new Date());
        onResult(partName, false);
      })
      .catch((error) => {
        console.error(`Failed to load ${partName}:`, error);
        if (!isCancelled) onResult(partName, true);
      })
      .finally(() => {
        // Also after a quiet load: it may have replaced a normal load that was still running
        if (!isCancelled) setIsLoading(false);
      });
    return () => {
      isCancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...inputs, quietKey]);

  return { data, isLoading, updatedAt };
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const canViewRevenue = useStaffPermission('dashboard', 'view_revenue');
  const canOpenOrders = useStaffPermission('transactions', 'view');
  const canOpenPackages = useStaffPermission('tickets', 'view');
  const canOpenCustomers = useStaffPermission('users', 'view');
  const canOpenShowtimes = useStaffPermission('showtimes', 'view');
  const [activeTab, setActiveTab] = useState('dashboard');

  // ---- The branch and the "Kỳ xem" ----
  const [filters, setFilters] = useState<DashboardFilters>(readDashboardFilters);
  const changeFilters = useCallback((changes: Partial<DashboardFilters>) => {
    setFilters((previous) => {
      const next = { ...previous, ...changes };
      saveDashboardFilters(next);
      return next;
    });
  }, []);

  const { branches, loading: branchesLoading, failed: branchesFailed } = useBranchOptions();
  // A remembered branch the staff member may no longer see falls back to every branch
  useEffect(() => {
    if (branchesLoading || branchesFailed || !filters.branch) return;
    if (!branches.some((branch) => String(branch.id) === filters.branch)) changeFilters({ branch: '' });
  }, [branches, branchesLoading, branchesFailed, filters.branch, changeFilters]);

  // ---- Loading ----
  const [refreshKey, setRefreshKey] = useState(0);
  // Parts that failed to load are listed in a banner, because the cards would otherwise show 0 as if it were real data
  const [failedParts, setFailedParts] = useState<string[]>([]);
  const markResult = useCallback((partName: string, failed: boolean) => {
    setFailedParts((previous) => {
      const others = previous.filter((name) => name !== partName);
      return failed ? [...others, partName] : others;
    });
  }, []);

  const value = periodValue(filters);
  const todayTick = useVisibleTick(TODAY_AUTO_REFRESH_MS);
  const today = useDashboardPart<DashboardToday>(
    'số liệu hôm nay',
    () => getDashboardTodayCards(filters.branch),
    [refreshKey, filters.branch],
    markResult,
    todayTick
  );
  const showtimesToday = useDashboardPart<ShowtimesToday>(
    'lịch chiếu hôm nay',
    () => getDashboardShowtimesToday(filters.branch),
    [refreshKey, filters.branch],
    markResult,
    todayTick
  );
  const actionItems = useDashboardPart<ActionItemsCount>(
    'việc cần xử lý',
    canOpenOrders ? () => getActionItemsCountApi() : null,
    [refreshKey, canOpenOrders],
    markResult,
    todayTick
  );
  const metrics = useDashboardPart<DashboardMetrics>(
    'số liệu theo kỳ',
    () => getDashboardPeriodMetrics(filters.mode, value, filters.branch),
    [refreshKey, filters.branch, filters.mode, value],
    markResult
  );
  const series = useDashboardPart<RevenueSeries>(
    'doanh thu',
    canViewRevenue ? () => getDashboardRevenueSeries(filters.mode, value, filters.branch) : null,
    [refreshKey, filters.branch, filters.mode, value, canViewRevenue],
    markResult
  );

  const handleRefresh = () => setRefreshKey((previous) => previous + 1);

  const handleLogout = () => {
    clearStaff();
    navigate('/login');
  };

  return (
    <AdminLayout
      active={activeTab as any}
      setActive={setActiveTab as any}
      adminEmailState={staff?.email || 'admin@email.com'}
      handleLogout={handleLogout}
    >
      {failedParts.length > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>Không tải được: {failedParts.join(', ')}. Số 0 hiển thị bên dưới có thể không phải dữ liệu thật.</span>
          <button type="button" onClick={handleRefresh} className="shrink-0 font-semibold underline">
            Tải lại
          </button>
        </div>
      )}
      <DashboardContent
        filters={filters}
        onFiltersChange={changeFilters}
        branches={branches}
        branchesLoading={branchesLoading}
        branchesFailed={branchesFailed}
        isSuperAdmin={Boolean(staff?.isSuperAdmin)}
        today={today.data}
        todayUpdatedAt={today.updatedAt}
        actionItems={actionItems.data}
        isTodayLoading={today.isLoading || actionItems.isLoading}
        showtimesToday={showtimesToday.data}
        isShowtimesLoading={showtimesToday.isLoading}
        series={series.data}
        isSeriesLoading={series.isLoading}
        metrics={metrics.data}
        isMetricsLoading={metrics.isLoading}
        onRefresh={handleRefresh}
        canViewRevenue={canViewRevenue}
        canOpenOrders={canOpenOrders}
        canOpenPackages={canOpenPackages}
        canOpenCustomers={canOpenCustomers}
        canOpenShowtimes={canOpenShowtimes}
      />
    </AdminLayout>
  );
}
