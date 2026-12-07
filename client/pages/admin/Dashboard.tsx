import React, { useEffect, useState } from 'react';
import AdminLayout from '@/admin/layouts/AdminLayout';
import DashboardContent from '@/components/admin/content/DashboardContent';
import {
  getDashboardMetrics,
  getDashboardToday,
  getRevenueSeries,
  getActionItemsCountApi,
  getAdminBranchOptions,
  type DashboardToday,
  type RevenueSeries,
  type RevenueSeriesMode
} from '@/lib/api';
import type { ActionItemsCount } from '@/components/admin/dashboard/TodayCards';
import { useStaffStore } from '@/store/staffStore';
import { useStaffPermission } from '@/hooks/useStaffPermission';
import { useNavigate } from 'react-router-dom';

/** Today in Vietnam as "YYYY-MM-DD" (the browser may be in another time zone) */
function vnToday() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** The years offered in the "Năm" view: this year and the 3 before */
const YEAR_CHOICES = 4;

export default function DashboardPage() {
  const navigate = useNavigate();
  const staff = useStaffStore((state) => state.staff);
  const clearStaff = useStaffStore((state) => state.clearStaff);
  const canViewRevenue = useStaffPermission('dashboard', 'view_revenue');
  const canSeeActionItems = useStaffPermission('transactions', 'view');
  const [activeTab, setActiveTab] = useState('dashboard');
  const [metrics, setMetrics] = useState<any>({
    totalMovies: 0,
    totalToys: 0,
    totalUsers: 0,
    totalTransactions: 0,
    revenueTotal: 0,
    revenueByMethod: { cash: 0, vietqr: 0 },
    topTicketsWeek: [],
    paymentStats: [],
    topVipUsers: [],
    ticketUsage: { used: 0, total: 0 },
    paymentHealth: { paid: 0, pending: 0, failed: 0 },
    bookingHours: Array(24).fill(0)
  });

  // The year of the "Năm" view, of the Top 5 "Năm" tab and of the lower half (kept between visits)
  const currentYear = Number(vnToday().slice(0, 4));
  const yearOptions = Array.from({ length: YEAR_CHOICES }, (_, offset) => currentYear - offset);
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const stored = localStorage.getItem('dashboard_selected_year');
    const parsed_year = stored !== null && /^\d{4}$/.test(stored.trim()) ? Number(stored) : NaN;
    return Number.isInteger(parsed_year) && parsed_year >= 2020 && parsed_year <= currentYear + 1 ? parsed_year : currentYear;
  });

  useEffect(() => {
    localStorage.setItem('dashboard_selected_year', String(selectedYear));
  }, [selectedYear]);

  // "Phân tích doanh thu": the view and the chosen day / month (today and this month when the page opens)
  const [seriesMode, setSeriesMode] = useState<RevenueSeriesMode>('month');
  const [seriesDay, setSeriesDay] = useState<string>(() => vnToday());
  const [seriesMonth, setSeriesMonth] = useState<string>(() => vnToday().slice(0, 7));
  const [series, setSeries] = useState<RevenueSeries | null>(null);
  const [isSeriesLoading, setIsSeriesLoading] = useState(false);

  // The cards at the top
  const [today, setToday] = useState<DashboardToday | null>(null);
  const [actionItems, setActionItems] = useState<ActionItemsCount>(null);
  const [isTodayLoading, setIsTodayLoading] = useState(true);

  // Specific Loading States
  const [isPageLoading, setIsPageLoading] = useState(true);
  const [isTopTicketsLoading, setIsTopTicketsLoading] = useState(false);

  // Period for top tickets
  const [topPeriod, setTopPeriod] = useState<string>('week');

  // Global Refresh Key
  const [refreshKey, setRefreshKey] = useState(0);

  // Branch filter
  const [selectedBranchId, setSelectedBranchId] = useState<number | 'all' | null>(() => {
    const stored = localStorage.getItem('dashboard_selected_branch_id');
    if (stored !== null) {
      if (stored === 'all') return 'all';
      // Options are not loaded yet: accept only a positive integer here, checked again once options load
      if (/^\d+$/.test(stored) && Number(stored) > 0) return Number(stored);
      return staff?.isSuperAdmin ? 'all' : null;
    }
    if (staff?.isSuperAdmin) return 'all';
    return null;
  });
  const [branches, setBranches] = useState<any[]>([]);

  useEffect(() => {
    if (selectedBranchId !== null && selectedBranchId !== undefined) {
      localStorage.setItem('dashboard_selected_branch_id', String(selectedBranchId));
    }
  }, [selectedBranchId]);

  // Load branches accessible by staff
  useEffect(() => {
    (async () => {
      try {
        const { items } = await getAdminBranchOptions({ includeInactive: true });
        const branchItems = items || [];
        setBranches(branchItems);

        // If not superadmin, default to their first branch if none selected or invalid
        if (!staff?.isSuperAdmin && branchItems.length > 0) {
          const isValid =
            selectedBranchId !== null &&
            selectedBranchId !== 'all' &&
            branchItems.some((b: any) => b.id === selectedBranchId);
          if (!isValid && selectedBranchId !== 'all') {
            setSelectedBranchId(branchItems[0].id);
          }
        } else if (
          staff?.isSuperAdmin &&
          typeof selectedBranchId === 'number' &&
          branchItems.length > 0 &&
          !branchItems.some((b: any) => b.id === selectedBranchId)
        ) {
          // Stored branch no longer exists: fall back to all branches
          setSelectedBranchId('all');
        }
      } catch (error) {
        console.error('Error loading branches:', error);
      }
    })();
  }, [staff]);

  // Parts of the dashboard that failed to load. They are listed in a banner, because the cards would otherwise show 0
  // as if it were real data.
  const [failedParts, setFailedParts] = useState<string[]>([]);
  const markFailed = (partName: string) =>
    setFailedParts((previous) => (previous.includes(partName) ? previous : [...previous, partName]));
  const markLoaded = (partName: string) => setFailedParts((previous) => previous.filter((name) => name !== partName));

  const handleRefresh = () => {
    setRefreshKey((prev) => prev + 1);
  };

  // Load metrics when topPeriod, selectedYear, or refreshKey changes
  useEffect(() => {
    (async () => {
      try {
        setIsTopTicketsLoading(true);
        const data = await getDashboardMetrics(topPeriod, selectedYear, selectedBranchId);
        setMetrics(data);
        markLoaded('số liệu tổng quan');
      } catch (err) {
        console.error('Failed to load metrics:', err);
        markFailed('số liệu tổng quan');
      } finally {
        setIsTopTicketsLoading(false);
        setIsPageLoading(false);
      }
    })();
  }, [topPeriod, selectedYear, refreshKey, selectedBranchId]);

  // The cards at the top: today's numbers (every refresh and branch change) and the open action items
  useEffect(() => {
    let isCancelled = false;
    (async () => {
      try {
        setIsTodayLoading(true);
        const [todayData, actionData] = await Promise.all([
          getDashboardToday(selectedBranchId),
          canSeeActionItems ? getActionItemsCountApi() : Promise.resolve(null)
        ]);
        if (isCancelled) return;
        setToday(todayData);
        setActionItems(actionData);
        markLoaded('số liệu hôm nay');
      } catch (err) {
        console.error('Failed to load today numbers:', err);
        if (!isCancelled) markFailed('số liệu hôm nay');
      } finally {
        if (!isCancelled) setIsTodayLoading(false);
      }
    })();
    return () => {
      isCancelled = true;
    };
  }, [refreshKey, selectedBranchId, canSeeActionItems]);

  // "Phân tích doanh thu": loaded again when the view, the period, the branch or Làm mới changes
  const seriesPeriod = seriesMode === 'day' ? seriesDay : seriesMode === 'month' ? seriesMonth : String(selectedYear);
  useEffect(() => {
    if (!canViewRevenue) return;
    let isCancelled = false;
    (async () => {
      try {
        setIsSeriesLoading(true);
        const data = await getRevenueSeries(seriesMode, seriesPeriod, selectedBranchId);
        if (isCancelled) return;
        setSeries(data);
        markLoaded('doanh thu');
      } catch (err) {
        console.error('Failed to load revenue series:', err);
        if (!isCancelled) markFailed('doanh thu');
      } finally {
        if (!isCancelled) setIsSeriesLoading(false);
      }
    })();
    return () => {
      isCancelled = true;
    };
  }, [seriesMode, seriesPeriod, refreshKey, selectedBranchId, canViewRevenue]);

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
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
          <span>Không tải được: {failedParts.join(', ')}. Số 0 hiển thị bên dưới có thể không phải dữ liệu thật.</span>
          <button onClick={handleRefresh} className="font-semibold underline shrink-0">
            Tải lại
          </button>
        </div>
      )}
      <DashboardContent
        metrics={metrics}
        today={today}
        actionItems={actionItems}
        isTodayLoading={isTodayLoading}
        series={series}
        isSeriesLoading={isSeriesLoading}
        seriesMode={seriesMode}
        setSeriesMode={setSeriesMode}
        seriesDay={seriesDay}
        setSeriesDay={setSeriesDay}
        seriesMonth={seriesMonth}
        setSeriesMonth={setSeriesMonth}
        selectedYear={selectedYear}
        setSelectedYear={setSelectedYear}
        yearOptions={yearOptions}
        isPageLoading={isPageLoading}
        isTopTicketsLoading={isTopTicketsLoading}
        branches={branches}
        selectedBranchId={selectedBranchId}
        setSelectedBranchId={setSelectedBranchId}
        topPeriod={topPeriod}
        setTopPeriod={setTopPeriod}
        onRefresh={handleRefresh}
        canViewRevenue={canViewRevenue}
      />
    </AdminLayout>
  );
}
