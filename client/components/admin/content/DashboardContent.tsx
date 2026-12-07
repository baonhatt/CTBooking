import React from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/common/EmptyState';
import { ADMIN_BTN_OUTLINE, ADMIN_TEXT } from '@/components/admin/common/adminTokens';
import {
  Package,
  Users,
  TrendingUp,
  Loader2,
  RefreshCcw,
  Trophy,
  Activity,
  Clock,
  Building2,
  Info
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { BranchName } from '@/components/admin/BranchName';
import type { DashboardToday, RevenueSeries, RevenueSeriesMode } from '@/lib/api';
import { TodayCards, type ActionItemsCount } from '@/components/admin/dashboard/TodayCards';
import { RevenueAnalysisCard } from '@/components/admin/dashboard/RevenueAnalysisCard';

interface Metrics {
  totalMovies: number;
  totalToys: number;
  totalUsers: number;
  totalTransactions: number;
  // The money fields are missing when the staff member has no view_revenue right (revenue_hidden is then true)
  revenue_hidden?: boolean;
  revenueTotal?: number;
  revenueByMethod?: { cash: number; vietqr: number };
  topTicketsWeek: Array<{ id: number; title: string; revenue?: number; count: number; branchNames?: string[] }>;
  paymentStats: Array<{ method: string; revenue?: number; count: number }>;
  topVipUsers?: Array<{ userId: number; name?: string; email: string; totalSpent: number; bookingCount: number }>;
  ticketUsage: { used: number; total: number };
  paymentHealth: { paid: number; pending: number; failed: number };
  bookingHours: number[];
  revenueBreakdown?: { movie: number; vr: number };
  checkinTraffic?: number[];
  voucherImpact?: number;
  ticketBurnRate?: number;
  customerRetention?: { newUsers: number; returningUsers: number };
}

interface Props {
  metrics: Metrics;
  today: DashboardToday | null;
  actionItems: ActionItemsCount;
  isTodayLoading: boolean;
  series: RevenueSeries | null;
  isSeriesLoading: boolean;
  seriesMode: RevenueSeriesMode;
  setSeriesMode: (mode: RevenueSeriesMode) => void;
  seriesDay: string;
  setSeriesDay: (day: string) => void;
  seriesMonth: string;
  setSeriesMonth: (month: string) => void;
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  yearOptions: number[];
  isPageLoading?: boolean;
  isTopTicketsLoading?: boolean;
  topPeriod: string;
  setTopPeriod: (period: string) => void;
  onRefresh: () => void;
  branches?: Array<{ id: number; name: string }>;
  selectedBranchId?: number | 'all' | null;
  setSelectedBranchId?: (id: any) => void;
  canViewRevenue?: boolean;
}

export default function DashboardContent({
  metrics,
  today,
  actionItems,
  isTodayLoading,
  series,
  isSeriesLoading,
  seriesMode,
  setSeriesMode,
  seriesDay,
  setSeriesDay,
  seriesMonth,
  setSeriesMonth,
  selectedYear,
  setSelectedYear,
  yearOptions,
  isPageLoading = false,
  isTopTicketsLoading = false,
  topPeriod,
  setTopPeriod,
  onRefresh,
  branches = [],
  selectedBranchId = 'all',
  setSelectedBranchId,
  canViewRevenue = true
}: Props) {
  const LoadingOverlay = () => (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/60 backdrop-blur-[1px] rounded-xl animate-in fade-in duration-300">
      <div className="flex flex-col items-center gap-2">
        <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
        <span className="text-[11px] font-bold text-blue-600">Đang xử lý...</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 font-sans">
      {/* Header section standardized */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-800">Bảng điều khiển</h1>
          <p className="mt-0.5 text-sm text-slate-500">Doanh thu tính theo lúc khách trả tiền • Số liệu lúc mở trang (bấm Làm mới để cập nhật)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 xl:shrink-0 xl:flex-nowrap">
          {/* Branch Selector */}
          {branches && branches.length > 0 && setSelectedBranchId && (
            <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-sm">
              <Building2 size={16} className="text-slate-500 shrink-0" />
              <select
                value={String(selectedBranchId ?? 'all')}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBranchId(val === 'all' ? 'all' : Number(val));
                }}
                className="bg-transparent text-slate-700 font-medium text-sm border-none focus:ring-0 cursor-pointer outline-none pr-1"
              >
                <option value="all">Tất cả chi nhánh ({branches.length})</option>
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button onClick={onRefresh} className={`${ADMIN_BTN_OUTLINE} flex items-center gap-2`} title={ADMIN_TEXT.refresh}>
            <RefreshCcw size={16} className={isPageLoading ? 'animate-spin text-blue-600' : ''} />
            {ADMIN_TEXT.refresh}
          </button>
        </div>
      </div>

      {/* The numbers used every day */}
      <TodayCards today={today} actionItems={actionItems} isLoading={isTodayLoading} />

      {/* Revenue and Top 5 side by side from 1280px; below that each takes the full width (at 1024 the Top 5 column
          was too narrow for a package name) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        {/* Revenue per day / month / year against the period before */}
        <div className="min-w-0 xl:col-span-2">
          <RevenueAnalysisCard
            canViewRevenue={canViewRevenue && !metrics.revenue_hidden}
            mode={seriesMode}
            onModeChange={setSeriesMode}
            day={seriesDay}
            onDayChange={setSeriesDay}
            month={seriesMonth}
            onMonthChange={setSeriesMonth}
            year={selectedYear}
            onYearChange={setSelectedYear}
            yearOptions={yearOptions}
            series={series}
            isLoading={isSeriesLoading}
            showBranchSplit={selectedBranchId === 'all' && branches.length > 1}
          />
        </div>

        {/* Top Ticket Packages Period Filtered: as tall as its list (not stretched to the revenue card beside it) */}
        <Card className="rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col relative xl:self-start">
          {isTopTicketsLoading && <LoadingOverlay />}
          <CardHeader className="p-6 border-b border-slate-50 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2 whitespace-nowrap">
                <Package className="w-5 h-5 text-amber-500" /> Top 5 gói vé
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="w-4 h-4 text-slate-400 hover:text-amber-500 cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[250px] text-center font-normal capitalize-none normal-case tracking-normal">
                      <p className="text-xs text-slate-700">5 gói được mua nhiều nhất trong kỳ đã chọn.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </CardTitle>
            </div>

            <div className="flex bg-amber-50/50 p-1 rounded-xl items-center">
              {[
                { id: 'week', label: 'Tuần' },
                { id: 'month', label: 'Tháng' },
                { id: 'year', label: 'Năm' }
              ].map((btn) => (
                <button
                  key={btn.id}
                  onClick={() => setTopPeriod(btn.id)}
                  className={`flex-1 whitespace-nowrap py-1.5 rounded-lg text-[11px] font-bold tracking-wide transition-all duration-300 ${
                    topPeriod === btn.id
                      ? 'bg-white text-amber-600 shadow-sm border border-amber-100'
                      : 'text-amber-400 hover:text-amber-500 hover:bg-amber-100/30'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-4 flex-1">
            <div className="space-y-2">
              {isTopTicketsLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-4 p-3">
                    <Skeleton className="w-8 h-8 rounded-lg" />
                    <div className="flex-1">
                      <Skeleton className="h-4 w-3/4 mb-2" />
                      <Skeleton className="h-2 w-1/2" />
                    </div>
                  </div>
                ))
              ) : metrics.topTicketsWeek.length === 0 ? (
                <EmptyState title="Chưa có dữ liệu" icon={<Package className="h-6 w-6" />} />
              ) : (
                metrics.topTicketsWeek.map((pkg, idx) => (
                  <div
                    key={idx}
                    className="group flex items-center gap-4 p-3 rounded-xl hover:bg-slate-50 transition-all cursor-default border border-transparent hover:border-slate-100"
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shadow-sm ${
                        idx === 0
                          ? 'bg-amber-500 text-white'
                          : idx === 1
                            ? 'bg-slate-300 text-white'
                            : idx === 2
                              ? 'bg-orange-400 text-white'
                              : 'bg-slate-50 text-slate-400'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-800 truncate group-hover:text-blue-600 transition-colors">
                        {pkg.title}
                      </p>
                      {/* Which branch sold it: two packages of the same name in two branches are told apart */}
                      {pkg.branchNames && pkg.branchNames.length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {pkg.branchNames.map((branchName) => (
                            <BranchName key={branchName} name={branchName} layout="inline" className="text-slate-500" />
                          ))}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-400 font-bold">
                        {pkg.revenue !== undefined ? 'Doanh thu: ' + pkg.revenue.toLocaleString('vi-VN') + ' đ' : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold tabular-nums text-slate-900">
                        {pkg.count} <span className="text-[11px] text-slate-400">vé</span>
                      </p>
                      <div className="flex items-center justify-end gap-1 mt-0.5">
                        {idx < 3 ? (
                          <>
                            <TrendingUp className="w-2.5 h-2.5 text-emerald-500" />
                            <span className="text-[11px] font-bold text-emerald-500">TOP {idx + 1}</span>
                          </>
                        ) : (
                          <span className="text-[11px] font-bold text-slate-300">TOP {idx + 1}</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* TOP VIP USERS */}
        <Card className="rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden relative">
          {isPageLoading && <LoadingOverlay />}
          <div className="p-6 bg-blue-600 text-white flex justify-between items-center">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Khách chi nhiều nhất {selectedYear}
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="w-4 h-4 text-blue-200 hover:text-white cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[250px] text-center font-normal normal-case tracking-normal">
                      <p className="text-xs text-slate-700">Khách có tổng chi tiêu cao nhất trong năm.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </h3>
              <p className="text-[11px] text-blue-100 font-bold">
                Theo tổng tiền đã thanh toán
              </p>
            </div>
            <div className="p-2 bg-blue-500 rounded-lg">
              <Trophy size={18} />
            </div>
          </div>
          <div className="divide-y divide-slate-50 flex-1 flex flex-col min-h-[350px]">
            {metrics.revenue_hidden ? (
              <div className="flex-1 flex flex-col items-center justify-center">
                <EmptyState title="Không có quyền xem doanh thu" icon={<Users className="h-6 w-6" />} />
              </div>
            ) : metrics.topVipUsers?.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center">
                <EmptyState title="Chưa có dữ liệu" icon={<Users className="h-6 w-6" />} />
              </div>
            ) : (
              metrics.topVipUsers?.map((user: any, idx) => (
                <div
                  key={user.userId || idx}
                  className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors group"
                >
                  <div className="flex items-center gap-4">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs border ${
                        idx === 0
                          ? 'bg-amber-100 text-amber-700 border-amber-200'
                          : idx === 1
                            ? 'bg-slate-100 text-slate-700 border-slate-200'
                            : idx === 2
                              ? 'bg-orange-100 text-orange-700 border-orange-200'
                              : 'bg-slate-50 text-slate-400 border-slate-100'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 mb-0.5 group-hover:text-blue-600 transition-colors truncate max-w-[150px]">
                        {user.name || user.email.split('@')[0]}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate max-w-[150px]" title={user.email}>
                        {user.email}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-400 ">
                          {user.bookingCount} đơn
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold tabular-nums text-slate-900">{user.totalSpent.toLocaleString('vi-VN')} đ</p>
                    <div className="flex items-center justify-end gap-1 mt-0.5">
                      <span className="text-[11px] font-bold text-blue-500 ">
                        Đã chi
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* SYSTEM HEALTH & OPERATIONS */}
        <Card className="rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden relative">
          {isPageLoading && <LoadingOverlay />}
          <div className="p-6 bg-slate-900 text-white flex justify-between items-center">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                Hệ thống & vận hành
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="w-4 h-4 text-slate-500 hover:text-emerald-400 cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[250px] text-center font-normal normal-case tracking-normal">
                      <p className="text-xs text-slate-700">Các chỉ số vận hành chính: tỷ lệ soát vé, tình trạng thanh toán và tỷ lệ khách quay lại.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </h3>
              <p className="text-[11px] text-slate-400 font-bold">
                Chỉ số vận hành
              </p>
            </div>
            <div className="p-2 bg-slate-800 rounded-lg">
              <Activity size={18} className="text-emerald-400" />
            </div>
          </div>

          <div className="p-6 space-y-8 flex-1">
            {/* 1. Ticket Usage Gauge */}
            <div className="space-y-4">
              <div className="flex justify-between items-end">
                <div>
                  <div className="flex items-center gap-1">
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-1">
                      Tỷ lệ sử dụng vé
                    </p>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors mb-1" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                          <p className="text-[11px] text-slate-700">Số vé đã soát so với tổng số vé đã bán, cho biết bao nhiêu khách thực sự đến rạp.</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  <h4 className="text-lg font-bold text-slate-900">
                    {metrics.ticketUsage.used} / {metrics.ticketUsage.total}{' '}
                    <span className="text-[11px] text-slate-400 font-bold uppercase">Vé đã soát</span>
                  </h4>
                </div>
                <span className="text-2xl font-bold text-blue-600">
                  {metrics.ticketUsage.total > 0
                    ? Math.round((metrics.ticketUsage.used / metrics.ticketUsage.total) * 100)
                    : 0}
                  %
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-blue-600 transition-all duration-1000 ease-out"
                  style={{
                    width: `${metrics.ticketUsage.total > 0 ? (metrics.ticketUsage.used / metrics.ticketUsage.total) * 100 : 0}%`
                  }}
                />
              </div>
            </div>

            {/* 2. Payment Success Rate */}
            <div className="space-y-4">
              <div className="flex items-center gap-1">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Tình trạng thanh toán</p>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                      <p className="text-[11px] text-slate-700">Số đơn theo tình trạng thanh toán: Đã thanh toán, Chờ thanh toán, Hủy hoặc hết hạn. Giúp phát hiện sớm khi thanh toán gặp sự cố.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <div className="flex gap-1 h-3 rounded-full overflow-hidden">
                {(() => {
                  const total =
                    metrics.paymentHealth.paid + metrics.paymentHealth.pending + metrics.paymentHealth.failed;
                  if (total === 0) return <div className="w-full bg-slate-100" />;
                  return (
                    <>
                      <div
                        className="bg-emerald-500 transition-all duration-500"
                        style={{ width: `${(metrics.paymentHealth.paid / total) * 100}%` }}
                        title="Đã thanh toán"
                      />
                      <div
                        className="bg-amber-400 transition-all duration-500"
                        style={{ width: `${(metrics.paymentHealth.pending / total) * 100}%` }}
                        title="Chờ thanh toán"
                      />
                      <div
                        className="bg-rose-500 transition-all duration-500"
                        style={{ width: `${(metrics.paymentHealth.failed / total) * 100}%` }}
                        title="Hủy hoặc hết hạn"
                      />
                    </>
                  );
                })()}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-[11px] font-bold text-slate-600 uppercase">
                    Đã thanh toán: {metrics.paymentHealth.paid}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-amber-400" />
                  <span className="text-[11px] font-bold text-slate-600 uppercase">
                    Chờ thanh toán: {metrics.paymentHealth.pending}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-rose-500" />
                  <span className="text-[11px] font-bold text-slate-600 uppercase">
                    Hủy hoặc hết hạn: {metrics.paymentHealth.failed}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Ticket Burn Rate & Retention */}
            <div className="grid grid-cols-2 gap-4 pb-2 border-b border-white/5">
              <div className="space-y-2">
                <div className="flex items-center gap-1">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Thời gian từ lúc trả tiền đến lúc soát vé</p>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                        <p className="text-[11px] text-slate-700">Số giờ trung bình từ lúc khách trả tiền đến lúc vé được soát.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <p className="text-lg font-bold text-slate-900">
                  {metrics.ticketBurnRate !== undefined ? metrics.ticketBurnRate.toFixed(1) : 0} <span className="text-[11px] font-bold text-slate-400">giờ (trung bình)</span>
                </p>
                <p className="text-[11px] text-slate-500 font-bold">Tính trên các vé đã soát</p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-1">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Khách quay lại</p>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                        <p className="text-[11px] text-slate-700">Trong số khách đã mua trong năm: tỷ lệ khách có tài khoản từ những năm trước (khách cũ) so với khách mới đăng ký trong năm.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <div className="flex gap-2 items-end">
                  {metrics.customerRetention && (() => {
                     const total = metrics.customerRetention.newUsers + metrics.customerRetention.returningUsers;
                     const returningPct = total > 0 ? (metrics.customerRetention.returningUsers / total) * 100 : 0;
                     return (
                       <>
                         <p className="text-lg font-bold text-slate-900">{returningPct.toFixed(0)}% <span className="text-[11px] font-bold text-slate-400">khách cũ</span></p>
                       </>
                     );
                  })()}
                </div>
                {metrics.customerRetention && (
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                    <div className="bg-amber-400 h-full" style={{ width: `${(metrics.customerRetention.returningUsers / Math.max(metrics.customerRetention.newUsers + metrics.customerRetention.returningUsers, 1)) * 100}%` }} title="Khách cũ quay lại" />
                    <div className="bg-blue-400 h-full" style={{ width: `${(metrics.customerRetention.newUsers / Math.max(metrics.customerRetention.newUsers + metrics.customerRetention.returningUsers, 1)) * 100}%` }} title="Khách mới" />
                  </div>
                )}
              </div>
            </div>

            {/* 4. Peak Hour Distribution */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                    Khung giờ đặt vé (24 giờ trong ngày)
                  </p>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                        <p className="text-[11px] text-slate-700">Số đơn đặt vé theo từng giờ trong ngày, giúp xác định giờ cao điểm.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <Clock size={12} className="text-slate-400" />
              </div>
              <div className="flex items-end justify-between h-16 gap-0.5">
                {metrics.bookingHours.map((count, h) => {
                  const max = Math.max(...metrics.bookingHours, 1);
                  const height = (count / max) * 100;
                  return (
                    <div
                      key={h}
                      className="flex-1 bg-blue-100/80 hover:bg-blue-600 transition-all duration-300 rounded-t-sm relative group"
                      style={{ height: `${Math.max(height, 5)}%` }}
                    >
                      <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[11px] py-1 px-1.5 rounded whitespace-nowrap z-50 pointer-events-none transition-all shadow-lg border border-white/10">
                        <span className="font-bold">{h}h:</span> {count} đơn
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wide px-0.5 border-t border-slate-50 pt-2">
                <span>00h</span>
                <span>06h</span>
                <span>12h</span>
                <span>18h</span>
                <span>23h</span>
              </div>
              
              {metrics.checkinTraffic && (
                <div className="pt-2 mt-4 border-t border-slate-50">
                  <div className="flex items-center gap-1 mb-3">
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                      Lượt soát vé theo thứ trong tuần
                    </p>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="w-3.5 h-3.5 text-slate-300 hover:text-emerald-500 cursor-help transition-colors" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[200px] text-center font-normal normal-case tracking-normal">
                          <p className="text-[11px] text-slate-700">Số lượt soát vé tại rạp theo từng thứ trong tuần (Chủ nhật đến Thứ 7).</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  <div className="flex items-end justify-between h-10 gap-2">
                    {metrics.checkinTraffic.map((count, i) => {
                      const max = Math.max(...metrics.checkinTraffic!, 1);
                      const height = (count / max) * 100;
                      const days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
                      return (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1 group">
                          <div
                            className="w-full bg-emerald-100/80 hover:bg-emerald-500 transition-all duration-300 rounded-t-md relative"
                            style={{ height: `${Math.max(height, 8)}%` }}
                          >
                             <div className="opacity-0 group-hover:opacity-100 absolute -top-8 left-1/2 -translate-x-1/2 bg-slate-900 text-white text-[11px] py-1 px-1.5 rounded whitespace-nowrap z-50 pointer-events-none transition-all shadow-lg">
                               <span className="font-bold">{days[i]}:</span> {count} lượt soát
                             </div>
                          </div>
                          <span className="text-[11px] font-bold text-slate-400">{days[i]}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
